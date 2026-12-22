import { FFmpeg } from '@ffmpeg/ffmpeg'
import { toBlobURL } from '@ffmpeg/util'
import { Muxer, ArrayBufferTarget } from 'mp4-muxer'
import { audioBufferToPlanarF32, encodeWav } from '../lib/wav'
import { projectDuration } from '../lib/timeline'
import type { ProjectDoc } from '../types'
import { mixProjectAudio } from './audioEngine'
import { renderTimelineFrame } from './compositor'
import { MediaPool } from './mediaPool'

export interface ExportSettings {
  width: number
  height: number
  fps: number
}

export interface ExportProgress {
  phase: string
  progress: number
}

let ffmpegSingleton: FFmpeg | null = null

function codecForSize(width: number, height: number): string {
  if (width * height > 1280 * 720) return 'avc1.420028'
  if (width * height > 854 * 480) return 'avc1.42001f'
  return 'avc1.42001e'
}

async function loadFfmpeg(onProgress?: (progress: ExportProgress) => void): Promise<FFmpeg> {
  if (ffmpegSingleton?.loaded) return ffmpegSingleton
  onProgress?.({ phase: 'Loading encoder', progress: 0.02 })
  const ffmpeg = new FFmpeg()
  const base = '/ffmpeg'
  await ffmpeg.load({
    coreURL: await toBlobURL(`${base}/ffmpeg-core.js`, 'text/javascript'),
    wasmURL: await toBlobURL(`${base}/ffmpeg-core.wasm`, 'application/wasm'),
  })
  ffmpegSingleton = ffmpeg
  return ffmpeg
}

async function aacSupported(): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined') return false
  try {
    const result = await AudioEncoder.isConfigSupported({
      codec: 'mp4a.40.2',
      sampleRate: 48000,
      numberOfChannels: 2,
      bitrate: 128000,
    })
    return Boolean(result.supported)
  } catch {
    return false
  }
}

async function encodeVideoFrames(
  doc: ProjectDoc,
  pool: MediaPool,
  settings: ExportSettings,
  onProgress?: (progress: ExportProgress) => void,
): Promise<{ chunks: { chunk: EncodedVideoChunk; meta?: EncodedVideoChunkMetadata }[]; duration: number }> {
  if (typeof VideoEncoder === 'undefined') {
    throw new Error('WebCodecs VideoEncoder is not available in this browser')
  }
  const duration = Math.max(projectDuration(doc), 0.1)
  const frameCount = Math.max(1, Math.round(duration * settings.fps))
  const canvas = document.createElement('canvas')
  canvas.width = settings.width
  canvas.height = settings.height
  const chunks: { chunk: EncodedVideoChunk; meta?: EncodedVideoChunkMetadata }[] = []
  let encoderError: Error | null = null

  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      chunks.push({ chunk, meta })
    },
    error: (error) => {
      encoderError = error
    },
  })

  const codec = codecForSize(settings.width, settings.height)
  const config: VideoEncoderConfig = {
    codec,
    width: settings.width,
    height: settings.height,
    bitrate: settings.height >= 1080 ? 6_000_000 : settings.height >= 720 ? 3_500_000 : 1_800_000,
    framerate: settings.fps,
    avc: { format: 'avc' },
  }
  const support = await VideoEncoder.isConfigSupported(config)
  if (!support.supported) {
    throw new Error(`H.264 encoding is not supported for ${settings.width}x${settings.height}`)
  }
  encoder.configure(config)

  for (let i = 0; i < frameCount; i += 1) {
    if (encoderError) throw encoderError
    const time = i / settings.fps
    await renderTimelineFrame(canvas, doc, pool, time, {
      width: settings.width,
      height: settings.height,
      seek: true,
    })
    const frame = new VideoFrame(canvas, {
      timestamp: Math.round((i * 1_000_000) / settings.fps),
      duration: Math.round(1_000_000 / settings.fps),
    })
    encoder.encode(frame, { keyFrame: i % (settings.fps * 2) === 0 })
    frame.close()
    if (encoder.encodeQueueSize > 8) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    onProgress?.({ phase: 'Rendering frames', progress: 0.08 + (i / frameCount) * 0.62 })
  }

  await encoder.flush()
  encoder.close()
  if (encoderError) throw encoderError
  return { chunks, duration }
}

