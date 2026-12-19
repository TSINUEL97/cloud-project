"""FastAPI application setup and API router registration."""

import logging
from contextlib import asynccontextmanager
from collections.abc import AsyncIterator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.config import settings
from app.database import Base, engine
from app.routers import auth, files, public_share, shares, uploads

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    logger.info("CORS origins configured: %s", settings.cors_origin_list)
    for directory in (settings.chunks_dir, settings.files_dir):
        try:
            directory.mkdir(parents=True, exist_ok=True)
        except OSError as error:
            logger.warning("Could not create local storage directory %s: %s", directory, error)
    Base.metadata.create_all(bind=engine)
    yield


ALLOWED_ORIGINS = list({
    *settings.cors_origin_list,
    "https://cloud-project-ruddy.vercel.app",
})

app = FastAPI(title="CloudShare API", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["*"],
)


@app.options("/{rest_of_path:path}")
async def preflight_handler(rest_of_path: str) -> JSONResponse:
    return JSONResponse(content={}, status_code=200)

app.include_router(auth.router, prefix="/api")
app.include_router(uploads.router, prefix="/api")
app.include_router(files.router, prefix="/api")
app.include_router(shares.router, prefix="/api")
app.include_router(public_share.router, prefix="/api")


@app.get("/api/health", response_model=None)
def health() -> dict[str, str] | JSONResponse:
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
    except SQLAlchemyError:
        return JSONResponse(
            status_code=503,
            content={"status": "error", "database": "unreachable"},
        )
    return {"status": "ok", "database": "ok"}


@app.get("/api/dbcheck", response_model=None)
def dbcheck() -> JSONResponse:
    """Temporary: show users table columns to diagnose migration state."""
    try:
        with engine.connect() as connection:
            result = connection.execute(text(
                "SELECT column_name, data_type FROM information_schema.columns "
                "WHERE table_name='users' ORDER BY ordinal_position"
            ))
            columns = [{"name": row[0], "type": row[1]} for row in result]
        return JSONResponse(content={"users_columns": columns})
    except SQLAlchemyError as e:
        return JSONResponse(status_code=500, content={"error": str(e)})


@app.post("/api/migrate", response_model=None)
def migrate() -> JSONResponse:
    """Temporary: rename email to student_id and clear old data."""
    try:
        with engine.connect() as connection:
            # Check current state
            result = connection.execute(text(
                "SELECT column_name FROM information_schema.columns "
                "WHERE table_name='users' AND column_name='email'"
            ))
            if result.fetchone():
                connection.execute(text("ALTER TABLE users RENAME COLUMN email TO student_id"))
            # Clear existing rows that have email-format values (not valid student IDs)
            connection.execute(text("DELETE FROM users WHERE student_id !~ '^[0-9]{4}$'"))
            # Now resize safely
            connection.execute(text("ALTER TABLE users ALTER COLUMN student_id TYPE VARCHAR(4)"))
            connection.commit()
        return JSONResponse(content={"status": "migration complete"})
    except SQLAlchemyError as e:
        return JSONResponse(status_code=500, content={"error": str(e)})
