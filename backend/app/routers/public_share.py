"""Unauthenticated endpoints for viewing and downloading shared files."""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.file_responses import serve_stored_file
from app.models import ShareLink, StoredFile
from app.security import verify_password

router = APIRouter(prefix="/share", tags=["public shares"])


class PublicShareInfo(BaseModel):
    filename: str
    size: int
    has_password: bool
    expires_at: datetime | None


def get_active_share(token: str, db: Session) -> ShareLink:
    share_link = db.scalar(
        select(ShareLink).where(ShareLink.token == token, ShareLink.revoked.is_(False))
    )
    if share_link is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Link not found")
    return share_link


def ensure_not_expired(share_link: ShareLink) -> None:
    if share_link.expires_at is None:
        return
    expires_at = share_link.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at <= datetime.now(timezone.utc):
        raise HTTPException(status_code=status.HTTP_410_GONE, detail="This link has expired")


@router.get("/{token}", response_model=PublicShareInfo)
def get_share_info(token: str, db: Session = Depends(get_db)) -> PublicShareInfo:
    """Return public file metadata without revealing its owner or storage path."""
    share_link = get_active_share(token, db)
    stored_file = db.get(StoredFile, share_link.file_id)
    if stored_file is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Link not found")
    return PublicShareInfo(
        filename=stored_file.filename,
        size=stored_file.size,
        has_password=share_link.password_hash is not None,
        expires_at=share_link.expires_at,
    )


@router.get("/{token}/download")
def download_shared_file(
    token: str,
    request: Request,
    share_password: str | None = Header(default=None, alias="X-Share-Password"),
    db: Session = Depends(get_db),
) -> Response:
    """Download a shared file after validating link expiry and any password."""
    share_link = get_active_share(token, db)
    ensure_not_expired(share_link)
    if share_link.password_hash is not None:
        if share_password is None:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Password required")
        # Add rate limiting to password checks before exposing this endpoint publicly.
        if not verify_password(share_password, share_link.password_hash):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Wrong password")

    stored_file = db.get(StoredFile, share_link.file_id)
    if stored_file is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Link not found")
    return serve_stored_file(request, stored_file, not_found_detail="Link not found")
