import type { Clip, MediaAsset, ProjectDoc, Track, TrackKind } from '../types'
import { DEFAULT_EFFECTS, DEFAULT_GRADE } from '../types'
import { uid } from './ids'
import { clamp } from './time'

export function clipEnd(clip: Clip): number {
  return clip.start + clip.duration
}

export function projectDuration(doc: ProjectDoc): number {
  if (doc.clips.length === 0) return 0
  return Math.max(...doc.clips.map(clipEnd), 0)
}

export function clipsOnTrack(doc: ProjectDoc, trackId: string): Clip[] {
  return doc.clips.filter((clip) => clip.trackId === trackId).sort((a, b) => a.start - b.start)
}

export function clipAtTime(clip: Clip, time: number): boolean {
  return time >= clip.start && time < clipEnd(clip)
}

export function mediaTimeForClip(clip: Clip, timelineTime: number): number {
  return clip.inPoint + (timelineTime - clip.start)
}

export function defaultTracks(): Track[] {
  return [
    { id: 'trk_v2', kind: 'video', name: 'V2', muted: false, hidden: false, locked: false, solo: false, volume: 1 },
    { id: 'trk_v1', kind: 'video', name: 'V1', muted: false, hidden: false, locked: false, solo: false, volume: 1 },
    { id: 'trk_a1', kind: 'audio', name: 'A1', muted: false, hidden: false, locked: false, solo: false, volume: 1 },
    { id: 'trk_a2', kind: 'audio', name: 'A2', muted: false, hidden: false, locked: false, solo: false, volume: 1 },
    { id: 'trk_t1', kind: 'text', name: 'T1', muted: false, hidden: false, locked: false, solo: false, volume: 1 },
  ]
}

export function createMediaClip(media: MediaAsset, trackId: string, start: number): Clip {
  return {
    id: uid('clip'),
    trackId,
    mediaId: media.id,
    name: media.name,
    start: Math.max(0, start),
    duration: media.duration,
    inPoint: 0,
    volume: 1,
    muted: false,
    effects: { ...DEFAULT_EFFECTS },
    grade: { ...DEFAULT_GRADE },
    text: null,
    transitionOut: null,
  }
}

export function createTextClip(trackId: string, start: number, duration = 3): Clip {
  return {
    id: uid('clip'),
    trackId,
    mediaId: null,
    name: 'Title',
    start: Math.max(0, start),
    duration,
    inPoint: 0,
    volume: 1,
    muted: false,
    effects: { ...DEFAULT_EFFECTS },
    grade: { ...DEFAULT_GRADE },
    text: {
      text: 'Title',
      fontFamily: 'Trebuchet MS',
      fontSize: 64,
      color: '#f4efe4',
      background: 'rgba(12,13,16,0.45)',
      shadow: true,
      x: 0.5,
      y: 0.82,
    },
    transitionOut: null,
  }
}

export function nextTrackName(tracks: Track[], kind: TrackKind): string {
  const prefix = kind === 'video' ? 'V' : kind === 'audio' ? 'A' : 'T'
  const count = tracks.filter((track) => track.kind === kind).length + 1
  return `${prefix}${count}`
}

export function collectSnapPoints(doc: ProjectDoc, playhead: number, ignoreClipId?: string): number[] {
  const points = new Set<number>([0, playhead])
  for (const clip of doc.clips) {
    if (clip.id === ignoreClipId) continue
    points.add(clip.start)
    points.add(clipEnd(clip))
  }
  return [...points]
}

export function snapTime(time: number, points: number[], threshold: number): number {
  let best = time
  let bestDist = threshold
  for (const point of points) {
    const dist = Math.abs(point - time)
    if (dist <= bestDist) {
      best = point
      bestDist = dist
    }
  }
  return best
}

export function moveClip(clip: Clip, start: number, trackId: string): Clip {
  return { ...clip, start: Math.max(0, start), trackId }
}

export function trimClipStart(clip: Clip, nextStart: number, mediaDuration: number): Clip {
  const end = clipEnd(clip)
  const maxStart = end - 0.05
  const start = clamp(nextStart, 0, maxStart)
  const delta = start - clip.start
  const inPoint = clamp(clip.inPoint + delta, 0, Math.max(0, mediaDuration - 0.05))
  const duration = Math.max(0.05, end - start)
  return { ...clip, start, inPoint, duration }
}

export function trimClipEnd(clip: Clip, nextEnd: number, mediaDuration: number): Clip {
  const maxDuration = Math.max(0.05, mediaDuration - clip.inPoint)
  const duration = clamp(nextEnd - clip.start, 0.05, maxDuration)
  return { ...clip, duration }
}

export function splitClip(clip: Clip, time: number): [Clip, Clip] | null {
  if (time <= clip.start + 0.04 || time >= clipEnd(clip) - 0.04) return null
  const leftDuration = time - clip.start
  const left: Clip = { ...clip, duration: leftDuration, transitionOut: null }
  const right: Clip = {
    ...clip,
    id: uid('clip'),
    start: time,
    duration: clip.duration - leftDuration,
    inPoint: clip.inPoint + leftDuration,
  }
  return [left, right]
}

export function findTransitionPair(doc: ProjectDoc, outgoing: Clip): Clip | null {
  if (!outgoing.transitionOut) return null
  const end = clipEnd(outgoing)
  const candidates = clipsOnTrack(doc, outgoing.trackId).filter(
    (clip) => clip.id !== outgoing.id && clip.start < end && clipEnd(clip) > end - outgoing.transitionOut!.duration,
  )
  return candidates.sort((a, b) => a.start - b.start)[0] ?? null
}

export function transitionWindow(outgoing: Clip): { start: number; end: number } | null {
  if (!outgoing.transitionOut) return null
  const end = clipEnd(outgoing)
  const duration = Math.min(outgoing.transitionOut.duration, outgoing.duration)
  return { start: end - duration, end }
}

export function trackAudible(track: Track, tracks: Track[]): boolean {
  if (track.muted) return false
  const soloed = tracks.some((item) => item.solo)
  if (soloed && !track.solo) return false
  return true
}

export function compatibleTrack(track: Track, mediaKind: MediaAsset['kind'] | 'text'): boolean {
  if (mediaKind === 'text') return track.kind === 'text'
  if (mediaKind === 'audio') return track.kind === 'audio'
  return track.kind === 'video'
}

export function isTrackLocked(tracks: Track[], trackId: string | null | undefined): boolean {
  if (!trackId) return false
  return Boolean(tracks.find((track) => track.id === trackId)?.locked)
}

export function isClipTrackLocked(tracks: Track[], clip: Clip | null | undefined): boolean {
  return isTrackLocked(tracks, clip?.trackId)
}
