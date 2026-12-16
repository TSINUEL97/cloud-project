"""List and download a user's completed files from local disk."""

import logging
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.file_responses import serve_stored_file
from app.models import StoredFile
from app.security import get_current_user_id
from app.storage import StorageError, delete_object

router = APIRouter(prefix="/files", tags=["files"])
logger = logging.getLogger(__name__)


@router.get("")
def list_files(
    user_id: str = Depends(get_current_user_id),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    files = db.scalars(
        select(StoredFile)
        .where(StoredFile.user_id == user_id)
        .order_by(StoredFile.created_at.desc())
    ).all()
    return [
        {
            "id": file.id,
            "filename": file.filename,
            "size": file.size,
            "sha256": file.sha256,
            "created_at": file.created_at,
        }
        for file in files
    ]


@router.delete("/{file_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_file(
    file_id: str,
    user_id: str = Depends(get_current_user_id),
    db: Session = Depends(get_db),
) -> Response:
    """Delete an owned file record and its stored file."""
    stored_file = db.scalar(
        select(StoredFile).where(StoredFile.id == file_id, StoredFile.user_id == user_id)
    )
    if stored_file is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found")

    storage_backend = stored_file.storage_backend
    s3_key = stored_file.s3_key
    if storage_backend == "local":
        files_dir = settings.files_dir.resolve()
        file_path = Path(stored_file.path).resolve()
        delete_from_disk = files_dir in file_path.parents
    else:
        delete_from_disk = False

    db.delete(stored_file)
    db.commit()

    if storage_backend == "s3":
        if s3_key is None:
            logger.error("Stored S3 file %s has no object key", file_id)
        else:
            try:
                delete_object(s3_key)
            except StorageError:
                logger.exception("Could not delete S3 object for file %s", file_id)
    elif delete_from_disk:
        try:
            file_path.unlink(missing_ok=True)
        except OSError:
            logger.exception("Could not delete stored file %s", file_path)

    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{file_id}/download")
def download_file(
    file_id: str,
    request: Request,
    user_id: str = Depends(get_current_user_id),
    db: Session = Depends(get_db),
) -> Response:
    stored_file = db.scalar(
        select(StoredFile).where(StoredFile.id == file_id, StoredFile.user_id == user_id)
    )
    if stored_file is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found")
    return serve_stored_file(request, stored_file)
