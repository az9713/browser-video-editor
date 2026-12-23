import { applyColorPipeline } from '../lib/color'
import {
  clipAtTime,
  clipsOnTrack,
  findTransitionPair,
  mediaTimeForClip,
  transitionWindow,
} from '../lib/timeline'
import type { Clip, ProjectDoc, Track } from '../types'
import type { MediaPool } from './mediaPool'
import { seekMedia, waitForMedia, waitForSeek } from './mediaPool'

export interface RenderOptions {
  width: number
  height: number
  /** 'live' draws the frame that plays now. 'preview' and 'exact' seek first; 'exact' fails if a frame does not load. */
  seek: 'live' | 'preview' | 'exact'
}

/**
 * A seek to the exact start of a frame can land on the previous frame, because the browser rounds times to
 * microseconds. 1 ms later is inside the correct frame at any usual frame rate.
 */
const FRAME_EDGE = 0.001

function videoTracksBottomUp(tracks: Track[]): Track[] {
  return tracks.filter((track) => track.kind === 'video').slice().reverse()
}

function textTracks(tracks: Track[]): Track[] {
  return tracks.filter((track) => track.kind === 'text')
}

async function prepareVideo(
  pool: MediaPool,
  clip: Clip,
  time: number,
  seek: RenderOptions['seek'],
): Promise<HTMLVideoElement | null> {
  const video = pool.getVideo(clip)
  if (!video) return null
  await waitForMedia(video, seek === 'exact')
  if (seek === 'live') await waitForSeek(video)
  else await seekMedia(video, mediaTimeForClip(clip, time) + FRAME_EDGE, seek === 'exact')
  return video
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  source: HTMLVideoElement,
  width: number,
  height: number,
): void {
  const sw = source.videoWidth
  const sh = source.videoHeight
  if (!sw || !sh) {
    ctx.drawImage(source, 0, 0, width, height)
    return
  }
  const scale = Math.max(width / sw, height / sh)
  const dw = sw * scale
  const dh = sh * scale
  ctx.drawImage(source, (width - dw) / 2, (height - dh) / 2, dw, dh)
}

function gradeCanvas(canvas: HTMLCanvasElement, clip: Clip): void {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
  applyColorPipeline(image.data, clip.effects, clip.grade)
  ctx.putImageData(image, 0, 0)
}

function drawText(ctx: CanvasRenderingContext2D, clip: Clip, width: number, height: number): void {
  if (!clip.text) return
  const style = clip.text
  const x = style.x * width
  const y = style.y * height
  ctx.save()
  ctx.font = `600 ${style.fontSize * (height / 720)}px ${style.fontFamily}, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const metrics = ctx.measureText(style.text)
  const padX = 18
  const padY = 10
  const boxW = metrics.width + padX * 2
  const boxH = style.fontSize * (height / 720) + padY * 2
  if (style.background && style.background !== 'transparent') {
    ctx.fillStyle = style.background
    ctx.fillRect(x - boxW / 2, y - boxH / 2, boxW, boxH)
  }
  if (style.shadow) {
    ctx.shadowColor = 'rgba(0,0,0,0.75)'
    ctx.shadowBlur = 12
    ctx.shadowOffsetY = 2
  }
  ctx.fillStyle = style.color
  ctx.fillText(style.text, x, y)
  ctx.restore()
}

function blendTransition(
  ctx: CanvasRenderingContext2D,
  from: HTMLCanvasElement,
  to: HTMLCanvasElement | null,
  type: NonNullable<Clip['transitionOut']>['type'],
  progress: number,
  width: number,
  height: number,
): void {
  const p = Math.min(1, Math.max(0, progress))
  if (type === 'dip-to-black') {
    const layer = p < 0.5 ? from : to
    if (layer) ctx.drawImage(layer, 0, 0)
    ctx.globalAlpha = 1 - Math.abs(p * 2 - 1)
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, width, height)
    ctx.globalAlpha = 1
    return
  }
  if (type === 'slide') {
    ctx.drawImage(from, -p * width, 0)
    if (to) ctx.drawImage(to, (1 - p) * width, 0)
    return
  }
  if (type === 'wipe') {
    if (to) ctx.drawImage(to, 0, 0)
    ctx.save()
    ctx.beginPath()
    ctx.rect(width * p, 0, width * (1 - p), height)
    ctx.clip()
    ctx.drawImage(from, 0, 0)
    ctx.restore()
    return
  }
  // Crossfade: the incoming clip fades in over the full outgoing clip, so the tracks below never show through.
  ctx.globalAlpha = to ? 1 : 1 - p
  ctx.drawImage(from, 0, 0)
  if (to) {
    ctx.globalAlpha = p
    ctx.drawImage(to, 0, 0)
  }
  ctx.globalAlpha = 1
}

async function renderClipLayer(
  pool: MediaPool,
  clip: Clip,
  time: number,
  width: number,
  height: number,
  seek: RenderOptions['seek'],
): Promise<HTMLCanvasElement | null> {
  const video = await prepareVideo(pool, clip, time, seek)
  if (!video) return null
  const layer = document.createElement('canvas')
  layer.width = width
  layer.height = height
  const ctx = layer.getContext('2d')
  if (!ctx) return null
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, width, height)
  drawCover(ctx, video, width, height)
  gradeCanvas(layer, clip)
  return layer
}

/** Clips that overlap the previous clip but must wait for its transition to start. */
function clipsWaitingForTransition(doc: ProjectDoc, clips: Clip[], time: number): Set<string> {
  const waiting = new Set<string>()
  for (const clip of clips) {
    const window = transitionWindow(clip)
    if (!window || !clipAtTime(clip, time) || time >= window.start) continue
    const next = findTransitionPair(doc, clip)
    if (next) waiting.add(next.id)
  }
  return waiting
}

export async function renderTimelineFrame(
  canvas: HTMLCanvasElement,
  doc: ProjectDoc,
  pool: MediaPool,
  time: number,
  options: RenderOptions,
): Promise<void> {
  const { width, height, seek } = options
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.fillStyle = '#050608'
  ctx.fillRect(0, 0, width, height)

  for (const track of videoTracksBottomUp(doc.tracks)) {
    if (track.hidden) continue
    const clips = clipsOnTrack(doc, track.id)
    const done = clipsWaitingForTransition(doc, clips, time)

    for (const clip of clips) {
      if (done.has(clip.id) || !clipAtTime(clip, time)) continue
      const layer = await renderClipLayer(pool, clip, time, width, height, seek)
      if (!layer) continue
      const window = transitionWindow(clip)
      if (window && time >= window.start) {
        const next = findTransitionPair(doc, clip)
        // Before its start, the incoming clip holds its first frame.
        const to = next ? await renderClipLayer(pool, next, time, width, height, seek) : null
        const progress = (time - window.start) / Math.max(0.001, window.end - window.start)
        blendTransition(ctx, layer, to, clip.transitionOut!.type, progress, width, height)
        if (next) done.add(next.id)
      } else {
        ctx.drawImage(layer, 0, 0)
      }
    }
  }

  for (const track of textTracks(doc.tracks)) {
    if (track.hidden) continue
    for (const clip of clipsOnTrack(doc, track.id)) {
      if (clipAtTime(clip, time)) drawText(ctx, clip, width, height)
    }
  }
}

export function sampleCanvasPixels(canvas: HTMLCanvasElement): Uint8ClampedArray {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return new Uint8ClampedArray()
  return ctx.getImageData(0, 0, canvas.width, canvas.height).data
}
