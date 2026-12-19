"""Authenticated resumable upload endpoints backed by S3 multipart uploads."""

import hashlib
import logging
import math
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.config import (
    MAX_CHUNK_SIZE,
    MAX_FILENAME_LENGTH,
    S3_FILE_KEY_PREFIX,
    S3_UPLOAD_KEY_PREFIX,
    settings,
)
from app.database import get_db
from app.models import StoredFile, Upload, UploadPart
from app.security import get_current_user_id
from app.storage import (
    StorageError,
    abort_multipart,
    complete_multipart,
    copy_object,
    create_multipart,
    delete_object,
    get_range,
    upload_part,
)

router = APIRouter(prefix="/uploads", tags=["uploads"])
Sha256 = Annotated[str, Field(pattern=r"^[0-9a-fA-F]{64}$")]
logger = logging.getLogger(__name__)


class UploadInit(BaseModel):
    filename: str = Field(min_length=1, max_length=MAX_FILENAME_LENGTH)
    size: int = Field(gt=0, le=settings.max_file_size)
    chunk_size: int = Field(ge=5 * 1024 * 1024, le=MAX_CHUNK_SIZE)
    sha256: Sha256

    @field_validator("filename")
    @classmethod
    def use_base_filename(cls, value: str) -> str:
        filename = value.replace("\\", "/").rsplit("/", 1)[-1]
        if (
            not filename
            or len(filename) > MAX_FILENAME_LENGTH
            or any(ord(character) < 32 or ord(character) == 127 for character in filename)
        ):
            raise ValueError("Filename must contain a base name of 1 to 255 characters")
        return filename


def get_owned_upload(upload_id: str, user_id: str, db: Session) -> Upload:
    upload = db.scalar(
        select(Upload).where(Upload.id == upload_id, Upload.user_id == user_id)
    )
    if upload is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Upload not found")
    return upload


def storage_unavailable() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_502_BAD_GATEWAY,
        detail="Storage operation failed",
    )


@router.post("/init", status_code=status.HTTP_201_CREATED)
def init_upload(
    body: UploadInit,
    user_id: str = Depends(get_current_user_id),
    db: Session = Depends(get_db),
) -> dict[str, int | str]:
    total_chunks = math.ceil(body.size / body.chunk_size)
    upload = Upload(
        user_id=user_id,
        filename=body.filename,
        size=body.size,
        chunk_size=body.chunk_size,
        total_chunks=total_chunks,
        sha256=body.sha256.lower(),
    )
    db.add(upload)
    db.flush()
    s3_key = f"{S3_UPLOAD_KEY_PREFIX}{upload.id}"
    try:
        upload.s3_upload_id = create_multipart(s3_key)
    except StorageError as error:
        db.rollback()
        raise storage_unavailable() from error
    upload.s3_key = s3_key
    db.commit()
    return {"upload_id": upload.id, "total_chunks": total_chunks}


@router.get("/{upload_id}/status")
def upload_status(
    upload_id: str,
    user_id: str = Depends(get_current_user_id),
    db: Session = Depends(get_db),
) -> dict[str, str | int | list[int]]:
    upload = get_owned_upload(upload_id, user_id, db)
    parts = db.scalars(
        select(UploadPart.part_number)
        .where(UploadPart.upload_id == upload.id)
        .order_by(UploadPart.part_number)
    ).all()
    received = [
        part_number - 1
        for part_number in parts
        if 1 <= part_number <= upload.total_chunks
    ]
    return {
        "upload_id": upload.id,
        "filename": upload.filename,
        "status": upload.status,
        "total_chunks": upload.total_chunks,
        "received": received,
    }


@router.put("/{upload_id}/chunks/{index}")
async def upload_chunk(
    upload_id: str,
    index: int,
    request: Request,
    user_id: str = Depends(get_current_user_id),
    db: Session = Depends(get_db),
) -> dict[str, int]:
    upload = get_owned_upload(upload_id, user_id, db)
    if upload.status != "in_progress":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Upload is not in progress")
    if index < 0 or index >= upload.total_chunks:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Chunk index is out of range")

    body = await request.body()
    expected_size = (
        upload.size - upload.chunk_size * (upload.total_chunks - 1)
        if index == upload.total_chunks - 1
        else upload.chunk_size
    )
    if len(body) != expected_size:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Chunk size does not match expected size")
    if upload.s3_key is None or upload.s3_upload_id is None:
        raise storage_unavailable()

    try:
        etag = upload_part(upload.s3_key, upload.s3_upload_id, index + 1, body)
    except StorageError as error:
        raise storage_unavailable() from error

    part = db.scalar(
        select(UploadPart).where(
            UploadPart.upload_id == upload.id,
            UploadPart.part_number == index + 1,
        )
    )
    if part is None:
        part = UploadPart(upload_id=upload.id, part_number=index + 1, etag=etag)
        db.add(part)
    else:
        part.etag = etag
    db.commit()
    return {"received": index}


@router.post("/{upload_id}/complete")
def complete_upload(
    upload_id: str,
    user_id: str = Depends(get_current_user_id),
    db: Session = Depends(get_db),
) -> dict[str, int | str]:
    upload = get_owned_upload(upload_id, user_id, db)
    if upload.status != "in_progress":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Upload is not in progress")

    parts = db.scalars(
        select(UploadPart)
        .where(UploadPart.upload_id == upload.id)
        .order_by(UploadPart.part_number)
    ).all()
    received = {part.part_number - 1 for part in parts}
    missing = [index for index in range(upload.total_chunks) if index not in received]
    if missing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"message": "Some chunks are missing", "missing": missing},
        )
    if upload.s3_key is None or upload.s3_upload_id is None:
        raise storage_unavailable()

    s3_key = upload.s3_key
    s3_upload_id = upload.s3_upload_id
    completed_parts = [
        {"PartNumber": part.part_number, "ETag": part.etag}
        for part in parts
    ]
    try:
        complete_multipart(s3_key, s3_upload_id, completed_parts)
    except StorageError as error:
        try:
            abort_multipart(s3_key, s3_upload_id)
        except StorageError:
            logger.exception("Could not abort multipart upload %s", upload.id)
        raise storage_unavailable() from error

    digest = hashlib.sha256()
    bytes_received = 0
    try:
        for block in get_range(s3_key, 0, upload.size - 1):
            digest.update(block)
            bytes_received += len(block)
    except StorageError as error:
        raise storage_unavailable() from error

    if bytes_received != upload.size or digest.hexdigest() != upload.sha256:
        try:
            delete_object(s3_key)
        except StorageError as error:
            raise storage_unavailable() from error
        upload.status = "failed"
        db.execute(delete(UploadPart).where(UploadPart.upload_id == upload.id))
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="SHA-256 checksum mismatch; upload marked as failed",
        )

    stored_key = f"{S3_FILE_KEY_PREFIX}{upload.id}"
    try:
        copy_object(s3_key, stored_key)
        delete_object(s3_key)
    except StorageError as error:
        raise storage_unavailable() from error

    upload.s3_key = stored_key
    upload.status = "completed"
    stored_file = StoredFile(
        id=upload.id,
        user_id=upload.user_id,
        filename=upload.filename,
        size=upload.size,
        sha256=upload.sha256,
        path="",
        storage_backend="s3",
        s3_key=upload.s3_key,
    )
    db.add(stored_file)
    db.execute(delete(UploadPart).where(UploadPart.upload_id == upload.id))
    db.commit()
    return {"file_id": stored_file.id, "filename": stored_file.filename, "size": stored_file.size}
