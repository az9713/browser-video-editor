import { create } from 'zustand'
import { uid } from './lib/ids'
import {
  compatibleTrack,
  createMediaClip,
  createTextClip,
  defaultTracks,
  isClipTrackLocked,
  isTrackLocked,
  moveClip,
  nextTrackName,
  projectDuration,
  splitClip,
  trimClipEnd,
  trimClipStart,
} from './lib/timeline'
import type { Clip, MediaAsset, ProjectDoc, Track, TrackKind } from './types'
import { GRADE_PRESETS, type GradePreset } from './types'

interface EditorState {
  media: MediaAsset[]
  tracks: Track[]
  clips: Clip[]
  playhead: number
  playing: boolean
  /** Changes on each jump of the playhead, so that playback starts again from there. */
  seekId: number
  zoom: number
  fps: number
  selectedClipId: string | null
  selectedTrackId: string | null
  masterVolume: number
  past: ProjectDoc[]
  future: ProjectDoc[]
  /** The clip control that changed last. More changes to it join the same undo step. */
  editKey: string | null
  status: string
  doc: () => ProjectDoc
  snapshot: () => void
  undo: () => void
  redo: () => void
  setPlayhead: (time: number) => void
  seek: (time: number) => void
  endEdit: () => void
  setPlaying: (playing: boolean) => void
  setZoom: (zoom: number) => void
  setStatus: (status: string) => void
  setMasterVolume: (volume: number) => void
  selectClip: (id: string | null) => void
  selectTrack: (id: string | null) => void
  addMedia: (asset: MediaAsset) => void
  addTrack: (kind: TrackKind) => void
  updateTrack: (id: string, patch: Partial<Track>) => void
  placeMedia: (mediaId: string, trackId: string, start: number) => string | null
  addTextClip: (trackId?: string) => void
  updateClip: (id: string, patch: Partial<Clip>) => void
  moveClipTo: (id: string, start: number, trackId: string, record?: boolean) => void
  trimClip: (id: string, edge: 'start' | 'end', time: number, record?: boolean) => void
  splitSelected: () => void
  deleteSelected: () => void
  applyPreset: (id: string, preset: GradePreset) => void
  duration: () => number
}

function cloneDoc(state: Pick<EditorState, 'media' | 'tracks' | 'clips'>): ProjectDoc {
  return {
    media: state.media,
    tracks: state.tracks.map((track) => ({ ...track })),
    clips: state.clips.map((clip) => ({
      ...clip,
      effects: { ...clip.effects },
      grade: { ...clip.grade },
      text: clip.text ? { ...clip.text } : null,
      transitionOut: clip.transitionOut ? { ...clip.transitionOut } : null,
    })),
  }
}

/** Undo and redo restore the track list, but not the track buttons and volume, which are not undo steps. */
function keepTrackControls(saved: Track[], current: Track[]): Track[] {
  return saved.map((track) => {
    const now = current.find((item) => item.id === track.id)
    if (!now) return track
    const { muted, hidden, solo, locked, volume } = now
    return { ...track, muted, hidden, solo, locked, volume }
  })
}

/** Names the first field that a patch changes, for example "grade.exposure". Null means that nothing changes. */
function changedField(clip: Clip, patch: Partial<Clip>): string | null {
  for (const key of Object.keys(patch) as (keyof Clip)[]) {
    const before = clip[key]
    const after = patch[key]
    if (before && after && typeof before === 'object' && typeof after === 'object') {
      const old = before as object as Record<string, unknown>
      const field = Object.entries(after).find(([name, value]) => old[name] !== value)
      if (field) return `${key}.${field[0]}`
    } else if (before !== after) {
      return key
    }
  }
  return null
}

