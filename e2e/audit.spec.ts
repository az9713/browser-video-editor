import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ARTIFACTS = resolve('e2e/artifacts')
const FRAMES = resolve(ARTIFACTS, 'frames.mp4')
const GRAY = resolve(ARTIFACTS, 'gray.mp4')
const NO_DURATION = resolve(ARTIFACTS, 'no-duration.webm')
const BROKEN = resolve(ARTIFACTS, 'broken.mp4')
const PX_PER_SECOND = 80
const LABEL_WIDTH = 132

const ffmpeg = (...args: string[]) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { maxBuffer: 1e8 })

test.beforeAll(() => {
  mkdirSync(ARTIFACTS, { recursive: true })
  const tone = ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=3']
  const h264 = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest']
  // Eight vertical bars show the frame number in binary.
  const bars = "nullsrc=size=640x360:rate=30:duration=3,geq=lum='16+219*mod(floor(N/pow(2,floor(X/80))),2)':cb=128:cr=128"
  ffmpeg('-f', 'lavfi', '-i', bars, ...tone, ...h264, FRAMES)
  ffmpeg('-f', 'lavfi', '-i', 'color=0xb0b0b0:size=640x360:rate=30:duration=3', ...tone, ...h264, GRAY)
  // A pipe cannot seek back to write the duration, as in a file from MediaRecorder.
  writeFileSync(NO_DURATION, ffmpeg('-i', FRAMES, '-c:v', 'libvpx', '-c:a', 'libopus', '-f', 'webm', 'pipe:1'))
  writeFileSync(BROKEN, 'not a video')
})

const state = (page: Page) => page.evaluate(() => window.__CUTROOM__!.getState())
const seek = async (page: Page, time: number) => {
  await page.getByTestId('timeline-ruler').click({ position: { x: LABEL_WIDTH + time * PX_PER_SECOND, y: 10 } })
}
const clipAt = (page: Page, index: number) => page.locator('.clip').nth(index)

async function start(page: Page, ...clips: [file: string, start: number][]) {
  await page.goto('/')
  await page.getByTestId('file-input').setInputFiles([...new Set(clips.map(([file]) => file))])
  for (const [index, [file, time]] of clips.entries()) {
    const name = file.split(/[\\/]/).at(-1)!
    await page.getByTestId(`media-${name}`).dragTo(page.getByTestId('lane-V1'), {
      targetPosition: { x: Math.max(1, time * PX_PER_SECOND), y: 20 },
    })
    await expect(page.locator('.clip')).toHaveCount(index + 1)
  }
}

async function drag(page: Page, testId: string, dx: number) {
  const box = (await page.getByTestId(testId).boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2, { steps: 60 })
  await page.mouse.up()
}

test('export shows each source frame once, and a failed export shows the reason', async ({ page }) => {
  await start(page, [FRAMES, 0])
  await page.getByTestId('open-export').click()
  await page.getByTestId('export-resolution').selectOption('480p')
  const download = page.waitForEvent('download')
  await page.getByTestId('export-start').click()
  const file = resolve(ARTIFACTS, 'export-frames.mp4')
  await (await download).saveAs(file)
  const pixels = ffmpeg('-i', file, '-vf', 'format=gray,scale=8:1:flags=area', '-f', 'rawvideo', 'pipe:1')
  const frames = Array.from({ length: pixels.length / 8 }, (_, frame) =>
    [...pixels.subarray(frame * 8, frame * 8 + 8)].reduce((sum, value, bit) => sum + (value > 128 ? 2 ** bit : 0), 0),
  )
  expect(frames).toEqual(Array.from({ length: 90 }, (_, frame) => frame))

  await page.evaluate(() => Reflect.deleteProperty(window, 'VideoEncoder'))
  await page.getByTestId('export-start').click()
  await expect(page.getByTestId('export-error')).toContainText('cannot encode video')
})

test('a crossfade keeps the brightness of equal clips, and a dip to black reaches black', async ({ page }) => {
  await start(page, [GRAY, 0], [GRAY, 3])
  await clipAt(page, 0).click({ position: { x: 40, y: 15 } })
  await page.getByTestId('transition-type').selectOption('crossfade')
  await page.getByTestId('transition-duration').fill('1')
  const expectSteady = async () => {
    for (const time of [1, 2.25, 2.5, 2.9, 3.2]) {
      await seek(page, time)
      await page.waitForTimeout(300)
      const { mean } = await page.evaluate(() => window.__CUTROOM__!.previewStats())
      expect(Math.abs(mean - 176), `at ${time} s`).toBeLessThan(3)
    }
  }
  await expectSteady()
  await page.getByTestId('transition-type').selectOption('dip-to-black')
  for (const [time, brightness] of [[2.25, 88], [2.5, 0], [2.75, 88]]) {
    await seek(page, time)
    await expect.poll(async () => Math.abs((await page.evaluate(() => window.__CUTROOM__!.previewStats())).mean - brightness)).toBeLessThan(3)
  }
  await page.getByTestId('transition-type').selectOption('crossfade')
  await clipAt(page, 1).hover({ position: { x: 100, y: 15 } })
  const box = (await clipAt(page, 1).boundingBox())!
  await page.mouse.down()
  await page.mouse.move(box.x + 100 - PX_PER_SECOND, box.y + 15, { steps: 8 })
  await page.mouse.up()
  expect((await state(page)).clips[1].start).toBeCloseTo(2, 1)
  await expectSteady()
})

