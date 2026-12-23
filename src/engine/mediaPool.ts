import type { Clip, MediaAsset, ProjectDoc } from '../types'

export class MediaPool {
  private videos = new Map<string, HTMLVideoElement>()
  private audios = new Map<string, HTMLAudioElement>()
  private host: HTMLElement

  constructor(host: HTMLElement) {
    this.host = host
  }

  sync(doc: ProjectDoc): void {
    const live = new Set(doc.clips.filter((clip) => clip.mediaId).map((clip) => clip.id))
    for (const clip of doc.clips) {
      if (!clip.mediaId) continue
      const asset = doc.media.find((item) => item.id === clip.mediaId)
      if (!asset) continue
      if (asset.kind === 'video' && !this.videos.has(clip.id)) {
        this.videos.set(clip.id, this.makeVideo(asset, clip.id))
      }
      if (!this.audios.has(clip.id)) {
        this.audios.set(clip.id, this.makeAudio(asset, clip.id))
      }
    }
    for (const [id, video] of this.videos) {
      if (!live.has(id)) {
        video.remove()
        this.videos.delete(id)
      }
    }
    for (const [id, audio] of this.audios) {
      if (!live.has(id)) {
        audio.remove()
        this.audios.delete(id)
      }
    }
  }

  private makeVideo(asset: MediaAsset, clipId: string): HTMLVideoElement {
    const video = document.createElement('video')
    video.crossOrigin = 'anonymous'
    video.preload = 'auto'
    video.playsInline = true
    video.muted = true
    video.src = asset.url
    video.dataset.clipId = clipId
    this.host.appendChild(video)
    return video
  }

  private makeAudio(asset: MediaAsset, clipId: string): HTMLAudioElement {
    const audio = document.createElement('audio')
    audio.crossOrigin = 'anonymous'
    audio.preload = 'auto'
    audio.src = asset.url
    audio.dataset.clipId = clipId
    this.host.appendChild(audio)
    return audio
  }

  getVideo(clip: Clip): HTMLVideoElement | undefined {
    return this.videos.get(clip.id)
  }

  getAudio(clip: Clip): HTMLAudioElement | undefined {
    return this.audios.get(clip.id)
  }

  pauseAll(): void {
    for (const video of this.videos.values()) video.pause()
    for (const audio of this.audios.values()) audio.pause()
  }

  dispose(): void {
    this.pauseAll()
    for (const video of this.videos.values()) video.remove()
    for (const audio of this.audios.values()) audio.remove()
    this.videos.clear()
    this.audios.clear()
  }
}

const TIMEOUT = 15

/** Resolves on `event`. After TIMEOUT seconds it rejects when `strict`, otherwise it lets the caller go on. */
function waitForEvent(el: HTMLMediaElement, event: 'loadeddata' | 'seeked', strict: boolean): Promise<void> {
  return new Promise((resolve, reject) => {
    const finish = (error?: string) => {
      window.clearTimeout(timer)
      el.removeEventListener(event, onEvent)
      el.removeEventListener('error', onError)
      if (error) reject(new Error(error))
      else resolve()
    }
    // The event of an earlier seek can arrive after a new seek starts.
    const onEvent = () => {
      if (event !== 'seeked' || !el.seeking) finish()
    }
    const onError = () => finish('A media file failed to load.')
    const timer = window.setTimeout(
      () => finish(strict ? `A video frame did not load in ${TIMEOUT} s.` : undefined),
      TIMEOUT * 1000,
    )
    el.addEventListener(event, onEvent)
    el.addEventListener('error', onError)
  })
}

/** Waits for the first frame. After a seek that starts earlier, Chrome sends `seeked` but still draws black. */
export async function waitForMedia(el: HTMLMediaElement, strict = false): Promise<void> {
  if (el.readyState < 2 && !el.seeking) await waitForEvent(el, 'loadeddata', strict)
}

/** During a seek a video has no picture. The preview keeps the last frame until the seek is done. */
export async function waitForSeek(el: HTMLMediaElement): Promise<void> {
  if (el.seeking) await waitForEvent(el, 'seeked', false)
}

export async function seekMedia(el: HTMLMediaElement, time: number, strict = false): Promise<void> {
  const target = Math.max(0, Math.min(time, Number.isFinite(el.duration) ? Math.max(0, el.duration - 0.001) : time))
  if (Math.abs(el.currentTime - target) < 0.0005 && el.readyState >= 2 && !el.seeking) return
  const seeked = waitForEvent(el, 'seeked', strict)
  el.currentTime = target
  await seeked
}
