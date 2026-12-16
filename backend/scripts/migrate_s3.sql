ALTER TABLE uploads
    ADD COLUMN IF NOT EXISTS s3_upload_id VARCHAR(1024),
    ADD COLUMN IF NOT EXISTS s3_key VARCHAR(2048);

ALTER TABLE stored_files
    ADD COLUMN IF NOT EXISTS storage_backend VARCHAR(20) NOT NULL DEFAULT 'local',
    ADD COLUMN IF NOT EXISTS s3_key VARCHAR(2048);

CREATE TABLE IF NOT EXISTS upload_parts (
    id VARCHAR(36) PRIMARY KEY,
    upload_id VARCHAR(36) NOT NULL REFERENCES uploads(id) ON DELETE CASCADE,
    part_number INTEGER NOT NULL,
    etag VARCHAR(255) NOT NULL,
    CONSTRAINT uq_upload_parts_upload_id_part_number UNIQUE (upload_id, part_number)
);

CREATE INDEX IF NOT EXISTS ix_upload_parts_upload_id ON upload_parts (upload_id);
