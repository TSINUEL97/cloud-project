// API requests are proxied through Vercel rewrites to avoid CORS issues.
// The VITE_API_URL is intentionally left empty so all /api/* calls go to
// the same origin and Vercel forwards them to the backend.
export const API_URL = ''

export async function api(path, options = {}, token) {
  const headers = new Headers(options.headers)
  if (token) headers.set('Authorization', `Bearer ${token}`)
  if (options.body && !(options.body instanceof Blob)) {
    headers.set('Content-Type', 'application/json')
  }

  const response = await fetch(`${API_URL}${path}`, { ...options, headers })
  if (!response.ok) {
    let message = `Request failed (${response.status})`
    try {
      const body = await response.json()
      const detail = body.detail
      message = typeof detail === 'string' ? detail : detail?.message || message
    } catch {
      // Keep the HTTP status message when the server does not return JSON.
    }
    const error = new Error(message)
    error.status = response.status
    throw error
  }
  return response
}
