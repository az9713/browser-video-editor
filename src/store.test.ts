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
    masterVolume: 1,
    past: [],
    future: [],
    editKey: null,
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

describe('undo and playback', () => {
  const editor = useEditor.getState
  let clipId = ''

  beforeEach(() => {
    resetStore()
    const asset = mediaAsset()
    editor().addMedia(asset)
    clipId = editor().placeMedia(asset.id, 'trk_v1', 0)!
  })

  const setBrightness = (brightness: number) =>
    editor().updateClip(clipId, { effects: { ...editor().clips[0].effects, brightness } })

  it('makes one slider drag one undo step', () => {
    const steps = editor().past.length
    for (let i = 1; i <= 80; i += 1) setBrightness(1 + i / 100)
    expect(editor().past).toHaveLength(steps + 1)
    editor().undo()
    expect(editor().clips[0].effects.brightness).toBe(1)
    editor().redo()
    expect(editor().clips[0].effects.brightness).toBe(1.8)
  })

  it('starts a new undo step for a new drag and for another control', () => {
    const steps = editor().past.length
    setBrightness(1.2)
    editor().endEdit()
    setBrightness(1.4)
    editor().updateClip(clipId, { volume: 0.5 })
    expect(editor().past).toHaveLength(steps + 3)
  })

  it('keeps redo when nothing changes', () => {
    setBrightness(1.2)
    editor().undo()
    setBrightness(1)
    expect(editor().future).toHaveLength(1)
  })

  it('keeps track buttons and volume through undo, but undoes an added track', () => {
    setBrightness(1.2)
    editor().updateTrack('trk_v1', { muted: true, locked: true, volume: 0.3 })
    editor().undo()
    expect(editor().clips[0].effects.brightness).toBe(1)
    expect(editor().tracks.find((track) => track.id === 'trk_v1')).toMatchObject({ muted: true, locked: true, volume: 0.3 })
    editor().addTrack('audio')
    editor().undo()
    expect(editor().tracks).toHaveLength(defaultTracks().length)
  })

  it('plays from the beginning when the playhead is at the end', () => {
    editor().seek(3)
    editor().setPlaying(true)
    expect([editor().playing, editor().playhead]).toEqual([true, 0])
  })

  it('does not play an empty timeline', () => {
    editor().deleteSelected()
    editor().setPlaying(true)
    expect(editor().playing).toBe(false)
  })
})
