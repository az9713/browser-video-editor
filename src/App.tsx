import { useCallback, useEffect, useRef, useState } from 'react'
import { ExportDialog } from './components/ExportDialog'
import { MediaBin } from './components/MediaBin'
import { Inspector } from './components/Inspector'
import { PreviewMonitor } from './components/PreviewMonitor'
import { Timeline } from './components/Timeline'
import { AudioEngine } from './engine/audioEngine'
import { renderTimelineFrame, sampleCanvasPixels } from './engine/compositor'
import { exportProjectMp4 } from './engine/exportMp4'
import { MediaPool } from './engine/mediaPool'
import { generateSampleAudio, generateSampleVideo } from './engine/sampleMedia'
import { pixelDelta } from './lib/color'
import { resolutionSize, type ExportChoice } from './lib/exportSettings'
import { blobToAsset, filesToAssets } from './lib/importMedia'
import { createMediaClip, createTextClip } from './lib/timeline'
import { useEditor } from './store'
import type { MediaAsset } from './types'

declare global {
  interface Window {
    __CUTROOM__?: CutroomTestApi
  }
}

/** For the end-to-end tests. The production build does not contain it. */
interface CutroomTestApi {
  getState: () => ReturnType<typeof snapshotState>
  /** Keeps the current preview picture, for previewDelta. The pixels stay in the page, because a copy to the test takes seconds. */
  markPreview: () => void
  previewDelta: () => number
  previewStats: () => { mean: number; playhead: number }
  audioGraph: () => { connected: boolean; nodes: number; master: number }
  setClipGain: (clipId: string, volume: number) => void
}