test('fast scrubbing shows no blank picture', async ({ page }) => {
  await start(page, [GRAY, 0])
  const brightness = () => page.evaluate(() => window.__CUTROOM__!.previewStats().mean)
  await expect.poll(brightness).toBeGreaterThan(170) // The first frame is loaded.
  await page.evaluate(() => {
    const samples: number[] = []
    Object.assign(window, { samples })
    const sample = () => {
      samples.push(window.__CUTROOM__!.previewStats().mean)
      requestAnimationFrame(sample)
    }
    sample()
  })
  const ruler = (await page.getByTestId('timeline-ruler').boundingBox())!
  await page.mouse.move(ruler.x + LABEL_WIDTH + 8, ruler.y + 10)
  await page.mouse.down()
  for (let i = 0; i < 100; i += 1) {
    await page.mouse.move(ruler.x + LABEL_WIDTH + 8 + ((i * 37) % 220), ruler.y + 10)
    await page.waitForTimeout(12)
  }
  await page.mouse.up()
  const samples = await page.evaluate(() => (window as unknown as { samples: number[] }).samples)
  expect(samples.length).toBeGreaterThan(20)
  expect(samples.filter((mean) => mean < 170)).toEqual([])
})

test('undo and redo survive clicks, slider drags, and track buttons', async ({ page }) => {
  await start(page, [FRAMES, 1])
  const clip = clipAt(page, 0)
  await clip.click({ position: { x: 40, y: 15 } })
  await seek(page, 2)
  await page.getByTestId('split-clip').click()
  await page.getByTestId('undo').click()
  await clip.click({ position: { x: 40, y: 15 } })
  await page.getByTestId('redo').click()
  await expect(page.locator('.clip')).toHaveCount(2)
  await page.getByTestId('undo').click()

  await clip.click({ position: { x: 40, y: 15 } })
  await drag(page, 'brightness', 100)
  expect((await state(page)).clips[0].brightness).toBeGreaterThan(1.5)
  await page.getByTestId('mute-V1').click()
  await page.getByTestId('brightness').focus()
  await page.keyboard.press('Control+z')
  expect((await state(page)).clips[0].brightness).toBe(1)
  await expect(page.getByTestId('mute-V1')).toHaveAttribute('aria-pressed', 'true')

  const { id, start: clipStart, duration } = (await state(page)).clips[0]
  await drag(page, `trim-start-${id}`, -60)
  expect((await state(page)).clips[0]).toMatchObject({ start: clipStart, duration, inPoint: 0 })

  await page.getByTestId('exposure').fill('0.5')
  await expect(page.locator('.preset-row .active')).toHaveCount(0)

  await page.getByTestId('open-export').click()
  await page.keyboard.press('Delete')
  await expect(page.locator('.clip')).toHaveCount(1)
})

test('playback follows seeks, starts again at the end, and keeps the Space shortcut', async ({ page }) => {
  await start(page, [FRAMES, 0])
  await seek(page, 1.5)
  await page.getByTestId('play-pause').click()
  await expect.poll(async () => (await state(page)).playhead).toBeGreaterThan(1.8)
  await page.getByTestId('jump-start').click()
  expect((await state(page)).playhead).toBeLessThan(1)
  await expect.poll(async () => (await state(page)).playing, { timeout: 10_000 }).toBe(false)
  await expect(page.getByTestId('master-level')).toHaveText('0.000')

  await clipAt(page, 0).click({ position: { x: 40, y: 15 } })
  await page.getByTestId('brightness').click()
  await page.keyboard.press('Space')
  await expect(page.getByTestId('play-pause')).toHaveText('Pause')
  expect((await state(page)).playhead).toBeLessThan(1.5)
  await page.keyboard.press('Space')
  await expect(page.getByTestId('play-pause')).toHaveText('Play')
})

test('import keeps good files, finds missing durations, and accepts drops on a track', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('file-input').setInputFiles([BROKEN, NO_DURATION])
  await expect(page.getByTestId('status')).toHaveText('Imported 1 file. Could not read: broken.mp4')
  expect((await state(page)).media[0].duration).toBeCloseTo(3, 0)

  const drop = async (testId: string) => {
    const files = await page.evaluateHandle((base64) => {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
      const transfer = new DataTransfer()
      transfer.items.add(new File([bytes], 'dropped.mp4', { type: 'video/mp4' }))
      return transfer
    }, readFileSync(FRAMES).toString('base64'))
    await page.getByTestId(testId).dispatchEvent('drop', { dataTransfer: files })
  }
  await drop('lane-V1')
  await expect(page.locator('.clip')).toHaveCount(1)
  await drop('lane-A1')
  await expect(page.getByTestId('status')).toHaveText('Track A1 accepts audio clips only.')

  const guarded = await page.evaluate(() => {
    const dataTransfer = new DataTransfer()
    dataTransfer.items.add(new File(['x'], 'a.mp4'))
    const over = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer })
    document.querySelector('.monitor')!.dispatchEvent(over)
    const leave = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(leave)
    return [over.defaultPrevented, leave.defaultPrevented]
  })
  expect(guarded).toEqual([true, true])
})
