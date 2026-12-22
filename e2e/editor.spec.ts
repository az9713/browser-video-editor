import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ARTIFACTS = resolve('e2e/artifacts')
const FIXTURE = resolve(ARTIFACTS, 'import-fixture.mp4')
const EXPORT_PATH = resolve(ARTIFACTS, 'export-720p.mp4')

function ensureFixture() {
  mkdirSync(ARTIFACTS, { recursive: true })
  execFileSync('ffmpeg', [
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc=size=640x360:rate=30:duration=2',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=523:duration=2',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-shortest',
    FIXTURE,
  ])
}

test.beforeAll(() => {
  ensureFixture()
})

test('editor loads, cuts, grades, and exports a playable MP4', async ({ page }) => {
  const consoleErrors: string[] = []
  page.on('pageerror', (error) => consoleErrors.push(error.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })

  await page.goto('/')
  await expect(page.getByTestId('app-root')).toBeVisible()
  await expect(page.getByTestId('media-bin')).toBeVisible()
  await expect(page.getByTestId('preview-canvas')).toBeVisible()
  await expect(page.getByTestId('inspector')).toBeVisible()
  await expect(page.getByTestId('timeline')).toBeVisible()

  await page.getByTestId('load-sample').click()
  await expect(page.getByTestId('status')).toHaveText('Sample project loaded', { timeout: 120_000 })
  await expect(page.getByTestId('media-Amber Drift.mp4')).toBeVisible()
  await expect(page.getByTestId('media-Teal Pulse.mp4')).toBeVisible()
  await expect.poll(async () => page.evaluate(() => window.__CUTROOM__!.previewStats().mean), { timeout: 15_000 }).toBeGreaterThan(8)

  await page.getByTestId('file-input').setInputFiles(FIXTURE)
  await expect(page.getByTestId('media-import-fixture.mp4')).toBeVisible({ timeout: 15_000 })

  const imported = page.getByTestId('media-import-fixture.mp4')
  const laneV2 = page.getByTestId('lane-V2')
  await imported.dragTo(laneV2, { targetPosition: { x: 40, y: 20 }, timeout: 10_000 })
  await expect.poll(async () => {
    const state = await page.evaluate(() => window.__CUTROOM__!.getState())
    return state.clips.some((clip) => clip.name === 'import-fixture.mp4' && clip.trackId === 'trk_v2')
  }).toBeTruthy()

  const canvas = page.getByTestId('preview-canvas')
  await page.getByTestId('jump-start').click()
  await expect.poll(async () => page.evaluate(() => window.__CUTROOM__!.previewStats().mean), { timeout: 10_000 }).toBeGreaterThan(8)
  const beforeScrub = await page.evaluate(() => window.__CUTROOM__!.samplePreview())
  await page.getByTestId('timeline-ruler').click({ position: { x: 280, y: 10 } })
  await expect.poll(async () => page.evaluate(() => window.__CUTROOM__!.previewStats().playhead)).toBeGreaterThan(0.4)
  await expect.poll(async () => page.evaluate((before) => window.__CUTROOM__!.previewDelta(before), beforeScrub), { timeout: 8_000 }).toBeGreaterThan(0.5)

  await page.getByTestId('play-pause').click()
  await page.waitForTimeout(500)
  const graph = await page.evaluate(() => window.__CUTROOM__!.audioGraph())
  expect(graph.connected).toBeTruthy()
  expect(graph.nodes).toBeGreaterThan(0)
  await page.getByTestId('play-pause').click()

  const sampleState = await page.evaluate(() => window.__CUTROOM__!.getState())
  const amber = sampleState.clips.find((clip) => clip.name === 'Amber Drift.mp4')
  const teal = sampleState.clips.find((clip) => clip.name === 'Teal Pulse.mp4')
  expect(amber && teal).toBeTruthy()

  await page.locator(`[data-testid="clip-${amber!.id}"]`).click()
  await page.getByTestId('jump-start').click()
  await page.waitForTimeout(300)
  await page.getByTestId('clip-volume').fill('0.25')
  await page.getByTestId('clip-mute').check()
  await page.getByTestId('clip-mute').uncheck()
  await page.getByTestId('mute-A1').click()
  await page.getByTestId('mute-A1').click()

  const beforeGrade = await page.evaluate(() => window.__CUTROOM__!.samplePreview())
  await page.getByTestId('brightness').fill('1.7')
  await expect.poll(async () => page.evaluate((before) => window.__CUTROOM__!.previewDelta(before), beforeGrade), { timeout: 8_000 }).toBeGreaterThan(1)

  const beforePreset = await page.evaluate(() => window.__CUTROOM__!.samplePreview())
  await page.getByTestId('preset-cool-noir').click()
  await expect.poll(async () => page.evaluate((before) => window.__CUTROOM__!.previewDelta(before), beforePreset), { timeout: 8_000 }).toBeGreaterThan(1)

  const beforeText = await page.evaluate(() => window.__CUTROOM__!.samplePreview())
  await page.getByTestId('add-text-clip').click()
  await page.getByTestId('text-content').fill('OVERLAY')
  await expect.poll(async () => page.evaluate((before) => window.__CUTROOM__!.previewDelta(before), beforeText), { timeout: 8_000 }).toBeGreaterThan(0.4)
  const textState = await page.evaluate(() => window.__CUTROOM__!.getState())
  expect(textState.clips.some((clip) => clip.text === 'OVERLAY')).toBeTruthy()

  await page.locator(`[data-testid="clip-${amber!.id}"]`).click()
  await page.getByTestId('transition-type').selectOption('wipe')
  await page.getByTestId('transition-duration').fill('0.7')
  const withTransition = await page.evaluate((id) => window.__CUTROOM__!.getState().clips.find((clip) => clip.id === id), amber!.id)
  expect(withTransition?.transition?.type).toBe('wipe')
  await page.getByTestId('timeline-ruler').click({ position: { x: 132 + 2.7 * 80, y: 10 } })
  await page.waitForTimeout(400)
  const transitionPreview = await page.evaluate(() => window.__CUTROOM__!.previewStats().mean)
  expect(transitionPreview).toBeGreaterThan(4)

  const firstClip = page.locator(`[data-testid="clip-${amber!.id}"]`)
  const clipBox = await firstClip.boundingBox()
  const laneBox = await laneV2.boundingBox()
  expect(clipBox && laneBox).toBeTruthy()
  await page.mouse.move(clipBox!.x + clipBox!.width / 2, clipBox!.y + clipBox!.height / 2)
  await page.mouse.down()
  await page.mouse.move(laneBox!.x + 160, laneBox!.y + 24, { steps: 10 })
  await page.mouse.up()
  const moved = await page.evaluate((id) => window.__CUTROOM__!.getState().clips.find((clip) => clip.id === id), amber!.id)
  expect(moved?.trackId).toBe('trk_v2')

  await page.locator(`[data-testid="clip-${teal!.id}"]`).click()
  const trim = page.getByTestId(`trim-end-${teal!.id}`)
  const trimBox = await trim.boundingBox()
  expect(trimBox).toBeTruthy()
  await page.mouse.move(trimBox!.x + 2, trimBox!.y + 8)
  await page.mouse.down()
  await page.mouse.move(trimBox!.x - 40, trimBox!.y + 8, { steps: 6 })
  await page.mouse.up()
  const trimmed = await page.evaluate((id) => window.__CUTROOM__!.getState().clips.find((clip) => clip.id === id), teal!.id)
  expect(trimmed!.duration).toBeLessThan(teal!.duration)

  await page.screenshot({ path: resolve(ARTIFACTS, 'editor-timeline-preview-inspector.png'), fullPage: true })
  await canvas.screenshot({ path: resolve(ARTIFACTS, 'preview-canvas.png') })

  await page.getByTestId('open-export').click()
  await page.getByTestId('export-resolution').selectOption('720p')
  await page.getByTestId('export-fps').selectOption('30')
  const downloadPromise = page.waitForEvent('download', { timeout: 180_000 })
  await page.getByTestId('export-start').click()
  const download = await downloadPromise
  await download.saveAs(EXPORT_PATH)

  const probe = execFileSync('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'stream=codec_type,codec_name,width,height',
    '-of',
    'json',
    EXPORT_PATH,
  ]).toString()
  const info = JSON.parse(probe) as { streams: { codec_type: string; codec_name: string; width?: number; height?: number }[] }
  const video = info.streams.find((stream) => stream.codec_type === 'video')
  const audio = info.streams.find((stream) => stream.codec_type === 'audio')
  expect(video?.codec_name).toBe('h264')
  expect(video?.width).toBe(1280)
  expect(video?.height).toBe(720)
  expect(audio?.codec_name).toBe('aac')

  const exported = readFileSync(EXPORT_PATH)
  expect(exported.subarray(4, 8).toString()).toBe('ftyp')

  const playable = await page.evaluate(async (bytes) => {
    const blob = new Blob([Uint8Array.from(bytes)], { type: 'video/mp4' })
    const url = URL.createObjectURL(blob)
    const videoEl = document.createElement('video')
    videoEl.src = url
    videoEl.muted = true
    await new Promise<void>((resolvePlay, reject) => {
      videoEl.onloadeddata = () => resolvePlay()
      videoEl.onerror = () => reject(new Error('exported mp4 failed to load'))
    })
    const duration = videoEl.duration
    URL.revokeObjectURL(url)
    return duration
  }, Array.from(exported))
  expect(playable).toBeGreaterThan(0.5)

  writeFileSync(resolve(ARTIFACTS, 'ffprobe.json'), probe)
  expect(consoleErrors, consoleErrors.join('\n')).toEqual([])
})
