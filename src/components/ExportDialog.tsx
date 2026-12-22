import { useState } from 'react'

export interface ExportChoice {
  resolution: '480p' | '720p' | '1080p'
  fps: 24 | 30
}

const SIZES = {
  '480p': { width: 854, height: 480 },
  '720p': { width: 1280, height: 720 },
  '1080p': { width: 1920, height: 1080 },
} as const

interface Props {
  open: boolean
  busy: boolean
  progress: number
  phase: string
  onClose: () => void
  onExport: (choice: ExportChoice) => Promise<void>
}

export function resolutionSize(resolution: ExportChoice['resolution']) {
  return SIZES[resolution]
}

export function ExportDialog({ open, busy, progress, phase, onClose, onExport }: Props) {
  const [resolution, setResolution] = useState<ExportChoice['resolution']>('720p')
  const [fps, setFps] = useState<ExportChoice['fps']>(30)
  if (!open) return null
  return (
    <div className="modal-backdrop" data-testid="export-dialog">
      <div className="modal">
        <h2>Export MP4</h2>
        <p>Client-side H.264 video and AAC audio. Nothing is uploaded.</p>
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
        <div className="row">
          <button type="button" onClick={onClose} disabled={busy}>
            Close
          </button>
          <button
            type="button"
            className="primary"
            data-testid="export-start"
            disabled={busy}
            onClick={() => void onExport({ resolution, fps })}
          >
            Export
          </button>
        </div>
      </div>
    </div>
  )
}
