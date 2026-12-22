import { useMemo, useRef } from 'react'
import { collectSnapPoints, isClipTrackLocked, snapTime } from '../lib/timeline'
import { formatTimecode } from '../lib/time'
import { useEditor } from '../store'
import type { Clip, Track } from '../types'

const LABEL_W = 132

export function Timeline() {
  const tracks = useEditor((s) => s.tracks)
  const clips = useEditor((s) => s.clips)
  const zoom = useEditor((s) => s.zoom)
  const playhead = useEditor((s) => s.playhead)
  const fps = useEditor((s) => s.fps)
  const snap = useEditor((s) => s.snap)
  const selectedClipId = useEditor((s) => s.selectedClipId)
  const duration = Math.max(useEditor((s) => s.duration()), 8)
  const selectedClip = clips.find((clip) => clip.id === selectedClipId) ?? null
  const selectedLocked = isClipTrackLocked(tracks, selectedClip)
  const setPlayhead = useEditor((s) => s.setPlayhead)
  const setZoom = useEditor((s) => s.setZoom)
  const selectClip = useEditor((s) => s.selectClip)
  const selectTrack = useEditor((s) => s.selectTrack)
  const placeMedia = useEditor((s) => s.placeMedia)
  const moveClipTo = useEditor((s) => s.moveClipTo)
  const trimClip = useEditor((s) => s.trimClip)
  const updateTrack = useEditor((s) => s.updateTrack)
  const addTrack = useEditor((s) => s.addTrack)
  const splitSelected = useEditor((s) => s.splitSelected)
  const deleteSelected = useEditor((s) => s.deleteSelected)
  const addTextClip = useEditor((s) => s.addTextClip)
  const undo = useEditor((s) => s.undo)
  const redo = useEditor((s) => s.redo)
  const doc = useEditor((s) => s.doc)
  const scroller = useRef<HTMLDivElement>(null)
  const width = Math.max(duration * zoom + 240, 800)

  const ticks = useMemo(() => {
    const step = zoom > 120 ? 0.5 : zoom > 60 ? 1 : 2
    const items: number[] = []
    for (let t = 0; t <= duration + 2; t += step) items.push(Number(t.toFixed(2)))
    return items
  }, [duration, zoom])

  const timeFromClientX = (clientX: number) => {
    const rect = scroller.current?.getBoundingClientRect()
    const left = (rect?.left ?? 0) + LABEL_W - (scroller.current?.scrollLeft ?? 0)
    return Math.max(0, (clientX - left) / zoom)
  }

  const maybeSnap = (time: number, ignore?: string) => {
    if (!snap) return time
    return snapTime(time, collectSnapPoints(doc(), playhead, ignore), 8 / zoom)
  }

  return (
    <section className="timeline" data-testid="timeline">
      <header className="timeline-bar">
        <div className="row">
          <button type="button" data-testid="add-video-track" onClick={() => addTrack('video')}>+ Video</button>
          <button type="button" data-testid="add-audio-track" onClick={() => addTrack('audio')}>+ Audio</button>
          <button type="button" data-testid="add-text-track" onClick={() => addTrack('text')}>+ Text</button>
          <button type="button" data-testid="add-text-clip" onClick={() => addTextClip()}>Add Text</button>
          <button type="button" data-testid="split-clip" onClick={() => splitSelected()} disabled={selectedLocked}>Split</button>
          <button type="button" data-testid="delete-clip" onClick={() => deleteSelected()} disabled={selectedLocked}>Delete</button>
          <button type="button" data-testid="undo" onClick={() => undo()}>Undo</button>
          <button type="button" data-testid="redo" onClick={() => redo()}>Redo</button>
        </div>
        <label className="zoom">
          Zoom
          <input
            data-testid="timeline-zoom"
            type="range"
            min={24}
            max={240}
            value={zoom}
            onChange={(event) => setZoom(Number(event.target.value))}
          />
        </label>
      </header>
      <div
        className="timeline-scroll"
        ref={scroller}
        data-testid="timeline-scroll"
        onWheel={(event) => {
          if (event.ctrlKey || event.metaKey) {
            event.preventDefault()
            setZoom(zoom + (event.deltaY > 0 ? -8 : 8))
          }
        }}
      >
        <div className="ruler" style={{ width: width + LABEL_W }} data-testid="timeline-ruler"
          onPointerDown={(event) => {
            const time = timeFromClientX(event.clientX)
            setPlayhead(time)
            const move = (ev: PointerEvent) => setPlayhead(timeFromClientX(ev.clientX))
            const up = () => {
              window.removeEventListener('pointermove', move)
              window.removeEventListener('pointerup', up)
            }
            window.addEventListener('pointermove', move)
            window.addEventListener('pointerup', up)
          }}
        >
          <div className="label-spacer" />
          <div className="ruler-track">
            {ticks.map((tick) => (
              <span key={tick} className="tick" style={{ left: tick * zoom }}>
                {formatTimecode(tick, fps).slice(3)}
              </span>
            ))}
            <i className="playhead" data-testid="playhead" style={{ left: playhead * zoom }} />
          </div>
        </div>
        {tracks.map((track) => (
          <TrackRow
            key={track.id}
            track={track}
            clips={clips.filter((clip) => clip.trackId === track.id)}
            zoom={zoom}
            width={width}
            selectedClipId={selectedClipId}
            playhead={playhead}
            onSelectTrack={() => selectTrack(track.id)}
            onSelectClip={selectClip}
            onToggle={(patch) => updateTrack(track.id, patch)}
            onDropMedia={(mediaId, start) => placeMedia(mediaId, track.id, maybeSnap(start))}
            timeFromClientX={timeFromClientX}
            maybeSnap={maybeSnap}
            moveClipTo={moveClipTo}
            trimClip={trimClip}
          />
        ))}
      </div>
    </section>
  )
}

