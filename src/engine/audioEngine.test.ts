import { describe, expect, it } from 'vitest'
import { createMediaClip, defaultTracks } from '../lib/timeline'
import type { MediaAsset } from '../types'
import { AudioEngine } from './audioEngine'
import type { MediaPool } from './mediaPool'

describe('follow', () => {
  it('waits for the current seek before it corrects the media time', () => {
    const asset = { id: 'm', name: 'a.mp4', kind: 'video', duration: 3 } as MediaAsset
    const clip = createMediaClip(asset, 'trk_v1', 0)
    const media = () => ({ paused: false, seeking: true, currentTime: 0, play: async () => undefined, pause: () => undefined })
    const video = media()
    const audio = media()
    const pool = { getVideo: () => video, getAudio: () => audio } as unknown as MediaPool
    const follow = () =>
      new AudioEngine().follow({ media: [asset], tracks: defaultTracks(), clips: [clip] }, pool, 2, true)
    follow()
    expect([video.currentTime, audio.currentTime]).toEqual([0, 0])
    video.seeking = audio.seeking = false
    follow()
    expect([video.currentTime, audio.currentTime]).toEqual([2, 2])
  })
})
