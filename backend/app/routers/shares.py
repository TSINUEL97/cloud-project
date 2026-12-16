"""Authenticated endpoints for creating, listing, and revoking share links."""

import secrets
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import ShareLink, StoredFile, utc_now
from app.security import get_current_user_id, hash_password

router = APIRouter(tags=["shares"])


class CreateShareLink(BaseModel):
    expires_in_days: int | None = Field(default=None, ge=1, le=365)
    password: str | None = Field(default=None, min_length=8, max_length=72)


class ShareLinkResponse(BaseModel):
    id: str
    token: str
    url_path: str
    expires_at: datetime | None
    has_password: bool
    created_at: datetime


def get_owned_file(file_id: str, user_id: str, db: Session) -> StoredFile:
    stored_file = db.scalar(
        select(StoredFile).where(StoredFile.id == file_id, StoredFile.user_id == user_id)
    )
    if stored_file is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found")
    return stored_file


def share_link_response(share_link: ShareLink) -> ShareLinkResponse:
    return ShareLinkResponse(
        id=share_link.id,
        token=share_link.token,
        url_path=f"/s/{share_link.token}",
        expires_at=share_link.expires_at,
        has_password=share_link.password_hash is not None,
        created_at=share_link.created_at,
    )


@router.post(
    "/files/{file_id}/share",
    response_model=ShareLinkResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_share_link(
    file_id: str,
    body: CreateShareLink,
    user_id: str = Depends(get_current_user_id),
    db: Session = Depends(get_db),
) -> ShareLinkResponse:
    """Create a share link for a file owned by the authenticated user."""
    stored_file = get_owned_file(file_id, user_id, db)
    expires_at = (
        utc_now() + timedelta(days=body.expires_in_days)
        if body.expires_in_days is not None
        else None
    )
    share_link = ShareLink(
        file_id=stored_file.id,
        user_id=user_id,
        token=secrets.token_urlsafe(32),
        password_hash=hash_password(body.password) if body.password is not None else None,
        expires_at=expires_at,
    )
    db.add(share_link)
    db.commit()
    db.refresh(share_link)
    return share_link_response(share_link)


@router.get("/files/{file_id}/shares", response_model=list[ShareLinkResponse])
def list_share_links(
    file_id: str,
    user_id: str = Depends(get_current_user_id),
    db: Session = Depends(get_db),
) -> list[ShareLinkResponse]:
    """List non-revoked share links for a file owned by the authenticated user."""
    get_owned_file(file_id, user_id, db)
    links = db.scalars(
        select(ShareLink)
        .where(
            ShareLink.file_id == file_id,
            ShareLink.user_id == user_id,
            ShareLink.revoked.is_(False),
        )
        .order_by(ShareLink.created_at.desc())
    ).all()
    return [share_link_response(link) for link in links]


@router.delete("/shares/{share_id}", status_code=status.HTTP_204_NO_CONTENT)
def revoke_share_link(
    share_id: str,
    user_id: str = Depends(get_current_user_id),
    db: Session = Depends(get_db),
) -> Response:
    """Revoke a share link owned by the authenticated user."""
    share_link = db.scalar(
        select(ShareLink).where(ShareLink.id == share_id, ShareLink.user_id == user_id)
    )
    if share_link is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Share link not found")
    share_link.revoked = True
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
