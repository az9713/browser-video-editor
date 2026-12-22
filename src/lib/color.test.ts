import { describe, expect, it } from 'vitest'
import { DEFAULT_EFFECTS, DEFAULT_GRADE, GRADE_PRESETS } from '../types'
import { applyColorPipeline, pixelDelta } from './color'

function solid(r: number, g: number, b: number): Uint8ClampedArray {
  return new Uint8ClampedArray([r, g, b, 255, r, g, b, 255])
}

describe('color pipeline', () => {
  it('raises pixel values when brightness increases', () => {
    const data = solid(80, 80, 80)
    applyColorPipeline(data, { ...DEFAULT_EFFECTS, brightness: 1.6 }, DEFAULT_GRADE)
    expect(data[0]).toBeGreaterThan(80)
  })

  it('changes pixels when a cinematic preset is applied', () => {
    const original = solid(90, 110, 140)
    const graded = solid(90, 110, 140)
    applyColorPipeline(graded, DEFAULT_EFFECTS, GRADE_PRESETS['cool-noir'])
    expect(pixelDelta(original, graded)).toBeGreaterThan(5)
  })
})
