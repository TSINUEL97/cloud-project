"""Shared responses for serving completed files, including byte ranges."""

import re
from collections.abc import Iterator
from pathlib import Path
from urllib.parse import quote

from fastapi import HTTPException, Request, status
from fastapi.responses import FileResponse, Response, StreamingResponse

from app.config import FILE_IO_BLOCK_SIZE
from app.models import StoredFile
from app.storage import StorageError, get_range, head_size

RANGE_PATTERN = re.compile(r"bytes=(\d*)-(\d*)\Z", re.IGNORECASE)


def file_range(path: Path, start: int, end: int) -> Iterator[bytes]:
    with path.open("rb") as file_handle:
        file_handle.seek(start)
        remaining = end - start + 1
        while remaining:
            block = file_handle.read(min(FILE_IO_BLOCK_SIZE, remaining))
            if not block:
                break
            remaining -= len(block)
            yield block


def range_not_satisfiable(size: int) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_416_REQUESTED_RANGE_NOT_SATISFIABLE,
        detail="Requested range is not satisfiable",
        headers={"Content-Range": f"bytes */{size}", "Accept-Ranges": "bytes"},
    )


def serve_stored_file(
    request: Request,
    stored_file: StoredFile,
    not_found_detail: str = "File not found",
) -> Response:
    """Serve a completed local or S3 file with optional byte-range support."""
    is_s3 = stored_file.storage_backend == "s3"
    path = Path(stored_file.path)
    if is_s3:
        if stored_file.s3_key is None:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Storage operation failed",
            )
        try:
            size = head_size(stored_file.s3_key)
        except StorageError as error:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Storage operation failed",
            ) from error
    else:
        if not path.is_file():
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=not_found_detail)
        size = stored_file.size

    common_headers = {"Accept-Ranges": "bytes"}
    range_header = request.headers.get("range")
    if range_header is None:
        if is_s3:
            headers = {
                **common_headers,
                "Content-Length": str(size),
                "Content-Disposition": f"attachment; filename*=utf-8''{quote(stored_file.filename)}",
            }
            try:
                body = get_range(stored_file.s3_key or "", 0, size - 1) if size else iter(())
            except StorageError as error:
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail="Storage operation failed",
                ) from error
            return StreamingResponse(
                body,
                media_type="application/octet-stream",
                headers=headers,
            )
        return FileResponse(
            path,
            filename=stored_file.filename,
            media_type="application/octet-stream",
            headers=common_headers,
        )

    match = RANGE_PATTERN.fullmatch(range_header.strip())
    if match is None:
        raise range_not_satisfiable(size)
    start_text, end_text = match.groups()
    if not start_text and not end_text:
        raise range_not_satisfiable(size)
    if start_text:
        start = int(start_text)
        end = int(end_text) if end_text else size - 1
    else:
        suffix_length = int(end_text)
        if suffix_length <= 0:
            raise range_not_satisfiable(size)
        start = max(0, size - suffix_length)
        end = size - 1
    if start >= size or end < start:
        raise range_not_satisfiable(size)
    end = min(end, size - 1)
    content_length = end - start + 1
    headers = {
        **common_headers,
        "Content-Range": f"bytes {start}-{end}/{size}",
        "Content-Length": str(content_length),
        "Content-Disposition": f"attachment; filename*=utf-8''{quote(stored_file.filename)}",
    }
    try:
        body = (
            get_range(stored_file.s3_key or "", start, end)
            if is_s3
            else file_range(path, start, end)
        )
    except StorageError as error:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Storage operation failed",
        ) from error
    return StreamingResponse(
        body,
        status_code=status.HTTP_206_PARTIAL_CONTENT,
        media_type="application/octet-stream",
        headers=headers,
    )
