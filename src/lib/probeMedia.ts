import type { MediaKind } from '../types'

export interface ProbedMedia {
  duration: number
  width: number
  height: number
}

function waitUntil(el: HTMLMediaElement, events: string[], ready: () => boolean, failure: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const finish = (ok: boolean) => {
      window.clearTimeout(timer)
      for (const event of events) el.removeEventListener(event, check)
      el.removeEventListener('error', fail)
      if (ok) resolve()
      else reject(new Error(failure))
    }
    const check = () => {
      if (ready()) finish(true)
    }
    const fail = () => finish(false)
    const timer = window.setTimeout(fail, 15_000)
    for (const event of events) el.addEventListener(event, check)
    el.addEventListener('error', fail)
  })
}

export async function probeMediaFile(file: Blob, kind: MediaKind): Promise<ProbedMedia> {
  const url = URL.createObjectURL(file)
  const el = document.createElement(kind)
  try {
    el.preload = 'metadata'
    el.muted = true
    const loaded = waitUntil(el, ['loadedmetadata'], () => true, `Could not read ${kind} file`)
    el.src = url
    await loaded
    if (!Number.isFinite(el.duration)) {
      // Files from MediaRecorder have no duration. A seek far past the end makes the browser scan for it.
      const scanned = waitUntil(
        el,
        ['durationchange', 'timeupdate'],
        () => Number.isFinite(el.duration),
        'Could not find the duration',
      )
      el.currentTime = 1e7
      await scanned
    }
    if (!(el.duration > 0)) throw new Error('The file has no duration')
    return {
      duration: el.duration,
      width: el instanceof HTMLVideoElement ? el.videoWidth : 0,
      height: el instanceof HTMLVideoElement ? el.videoHeight : 0,
    }
  } finally {
    el.removeAttribute('src')
    URL.revokeObjectURL(url)
  }
}
