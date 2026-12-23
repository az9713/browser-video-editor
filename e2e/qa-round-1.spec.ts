import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const ARTIFACTS = resolve('e2e/artifacts')

function collectErrors(page: Page) {
  const consoleErrors: string[] = []
  page.on('pageerror', (error) => consoleErrors.push(error.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text())
  })
  return consoleErrors
}

async function loadSample(page: Page) {
  await page.goto('/')
  await page.getByTestId('load-sample').click()
  await expect(page.getByTestId('status')).toHaveText('Sample project loaded', { timeout: 120_000 })
}

async function assertPreviewContained(page: Page) {
  const canvasBox = await page.getByTestId('preview-canvas').boundingBox()
  const transportBox = await page.locator('.transport').boundingBox()
  const monitorBox = await page.locator('.monitor').boundingBox()
  expect(canvasBox && transportBox && monitorBox).toBeTruthy()
  expect(canvasBox!.width).toBeGreaterThan(200)
  expect(canvasBox!.height).toBeGreaterThan(110)
  expect(canvasBox!.y + canvasBox!.height).toBeLessThanOrEqual(transportBox!.y + 0.5)
  expect(canvasBox!.x).toBeGreaterThanOrEqual(monitorBox!.x - 0.5)
  expect(canvasBox!.y).toBeGreaterThanOrEqual(monitorBox!.y - 0.5)
  expect(canvasBox!.x + canvasBox!.width).toBeLessThanOrEqual(monitorBox!.x + monitorBox!.width + 0.5)
  expect(canvasBox!.y + canvasBox!.height).toBeLessThanOrEqual(monitorBox!.y + monitorBox!.height + 0.5)
}

async function assertCheckboxInline(page: Page, testId: string) {
  const checkbox = page.getByTestId(testId)
  const label = page.locator('label.check').filter({ has: checkbox })
  const checkBox = await checkbox.boundingBox()
  const labelBox = await label.boundingBox()
  expect(checkBox && labelBox).toBeTruthy()
  expect(checkBox!.x - labelBox!.x).toBeLessThan(16)
  expect(Math.abs(checkBox!.y + checkBox!.height / 2 - (labelBox!.y + labelBox!.height / 2))).toBeLessThan(6)
}

test.beforeAll(() => {
  mkdirSync(ARTIFACTS, { recursive: true })
})

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 1024, height: 768 },
  { width: 980, height: 768 },
  { width: 900, height: 800 },
  { width: 390, height: 844 },
]) {
  test(`preview canvas stays inside the monitor at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    const consoleErrors = collectErrors(page)
    await page.setViewportSize(viewport)
    await loadSample(page)
    await assertPreviewContained(page)
    if (viewport.width > 1024) {
      await assertCheckboxInline(page, 'clip-mute')
      await page.screenshot({
        path: resolve(ARTIFACTS, `qa-layout-${viewport.width}x${viewport.height}.png`),
        fullPage: true,
      })
    }
    expect(consoleErrors, consoleErrors.join('\n')).toEqual([])
  })
}

test('locked tracks ignore split, delete, trim, and inspector edits', async ({ page }) => {
  const consoleErrors = collectErrors(page)
  await loadSample(page)

  const sampleState = await page.evaluate(() => window.__CUTROOM__!.getState())
  const amber = sampleState.clips.find((clip) => clip.name === 'Amber Drift.mp4')
  expect(amber).toBeTruthy()
  await page.locator(`[data-testid="clip-${amber!.id}"]`).click()
  await page.getByTestId('lock-V1').click()
  await expect(page.getByTestId('clip-locked-hint')).toBeVisible()
  await expect(page.getByTestId('split-clip')).toBeDisabled()
  await expect(page.getByTestId('delete-clip')).toBeDisabled()
  await expect(page.getByTestId('clip-volume')).toBeDisabled()
  await expect(page.getByTestId('clip-mute')).toBeDisabled()

  await page.getByTestId('jump-start').click()
  await page.getByTestId('timeline-ruler').click({ position: { x: 132 + 1.2 * 80, y: 10 } })
  const lockedBefore = await page.evaluate(() => window.__CUTROOM__!.getState())
  await page.getByTestId('split-clip').click({ force: true })
  await page.getByTestId('delete-clip').click({ force: true })
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Delete')

  const trim = page.getByTestId(`trim-end-${amber!.id}`)
  const trimBox = await trim.boundingBox()
  expect(trimBox).toBeTruthy()
  await page.mouse.move(trimBox!.x + 2, trimBox!.y + 8)
  await page.mouse.down()
  await page.mouse.move(trimBox!.x - 40, trimBox!.y + 8, { steps: 6 })
  await page.mouse.up()

  await page.evaluate((id) => window.__CUTROOM__!.setClipGain(id, 0.15), amber!.id)
  await page.getByTestId('clip-mute').click({ force: true })
  await page.getByTestId('brightness').fill('1.8', { force: true })

  const lockedAfter = await page.evaluate((id) => {
    const state = window.__CUTROOM__!.getState()
    const clip = state.clips.find((item) => item.id === id)
    return { count: state.clips.length, clip }
  }, amber!.id)
  expect(lockedAfter.count).toBe(lockedBefore.clips.length)
  expect(lockedAfter.clip?.duration).toBe(amber!.duration)
  expect(lockedAfter.clip?.brightness).toBe(amber!.brightness)
  const lockedVolume = await page.getByTestId('clip-volume').inputValue()
  expect(lockedVolume).toBe('1')
  await expect(page.getByTestId('clip-mute')).not.toBeChecked()

  await page.getByTestId('lock-V1').click()
  await expect(page.getByTestId('split-clip')).toBeEnabled()
  await expect(page.getByTestId('clip-volume')).toBeEnabled()
  await page.getByTestId('clip-volume').fill('0.35')
  await expect(page.getByTestId('clip-volume')).toHaveValue('0.35')
  await page.getByTestId('timeline-ruler').click({ position: { x: 132 + 1.2 * 80, y: 10 } })
  await page.getByTestId('split-clip').click()
  await expect.poll(async () => (await page.evaluate(() => window.__CUTROOM__!.getState())).clips.length).toBe(
    lockedBefore.clips.length + 1,
  )
  expect(consoleErrors, consoleErrors.join('\n')).toEqual([])
})

test('empty timeline cannot export a blank MP4', async ({ page }) => {
  const consoleErrors = collectErrors(page)
  await page.goto('/')
  await page.getByTestId('open-export').click()
  await expect(page.getByTestId('export-dialog')).toBeVisible()
  await expect(page.getByTestId('export-empty-warning')).toHaveText(
    'Add at least one clip to the timeline before exporting.',
  )
  await expect(page.getByTestId('export-start')).toBeDisabled()
  await page.getByRole('button', { name: 'Close' }).click()

  await page.getByTestId('load-sample').click()
  await expect(page.getByTestId('status')).toHaveText('Sample project loaded', { timeout: 120_000 })
  await page.getByTestId('open-export').click()
  await expect(page.getByTestId('export-empty-warning')).toHaveCount(0)
  await expect(page.getByTestId('export-start')).toBeEnabled()
  await page.getByTestId('export-resolution').selectOption('480p')
  await page.getByTestId('export-fps').selectOption('24')
  const downloadPromise = page.waitForEvent('download', { timeout: 180_000 })
  await page.getByTestId('export-start').click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toContain('480p')
  await expect(page.getByTestId('status')).toHaveText('Exported 480p MP4', { timeout: 180_000 })
  expect(consoleErrors, consoleErrors.join('\n')).toEqual([])
})
