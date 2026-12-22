import type { ClipEffects, ClipGrade } from '../types'

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

export function applyColorPipeline(
  data: Uint8ClampedArray,
  effects: ClipEffects,
  grade: ClipGrade,
): void {
  const brightness = effects.brightness
  const contrast = effects.contrast
  const saturation = effects.saturation
  const exposure = 2 ** grade.exposure
  const temp = grade.temperature / 100
  const tint = grade.tint / 100
  const lift = grade.lift
  const gamma = Math.max(0.05, grade.gamma)
  const gain = grade.gain
  const shadows = grade.shadows
  const highlights = grade.highlights

  for (let i = 0; i < data.length; i += 4) {
    let r = data[i] / 255
    let g = data[i + 1] / 255
    let b = data[i + 2] / 255

    r *= brightness * exposure
    g *= brightness * exposure
    b *= brightness * exposure

    r = (r - 0.5) * contrast + 0.5
    g = (g - 0.5) * contrast + 0.5
    b = (b - 0.5) * contrast + 0.5

    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
    r = lerp(luma, r, saturation)
    g = lerp(luma, g, saturation)
    b = lerp(luma, b, saturation)

    r += temp * 0.18
    b -= temp * 0.18
    g += tint * 0.16
    r -= tint * 0.05
    b -= tint * 0.05

    const shadowMask = 1 - clamp01(luma * 1.6)
    const highlightMask = clamp01((luma - 0.45) * 1.8)
    r += shadows * shadowMask * 0.35
    g += shadows * shadowMask * 0.35
    b += shadows * shadowMask * 0.35
    r += highlights * highlightMask * 0.35
    g += highlights * highlightMask * 0.35
    b += highlights * highlightMask * 0.35

    r = clamp01(r + lift)
    g = clamp01(g + lift)
    b = clamp01(b + lift)

    r = clamp01(r) ** (1 / gamma) * gain
    g = clamp01(g) ** (1 / gamma) * gain
    b = clamp01(b) ** (1 / gamma) * gain

    data[i] = Math.round(clamp01(r) * 255)
    data[i + 1] = Math.round(clamp01(g) * 255)
    data[i + 2] = Math.round(clamp01(b) * 255)
  }
}

export function pixelDelta(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  const len = Math.min(a.length, b.length)
  let sum = 0
  for (let i = 0; i < len; i += 4) {
    sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])
  }
  return sum / (len / 4)
}
