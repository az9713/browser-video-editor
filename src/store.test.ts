import { beforeEach, describe, expect, it } from 'vitest'
import { defaultTracks } from './lib/timeline'
import { useEditor } from './store'
import type { MediaAsset } from './types'

function mediaAsset(): MediaAsset {
  return {
    id: 'media_1',
    name: 'clip.mp4',
    kind: 'video',
    url: 'blob:test',
    duration: 3,
    width: 640,
    height: 360,
    hasAudio: true,
    blob: new Blob(['x'], { type: 'video/mp4' }),
  }
}

function resetStore() {
  useEditor.setState({
    media: [],
    tracks: defaultTracks(),
    clips: [],
    playhead: 0,
    playing: false,
    zoom: 80,
    fps: 30,
    selectedClipId: null,
    selectedTrackId: 'trk_v1',
    snap: true,
    masterVolume: 1,
    past: [],
    future: [],
    status: 'Ready',
  })
}

function seedLockedClip() {
  const asset = mediaAsset()
  useEditor.getState().addMedia(asset)
  const clipId = useEditor.getState().placeMedia(asset.id, 'trk_v1', 0)
  expect(clipId).toBeTruthy()
  useEditor.getState().updateTrack('trk_v1', { locked: true })
  return clipId!
}

describe('track lock', () => {
  beforeEach(() => {
    resetStore()
  })

  it('blocks placing media onto a locked track', () => {
    const asset = mediaAsset()
    useEditor.getState().addMedia(asset)
    useEditor.getState().updateTrack('trk_v1', { locked: true })
    expect(useEditor.getState().placeMedia(asset.id, 'trk_v1', 0)).toBeNull()
    expect(useEditor.getState().clips).toHaveLength(0)
  })

  it('blocks adding a text clip onto a locked track', () => {
    useEditor.getState().updateTrack('trk_t1', { locked: true })
    useEditor.getState().addTextClip('trk_t1')
    expect(useEditor.getState().clips).toHaveLength(0)
  })

  it('blocks split, delete, trim, move, and inspector edits while locked', () => {
    const clipId = seedLockedClip()
    const original = useEditor.getState().clips[0]
    useEditor.getState().setPlayhead(1.2)

    useEditor.getState().splitSelected()
    expect(useEditor.getState().clips).toHaveLength(1)

    useEditor.getState().deleteSelected()
    expect(useEditor.getState().clips).toHaveLength(1)

    useEditor.getState().trimClip(clipId, 'end', 1.5)
    expect(useEditor.getState().clips[0].duration).toBe(original.duration)

    useEditor.getState().moveClipTo(clipId, 1, 'trk_v1')
    expect(useEditor.getState().clips[0].start).toBe(original.start)

    useEditor.getState().moveClipTo(clipId, 0, 'trk_v2')
    expect(useEditor.getState().clips[0].trackId).toBe('trk_v1')

    useEditor.getState().updateClip(clipId, { volume: 0.2, muted: true })
    expect(useEditor.getState().clips[0].volume).toBe(1)
    expect(useEditor.getState().clips[0].muted).toBe(false)

    useEditor.getState().applyPreset(clipId, 'cool-noir')
    expect(useEditor.getState().clips[0].grade.preset).toBe('neutral')
  })

  it('allows the same mutations after the track is unlocked', () => {
    const clipId = seedLockedClip()
    useEditor.getState().updateTrack('trk_v1', { locked: false })
    useEditor.getState().setPlayhead(1.2)

    useEditor.getState().updateClip(clipId, { volume: 0.4 })
    expect(useEditor.getState().clips[0].volume).toBe(0.4)

    useEditor.getState().trimClip(clipId, 'end', 2)
    expect(useEditor.getState().clips[0].duration).toBeLessThan(3)

    useEditor.getState().splitSelected()
    expect(useEditor.getState().clips).toHaveLength(2)

    useEditor.getState().deleteSelected()
    expect(useEditor.getState().clips).toHaveLength(1)
  })
})
