import { useCallback, useEffect, useRef, useState } from 'react'
import { createSHA256 } from 'hash-wasm'
import { api as request } from './api'
import FileList from './components/FileList'
import Logo from './components/Logo'
import PublicDownload from './components/PublicDownload'
import './App.css'

const CHUNK_SIZE = 8 * 1024 * 1024

function deleteFile(fileId, token) {
  return request(`/api/files/${fileId}`, { method: 'DELETE' }, token)
}

function Icon({ name, size = 20 }) {
  const paths = {
    cloud: <><path d="M20 16.2A4.8 4.8 0 0 0 18.1 7a6.1 6.1 0 0 0-11.7 1.8A4.5 4.5 0 0 0 7 17.7h12" /><path d="m12 12-3 3m3-3 3 3m-3-3v8" /></>,
    file: <><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M13 2v7h7M8 14h8m-8 4h8" /></>,
    download: <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m7 10 5 5 5-5m-5 5V3" /></>,
    logout: <><path d="M10 17l5-5-5-5m5 5H3" /><path d="M12 3h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7" /></>,
    search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    lock: <><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 1 1 8 0v3" /></>,
  }
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name]}
    </svg>
  )
}

function AuthenticatedApp() {
  const [token, setToken] = useState(() => localStorage.getItem('cloudshare_token'))
  const [studentId, setStudentId] = useState(() => localStorage.getItem('cloudshare_student_id') || '')
  const [password, setPassword] = useState('')
  const [isRegistering, setIsRegistering] = useState(false)
  const [files, setFiles] = useState([])
  const [search, setSearch] = useState('')
  const [loadedToken, setLoadedToken] = useState(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [dragOver, setDragOver] = useState(false)
  const [deletingFileIds, setDeletingFileIds] = useState(() => new Set())
  const inputRef = useRef(null)
  const mountedRef = useRef(false)
  const loadingFiles = Boolean(token && loadedToken !== token)

  const handleOwnerSessionExpired = useCallback(() => {
    localStorage.removeItem('cloudshare_token')
    setToken(null)
    setFiles([])
    setError('Your session expired. Please sign in again.')
  }, [])

  useEffect(() => {
    // Keep async delete handlers from updating state after unmount.
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    if (!token) return

    let active = true
    request('/api/files', {}, token)
      .then((response) => response.json())
      .then((data) => {
        if (active) setFiles(data)
      })
      .catch((cause) => {
        if (!active) return
        setError(cause.message)
        if (cause.message === 'Invalid or expired token') {
          localStorage.removeItem('cloudshare_token')
          setToken(null)
          setFiles([])
          setError('Your session expired. Please sign in again.')
        }
      })
      .finally(() => {
        if (active) setLoadedToken(token)
      })

    return () => {
      active = false
    }
  }, [token])

  async function handleAuth(event) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      const response = await request(
        `/api/auth/${isRegistering ? 'register' : 'login'}`,
        {
          method: 'POST',
          body: JSON.stringify({ student_id: studentId, password }),
        },
      )
      const data = await response.json()
      localStorage.setItem('cloudshare_token', data.access_token)
      localStorage.setItem('cloudshare_student_id', studentId)
      setToken(data.access_token)
      setPassword('')
    } catch (cause) {
      setError(cause.message)
    } finally {
      setBusy(false)
    }
  }

  function signOut() {
    localStorage.removeItem('cloudshare_token')
    localStorage.removeItem('cloudshare_student_id')
    setToken(null)
    setStudentId('')
    setFiles([])
    setError('')
    setNotice('')
  }

  async function refreshFiles() {
    const response = await request('/api/files', {}, token)
    const data = await response.json()
    if (mountedRef.current) setFiles(data)
  }

  function handleDeleteClick(file) {
    if (!window.confirm(`Delete "${file.filename}"? This cannot be undone.`)) return
    deleteSelectedFile(file)
  }

  async function deleteSelectedFile(file) {
    setError('')
    setDeletingFileIds((previous) => new Set(previous).add(file.id))
    try {
      await deleteFile(file.id, token)
      await refreshFiles()
    } catch (cause) {
      if (!mountedRef.current) return
      if (cause.status === 404) {
        // The file may already have been removed elsewhere; refresh to reconcile the list.
        setError('That file no longer exists')
        try {
          await refreshFiles()
        } catch (reloadCause) {
          if (!mountedRef.current) return
          if (reloadCause.status === 401) {
            localStorage.removeItem('cloudshare_token')
            setToken(null)
            setFiles([])
            setError('Your session expired. Please sign in again.')
          } else {
            setError(reloadCause.message)
          }
        }
      } else if (cause.status === 401) {
        localStorage.removeItem('cloudshare_token')
        setToken(null)
        setFiles([])
        setError('Your session expired. Please sign in again.')
      } else {
        setError(cause.message)
      }
    } finally {
      if (mountedRef.current) {
        setDeletingFileIds((previous) => {
          const next = new Set(previous)
          next.delete(file.id)
          return next
        })
      }
    }
  }

  async function uploadFiles(selectedFiles) {
    if (!selectedFiles.length || busy) return
    setError('')
    setNotice('')
    setBusy(true)

    try {
      for (const file of selectedFiles) {
        if (file.size === 0) throw new Error(`${file.name} is empty and cannot be uploaded.`)
        setProgress({ name: file.name, percent: 0, phase: 'Checking file' })
        const hasher = await createSHA256()
        hasher.init()
        const totalChunks = Math.ceil(file.size / CHUNK_SIZE)

        for (let index = 0; index < totalChunks; index += 1) {
          const start = index * CHUNK_SIZE
          const chunk = file.slice(start, start + CHUNK_SIZE)
          hasher.update(new Uint8Array(await chunk.arrayBuffer()))
          setProgress({
            name: file.name,
            percent: Math.round(((index + 1) / totalChunks) * 35),
            phase: 'Verifying file',
          })
        }

        const initResponse = await request(
          '/api/uploads/init',
          {
            method: 'POST',
            body: JSON.stringify({
              filename: file.name,
              size: file.size,
              chunk_size: CHUNK_SIZE,
              sha256: hasher.digest(),
            }),
          },
          token,
        )
        const { upload_id: uploadId } = await initResponse.json()

        for (let index = 0; index < totalChunks; index += 1) {
          const start = index * CHUNK_SIZE
          const chunk = file.slice(start, Math.min(start + CHUNK_SIZE, file.size))
          await request(
            `/api/uploads/${uploadId}/chunks/${index}`,
            { method: 'PUT', body: chunk },
            token,
          )
          setProgress({
            name: file.name,
            percent: 35 + Math.round(((index + 1) / totalChunks) * 65),
            phase: 'Uploading',
          })
        }

        await request(`/api/uploads/${uploadId}/complete`, { method: 'POST' }, token)
        await refreshFiles()
      }

      setNotice(`${selectedFiles.length === 1 ? 'File' : 'Files'} uploaded successfully.`)
    } catch (cause) {
      setError(cause.message)
    } finally {
      setBusy(false)
      setProgress(null)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  async function downloadFile(file) {
    setError('')
    try {
      const response = await request(`/api/files/${file.id}/download`, {}, token)
      const blob = await response.blob()
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = file.filename
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (cause) {
      setError(cause.message)
    }
  }

  const visibleFiles = files.filter((file) =>
    file.filename.toLowerCase().includes(search.trim().toLowerCase()),
  )

  if (!token) {
    return (
      <main className="auth-page">
        <a className="brand" href="/" aria-label="CloudShare home">
          <Logo size={48} className="login-logo" />
          <span>CloudShare</span>
        </a>
        <section className="auth-card">
          <p className="eyebrow">YOUR FILES, IN ONE PLACE</p>
          <h1>{isRegistering ? 'Create your account' : 'Welcome back'}</h1>
          <p className="auth-subtitle">
            {isRegistering
              ? 'Sign up to start storing and accessing your files.'
              : 'Sign in to pick up right where you left off.'}
          </p>
          <form className="auth-form" onSubmit={handleAuth}>
            <label htmlFor="student_id">Student ID</label>
            <input
              id="student_id"
              type="text"
              inputMode="numeric"
              autoComplete="username"
              placeholder="e.g. 2602"
              maxLength={4}
              pattern="\d{4}"
              value={studentId}
              onChange={(event) => setStudentId(event.target.value.replace(/\D/g, '').slice(0, 4))}
              required
            />
            <label htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              autoComplete={isRegistering ? 'new-password' : 'current-password'}
              placeholder={isRegistering ? 'At least 8 characters' : 'Enter your password'}
              minLength={isRegistering ? 8 : undefined}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
            {error && <p className="message error-message" role="alert">{error}</p>}
            <button className="primary-button auth-submit" type="submit" disabled={busy}>
              {busy ? 'Please wait…' : isRegistering ? 'Create account' : 'Sign in'}
            </button>
          </form>
          <p className="auth-switch">
            {isRegistering ? 'Already have an account?' : 'New to CloudShare?'}
            <button
              type="button"
              onClick={() => {
                setIsRegistering(!isRegistering)
                setError('')
              }}
            >
              {isRegistering ? 'Sign in' : 'Create an account'}
            </button>
          </p>
        </section>
        <p className="auth-footnote"><Icon name="lock" size={15} /> Your files are private to your account.</p>
      </main>
    )
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="/" aria-label="CloudShare home">
          <Logo size={35} />
          <span>cloud<span className="brand-light">share</span></span>
        </a>
        <div className="sidebar-label">WORKSPACE</div>
        <button className="nav-item active" type="button">
          <Icon name="file" size={19} /> My files
        </button>
        <div className="sidebar-bottom">
          <div className="storage-note">
            <div className="storage-note-icon"><Icon name="lock" size={17} /></div>
            <strong>Private by design</strong>
            <p>Your files are only visible to you.</p>
          </div>
          <button className="account-button" type="button" onClick={signOut}>
            <span className="avatar">{(studentId || 'S')[0].toUpperCase()}</span>
            <span className="account-email">{studentId ? `ID: ${studentId}` : 'Your account'}</span>
            <Icon name="logout" size={18} />
          </button>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb">Workspace <span>/</span> <strong>My files</strong></div>
          <button className="signout-mobile" type="button" onClick={signOut}>
            Sign out
          </button>
        </header>

        <div className="page-content">
          <section className="welcome-row">
            <div>
              <p className="eyebrow">YOUR CLOUD WORKSPACE</p>
              <h1>My files</h1>
              <p className="page-subtitle">A home for everything you want to keep.</p>
            </div>
            <button
              className="primary-button upload-button"
              type="button"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
            >
              <Icon name="cloud" size={19} /> Upload files
            </button>
            <input
              ref={inputRef}
              className="visually-hidden"
              type="file"
              multiple
              onChange={(event) => uploadFiles(Array.from(event.target.files || []))}
            />
          </section>

          <section className={`upload-panel${busy ? ' is-uploading' : ''}${dragOver ? ' is-dragging' : ''}`}>
            <button
              className="dropzone"
              type="button"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
              onDragOver={(event) => {
                event.preventDefault()
                if (!busy) setDragOver(true)
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(event) => {
                event.preventDefault()
                setDragOver(false)
                uploadFiles(Array.from(event.dataTransfer.files))
              }}
            >
              <span className="upload-cloud"><Icon name="cloud" size={27} /></span>
              <span className="dropzone-title">
                {busy ? `${progress?.phase || 'Working'}: ${progress?.name || ''}` : 'Drop files here to upload'}
              </span>
              <span className="dropzone-subtitle">
                {busy ? 'Keep this tab open while your files are being uploaded.' : 'or click to browse from your computer'}
              </span>
              {busy && (
                <span className="progress-track">
                  <span className="progress-fill" style={{ width: `${progress?.percent || 0}%` }} />
                </span>
              )}
            </button>
            <span className="upload-hint">SHA-256 verified <span>·</span> Secure upload</span>
          </section>

          {error && <p className="message error-message page-message" role="alert">{error}</p>}
          {notice && <p className="message success-message page-message" role="status"><Icon name="check" size={17} />{notice}</p>}

          <section className="files-section">
            <div className="files-heading">
              <div>
                <h2>All files <span className="file-count">{files.length}</span></h2>
                <p>Files you’ve uploaded to CloudShare</p>
              </div>
              <label className="search-box">
                <Icon name="search" size={18} />
                <input
                  type="search"
                  placeholder="Search files"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  aria-label="Search files"
                />
              </label>
            </div>

            <FileList
              files={visibleFiles}
              loading={loadingFiles}
              search={search}
              onDownload={downloadFile}
              onDelete={handleDeleteClick}
              onUpload={() => inputRef.current?.click()}
              deletingFileIds={deletingFileIds}
              onSessionExpired={handleOwnerSessionExpired}
            />
          </section>
          <footer className="page-footer"><Icon name="lock" size={15} /> Your files are stored securely and only accessible by you.</footer>
        </div>
      </main>
    </div>
  )
}

function App() {
  const sharePath = window.location.pathname
  if (sharePath.startsWith('/s/')) {
    return <PublicDownload token={decodeURIComponent(sharePath.slice(3).split('/')[0])} />
  }
  return <AuthenticatedApp />
}

export default App
