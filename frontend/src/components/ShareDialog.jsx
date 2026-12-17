import { useCallback, useEffect, useRef, useState } from 'react'
import { createShare, listShares, revokeShare } from '../shares'
const PUBLIC_URL = (import.meta.env.VITE_PUBLIC_URL || window.location.origin).replace(/\/+$/, '')

function formatExpiry(value) {
  if (!value) return 'Never expires'
  return `Expires ${new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))}`
}

function ShareDialog({ file, onClose, onSessionExpired }) {
  const [expiresInDays, setExpiresInDays] = useState('')
  const [password, setPassword] = useState('')
  const [createdShare, setCreatedShare] = useState(null)
  const [shares, setShares] = useState([])
  const [loadingShares, setLoadingShares] = useState(true)
  const [creating, setCreating] = useState(false)
  const [revokingId, setRevokingId] = useState(null)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const requestsRef = useRef(new Set())
  const mountedRef = useRef(false)
  const urlInputRef = useRef(null)
  const copyTimerRef = useRef(null)

  const createController = useCallback(() => {
    const controller = new AbortController()
    requestsRef.current.add(controller)
    return controller
  }, [])

  const releaseController = useCallback((controller) => {
    requestsRef.current.delete(controller)
  }, [])

  const handleRequestError = useCallback((cause) => {
    if (cause.name === 'AbortError') return
    if (cause.status === 401) {
      onSessionExpired()
      onClose()
      return
    }
    setError(cause.message)
  }, [onClose, onSessionExpired])

  const reloadShares = useCallback(async (signal) => {
    const data = await listShares(file.id, signal)
    if (mountedRef.current) setShares(data)
  }, [file.id])

  useEffect(() => {
    mountedRef.current = true
    const requests = requestsRef.current
    const controller = createController()
    listShares(file.id, controller.signal)
      .then((data) => {
        if (mountedRef.current) setShares(data)
      })
      .catch((cause) => {
        if (mountedRef.current) handleRequestError(cause)
      })
      .finally(() => {
        releaseController(controller)
        if (mountedRef.current && !controller.signal.aborted) setLoadingShares(false)
      })

    return () => {
      mountedRef.current = false
      requests.forEach((requestController) => requestController.abort())
      requests.clear()
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
    }
  }, [createController, file.id, handleRequestError, releaseController])

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  async function handleCreate(event) {
    event.preventDefault()
    setError('')
    if (password && (password.length < 8 || password.length > 72)) {
      setError('Password must be between 8 and 72 characters.')
      return
    }

    const controller = createController()
    setCreating(true)
    try {
      const link = await createShare(
        file.id,
        { expiresInDays: expiresInDays ? Number(expiresInDays) : null, password: password || null },
        controller.signal,
      )
      if (!mountedRef.current) return
      setCreatedShare(link)
      setPassword('')
      await reloadShares(controller.signal)
    } catch (cause) {
      if (mountedRef.current) handleRequestError(cause)
    } finally {
      releaseController(controller)
      if (mountedRef.current) setCreating(false)
    }
  }

  async function handleRevoke(shareId) {
    setError('')
    const controller = createController()
    setRevokingId(shareId)
    try {
      await revokeShare(shareId, controller.signal)
      await reloadShares(controller.signal)
    } catch (cause) {
      if (mountedRef.current) handleRequestError(cause)
    } finally {
      releaseController(controller)
      if (mountedRef.current) setRevokingId(null)
    }
  }

  async function copyLink() {
    const fullUrl = `${PUBLIC_URL}${createdShare.url_path}`
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable')
      await navigator.clipboard.writeText(fullUrl)
      if (!mountedRef.current) return
      setCopied(true)
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) setCopied(false)
        copyTimerRef.current = null
      }, 2000)
    } catch {
      urlInputRef.current?.select()
    }
  }

  return (
    <div className="share-overlay" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <section
        className="share-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-dialog-title"
      >
        <div className="share-dialog-heading">
          <div>
            <p className="eyebrow">SHARE FILE</p>
            <h2 id="share-dialog-title">{file.filename}</h2>
          </div>
          <button className="share-close-button" type="button" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        <form className="share-form" onSubmit={handleCreate}>
          <label htmlFor="share-expiry">Link expiry</label>
          <select
            id="share-expiry"
            value={expiresInDays}
            onChange={(event) => setExpiresInDays(event.target.value)}
          >
            <option value="">Never</option>
            <option value="1">1 day</option>
            <option value="7">7 days</option>
            <option value="30">30 days</option>
          </select>

          <label htmlFor="share-password">Optional password</label>
          <input
            id="share-password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            maxLength={72}
            placeholder="8 to 72 characters"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          <button className="primary-button share-create-button" type="submit" disabled={creating}>
            {creating ? 'Creating…' : 'Create link'}
          </button>
        </form>

        {error && <p className="message error-message share-error" role="alert">{error}</p>}

        {createdShare && (
          <div className="share-created">
            <label htmlFor="share-url">Share URL</label>
            <div className="share-url-row">
              <input
                ref={urlInputRef}
                id="share-url"
                type="url"
                readOnly
                value={`${PUBLIC_URL}${createdShare.url_path}`}
                onFocus={(event) => event.target.select()}
              />
              <button className="download-button" type="button" onClick={copyLink}>
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        )}

        <section className="share-links-section" aria-labelledby="existing-links-heading">
          <h3 id="existing-links-heading">Existing links</h3>
          {loadingShares ? (
            <p className="share-list-state">Loading links…</p>
          ) : shares.length ? (
            <ul className="share-links-list">
              {shares.map((share) => (
                <li className="share-link-row" key={share.id}>
                  <div className="share-link-details">
                    <span className={`share-badge ${share.has_password ? 'password' : 'open'}`}>
                      {share.has_password ? 'Password' : 'Open'}
                    </span>
                    <span>{formatExpiry(share.expires_at)}</span>
                  </div>
                  <button
                    className="download-button danger share-revoke-button"
                    type="button"
                    disabled={revokingId === share.id}
                    onClick={() => handleRevoke(share.id)}
                  >
                    {revokingId === share.id ? 'Revoking…' : 'Revoke'}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="share-list-state">No active links for this file.</p>
          )}
        </section>

        <div className="share-dialog-footer">
          <button className="download-button" type="button" onClick={onClose}>Close</button>
        </div>
      </section>
    </div>
  )
}

export default ShareDialog
