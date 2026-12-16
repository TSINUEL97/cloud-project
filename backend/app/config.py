"""Application settings and storage limits."""

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

MAX_CHUNK_SIZE = 32 * 1024 * 1024
FILE_IO_BLOCK_SIZE = 1024 * 1024
S3_UPLOAD_KEY_PREFIX = "uploads/"
S3_FILE_KEY_PREFIX = "files/"
MAX_FILENAME_LENGTH = 255
MIN_PASSWORD_LENGTH = 8
MAX_PASSWORD_LENGTH = 72


class Settings(BaseSettings):
    database_url: str = "postgresql+psycopg2://postgres:postgres@localhost:5432/cloudshare"
    jwt_secret: str = "change-this-to-a-long-random-string"
    storage_dir: Path = Path("storage")
    s3_endpoint_url: str | None = None
    s3_bucket: str = "cloudshare"
    s3_region: str = "us-east-1"
    s3_use_path_style: bool = True
    aws_access_key_id: str = "test"
    aws_secret_access_key: str = "test"
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = 1440
    max_file_size: int = 5 * 1024**3
    cors_origins: str = "http://localhost:5173"

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    @property
    def chunks_dir(self) -> Path:
        return self.storage_dir / "chunks"

    @property
    def files_dir(self) -> Path:
        return self.storage_dir / "files"

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


settings = Settings()
