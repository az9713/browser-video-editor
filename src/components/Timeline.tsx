import { useEffect, useMemo, useRef } from 'react'
import { dragPointer } from '../lib/dragPointer'
import { collectSnapPoints, isClipTrackLocked, snapTime } from '../lib/timeline'
import { formatTimecode } from '../lib/time'
import { useEditor } from '../store'
import type { Clip, MediaAsset, Track, TrackKind } from '../types'

const LABEL_W = 132

const TOGGLES: { field: 'muted' | 'solo' | 'hidden' | 'locked'; name: string; kinds: TrackKind[] }[] = [
  { field: 'muted', name: 'mute', kinds: ['video', 'audio'] },
  { field: 'solo', name: 'solo', kinds: ['video', 'audio'] },
  { field: 'hidden', name: 'hide', kinds: ['video', 'text'] },
  { field: 'locked', name: 'lock', kinds: ['video', 'audio', 'text'] },
]

export function Timeline({ onImportFiles }: { onImportFiles: (files: FileList) => Promise<MediaAsset[]> }) {
  const tracks = useEditor((s) => s.tracks)
  const clips = useEditor((s) => s.clips)
  const zoom = useEditor((s) => s.zoom)
  const playhead = useEditor((s) => s.playhead)
  const fps = useEditor((s) => s.fps)
  const selectedClipId = useEditor((s) => s.selectedClipId)
  const duration = Math.max(useEditor((s) => s.duration()), 8)
  const selectedClip = clips.find((clip) => clip.id === selectedClipId) ?? null
  const selectedLocked = isClipTrackLocked(tracks, selectedClip)
  const seek = useEditor((s) => s.seek)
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

  const maybeSnap = (time: number, ignore?: string, duration = 0) =>
    snapTime(time, collectSnapPoints(doc(), playhead, ignore), 8 / zoom, duration)

  const dropFiles = async (files: FileList, trackId: string, time: number) => {
    let start = maybeSnap(time)
    for (const asset of await onImportFiles(files)) {
      if (placeMedia(asset.id, trackId, start)) start += asset.duration
    }
  }

  useEffect(() => {
    // React adds wheel listeners as passive, and a passive listener cannot stop the browser zoom.
    const el = scroller.current
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      setZoom(useEditor.getState().zoom + (event.deltaY > 0 ? -8 : 8))
    }
    el?.addEventListener('wheel', onWheel, { passive: false })
    return () => el?.removeEventListener('wheel', onWheel)
  }, [setZoom])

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
      >
        <div className="ruler" style={{ width: width + LABEL_W }} data-testid="timeline-ruler"
          onPointerDown={(event) => {
            seek(timeFromClientX(event.clientX))
            dragPointer((ev) => seek(timeFromClientX(ev.clientX)))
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
            onDropFiles={(files, start) => void dropFiles(files, track.id, start)}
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
  onDropFiles,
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
  onDropFiles: (files: FileList, start: number) => void
  timeFromClientX: (x: number) => number
  maybeSnap: (time: number, ignore?: string, duration?: number) => number
  moveClipTo: (id: string, start: number, trackId: string, record?: boolean) => void
  trimClip: (id: string, edge: 'start' | 'end', time: number, record?: boolean) => void
}) {
  return (
    <div className={`track-row ${track.kind}${track.locked ? ' locked' : ''}`} data-testid={`track-${track.name}`}>
      <div className="track-label" onClick={onSelectTrack}>
        <strong>{track.name}</strong>
        <div className="track-toggles">
          {TOGGLES.filter((toggle) => toggle.kinds.includes(track.kind)).map(({ field, name }) => (
            <button
              key={field}
              type="button"
              title={`${name[0].toUpperCase()}${name.slice(1)} ${track.name}`}
              aria-pressed={track[field]}
              data-testid={`${name}-${track.name}`}
              className={track[field] ? 'on' : ''}
              onClick={() => onToggle({ [field]: !track[field] })}
            >
              {name[0].toUpperCase()}
            </button>
          ))}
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
          const time = timeFromClientX(event.clientX)
          if (mediaId) onDropMedia(mediaId, time)
          else if (event.dataTransfer.files.length > 0) onDropFiles(event.dataTransfer.files, time)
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
  maybeSnap: (time: number, ignore?: string, duration?: number) => number
  moveClipTo: (id: string, start: number, trackId: string, record?: boolean) => void
  trimClip: (id: string, edge: 'start' | 'end', time: number, record?: boolean) => void
  trackId: string
}) {
  /** Selects the clip. Runs `onDrag` only after the pointer moves, as one undo step, so a click changes nothing. */
  const startDrag = (event: React.PointerEvent, onDrag: (dt: number, trackId: string) => void) => {
    if (locked) return
    event.stopPropagation()
    onSelect()
    let moved = false
    dragPointer(
      (ev) => {
        if (!moved && Math.hypot(ev.clientX - event.clientX, ev.clientY - event.clientY) < 3) return
        if (!moved) useEditor.getState().snapshot()
        moved = true
        onDrag((ev.clientX - event.clientX) / zoom, trackId)
      },
      (ev) => {
        if (!moved) return
        const lane = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('[data-track-id]')
        onDrag((ev.clientX - event.clientX) / zoom, lane?.dataset.trackId ?? trackId)
      },
    )
  }
  const trim = (edge: 'start' | 'end') => (event: React.PointerEvent) => {
    const origin = edge === 'start' ? clip.start : clip.start + clip.duration
    startDrag(event, (dt) => trimClip(clip.id, edge, maybeSnap(origin + dt, clip.id), false))
  }

  return (
    <div
      className={`clip ${selected ? 'selected' : ''} ${clip.text ? 'text' : ''} ${locked ? 'locked' : ''}`}
      data-testid={`clip-${clip.id}`}
      data-clip-name={clip.name}
      style={{ left: clip.start * zoom, width: Math.max(8, clip.duration * zoom) }}
      onPointerDown={(event) => {
        const { id, start, duration } = clip
        startDrag(event, (dt, track) => moveClipTo(id, maybeSnap(start + dt, id, duration), track, false))
      }}
    >
      <button type="button" className="handle left" data-testid={`trim-start-${clip.id}`} onPointerDown={trim('start')} />
      <span>{clip.text?.text ?? clip.name}</span>
      {clip.transitionOut && <em className="xfade">{clip.transitionOut.type}</em>}
      <button type="button" className="handle right" data-testid={`trim-end-${clip.id}`} onPointerDown={trim('end')} />
    </div>
  )
}
