import { describe, expect, it } from 'vitest'
import { formatTimecode } from './time'

describe('timecode', () => {
  it('formats hours, minutes, seconds, and frames', () => {
    expect(formatTimecode(0, 30)).toBe('00:00:00:00')
    expect(formatTimecode(1.5, 30)).toBe('00:00:01:15')
    expect(formatTimecode(3661, 24)).toBe('01:01:01:00')
  })
})
