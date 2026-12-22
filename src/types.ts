export type TrackKind = 'video' | 'audio' | 'text'
export type MediaKind = 'video' | 'audio'
export type TransitionType = 'crossfade' | 'dip-to-black' | 'slide' | 'wipe'
export type GradePreset = 'neutral' | 'warm-film' | 'cool-noir' | 'high-contrast'

export interface MediaAsset {
  id: string
  name: string
  kind: MediaKind
  url: string
  duration: number
  width: number
  height: number
  hasAudio: boolean
  blob: Blob
}

export interface Track {
  id: string
  kind: TrackKind
  name: string
  muted: boolean
  hidden: boolean
  locked: boolean
  solo: boolean
  volume: number
}

export interface ClipEffects {
  brightness: number
  contrast: number
  saturation: number
}

export interface ClipGrade {
  exposure: number
  temperature: number
  tint: number
  lift: number
  gamma: number
  gain: number
  shadows: number
  highlights: number
  preset: GradePreset
}

export interface TextStyle {
  text: string
  fontFamily: string
  fontSize: number
  color: string
  background: string
  shadow: boolean
  x: number
  y: number
}

export interface Transition {
  type: TransitionType
  duration: number
}

export interface Clip {
  id: string
  trackId: string
  mediaId: string | null
  name: string
  start: number
  duration: number
  inPoint: number
  volume: number
  muted: boolean
  effects: ClipEffects
  grade: ClipGrade
  text: TextStyle | null
  transitionOut: Transition | null
}

export interface ProjectDoc {
  media: MediaAsset[]
  tracks: Track[]
  clips: Clip[]
}

export interface HistoryEntry {
  doc: ProjectDoc
}

export const DEFAULT_EFFECTS: ClipEffects = {
  brightness: 1,
  contrast: 1,
  saturation: 1,
}

export const DEFAULT_GRADE: ClipGrade = {
  exposure: 0,
  temperature: 0,
  tint: 0,
  lift: 0,
  gamma: 1,
  gain: 1,
  shadows: 0,
  highlights: 0,
  preset: 'neutral',
}

export const GRADE_PRESETS: Record<GradePreset, ClipGrade> = {
  neutral: { ...DEFAULT_GRADE },
  'warm-film': {
    exposure: 0.08,
    temperature: 28,
    tint: 6,
    lift: 0.03,
    gamma: 1.05,
    gain: 1.04,
    shadows: 0.04,
    highlights: -0.06,
    preset: 'warm-film',
  },
  'cool-noir': {
    exposure: -0.06,
    temperature: -32,
    tint: -4,
    lift: -0.04,
    gamma: 0.92,
    gain: 1.08,
    shadows: -0.12,
    highlights: 0.08,
    preset: 'cool-noir',
  },
  'high-contrast': {
    exposure: 0.04,
    temperature: 4,
    tint: 0,
    lift: -0.08,
    gamma: 0.88,
    gain: 1.16,
    shadows: -0.1,
    highlights: 0.12,
    preset: 'high-contrast',
  },
}
