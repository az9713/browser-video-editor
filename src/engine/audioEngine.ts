import { clipAtTime, mediaTimeForClip, trackAudible } from '../lib/timeline'
import type { ProjectDoc } from '../types'
import type { MediaPool } from './mediaPool'

interface ClipNodes {
  source: MediaElementAudioSourceNode
  clipGain: GainNode
  trackGain: GainNode
}

export class AudioEngine {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private analyser: AnalyserNode | null = null
  private nodes = new Map<string, ClipNodes>()
  private meter = new Uint8Array(new ArrayBuffer(256))

  async ensure(): Promise<AudioContext> {
    if (!this.ctx) {
      this.ctx = new AudioContext()
      this.master = this.ctx.createGain()
      this.analyser = this.ctx.createAnalyser()
      this.analyser.fftSize = 256
      this.master.connect(this.analyser)
      this.analyser.connect(this.ctx.destination)
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume()
    return this.ctx
  }

  setMasterVolume(volume: number): void {
    if (this.master) this.master.gain.value = volume
  }

  readMasterLevel(): number {
    if (!this.analyser) return 0
    this.analyser.getByteTimeDomainData(this.meter)
    let sum = 0
    for (const value of this.meter) {
      const centered = (value - 128) / 128
      sum += centered * centered
    }
    return Math.sqrt(sum / this.meter.length)
  }

  async syncGraph(doc: ProjectDoc, pool: MediaPool): Promise<void> {
    const ctx = await this.ensure()
    const live = new Set<string>()
    for (const clip of doc.clips) {
      if (!clip.mediaId) continue
      const element = pool.getAudio(clip)
      if (!element) continue
      live.add(clip.id)
      if (!this.nodes.has(clip.id)) {
        const source = ctx.createMediaElementSource(element)
        const clipGain = ctx.createGain()
        const trackGain = ctx.createGain()
        source.connect(clipGain)
        clipGain.connect(trackGain)
        trackGain.connect(this.master!)
        this.nodes.set(clip.id, { source, clipGain, trackGain })
      }
    }
    for (const [id, nodes] of this.nodes) {
      if (!live.has(id)) {
        nodes.source.disconnect()
        nodes.clipGain.disconnect()
        nodes.trackGain.disconnect()
        this.nodes.delete(id)
      }
    }
    this.applyGains(doc)
  }

  applyGains(doc: ProjectDoc): void {
    for (const clip of doc.clips) {
      const nodes = this.nodes.get(clip.id)
      const track = doc.tracks.find((item) => item.id === clip.trackId)
      if (!nodes || !track) continue
      const audible = trackAudible(track, doc.tracks) && !clip.muted
      nodes.clipGain.gain.value = audible ? clip.volume : 0
      nodes.trackGain.gain.value = track.volume
    }
  }

  async playFrom(doc: ProjectDoc, pool: MediaPool, time: number, isCurrent: () => boolean): Promise<void> {
    await this.syncGraph(doc, pool)
    // The user can pause or seek while the audio context starts.
    if (!isCurrent()) return
    pool.pauseAll()
    for (const clip of doc.clips) {
      if (!clip.mediaId || !clipAtTime(clip, time)) continue
      const mediaTime = mediaTimeForClip(clip, time)
      const video = pool.getVideo(clip)
      const audio = pool.getAudio(clip)
      if (video) {
        video.currentTime = mediaTime
        void video.play().catch(() => undefined)
      }
      if (audio) {
        audio.currentTime = mediaTime
        void audio.play().catch(() => undefined)
      }
    }
  }

  pause(pool: MediaPool): void {
    pool.pauseAll()
  }

  /** Keeps the media at the timeline time. A new seek during a seek restarts the load, so it waits for the current one. */
  follow(doc: ProjectDoc, pool: MediaPool, time: number, playing: boolean): void {
    for (const clip of doc.clips) {
      if (!clip.mediaId) continue
      const active = clipAtTime(clip, time)
      const video = pool.getVideo(clip)
      const audio = pool.getAudio(clip)
      const mediaTime = mediaTimeForClip(clip, time)
      if (video) {
        if (playing && active) {
          if (video.paused) void video.play().catch(() => undefined)
          if (!video.seeking && Math.abs(video.currentTime - mediaTime) > 0.12) video.currentTime = mediaTime
        } else {
          video.pause()
          // While paused, the preview renderer does the seeks. During playback, park the clip on the frame it shows next.
          if (playing && !video.seeking && Math.abs(video.currentTime - mediaTime) > 0.02) video.currentTime = mediaTime
        }
      }
      if (audio) {
        if (playing && active) {
          if (audio.paused) void audio.play().catch(() => undefined)
          if (!audio.seeking && Math.abs(audio.currentTime - mediaTime) > 0.12) audio.currentTime = mediaTime
        } else {
          audio.pause()
          if (active && Math.abs(audio.currentTime - mediaTime) > 0.02) audio.currentTime = mediaTime
        }
      }
    }
  }

  graphConnected(): boolean {
    return this.nodes.size > 0 && this.master !== null
  }

  nodeCount(): number {
    return this.nodes.size
  }
}

export async function mixProjectAudio(doc: ProjectDoc, duration: number, masterVolume: number): Promise<AudioBuffer> {
  const sampleRate = 48000
  const length = Math.max(1, Math.ceil(duration * sampleRate))
  const offline = new OfflineAudioContext(2, length, sampleRate)
  const decoded = new Map<string, AudioBuffer>()

  for (const asset of doc.media) {
    try {
      const copy = await asset.blob.arrayBuffer()
      decoded.set(asset.id, await offline.decodeAudioData(copy.slice(0)))
    } catch {
      // Media without a decodable audio track is skipped.
    }
  }

  for (const clip of doc.clips) {
    if (!clip.mediaId || clip.muted) continue
    const track = doc.tracks.find((item) => item.id === clip.trackId)
    if (!track || !trackAudible(track, doc.tracks)) continue
    const buffer = decoded.get(clip.mediaId)
    if (!buffer) continue
    const source = offline.createBufferSource()
    source.buffer = buffer
    const gain = offline.createGain()
    gain.gain.value = clip.volume * track.volume * masterVolume
    source.connect(gain)
    gain.connect(offline.destination)
    const offset = Math.min(clip.inPoint, Math.max(0, buffer.duration - 0.01))
    const playDuration = Math.min(clip.duration, Math.max(0.01, buffer.duration - offset))
    source.start(clip.start, offset, playDuration)
  }

  return offline.startRendering()
}