export const useEditor = create<EditorState>((set, get) => ({
  media: [],
  tracks: defaultTracks(),
  clips: [],
  playhead: 0,
  playing: false,
  seekId: 0,
  zoom: 80,
  fps: 30,
  selectedClipId: null,
  selectedTrackId: 'trk_v1',
  masterVolume: 1,
  past: [],
  future: [],
  editKey: null,
  status: 'Ready',
  doc: () => {
    const state = get()
    return { media: state.media, tracks: state.tracks, clips: state.clips }
  },
  snapshot: () => {
    const state = get()
    set({ past: [...state.past.slice(-49), cloneDoc(state)], future: [], editKey: null })
  },
  undo: () => {
    const state = get()
    const previous = state.past.at(-1)
    if (!previous) return
    set({
      past: state.past.slice(0, -1),
      future: [cloneDoc(state), ...state.future],
      media: previous.media,
      tracks: keepTrackControls(previous.tracks, state.tracks),
      editKey: null,
      clips: previous.clips,
    })
  },
  redo: () => {
    const state = get()
    const next = state.future[0]
    if (!next) return
    set({
      future: state.future.slice(1),
      past: [...state.past, cloneDoc(state)],
      media: next.media,
      tracks: keepTrackControls(next.tracks, state.tracks),
      editKey: null,
      clips: next.clips,
    })
  },
  setPlayhead: (time) => set({ playhead: Math.max(0, time) }),
  seek: (time) => set({ playhead: Math.max(0, time), seekId: get().seekId + 1 }),
  setPlaying: (playing) => {
    const duration = get().duration()
    if (playing && duration === 0) {
      set({ status: 'Add a clip to the timeline to play it.' })
      return
    }
    // Play at the end starts again from the beginning.
    if (playing && get().playhead >= duration) set({ playhead: 0 })
    set({ playing })
  },
  endEdit: () => set({ editKey: null }),
  setZoom: (zoom) => set({ zoom: Math.min(240, Math.max(24, zoom)) }),
  setStatus: (status) => set({ status }),
  setMasterVolume: (volume) => set({ masterVolume: volume }),
  selectClip: (id) => set({ selectedClipId: id }),
  selectTrack: (id) => set({ selectedTrackId: id }),
  addMedia: (asset) => {
    get().snapshot()
    set({ media: [...get().media, asset] })
  },
  addTrack: (kind) => {
    get().snapshot()
    const tracks = get().tracks
    const track: Track = {
      id: uid('trk'),
      kind,
      name: nextTrackName(tracks, kind),
      muted: false,
      hidden: false,
      locked: false,
      solo: false,
      volume: 1,
    }
    const next = kind === 'video' ? [track, ...tracks] : [...tracks, track]
    set({ tracks: next, selectedTrackId: track.id })
  },
  updateTrack: (id, patch) => {
    set({ tracks: get().tracks.map((track) => (track.id === id ? { ...track, ...patch } : track)) })
  },
  placeMedia: (mediaId, trackId, start) => {
    const media = get().media.find((item) => item.id === mediaId)
    const track = get().tracks.find((item) => item.id === trackId)
    if (!media || !track) return null
    if (track.locked || !compatibleTrack(track, media.kind)) {
      const reason = track.locked ? 'is locked' : `accepts ${track.kind} clips only`
      set({ status: `Track ${track.name} ${reason}.` })
      return null
    }
    get().snapshot()
    const clip = createMediaClip(media, trackId, start)
    set({ clips: [...get().clips, clip], selectedClipId: clip.id, selectedTrackId: trackId })
    return clip.id
  },
  addTextClip: (trackId) => {
    const track =
      get().tracks.find((item) => item.id === (trackId ?? get().selectedTrackId) && item.kind === 'text') ??
      get().tracks.find((item) => item.kind === 'text')
    if (!track || isTrackLocked(get().tracks, track.id)) return
    get().snapshot()
    const clip = createTextClip(track.id, get().playhead)
    set({ clips: [...get().clips, clip], selectedClipId: clip.id, selectedTrackId: track.id })
  },
  updateClip: (id, patch) => {
    const state = get()
    const clip = state.clips.find((item) => item.id === id)
    if (!clip || isClipTrackLocked(state.tracks, clip)) return
    const field = changedField(clip, patch)
    if (!field) return
    const editKey = `${id}:${field}`
    if (editKey !== state.editKey) state.snapshot()
    set({ clips: state.clips.map((item) => (item.id === id ? { ...item, ...patch } : item)), editKey })
  },
  moveClipTo: (id, start, trackId, record = true) => {
    const clip = get().clips.find((item) => item.id === id)
    const track = get().tracks.find((item) => item.id === trackId)
    if (!clip || !track || track.locked || isClipTrackLocked(get().tracks, clip)) return
    const media = clip.mediaId ? get().media.find((item) => item.id === clip.mediaId) : null
    const kind = clip.text ? 'text' : media?.kind
    if (!kind || !compatibleTrack(track, kind)) return
    if (record) get().snapshot()
    set({
      clips: get().clips.map((item) => (item.id === id ? moveClip(item, start, trackId) : item)),
    })
  },
  trimClip: (id, edge, time, record = true) => {
    const clip = get().clips.find((item) => item.id === id)
    if (!clip || isClipTrackLocked(get().tracks, clip)) return
    const media = clip.mediaId ? get().media.find((item) => item.id === clip.mediaId) : null
    const mediaDuration = media?.duration ?? clip.inPoint + clip.duration + 30
    if (record) get().snapshot()
    const next = edge === 'start' ? trimClipStart(clip, time) : trimClipEnd(clip, time, mediaDuration)
    set({ clips: get().clips.map((item) => (item.id === id ? next : item)) })
  },
  splitSelected: () => {
    const state = get()
    const clip = state.clips.find((item) => item.id === state.selectedClipId)
    if (!clip || isClipTrackLocked(state.tracks, clip)) return
    const parts = splitClip(clip, state.playhead)
    if (!parts) return
    state.snapshot()
    set({
      clips: state.clips.flatMap((item) => (item.id === clip.id ? parts : [item])),
      selectedClipId: parts[1].id,
    })
  },
  deleteSelected: () => {
    const state = get()
    if (!state.selectedClipId) return
    const clip = state.clips.find((item) => item.id === state.selectedClipId)
    if (!clip || isClipTrackLocked(state.tracks, clip)) return
    state.snapshot()
    set({
      clips: state.clips.filter((item) => item.id !== state.selectedClipId),
      selectedClipId: null,
    })
  },
  applyPreset: (id, preset) => {
    const state = get()
    const clip = state.clips.find((item) => item.id === id)
    if (!clip || isClipTrackLocked(state.tracks, clip)) return
    state.snapshot()
    set({
      clips: get().clips.map((item) => (item.id === id ? { ...item, grade: { ...GRADE_PRESETS[preset] } } : item)),
    })
  },
  duration: () => projectDuration(get().doc()),
}))
