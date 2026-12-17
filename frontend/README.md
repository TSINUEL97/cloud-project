# CloudShare frontend

The CloudShare frontend is a React app built with Vite. It includes account registration and sign-in, a private file list, SHA-256-verified chunked uploads, and file downloads.

## Run locally

Start the CloudShare FastAPI backend first. By default, the frontend sends API requests to `http://localhost:8000`.

```sh
npm install
npm run dev
```

To use a backend at another URL, define `VITE_API_URL` in a `.env` file:

```env
VITE_API_URL=http://localhost:8000
```

The backend must allow the frontend's origin through its CORS configuration. The default frontend dev URL, `http://localhost:5173`, is allowed by the backend defaults.

## Checks

```sh
npm run lint
npm run build
```
