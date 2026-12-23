import { describe, expect, it } from 'vitest'
import { DEFAULT_EFFECTS, DEFAULT_GRADE, type Clip, type ProjectDoc } from '../types'
import {
  clipEnd,
  collectSnapPoints,
  createTextClip,
  defaultTracks,
  findTransitionPair,
  isClipTrackLocked,
  isTrackLocked,
  mediaTimeForClip,
  projectDuration,
  snapTime,
  splitClip,
  trackAudible,
  trimClipEnd,
  trimClipStart,
} from './timeline'

function clip(partial: Partial<Clip> & Pick<Clip, 'id' | 'start' | 'duration'>): Clip {
  return {
    trackId: 'trk_v1',
    mediaId: 'media_1',
    name: 'Clip',
    inPoint: 0,
    volume: 1,
    muted: false,
    effects: { ...DEFAULT_EFFECTS },
    grade: { ...DEFAULT_GRADE },
    text: null,
    transitionOut: null,
    ...partial,
  }
}

describe('timeline math', () => {
  it('computes clip end and project duration', () => {
    const doc: ProjectDoc = {
      media: [],
      tracks: [],
      clips: [clip({ id: 'a', start: 1, duration: 2 }), clip({ id: 'b', start: 0, duration: 1.5 })],
    }
    expect(clipEnd(doc.clips[0])).toBe(3)
    expect(projectDuration(doc)).toBe(3)
  })

  it('snaps to the nearest point within threshold', () => {
    expect(snapTime(1.04, [0, 1, 2], 0.08)).toBe(1)
    expect(snapTime(1.2, [0, 1, 2], 0.08)).toBe(1.2)
  })

  it('collects playhead and clip edges as snap points', () => {
    const doc: ProjectDoc = {
      media: [],
      tracks: [],
      clips: [clip({ id: 'a', start: 1, duration: 2 })],
    }
    expect(collectSnapPoints(doc, 0.5).sort((a, b) => a - b)).toEqual([0, 0.5, 1, 3])
  })

  it('trims in and out points against media duration', () => {
    const source = clip({ id: 'a', start: 1, duration: 3, inPoint: 0.5 })
    const trimmedStart = trimClipStart(source, 1.5)
    expect(trimmedStart.start).toBe(1.5)
    expect(trimmedStart.inPoint).toBe(1)
    expect(trimmedStart.duration).toBe(2.5)
    const trimmedEnd = trimClipEnd(source, 3, 5)
    expect(trimmedEnd.duration).toBe(2)
  })

  it('splits a clip at the playhead', () => {
    const source = clip({ id: 'a', start: 1, duration: 3, inPoint: 0.2 })
    const parts = splitClip(source, 2)
    expect(parts).not.toBeNull()
    expect(parts?.[0].duration).toBe(1)
    expect(parts?.[1].start).toBe(2)
    expect(parts?.[1].inPoint).toBeCloseTo(1.2)
  })

  it('creates a text clip with default styling', () => {
    const text = createTextClip('trk_t1', 0.4, 2)
    expect(text.trackId).toBe('trk_t1')
    expect(text.text?.text).toBe('Title')
    expect(text.duration).toBe(2)
  })

  it('detects locked tracks and clips on those tracks', () => {
    const tracks = defaultTracks().map((track) => (track.id === 'trk_v1' ? { ...track, locked: true } : track))
    expect(isTrackLocked(tracks, 'trk_v1')).toBe(true)
    expect(isTrackLocked(tracks, 'trk_v2')).toBe(false)
    expect(isClipTrackLocked(tracks, clip({ id: 'a', start: 0, duration: 1, trackId: 'trk_v1' }))).toBe(true)
    expect(isClipTrackLocked(tracks, clip({ id: 'b', start: 0, duration: 1, trackId: 'trk_v2' }))).toBe(false)
  })

  it('snaps the end of a clip as well as its start', () => {
    expect(snapTime(1.95, [0, 5], 0.1, 3)).toBeCloseTo(2)
    expect(snapTime(0.04, [0, 5], 0.1, 3)).toBeCloseTo(0)
    expect(snapTime(1.5, [0, 5], 0.1, 3)).toBe(1.5)
  })

  it('does not extend media before its first source frame', () => {
    const full = trimClipStart(clip({ id: 'a', start: 3, duration: 3 }), 1)
    expect([full.start, full.duration, full.inPoint]).toEqual([3, 3, 0])
    const trimmed = trimClipStart(clip({ id: 'a', start: 3, duration: 2, inPoint: 1 }), 0)
    expect([trimmed.start, trimmed.duration, trimmed.inPoint]).toEqual([2, 3, 0])
  })

  it('extends a text clip to the left without a limit', () => {
    const text = trimClipStart(createTextClip('trk_t1', 3, 2), 0)
    expect([text.start, text.duration]).toEqual([0, 5])
  })

  it('holds the first and last source time outside the clip', () => {
    const source = clip({ id: 'a', start: 2, duration: 3, inPoint: 1 })
    expect([1, 2, 3, 9].map((time) => mediaTimeForClip(source, time))).toEqual([1, 1, 2, 4])
  })

  it('pairs a transition with a clip that touches or overlaps, and not with a clip after a gap', () => {
    const a = clip({ id: 'a', start: 0, duration: 3, transitionOut: { type: 'crossfade', duration: 0.5 } })
    const pairAt = (start: number) =>
      findTransitionPair({ media: [], tracks: [], clips: [clip({ id: 'b', start, duration: 3 }), a] }, a)?.id
    expect([2, 2.8, 3, 3.5].map(pairAt)).toEqual(['b', 'b', 'b', undefined])
  })

  it('does not silence audio when a text track is solo', () => {
    const tracks = defaultTracks().map((track) => (track.id === 'trk_t1' ? { ...track, solo: true } : track))
    expect(trackAudible(tracks.find((track) => track.id === 'trk_a1')!, tracks)).toBe(true)
  })
})
