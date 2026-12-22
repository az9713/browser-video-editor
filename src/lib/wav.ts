export function encodeWav(buffer: AudioBuffer): Blob {
  const channels = buffer.numberOfChannels
  const sampleRate = buffer.sampleRate
  const frames = buffer.length
  const bytesPerSample = 2
  const blockAlign = channels * bytesPerSample
  const dataSize = frames * blockAlign
  const header = new ArrayBuffer(44)
  const view = new DataView(header)

  writeString(view, 0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeString(view, 8, 'WAVE')
  writeString(view, 12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, channels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * blockAlign, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, 16, true)
  writeString(view, 36, 'data')
  view.setUint32(40, dataSize, true)

  const pcm = new Int16Array(frames * channels)
  const channelData = Array.from({ length: channels }, (_, i) => buffer.getChannelData(i))
  let offset = 0
  for (let i = 0; i < frames; i += 1) {
    for (let ch = 0; ch < channels; ch += 1) {
      const sample = Math.max(-1, Math.min(1, channelData[ch][i] ?? 0))
      pcm[offset] = sample < 0 ? sample * 0x8000 : sample * 0x7fff
      offset += 1
    }
  }

  return new Blob([header, pcm.buffer], { type: 'audio/wav' })
}

function writeString(view: DataView, offset: number, value: string): void {
  for (let i = 0; i < value.length; i += 1) {
    view.setUint8(offset + i, value.charCodeAt(i))
  }
}

export function audioBufferToPlanarF32(buffer: AudioBuffer): Float32Array {
  const channels = buffer.numberOfChannels
  const frames = buffer.length
  const data = new Float32Array(frames * channels)
  for (let ch = 0; ch < channels; ch += 1) {
    data.set(buffer.getChannelData(ch), ch * frames)
  }
  return data
}
