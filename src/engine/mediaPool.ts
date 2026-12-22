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
      if (asset.hasAudio && !this.audios.has(clip.id)) {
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

export function waitForMedia(el: HTMLMediaElement): Promise<void> {
  if (el.readyState >= 1) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const onReady = () => {
      cleanup()
      resolve()
    }
    const onError = () => {
      cleanup()
      reject(new Error('Media failed to load'))
    }
    const cleanup = () => {
      el.removeEventListener('loadedmetadata', onReady)
      el.removeEventListener('loadeddata', onReady)
      el.removeEventListener('error', onError)
    }
    el.addEventListener('loadedmetadata', onReady)
    el.addEventListener('loadeddata', onReady)
    el.addEventListener('error', onError)
    window.setTimeout(() => {
      cleanup()
      resolve()
    }, 1500)
  })
}

export function seekMedia(el: HTMLMediaElement, time: number): Promise<void> {
  const target = Math.max(0, Math.min(time, Number.isFinite(el.duration) ? Math.max(0, el.duration - 0.001) : time))
  if (Math.abs(el.currentTime - target) < 0.001 && el.readyState >= 2) {
    return Promise.resolve()
  }
  return new Promise((resolve) => {
    const onSeeked = () => {
      el.removeEventListener('seeked', onSeeked)
      resolve()
    }
    el.addEventListener('seeked', onSeeked)
    try {
      el.currentTime = target
    } catch {
      el.removeEventListener('seeked', onSeeked)
      resolve()
    }
    window.setTimeout(() => {
      el.removeEventListener('seeked', onSeeked)
      resolve()
    }, 400)
  })
}
