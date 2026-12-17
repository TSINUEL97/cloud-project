import { useCallback, useState } from 'react'
import ShareDialog from './ShareDialog'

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

function formatDate(value) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

function FileIcon() {
  return (
    <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
      <path d="M13 2v7h7M8 14h8m-8 4h8" />
    </svg>
  )
}

function DownloadIcon() {
  return (
    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="m7 10 5 5 5-5m-5 5V3" />
    </svg>
  )
}

function FileList({
  files,
  loading,
  search,
  onDownload,
  onDelete,
  onUpload,
  deletingFileIds,
  onSessionExpired,
}) {
  const [shareFile, setShareFile] = useState(null)
  const closeShareDialog = useCallback(() => setShareFile(null), [])

  return (
    <>
      <div className="file-table">
        <div className="file-table-header">
          <span>Name</span><span>Size</span><span>Date added</span><span />
        </div>
        {loading ? (
          <div className="table-state">Loading your files…</div>
        ) : files.length ? (
          files.map((file) => (
            <div className="file-row" key={file.id}>
              <div className="file-name-cell">
                <span className="file-icon"><FileIcon /></span>
                <span className="file-name" title={file.filename}>{file.filename}</span>
              </div>
              <span className="file-size">{formatBytes(file.size)}</span>
              <span className="file-date">{formatDate(file.created_at)}</span>
              <div className="file-actions">
                <button className="download-button" type="button" onClick={() => onDownload(file)}>
                  <DownloadIcon /><span>Download</span>
                </button>
                <button className="download-button share-button" type="button" onClick={() => setShareFile(file)}>
                  Share
                </button>
                <button
                  className="download-button danger"
                  type="button"
                  onClick={() => onDelete(file)}
                  disabled={deletingFileIds.has(file.id)}
                >
                  {deletingFileIds.has(file.id) ? 'Deleting...' : 'Delete'}
                </button>
              </div>
            </div>
          ))
        ) : (
          <div className="empty-state">
            <span className="empty-icon"><FileIcon /></span>
            <strong>{search ? 'No matching files' : 'No files yet'}</strong>
            <p>{search ? 'Try another filename.' : 'Upload your first file to see it here.'}</p>
            {!search && (
              <button className="text-button" type="button" onClick={onUpload}>
                Upload a file
              </button>
            )}
          </div>
        )}
      </div>
      {shareFile && (
        <ShareDialog
          file={shareFile}
          onClose={closeShareDialog}
          onSessionExpired={onSessionExpired}
        />
      )}
    </>
  )
}

export default FileList
