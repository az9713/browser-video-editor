import type { MediaKind } from '../types'

export interface ProbedMedia {
  duration: number
  width: number
  height: number
  hasAudio: boolean
  kind: MediaKind
}

export function probeMediaFile(file: Blob, kindHint?: MediaKind): Promise<ProbedMedia> {
  const url = URL.createObjectURL(file)
  const kind: MediaKind = kindHint ?? (file.type.startsWith('audio') ? 'audio' : 'video')
  if (kind === 'audio') {
    return new Promise((resolve, reject) => {
      const audio = document.createElement('audio')
      audio.preload = 'metadata'
      audio.src = url
      audio.onloadedmetadata = () => {
        resolve({
          duration: Number.isFinite(audio.duration) ? audio.duration : 0,
          width: 0,
          height: 0,
          hasAudio: true,
          kind: 'audio',
        })
        URL.revokeObjectURL(url)
      }
      audio.onerror = () => {
        URL.revokeObjectURL(url)
        reject(new Error('Could not read audio file'))
      }
    })
  }
  return new Promise((resolve, reject) => {
    const video = document.createElement('video')
    video.preload = 'metadata'
    video.muted = true
    video.src = url
    video.onloadedmetadata = () => {
      const hasAudio = Boolean(
        (video as HTMLVideoElement & { mozHasAudio?: boolean; webkitAudioDecodedByteCount?: number }).mozHasAudio ||
          (video as HTMLVideoElement & { audioTracks?: { length: number } }).audioTracks?.length ||
          true,
      )
      resolve({
        duration: Number.isFinite(video.duration) ? video.duration : 0,
        width: video.videoWidth,
        height: video.videoHeight,
        hasAudio,
        kind: 'video',
      })
      URL.revokeObjectURL(url)
    }
    video.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Could not read video file'))
    }
  })
}
