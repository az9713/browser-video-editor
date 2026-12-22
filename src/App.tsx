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
import { uid } from './lib/ids'
import { filesToAssets } from './lib/importMedia'
import { probeMediaFile } from './lib/probeMedia'
import { createMediaClip, createTextClip } from './lib/timeline'
import { useEditor } from './store'
import type { MediaAsset } from './types'

declare global {
  interface Window {
    __CUTROOM__?: CutroomTestApi
  }
}

interface CutroomTestApi {
  loadSample: () => Promise<void>
  getState: () => ReturnType<typeof snapshotState>
  samplePreview: () => number[]
  previewDelta: (before: number[]) => number
  previewStats: () => { mean: number; playhead: number }
  exportMp4: (resolution?: ExportChoice['resolution'], fps?: 24 | 30) => Promise<{ size: number; type: string }>
  lastExportUrl: () => string | null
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

async function blobToAsset(blob: Blob, name: string, kind: 'video' | 'audio'): Promise<MediaAsset> {
  const probed = await probeMediaFile(blob, kind)
  return {
    id: uid('media'),
    name,
    kind,
    url: URL.createObjectURL(blob),
    duration: probed.duration || 3,
    width: probed.width,
    height: probed.height,
    hasAudio: true,
    blob,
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
  const renderTicket = useRef(0)
  const [masterLevel, setMasterLevel] = useState(0)
  const [busy, setBusy] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [exportBusy, setExportBusy] = useState(false)
  const [exportProgress, setExportProgress] = useState(0)
  const [exportPhase, setExportPhase] = useState('')

  const media = useEditor((s) => s.media)
  const tracks = useEditor((s) => s.tracks)
  const clips = useEditor((s) => s.clips)
  const playhead = useEditor((s) => s.playhead)
  const playing = useEditor((s) => s.playing)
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

  const draw = useCallback(async (time: number, seek: boolean) => {
    const canvas = canvasRef.current
    const pool = poolRef.current
    if (!canvas || !pool) return
    const ticket = ++renderTicket.current
    await renderTimelineFrame(canvas, useEditor.getState().doc(), pool, time, {
      width: 960,
      height: 540,
      seek,
    })
    if (ticket !== renderTicket.current) return
  }, [])

  useEffect(() => {
    if (playing) return
    const pool = poolRef.current
    if (pool) audioRef.current?.follow(useEditor.getState().doc(), pool, playhead, false)
    void draw(playhead, true)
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
    void audio.playFrom(useEditor.getState().doc(), pool, startTime)
    let raf = 0
    const tick = () => {
      const origin = playOrigin.current
      if (!origin) return
      const time = origin.time + (performance.now() - origin.wall) / 1000
      const duration = useEditor.getState().duration()
      if (time >= duration && duration > 0) {
        useEditor.getState().setPlayhead(duration)
        useEditor.getState().setPlaying(false)
        return
      }
      useEditor.getState().setPlayhead(time)
      audio.follow(useEditor.getState().doc(), pool, time, true)
      setMasterLevel(audio.readMasterLevel())
      void draw(time, false)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, draw])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return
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
  }, [])

  const importFiles = async (files: FileList | File[]) => {
    setBusy(true)
    useEditor.getState().setStatus('Importing media')
    try {
      const assets = await filesToAssets(files)
      for (const asset of assets) useEditor.getState().addMedia(asset)
      useEditor.getState().setStatus(`Imported ${assets.length} file${assets.length === 1 ? '' : 's'}`)
    } catch (error) {
      useEditor.getState().setStatus(error instanceof Error ? error.message : 'Import failed')
    } finally {
      setBusy(false)
    }
  }

  const loadSample = async () => {
    setBusy(true)
    useEditor.getState().setStatus('Generating sample clips')
    try {
      const amber = await generateSampleVideo({ name: 'Amber Drift', duration: 3, hue: 28, toneHz: 330, label: 'AMBER DRIFT' })
      const teal = await generateSampleVideo({ name: 'Teal Pulse', duration: 3, hue: 178, toneHz: 440, label: 'TEAL PULSE' })
      const bed = await generateSampleAudio('Room Tone', 5, 196)
      const mediaA = await blobToAsset(amber, 'Amber Drift.mp4', 'video')
      const mediaB = await blobToAsset(teal, 'Teal Pulse.mp4', 'video')
      const mediaC = await blobToAsset(bed, 'Room Tone.m4a', 'audio')
      const store = useEditor.getState()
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
        status: 'Sample project loaded',
      })
    } catch (error) {
      useEditor.getState().setStatus(error instanceof Error ? error.message : 'Sample generation failed')
      throw error
    } finally {
      setBusy(false)
    }
  }

  const runExport = async (choice: ExportChoice) => {
    if (!exportHostRef.current) return
    if (useEditor.getState().clips.length === 0) {
      useEditor.getState().setStatus('Add at least one clip to the timeline before exporting.')
      throw new Error('Add at least one clip to the timeline before exporting.')
    }
    setExportBusy(true)
    setExportProgress(0)
    try {
      const size = resolutionSize(choice.resolution)
      const blob = await exportProjectMp4(
        useEditor.getState().doc(),
        exportHostRef.current,
        { ...size, fps: choice.fps },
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
      return blob
    } finally {
      setExportBusy(false)
    }
  }

  useEffect(() => {
    const api: CutroomTestApi = {
      loadSample,
      getState: snapshotState,
      samplePreview: () => {
        const canvas = canvasRef.current
        if (!canvas) return []
        return Array.from(sampleCanvasPixels(canvas))
      },
      previewStats: () => {
        const canvas = canvasRef.current
        if (!canvas) return { mean: 0, playhead: useEditor.getState().playhead }
        const pixels = sampleCanvasPixels(canvas)
        let sum = 0
        for (let i = 0; i < pixels.length; i += 16) sum += pixels[i] + pixels[i + 1] + pixels[i + 2]
        return { mean: sum / (pixels.length / 16) / 3, playhead: useEditor.getState().playhead }
      },
      previewDelta: (before) => {
        const canvas = canvasRef.current
        if (!canvas) return 0
        return pixelDelta(Uint8ClampedArray.from(before), sampleCanvasPixels(canvas))
      },
      exportMp4: async (resolution = '720p', fps = 30) => {
        const blob = await runExport({ resolution, fps })
        return { size: blob?.size ?? 0, type: blob?.type ?? '' }
      },
      lastExportUrl: () => lastExportUrl.current,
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
  })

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
          <button type="button" className="primary" data-testid="open-export" onClick={() => setExportOpen(true)}>
            Export MP4
          </button>
        </div>
      </header>
      <div className="workspace">
        <MediaBin onImportFiles={importFiles} onLoadSample={loadSample} busy={busy} />
        <PreviewMonitor canvasRef={canvasRef} masterLevel={masterLevel} />
        <Inspector />
      </div>
      <Timeline />
      <ExportDialog
        open={exportOpen}
        busy={exportBusy}
        progress={exportProgress}
        phase={exportPhase}
        clipCount={clips.length}
        onClose={() => setExportOpen(false)}
        onExport={async (choice) => {
          await runExport(choice)
        }}
      />
      <div ref={mediaHostRef} className="media-host" aria-hidden="true" />
      <div ref={exportHostRef} className="media-host" aria-hidden="true" />
    </div>
  )
}
