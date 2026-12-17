import { api, API_URL } from './api'

function ownerToken() {
  return localStorage.getItem('cloudshare_token')
}

export async function createShare(fileId, { expiresInDays, password }, signal) {
  const response = await api(
    `/api/files/${encodeURIComponent(fileId)}/share`,
    {
      method: 'POST',
      body: JSON.stringify({
        expires_in_days: expiresInDays ?? null,
        password: password || null,
      }),
      signal,
    },
    ownerToken(),
  )
  return response.json()
}

export async function listShares(fileId, signal) {
  const response = await api(
    `/api/files/${encodeURIComponent(fileId)}/shares`,
    { signal },
    ownerToken(),
  )
  return response.json()
}

export async function revokeShare(shareId, signal) {
  const response = await api(
    `/api/shares/${encodeURIComponent(shareId)}`,
    { method: 'DELETE', signal },
    ownerToken(),
  )
  if (response.status !== 204) {
    const error = new Error('The share link could not be revoked.')
    error.status = response.status
    throw error
  }
  return response
}

async function publicResponse(path, options = {}) {
  const response = await fetch(`${API_URL}${path}`, options)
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

export async function getPublicShareInfo(token, signal) {
  const response = await publicResponse(
    `/api/share/${encodeURIComponent(token)}`,
    { signal },
  )
  return response.json()
}

export function downloadPublicShare(token, password, signal) {
  const headers = new Headers()
  // Only password-protected links send this header; public requests never include account credentials.
  if (password) headers.set('X-Share-Password', password)
  return publicResponse(
    `/api/share/${encodeURIComponent(token)}/download`,
    { headers, signal },
  )
}
