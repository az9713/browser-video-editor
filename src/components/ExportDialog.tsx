import { useState } from 'react'
import type { ExportChoice } from '../lib/exportSettings'

interface Props {
  open: boolean
  busy: boolean
  progress: number
  phase: string
  error: string | null
  clipCount: number
  onClose: () => void
  onExport: (choice: ExportChoice) => Promise<void>
}

export function ExportDialog({ open, busy, progress, phase, error, clipCount, onClose, onExport }: Props) {
  const [resolution, setResolution] = useState<ExportChoice['resolution']>('720p')
  const [fps, setFps] = useState<ExportChoice['fps']>(30)
  const empty = clipCount === 0
  if (!open) return null
  return (
    <div className="modal-backdrop" data-testid="export-dialog">
      <div className="modal">
        <h2>Export MP4</h2>
        <p>Client-side H.264 video and AAC audio. Nothing is uploaded.</p>
        {empty && (
          <p className="export-warning" data-testid="export-empty-warning">
            Add at least one clip to the timeline before exporting.
          </p>
        )}
        <label className="field">
          Resolution
          <select
            data-testid="export-resolution"
            value={resolution}
            onChange={(event) => setResolution(event.target.value as ExportChoice['resolution'])}
          >
            <option value="480p">480p</option>
            <option value="720p">720p</option>
            <option value="1080p">1080p</option>
          </select>
        </label>
        <label className="field">
          Frame rate
          <select
            data-testid="export-fps"
            value={fps}
            onChange={(event) => setFps(Number(event.target.value) as ExportChoice['fps'])}
          >
            <option value={24}>24 fps</option>
            <option value={30}>30 fps</option>
          </select>
        </label>
        {busy && (
          <div className="progress" data-testid="export-progress">
            <span style={{ width: `${Math.round(progress * 100)}%` }} />
            <em>
              {phase} {Math.round(progress * 100)}%
            </em>
          </div>
        )}
        {error && (
          <p className="export-error" role="alert" data-testid="export-error">
            Export failed. {error}
          </p>
        )}
        <div className="row">
          <button type="button" onClick={onClose} disabled={busy}>
            Close
          </button>
          <button
            type="button"
            className="primary"
            data-testid="export-start"
            disabled={busy || empty}
            onClick={() => void onExport({ resolution, fps })}
          >
            Export
          </button>
        </div>
      </div>
    </div>
  )
}