function TrackRow({
  track,
  clips,
  zoom,
  width,
  selectedClipId,
  playhead,
  onSelectTrack,
  onSelectClip,
  onToggle,
  onDropMedia,
  timeFromClientX,
  maybeSnap,
  moveClipTo,
  trimClip,
}: {
  track: Track
  clips: Clip[]
  zoom: number
  width: number
  selectedClipId: string | null
  playhead: number
  onSelectTrack: () => void
  onSelectClip: (id: string) => void
  onToggle: (patch: Partial<Track>) => void
  onDropMedia: (mediaId: string, start: number) => void
  timeFromClientX: (x: number) => number
  maybeSnap: (time: number, ignore?: string) => number
  moveClipTo: (id: string, start: number, trackId: string, record?: boolean) => void
  trimClip: (id: string, edge: 'start' | 'end', time: number, record?: boolean) => void
}) {
  return (
    <div className={`track-row ${track.kind}${track.locked ? ' locked' : ''}`} data-testid={`track-${track.name}`}>
      <div className="track-label" onClick={onSelectTrack}>
        <strong>{track.name}</strong>
        <div className="track-toggles">
          <button type="button" data-testid={`mute-${track.name}`} className={track.muted ? 'on' : ''} onClick={() => onToggle({ muted: !track.muted })}>M</button>
          <button type="button" data-testid={`solo-${track.name}`} className={track.solo ? 'on' : ''} onClick={() => onToggle({ solo: !track.solo })}>S</button>
          <button type="button" data-testid={`hide-${track.name}`} className={track.hidden ? 'on' : ''} onClick={() => onToggle({ hidden: !track.hidden })}>H</button>
          <button type="button" data-testid={`lock-${track.name}`} className={track.locked ? 'on' : ''} onClick={() => onToggle({ locked: !track.locked })}>L</button>
        </div>
      </div>
      <div
        className="track-lane"
        style={{ width }}
        data-track-id={track.id}
        data-testid={`lane-${track.name}`}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault()
          const mediaId = event.dataTransfer.getData('application/x-cutroom-media')
          if (mediaId) onDropMedia(mediaId, timeFromClientX(event.clientX))
        }}
      >
        <i className="playhead" style={{ left: playhead * zoom }} />
        {clips.map((clip) => (
          <ClipBlock
            key={clip.id}
            clip={clip}
            zoom={zoom}
            selected={clip.id === selectedClipId}
            locked={track.locked}
            onSelect={() => onSelectClip(clip.id)}
            timeFromClientX={timeFromClientX}
            maybeSnap={maybeSnap}
            moveClipTo={moveClipTo}
            trimClip={trimClip}
            trackId={track.id}
          />
        ))}
      </div>
    </div>
  )
}

