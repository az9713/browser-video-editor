import { describe, expect, it } from 'vitest'
import { DEFAULT_EFFECTS, DEFAULT_GRADE, type Clip, type ProjectDoc } from '../types'
import {
  clipEnd,
  collectSnapPoints,
  createTextClip,
  defaultTracks,
  isClipTrackLocked,
  isTrackLocked,
  projectDuration,
  snapTime,
  splitClip,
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
    const trimmedStart = trimClipStart(source, 1.5, 5)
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
})