async function encodeAac(buffer: AudioBuffer): Promise<{ chunk: EncodedAudioChunk; meta?: EncodedAudioChunkMetadata }[]> {
  const chunks: { chunk: EncodedAudioChunk; meta?: EncodedAudioChunkMetadata }[] = []
  const encoder = new AudioEncoder({
    output: (chunk, meta) => chunks.push({ chunk, meta }),
    error: (error) => {
      throw error
    },
  })
  encoder.configure({
    codec: 'mp4a.40.2',
    sampleRate: buffer.sampleRate,
    numberOfChannels: buffer.numberOfChannels,
    bitrate: 128000,
  })
  const frameSize = 1024
  const planar = audioBufferToPlanarF32(buffer)
  for (let offset = 0; offset < buffer.length; offset += frameSize) {
    const frames = Math.min(frameSize, buffer.length - offset)
    const slice = new Float32Array(frames * buffer.numberOfChannels)
    for (let ch = 0; ch < buffer.numberOfChannels; ch += 1) {
      slice.set(planar.subarray(ch * buffer.length + offset, ch * buffer.length + offset + frames), ch * frames)
    }
    const audioData = new AudioData({
      format: 'f32-planar',
      sampleRate: buffer.sampleRate,
      numberOfFrames: frames,
      numberOfChannels: buffer.numberOfChannels,
      timestamp: Math.round((offset / buffer.sampleRate) * 1_000_000),
      data: slice,
    })
    encoder.encode(audioData)
    audioData.close()
  }
  await encoder.flush()
  encoder.close()
  return chunks
}

function muxAvcAac(
  videoChunks: { chunk: EncodedVideoChunk; meta?: EncodedVideoChunkMetadata }[],
  audioChunks: { chunk: EncodedAudioChunk; meta?: EncodedAudioChunkMetadata }[],
  settings: ExportSettings,
  sampleRate: number,
  channels: number,
): Blob {
  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width: settings.width, height: settings.height },
    audio: { codec: 'aac', sampleRate, numberOfChannels: channels },
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  })
  for (const item of videoChunks) muxer.addVideoChunk(item.chunk, item.meta)
  for (const item of audioChunks) muxer.addAudioChunk(item.chunk, item.meta)
  muxer.finalize()
  return new Blob([muxer.target.buffer], { type: 'video/mp4' })
}

function muxAvcOnly(
  videoChunks: { chunk: EncodedVideoChunk; meta?: EncodedVideoChunkMetadata }[],
  settings: ExportSettings,
): Blob {
  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width: settings.width, height: settings.height },
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  })
  for (const item of videoChunks) muxer.addVideoChunk(item.chunk, item.meta)
  muxer.finalize()
  return new Blob([muxer.target.buffer], { type: 'video/mp4' })
}

async function muxWithFfmpeg(videoMp4: Blob, wav: Blob, onProgress?: (progress: ExportProgress) => void): Promise<Blob> {
  const ffmpeg = await loadFfmpeg(onProgress)
  onProgress?.({ phase: 'Encoding AAC audio', progress: 0.78 })
  await ffmpeg.writeFile('video.mp4', new Uint8Array(await videoMp4.arrayBuffer()))
  await ffmpeg.writeFile('audio.wav', new Uint8Array(await wav.arrayBuffer()))
  const code = await ffmpeg.exec([
    '-i',
    'video.mp4',
    '-i',
    'audio.wav',
    '-c:v',
    'copy',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-shortest',
    '-movflags',
    '+faststart',
    'output.mp4',
  ])
  if (code !== 0) throw new Error('ffmpeg.wasm failed to mux AAC audio')
  const data = await ffmpeg.readFile('output.mp4')
  const raw = data instanceof Uint8Array ? data : new TextEncoder().encode(String(data))
  const bytes = new Uint8Array(raw.byteLength)
  bytes.set(raw)
  await ffmpeg.deleteFile('video.mp4').catch(() => undefined)
  await ffmpeg.deleteFile('audio.wav').catch(() => undefined)
  await ffmpeg.deleteFile('output.mp4').catch(() => undefined)
  return new Blob([bytes], { type: 'video/mp4' })
}

export async function exportProjectMp4(
  doc: ProjectDoc,
  host: HTMLElement,
  settings: ExportSettings,
  onProgress?: (progress: ExportProgress) => void,
): Promise<Blob> {
  if (doc.clips.length === 0) {
    throw new Error('Add at least one clip to the timeline before exporting.')
  }
  const pool = new MediaPool(host)
  pool.sync(doc)
  try {
    onProgress?.({ phase: 'Preparing media', progress: 0.04 })
    const { chunks, duration } = await encodeVideoFrames(doc, pool, settings, onProgress)
    onProgress?.({ phase: 'Mixing audio', progress: 0.72 })
    const mixed = await mixProjectAudio(doc, duration, 48000)
    if (await aacSupported()) {
      onProgress?.({ phase: 'Encoding AAC', progress: 0.82 })
      const audioChunks = await encodeAac(mixed)
      onProgress?.({ phase: 'Muxing MP4', progress: 0.92 })
      const blob = muxAvcAac(chunks, audioChunks, settings, mixed.sampleRate, mixed.numberOfChannels)
      onProgress?.({ phase: 'Done', progress: 1 })
      return blob
    }
    const videoOnly = muxAvcOnly(chunks, settings)
    const wav = encodeWav(mixed)
    const blob = await muxWithFfmpeg(videoOnly, wav, onProgress)
    onProgress?.({ phase: 'Done', progress: 1 })
    return blob
  } finally {
    pool.dispose()
  }
}