function ClipBlock({
  clip,
  zoom,
  selected,
  locked,
  onSelect,
  timeFromClientX,
  maybeSnap,
  moveClipTo,
  trimClip,
  trackId,
}: {
  clip: Clip
  zoom: number
  selected: boolean
  locked: boolean
  onSelect: () => void
  timeFromClientX: (x: number) => number
  maybeSnap: (time: number, ignore?: string) => number
  moveClipTo: (id: string, start: number, trackId: string, record?: boolean) => void
  trimClip: (id: string, edge: 'start' | 'end', time: number, record?: boolean) => void
  trackId: string
}) {
  return (
    <div
      className={`clip ${selected ? 'selected' : ''} ${clip.text ? 'text' : ''} ${locked ? 'locked' : ''}`}
      data-testid={`clip-${clip.id}`}
      data-clip-name={clip.name}
      style={{ left: clip.start * zoom, width: Math.max(8, clip.duration * zoom) }}
        onPointerDown={(event) => {
        if (locked) return
        event.stopPropagation()
        onSelect()
        useEditor.getState().snapshot()
        const originX = event.clientX
        const originStart = clip.start
        const move = (ev: PointerEvent) => {
          const dt = (ev.clientX - originX) / zoom
          moveClipTo(clip.id, maybeSnap(originStart + dt, clip.id), trackId, false)
        }
        const up = (ev: PointerEvent) => {
          const lane = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-track-id]') as HTMLElement | null
          const nextTrack = lane?.dataset.trackId ?? trackId
          const dt = (ev.clientX - originX) / zoom
          moveClipTo(clip.id, maybeSnap(originStart + dt, clip.id), nextTrack, false)
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', up)
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
      }}
    >
      <button
        type="button"
        className="handle left"
        data-testid={`trim-start-${clip.id}`}
        onPointerDown={(event) => {
          if (locked) return
          event.stopPropagation()
          useEditor.getState().snapshot()
          const move = (ev: PointerEvent) => trimClip(clip.id, 'start', maybeSnap(timeFromClientX(ev.clientX), clip.id), false)
          const up = () => {
            window.removeEventListener('pointermove', move)
            window.removeEventListener('pointerup', up)
          }
          window.addEventListener('pointermove', move)
          window.addEventListener('pointerup', up)
        }}
      />
      <span>{clip.text?.text ?? clip.name}</span>
      {clip.transitionOut && <em className="xfade">{clip.transitionOut.type}</em>}
      <button
        type="button"
        className="handle right"
        data-testid={`trim-end-${clip.id}`}
        onPointerDown={(event) => {
          if (locked) return
          event.stopPropagation()
          useEditor.getState().snapshot()
          const move = (ev: PointerEvent) => trimClip(clip.id, 'end', maybeSnap(timeFromClientX(ev.clientX), clip.id), false)
          const up = () => {
            window.removeEventListener('pointermove', move)
            window.removeEventListener('pointerup', up)
          }
          window.addEventListener('pointermove', move)
          window.addEventListener('pointerup', up)
        }}
      />
    </div>
  )
}
