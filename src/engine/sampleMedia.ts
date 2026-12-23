import { Muxer, ArrayBufferTarget } from 'mp4-muxer'
import { encodeWav } from '../lib/wav'
import { runFfmpeg } from './ffmpeg'

export interface SampleClipSpec {
  duration: number
  hue: number
  toneHz: number
  label: string
}

function drawSampleFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  t: number,
  spec: SampleClipSpec,
): void {
  const g = ctx.createLinearGradient(0, 0, width, height)
  g.addColorStop(0, `hsl(${spec.hue} 70% 28%)`)
  g.addColorStop(1, `hsl(${(spec.hue + 40) % 360} 65% 16%)`)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, width, height)

  ctx.fillStyle = `hsl(${spec.hue} 80% 62%)`
  const x = ((t * 140) % (width + 80)) - 40
  ctx.beginPath()
  ctx.arc(x, height * 0.45, 46, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = 'rgba(255,255,255,0.88)'
  ctx.font = '600 42px Trebuchet MS, sans-serif'
  ctx.fillText(spec.label, 36, 64)
  ctx.font = '20px Trebuchet MS, sans-serif'
  ctx.fillText(`${t.toFixed(2)}s`, 36, 96)
}

async function encodeCanvasVideo(
  spec: SampleClipSpec,
  width: number,
  height: number,
  fps: number,
): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unsupported')
  const chunks: { chunk: EncodedVideoChunk; meta?: EncodedVideoChunkMetadata }[] = []
  const encoder = new VideoEncoder({
    output: (chunk, meta) => chunks.push({ chunk, meta }),
    error: () => undefined, // flush() rejects with the same error.
  })
  encoder.configure({
    codec: 'avc1.42001f',
    width,
    height,
    bitrate: 2_000_000,
    framerate: fps,
    avc: { format: 'avc' },
  })
  const frames = Math.round(spec.duration * fps)
  for (let i = 0; i < frames; i += 1) {
    drawSampleFrame(ctx, width, height, i / fps, spec)
    const frame = new VideoFrame(canvas, {
      timestamp: Math.round((i * 1_000_000) / fps),
      duration: Math.round(1_000_000 / fps),
    })
    encoder.encode(frame, { keyFrame: i % fps === 0 })
    frame.close()
  }
  await encoder.flush()
  encoder.close()
  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width, height },
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  })
  for (const item of chunks) muxer.addVideoChunk(item.chunk, item.meta)
  muxer.finalize()
  return new Blob([muxer.target.buffer], { type: 'video/mp4' })
}

async function renderTone(duration: number, hz: number): Promise<AudioBuffer> {
  const sampleRate = 48000
  const offline = new OfflineAudioContext(2, Math.ceil(duration * sampleRate), sampleRate)
  const osc = offline.createOscillator()
  const gain = offline.createGain()
  osc.frequency.value = hz
  osc.type = 'sine'
  gain.gain.value = 0.18
  osc.connect(gain)
  gain.connect(offline.destination)
  osc.start(0)
  osc.stop(duration)
  return offline.startRendering()
}

export async function generateSampleVideo(spec: SampleClipSpec): Promise<Blob> {
  const video = await encodeCanvasVideo(spec, 1280, 720, 30)
  const tone = encodeWav(await renderTone(spec.duration, spec.toneHz))
  return runFfmpeg(
    { 'sample-v.mp4': video, 'sample-a.wav': tone },
    ['-c:v', 'copy', '-c:a', 'aac', '-shortest', '-movflags', '+faststart'],
    'sample-out.mp4',
    'video/mp4',
  )
}

export async function generateSampleAudio(duration: number, hz: number): Promise<Blob> {
  const tone = encodeWav(await renderTone(duration, hz))
  return runFfmpeg({ 'bed.wav': tone }, ['-c:a', 'aac', '-b:a', '128k'], 'bed.m4a', 'audio/mp4')
}
