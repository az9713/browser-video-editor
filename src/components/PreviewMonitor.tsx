import type { RefObject } from 'react'
import { formatTimecode } from '../lib/time'
import { useEditor } from '../store'

interface Props {
  canvasRef: RefObject<HTMLCanvasElement | null>
  masterLevel: number
}

export function PreviewMonitor({ canvasRef, masterLevel }: Props) {
  const playhead = useEditor((s) => s.playhead)
  const playing = useEditor((s) => s.playing)
  const fps = useEditor((s) => s.fps)
  const duration = useEditor((s) => s.duration())
  const setPlayhead = useEditor((s) => s.setPlayhead)
  const setPlaying = useEditor((s) => s.setPlaying)
  const frame = 1 / fps

  return (
    <section className="panel preview" data-testid="preview-monitor">
      <header className="panel-head">
        <h2>Preview</h2>
        <span className="timecode" data-testid="timecode">
          {formatTimecode(playhead, fps)}
        </span>
      </header>
      <div className="monitor">
        <canvas ref={canvasRef} data-testid="preview-canvas" width={960} height={540} />
      </div>
      <div className="transport">
        <button type="button" data-testid="jump-start" onClick={() => setPlayhead(0)}>
          |◀
        </button>
        <button type="button" data-testid="step-back" onClick={() => setPlayhead(Math.max(0, playhead - frame))}>
          ◀︎
        </button>
        <button
          type="button"
          className="play"
          data-testid="play-pause"
          onClick={() => setPlaying(!playing)}
        >
          {playing ? 'Pause' : 'Play'}
        </button>
        <button type="button" data-testid="step-forward" onClick={() => setPlayhead(playhead + frame)}>
          ▶︎
        </button>
        <button type="button" data-testid="jump-end" onClick={() => setPlayhead(duration)}>
          ▶|
        </button>
        <div className="meter" data-testid="master-meter" title="Master level">
          <span style={{ width: `${Math.min(100, masterLevel * 240)}%` }} />
          <em data-testid="master-level">{masterLevel.toFixed(3)}</em>
        </div>
      </div>
    </section>
  )
}