function snapshotState() {
  const state = useEditor.getState()
  return {
    media: state.media.map((item) => ({ id: item.id, name: item.name, kind: item.kind, duration: item.duration })),
    tracks: state.tracks,
    clips: state.clips.map((clip) => ({
      id: clip.id,
      name: clip.name,
      trackId: clip.trackId,
      start: clip.start,
      duration: clip.duration,
      inPoint: clip.inPoint,
      brightness: clip.effects.brightness,
      preset: clip.grade.preset,
      text: clip.text?.text ?? null,
      transition: clip.transitionOut,
    })),
    playhead: state.playhead,
    playing: state.playing,
  }
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const mediaHostRef = useRef<HTMLDivElement>(null)
  const exportHostRef = useRef<HTMLDivElement>(null)
  const poolRef = useRef<MediaPool | null>(null)
  const audioRef = useRef<AudioEngine | null>(null)
  const playOrigin = useRef<{ wall: number; time: number } | null>(null)
  const lastExportUrl = useRef<string | null>(null)
  const backBuffer = useRef<HTMLCanvasElement | null>(null)
  const queuedFrame = useRef<{ time: number; seek: 'live' | 'preview' } | null>(null)
  const rendering = useRef(false)
  const [masterLevel, setMasterLevel] = useState(0)
  const [busy, setBusy] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [exportBusy, setExportBusy] = useState(false)
  const [exportProgress, setExportProgress] = useState(0)
  const [exportPhase, setExportPhase] = useState('')
  const [exportError, setExportError] = useState<string | null>(null)

  const media = useEditor((s) => s.media)
  const tracks = useEditor((s) => s.tracks)
  const clips = useEditor((s) => s.clips)
  const playhead = useEditor((s) => s.playhead)
  const playing = useEditor((s) => s.playing)
  const seekId = useEditor((s) => s.seekId)
  const masterVolume = useEditor((s) => s.masterVolume)
  const status = useEditor((s) => s.status)

  useEffect(() => {
    if (!mediaHostRef.current) return
    poolRef.current = new MediaPool(mediaHostRef.current)
    audioRef.current = new AudioEngine()
    return () => {
      poolRef.current?.dispose()
    }
  }, [])

  useEffect(() => {
    const pool = poolRef.current
    if (!pool) return
    pool.sync({ media, tracks, clips })
    void audioRef.current?.syncGraph({ media, tracks, clips }, pool)
  }, [media, tracks, clips])

  useEffect(() => {
    audioRef.current?.setMasterVolume(masterVolume)
    audioRef.current?.applyGains({ media, tracks, clips })
  }, [masterVolume, media, tracks, clips])

  /**
   * Draws one frame at a time on a hidden canvas and shows it when it is complete. During a render, only the
   * newest request waits, so fast scrubbing shows neither blank nor old frames.
   */
  const draw = useCallback(async (time: number, seek: 'live' | 'preview') => {
    queuedFrame.current = { time, seek }
    if (rendering.current) return
    rendering.current = true
    while (queuedFrame.current) {
      const frame = queuedFrame.current
      queuedFrame.current = null
      const pool = poolRef.current
      if (!pool) break
      backBuffer.current ??= document.createElement('canvas')
      try {
        await renderTimelineFrame(backBuffer.current, useEditor.getState().doc(), pool, frame.time, {
          width: 960,
          height: 540,
          seek: frame.seek,
        })
        canvasRef.current?.getContext('2d')?.drawImage(backBuffer.current, 0, 0)
      } catch (error) {
        useEditor.getState().setStatus(error instanceof Error ? error.message : 'Preview failed')
      }
    }
    rendering.current = false
  }, [])

  useEffect(() => {
    if (playing) return
    const pool = poolRef.current
    if (pool) audioRef.current?.follow(useEditor.getState().doc(), pool, playhead, false)
    void draw(playhead, 'preview')
  }, [playhead, playing, clips, tracks, media, draw])

  useEffect(() => {
    if (!playing) {
      playOrigin.current = null
      if (poolRef.current) audioRef.current?.pause(poolRef.current)
      return
    }
    const pool = poolRef.current
    const audio = audioRef.current
    if (!pool || !audio) return
    const startTime = useEditor.getState().playhead
    playOrigin.current = { wall: performance.now(), time: startTime }
    let current = true
    void audio.playFrom(useEditor.getState().doc(), pool, startTime, () => current)
    let raf = 0
    const tick = () => {
      const origin = playOrigin.current
      if (!origin) return
      const time = origin.time + (performance.now() - origin.wall) / 1000
      const duration = useEditor.getState().duration()
      if (time >= duration) {
        useEditor.getState().setPlayhead(duration)
        useEditor.getState().setPlaying(false)
        return
      }
      useEditor.getState().setPlayhead(time)
      audio.follow(useEditor.getState().doc(), pool, time, true)
      setMasterLevel(audio.readMasterLevel())
      void draw(time, 'live')
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      current = false
      cancelAnimationFrame(raf)
    }
  }, [playing, seekId, draw])

  useEffect(() => {
    if (exportOpen) return
    const onKey = (event: KeyboardEvent) => {
      // Sliders keep the shortcuts. Other form fields use Space, Delete, and Ctrl+Z themselves.
      const target = event.target as HTMLElement
      if (target.matches('input:not([type="range"]), textarea, select')) return
      if (event.code === 'Space') {
        event.preventDefault()
        useEditor.getState().setPlaying(!useEditor.getState().playing)
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        if (event.shiftKey) useEditor.getState().redo()
        else useEditor.getState().undo()
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
        event.preventDefault()
        useEditor.getState().redo()
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        useEditor.getState().deleteSelected()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [exportOpen])

  useEffect(() => {
    // Without this, the browser opens a file that is dropped outside a drop zone, and the project is lost.
    const onDragOver = (event: DragEvent) => {
      if (event.defaultPrevented || !event.dataTransfer?.types.includes('Files')) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'none'
    }
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (useEditor.getState().media.length > 0 || useEditor.getState().clips.length > 0) event.preventDefault()
    }
    const onPointerDown = () => useEditor.getState().endEdit()
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('beforeunload', onBeforeUnload)
    window.addEventListener('pointerdown', onPointerDown, true)
    return () => {
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('beforeunload', onBeforeUnload)
      window.removeEventListener('pointerdown', onPointerDown, true)
    }
  }, [])

  const importFiles = async (files: FileList | File[]): Promise<MediaAsset[]> => {
    setBusy(true)
    const { assets, failed } = await filesToAssets(files)
    for (const asset of assets) useEditor.getState().addMedia(asset)
    const imported = assets.length > 0 ? `Imported ${assets.length} file${assets.length === 1 ? '' : 's'}. ` : ''
    useEditor.getState().setStatus(imported + (failed.length > 0 ? `Could not read: ${failed.join(', ')}` : ''))
    setBusy(false)
    return assets
  }

  const loadSample = async () => {
    setBusy(true)
    useEditor.getState().setStatus('Generating sample clips')
    try {
      const amber = await generateSampleVideo({ duration: 3, hue: 28, toneHz: 330, label: 'AMBER DRIFT' })
      const teal = await generateSampleVideo({ duration: 3, hue: 178, toneHz: 440, label: 'TEAL PULSE' })
      const bed = await generateSampleAudio(5, 196)
      const mediaA = await blobToAsset(amber, 'Amber Drift.mp4', 'video')
      const mediaB = await blobToAsset(teal, 'Teal Pulse.mp4', 'video')
      const mediaC = await blobToAsset(bed, 'Room Tone.m4a', 'audio')
      const store = useEditor.getState()
      const replaced = store.clips.length > 0
      store.snapshot()
      const clipA = createMediaClip(mediaA, 'trk_v1', 0)
      clipA.transitionOut = { type: 'crossfade', duration: 0.6 }
      const clipB = createMediaClip(mediaB, 'trk_v1', 2.4)
      const clipC = createMediaClip(mediaC, 'trk_a1', 0)
      const title = createTextClip('trk_t1', 0.2, 2.2)
      title.text = { ...title.text!, text: 'CUTROOM', fontSize: 72 }
      title.name = 'CUTROOM'
      useEditor.setState({
        media: [mediaA, mediaB, mediaC],
        clips: [clipA, clipB, clipC, title],
        selectedClipId: clipA.id,
        playhead: 0,
        playing: false,
        status: replaced ? 'Sample project loaded. Undo restores your project.' : 'Sample project loaded',
      })
    } catch (error) {
      useEditor.getState().setStatus(error instanceof Error ? error.message : 'Sample generation failed')
    } finally {
      setBusy(false)
    }
  }

  const runExport = async (choice: ExportChoice) => {
    if (!exportHostRef.current) return
    setExportError(null)
    setExportBusy(true)
    setExportProgress(0)
    try {
      const size = resolutionSize(choice.resolution)
      const blob = await exportProjectMp4(
        useEditor.getState().doc(),
        exportHostRef.current,
        { ...size, fps: choice.fps, masterVolume: useEditor.getState().masterVolume },
        ({ phase, progress }) => {
          setExportPhase(phase)
          setExportProgress(progress)
        },
      )
      if (lastExportUrl.current) URL.revokeObjectURL(lastExportUrl.current)
      const url = URL.createObjectURL(blob)
      lastExportUrl.current = url
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `cutroom-${choice.resolution}-${choice.fps}fps.mp4`
      anchor.dataset.testid = 'export-download'
      anchor.click()
      useEditor.getState().setStatus(`Exported ${choice.resolution} MP4`)
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      setExportError(reason)
      useEditor.getState().setStatus('Export failed')
    } finally {
      setExportBusy(false)
    }
  }

  useEffect(() => {
    if (import.meta.env.MODE === 'production') return
    let marked = new Uint8ClampedArray()
    const api: CutroomTestApi = {
      getState: snapshotState,
      markPreview: () => {
        if (canvasRef.current) marked = Uint8ClampedArray.from(sampleCanvasPixels(canvasRef.current))
      },
      previewStats: () => {
        const canvas = canvasRef.current
        if (!canvas) return { mean: 0, playhead: useEditor.getState().playhead }
        const pixels = sampleCanvasPixels(canvas)
        let sum = 0
        for (let i = 0; i < pixels.length; i += 16) sum += pixels[i] + pixels[i + 1] + pixels[i + 2]
        return { mean: sum / (pixels.length / 16) / 3, playhead: useEditor.getState().playhead }
      },
      previewDelta: () => (canvasRef.current ? pixelDelta(marked, sampleCanvasPixels(canvasRef.current)) : 0),
      audioGraph: () => ({
        connected: audioRef.current?.graphConnected() ?? false,
        nodes: audioRef.current?.nodeCount() ?? 0,
        master: audioRef.current?.readMasterLevel() ?? 0,
      }),
      setClipGain: (clipId, volume) => {
        useEditor.getState().updateClip(clipId, { volume })
      },
    }
    window.__CUTROOM__ = api
    return () => {
      delete window.__CUTROOM__
    }
  }, [])

  const openExport = () => {
    useEditor.getState().setPlaying(false)
    setExportError(null)
    setExportOpen(true)
  }

  return (
    <div className="app" data-testid="app-root">
      <header className="topbar">
        <div className="brand">
          <span className="mark" />
          <div>
            <strong>Cutroom</strong>
            <em>Browser NLE</em>
          </div>
        </div>
        <div className="row">
          <span className="status" data-testid="status">
            {busy ? 'Working…' : status}
          </span>
          <button type="button" className="primary" data-testid="open-export" onClick={openExport}>
            Export MP4
          </button>
        </div>
      </header>
      <div className="workspace">
        <MediaBin onImportFiles={importFiles} onLoadSample={loadSample} busy={busy} />
        <PreviewMonitor canvasRef={canvasRef} masterLevel={playing ? masterLevel : 0} />
        <Inspector />
      </div>
      <Timeline onImportFiles={importFiles} />
      <ExportDialog
        open={exportOpen}
        busy={exportBusy}
        progress={exportProgress}
        phase={exportPhase}
        error={exportError}
        clipCount={clips.length}
        onClose={() => setExportOpen(false)}
        onExport={runExport}
      />
      <div ref={mediaHostRef} className="media-host" aria-hidden="true" />
      <div ref={exportHostRef} className="media-host" aria-hidden="true" />
    </div>
  )
}
