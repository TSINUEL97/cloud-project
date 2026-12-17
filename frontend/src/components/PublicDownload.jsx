import { useEffect, useRef, useState } from 'react'
import { downloadPublicShare, getPublicShareInfo } from '../shares'
import Logo from './Logo'

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let size = bytes / 1024
  let unit = units[0]
  for (let index = 1; size >= 1024 && index < units.length; index += 1) {
    size /= 1024
    unit = units[index]
  }
  return `${size.toFixed(size < 10 ? 1 : 0)} ${unit}`
}

function publicErrorMessage(cause) {
  if (cause.status === 404) return 'This link is not valid'
  if (cause.status === 410) return 'This link has expired'
  return cause.message
}

function PublicDownload({ token }) {
  const [info, setInfo] = useState(null)
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(true)
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState('')
  const mountedRef = useRef(false)
  const downloadControllerRef = useRef(null)
  const revokeTimerRef = useRef(null)
  const downloadUrlRef = useRef(null)

  useEffect(() => {
    mountedRef.current = true
    const controller = new AbortController()
    getPublicShareInfo(token, controller.signal)
      .then((data) => {
        if (mountedRef.current) setInfo(data)
      })
      .catch((cause) => {
        if (mountedRef.current && cause.name !== 'AbortError') setError(publicErrorMessage(cause))
      })
      .finally(() => {
        if (mountedRef.current && !controller.signal.aborted) setLoading(false)
      })

    return () => {
      mountedRef.current = false
      controller.abort()
      downloadControllerRef.current?.abort()
      if (revokeTimerRef.current !== null) window.clearTimeout(revokeTimerRef.current)
      if (downloadUrlRef.current) URL.revokeObjectURL(downloadUrlRef.current)
    }
  }, [token])

  async function handleDownload(event) {
    event.preventDefault()
    if (downloading) return
    setError('')
    const controller = new AbortController()
    downloadControllerRef.current = controller
    setDownloading(true)
    try {
      const response = await downloadPublicShare(token, password, controller.signal)
      const blob = await response.blob()
      if (!mountedRef.current || controller.signal.aborted) return

      if (downloadUrlRef.current) URL.revokeObjectURL(downloadUrlRef.current)
      if (revokeTimerRef.current !== null) window.clearTimeout(revokeTimerRef.current)
      const url = URL.createObjectURL(blob)
      downloadUrlRef.current = url
      const link = document.createElement('a')
      link.href = url
      link.download = info.filename
      document.body.append(link)
      link.click()
      link.remove()
      revokeTimerRef.current = window.setTimeout(() => {
        URL.revokeObjectURL(url)
        downloadUrlRef.current = null
        revokeTimerRef.current = null
      }, 1000)
    } catch (cause) {
      if (!mountedRef.current || cause.name === 'AbortError') return
      setError(cause.status === 401 ? 'Wrong password' : publicErrorMessage(cause))
    } finally {
      if (mountedRef.current) setDownloading(false)
      if (downloadControllerRef.current === controller) downloadControllerRef.current = null
    }
  }

  return (
    <main className="auth-page public-share-page">
      <a className="brand" href="/" aria-label="CloudShare home">
        <Logo size={48} className="login-logo" />
        <span>CloudShare</span>
      </a>
      <section className="auth-card public-share-card">
        <p className="eyebrow">SHARED FILE</p>
        <h1>{info?.filename || (loading ? 'Loading shared file…' : 'Shared file')}</h1>
        {info && <p className="public-share-size">{formatBytes(info.size)}</p>}
        {error && <p className="message error-message" role="alert">{error}</p>}
        {info && (
          <form className="auth-form public-share-form" onSubmit={handleDownload}>
            {info.has_password && (
              <>
                <label htmlFor="public-share-password">Share password</label>
                <input
                  id="public-share-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                />
              </>
            )}
            <button
              className="primary-button auth-submit"
              type="submit"
              disabled={loading || downloading}
            >
              {downloading ? 'Preparing download…' : 'Download file'}
            </button>
          </form>
        )}
      </section>
    </main>
  )
}

export default PublicDownload
