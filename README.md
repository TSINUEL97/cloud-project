# CloudShare

A personal cloud file storage application for students. Users register with a 4-digit student ID, upload files up to 5 GB, and optionally share them via public links with optional expiry and password protection.

**Live:** [cloud-project-ruddy.vercel.app](https://cloud-project-ruddy.vercel.app)

---

## Features

- **Resumable uploads** — files are split into chunks and sent via S3 multipart upload; interrupted uploads can resume where they left off
- **SHA-256 integrity verification** — the browser computes a checksum before uploading; the server verifies it on completion
- **File management** — list, search, download, and delete your files
- **Share links** — generate public URLs for any file, with optional expiry (1–365 days) and password protection
- **Private by design** — files are only accessible to their owner, or via an explicit share link

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 19, Vite |
| Backend | Python, FastAPI, Uvicorn |
| Database | PostgreSQL (SQLAlchemy ORM) |
| Storage | S3-compatible object storage (AWS S3 / LocalStack) |
| Auth | JWT (HS256) + bcrypt |
| Frontend hosting | Vercel |
| Backend hosting | Render |

---

## Project Structure

```
cloud-project/
├── backend/
│   ├── app/
│   │   ├── main.py          # FastAPI app, routers, CORS, health check
│   │   ├── models.py        # SQLAlchemy models
│   │   ├── config.py        # Settings (pydantic-settings, .env)
│   │   ├── database.py      # DB engine and session
│   │   ├── security.py      # JWT and bcrypt helpers
│   │   ├── storage.py       # S3 operations (boto3)
│   │   ├── file_responses.py# HTTP range / streaming responses
│   │   └── routers/
│   │       ├── auth.py       # /api/auth/register, /api/auth/login
│   │       ├── uploads.py    # /api/uploads/* (resumable upload flow)
│   │       ├── files.py      # /api/files/* (list, download, delete)
│   │       ├── shares.py     # /api/files/{id}/share, /api/shares/*
│   │       └── public_share.py # /api/share/{token}/* (unauthenticated)
│   ├── scripts/
│   │   ├── migrate_s3.sql         # Adds S3 columns to stored_files
│   │   └── migrate_student_id.sql # Migrates user identifier to student_id
│   ├── requirements.txt
│   └── .env.example
└── frontend/
    ├── src/
    │   ├── App.jsx           # Auth page, workspace, upload flow, routing
    │   ├── api.js            # Fetch wrapper with Bearer auth
    │   ├── shares.js         # Share API helpers
    │   └── components/
    │       ├── FileList.jsx      # File table with actions
    │       ├── ShareDialog.jsx   # Create/list/revoke share links
    │       └── PublicDownload.jsx # Public /s/<token> download page
    ├── vercel.json           # Vercel rewrites and security headers
    └── vite.config.js        # Dev server proxy and allowed tunnel hosts
```

---

## API Reference

All endpoints are prefixed with `/api`.

### Auth

| Method | Path | Auth | Description |
|--------|------|:----:|-------------|
| `POST` | `/auth/register` | — | Register; body: `{ student_id, password }` |
| `POST` | `/auth/login` | — | Login; returns `{ access_token }` |

### Files

| Method | Path | Auth | Description |
|--------|------|:----:|-------------|
| `GET` | `/files` | ✓ | List all owned files |
| `GET` | `/files/{id}/download` | ✓ | Download a file (Range header supported) |
| `DELETE` | `/files/{id}` | — ✓ | Delete a file |

### Uploads (resumable)

| Method | Path | Auth | Description |
|--------|------|:----:|-------------|
| `POST` | `/uploads/init` | ✓ | Start upload; body: `{ filename, size, chunk_size, sha256 }` |
| `GET` | `/uploads/{id}/status` | ✓ | List received chunk indices |
| `PUT` | `/uploads/{id}/chunks/{index}` | ✓ | Upload a single chunk (raw body) |
| `POST` | `/uploads/{id}/complete` | ✓ | Finalize; verifies SHA-256, moves to `stored_files` |

### Sharing

| Method | Path | Auth | Description |
|--------|------|:----:|-------------|
| `POST` | `/files/{id}/share` | ✓ | Create share link; body: `{ expires_in_days?, password? }` |
| `GET` | `/files/{id}/shares` | ✓ | List active share links for a file |
| `DELETE` | `/shares/{share_id}` | ✓ | Revoke a share link |
| `GET` | `/share/{token}` | — | Public metadata (filename, size, has_password, expires_at) |
| `GET` | `/share/{token}/download` | — | Download shared file; password via `X-Share-Password` header |

### Health

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/health` | Returns `{ status, database }` |

---

## Local Development

### Prerequisites

- Python 3.11+
- Node.js 18+
- PostgreSQL
- LocalStack (or any S3-compatible service) for file storage

### Backend

```bash
cd backend

# Create and activate a virtual environment
python -m venv .venv
.venv\Scripts\activate      # Windows
# source .venv/bin/activate   # macOS/Linux

# Install dependencies
pip install -r requirements.txt

# Configure environment
cp .env.example .env
# Edit .env — set DATABASE_URL and JWT_SECRET at minimum

# Start the server
uvicorn app.main:app --reload
# Runs on http://localhost:8000
```

The database tables are created automatically on first startup via `Base.metadata.create_all`.

### Frontend

```bash
cd frontend
npm install
npm run dev
# Runs on http://localhost:5173
# /api/* requests are proxied to http://localhost:8000
```

### Storage (Supabase)

This project uses [Supabase Storage](https://supabase.com/docs/guides/storage) as its S3-compatible object store. The backend talks to it via boto3 using Supabase's S3-compatible API endpoint.

1. Create a bucket named `cloudshare` (or any name) in your Supabase project dashboard under **Storage**.
2. Set the following variables in `backend/.env`:

```env
S3_ENDPOINT_URL=https://<project-ref>.supabase.co/storage/v1/s3
S3_BUCKET=cloudshare
S3_REGION=us-east-1
S3_USE_PATH_STYLE=true
AWS_ACCESS_KEY_ID=<your-supabase-s3-access-key>
AWS_SECRET_ACCESS_KEY=<your-supabase-s3-secret-key>
```

You can find the S3 access key and secret in your Supabase dashboard under **Project Settings → Storage → S3 Access Keys**.

---

## Environment Variables

Create `backend/.env` based on `.env.example`:

| Variable | Default | Description |
|----------|---------|-------------|
| `DATABASE_URL` | `postgresql+psycopg2://postgres:postgres@localhost:5432/cloudshare` | PostgreSQL connection string |
| `JWT_SECRET` | *(required)* | Secret key for signing JWT tokens — use a long random string in production |
| `STORAGE_DIR` | `storage` | Local directory for chunk staging |
| `S3_ENDPOINT_URL` | *(required)* | Supabase S3 endpoint: `https://<project-ref>.supabase.co/storage/v1/s3` |
| `S3_BUCKET` | `cloudshare` | Supabase storage bucket name |
| `S3_REGION` | `us-east-1` | Region (Supabase accepts `us-east-1`) |
| `AWS_ACCESS_KEY_ID` | *(required)* | Supabase S3 access key |
| `AWS_SECRET_ACCESS_KEY` | *(required)* | Supabase S3 secret key |
| `MAX_FILE_SIZE` | `5368709120` | Maximum upload size in bytes (default 5 GB) |
| `ACCESS_TOKEN_MINUTES` | `1440` | JWT lifetime in minutes (default 24 hours) |
| `CORS_ORIGINS` | `http://localhost:5173` | Comma-separated list of allowed CORS origins |

---

## Deployment

### Frontend (Vercel)

The `frontend/vercel.json` configures:
- `/api/*` requests proxied to the Render backend, so the browser never makes cross-origin requests
- SPA fallback (`/*` → `index.html`) for client-side routing
- Security headers on all routes (`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`)

Deploy with the Vercel CLI or connect the repository in the Vercel dashboard. No build environment variables are required; the API proxy handles the backend URL.

### Backend (Render)

Deploy the `backend/` directory as a Python web service. Set all environment variables from the table above in the Render dashboard. The start command is:

```
uvicorn app.main:app --host 0.0.0.0 --port $PORT
```

Add the Vercel frontend URL to `CORS_ORIGINS` (it is also hardcoded as a fallback in `main.py`).

---

## Database Migrations

The schema is managed manually via SQL scripts in `backend/scripts/`:

- `migrate_s3.sql` — adds S3 columns (`storage_backend`, `s3_key`) to `stored_files`
- `migrate_student_id.sql` — migrates the `users` table from an older identifier format to `student_id`

Apply them against your database before running the application if upgrading from an earlier version:

```bash
psql $DATABASE_URL -f backend/scripts/migrate_s3.sql
psql $DATABASE_URL -f backend/scripts/migrate_student_id.sql
```

---

## Upload Flow

The upload process runs entirely in the browser and is resumable:

1. **Hash** — the browser reads the file in 8 MB chunks and builds a SHA-256 digest using `hash-wasm` (shown as 0–35% progress)
2. **Init** — `POST /api/uploads/init` creates a database record and an S3 multipart upload
3. **Chunks** — each chunk is sent via `PUT /api/uploads/{id}/chunks/{index}` and stored as an S3 part (35–100% progress)
4. **Complete** — `POST /api/uploads/{id}/complete` finalises the multipart upload, streams the file back from S3 to verify the SHA-256 checksum, then moves it to permanent storage

If the browser closes mid-upload, the upload record and completed parts remain in the database. Chunk status can be queried with `GET /api/uploads/{id}/status` to resume from the last received chunk.
