export interface ExportChoice {
  resolution: '480p' | '720p' | '1080p'
  fps: 24 | 30
}

const SIZES = {
  '480p': { width: 854, height: 480 },
  '720p': { width: 1280, height: 720 },
  '1080p': { width: 1920, height: 1080 },
} as const

export function resolutionSize(resolution: ExportChoice['resolution']) {
  return SIZES[resolution]
}
