"""S3 storage operations used by upload and download routes."""

from collections.abc import Iterator

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

from app.config import FILE_IO_BLOCK_SIZE, settings


class StorageError(Exception):
    """Raised when an S3 operation fails."""


s3_client = boto3.client(
    "s3",
    endpoint_url=settings.s3_endpoint_url or None,
    region_name=settings.s3_region,
    aws_access_key_id=settings.aws_access_key_id,
    aws_secret_access_key=settings.aws_secret_access_key,
    config=Config(
        s3={
            "addressing_style": "path" if settings.s3_use_path_style else "virtual",
        }
    ),
)


def create_multipart(key: str) -> str:
    try:
        response = s3_client.create_multipart_upload(Bucket=settings.s3_bucket, Key=key)
    except ClientError as error:
        raise StorageError("Could not create multipart upload") from error
    return response["UploadId"]


def upload_part(key: str, s3_upload_id: str, part_number: int, data: bytes) -> str:
    try:
        response = s3_client.upload_part(
            Bucket=settings.s3_bucket,
            Key=key,
            UploadId=s3_upload_id,
            PartNumber=part_number,
            Body=data,
        )
    except ClientError as error:
        raise StorageError("Could not upload multipart part") from error
    return response["ETag"]


def complete_multipart(
    key: str,
    s3_upload_id: str,
    parts: list[dict[str, int | str]],
) -> None:
    try:
        s3_client.complete_multipart_upload(
            Bucket=settings.s3_bucket,
            Key=key,
            UploadId=s3_upload_id,
            MultipartUpload={"Parts": parts},
        )
    except ClientError as error:
        raise StorageError("Could not complete multipart upload") from error


def abort_multipart(key: str, s3_upload_id: str) -> None:
    try:
        s3_client.abort_multipart_upload(
            Bucket=settings.s3_bucket,
            Key=key,
            UploadId=s3_upload_id,
        )
    except ClientError as error:
        raise StorageError("Could not abort multipart upload") from error


def head_size(key: str) -> int:
    try:
        response = s3_client.head_object(Bucket=settings.s3_bucket, Key=key)
    except ClientError as error:
        raise StorageError("Could not read object metadata") from error
    return int(response["ContentLength"])


def get_range(key: str, start: int, end: int) -> Iterator[bytes]:
    try:
        response = s3_client.get_object(
            Bucket=settings.s3_bucket,
            Key=key,
            Range=f"bytes={start}-{end}",
        )
    except ClientError as error:
        raise StorageError("Could not read object range") from error

    body = response["Body"]

    def stream() -> Iterator[bytes]:
        try:
            yield from body.iter_chunks(chunk_size=FILE_IO_BLOCK_SIZE)
        finally:
            body.close()

    return stream()


def copy_object(source_key: str, destination_key: str) -> None:
    try:
        s3_client.copy_object(
            Bucket=settings.s3_bucket,
            Key=destination_key,
            CopySource={"Bucket": settings.s3_bucket, "Key": source_key},
        )
    except ClientError as error:
        raise StorageError("Could not promote completed object") from error


def delete_object(key: str) -> None:
    try:
        s3_client.delete_object(Bucket=settings.s3_bucket, Key=key)
    except ClientError as error:
        raise StorageError("Could not delete object") from error
