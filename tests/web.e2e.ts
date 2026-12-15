import { test, expect, type Page } from '@playwright/test'
import { zipSync, strToU8 } from 'fflate'
function wave() {
  const rate = 44100,
    samples = rate * 2
  const b = Buffer.alloc(samples * 2 + 44)
  b.write('RIFF')
  b.writeUInt32LE(b.length - 8, 4)
  b.write('WAVEfmt ', 8)
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(1, 22)
  b.writeUInt32LE(rate, 24)
  b.writeUInt32LE(rate * 2, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36)
  b.writeUInt32LE(samples * 2, 40)
  return b
}
function sample() {
  const s = {
    format: 'karaoke-song',
    version: 1,
    title: 'Test song',
    artist: 'Synthetic',
    audio: { backing: 'a.wav' },
    duration: 2,
    lyrics: [
      {
        id: 'test',
        label: 'Test',
        lines: [
          {
            words: [{ text: 'Test', start: 0.2 }],
            end: 1.8,
            notes: [{ start: 0.2, end: 1.8, pitch: 69, word: 0 }],
          },
        ],
      },
    ],
  }
  return {
    name: 'test.karaoke',
    mimeType: 'application/zip',
    buffer: Buffer.from(zipSync({ 'song.json': strToU8(JSON.stringify(s)), 'a.wav': wave() })),
  }
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const errors: string[] = []
test.beforeEach(async ({ page }) => {
  errors.length = 0
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (!['blob:', 'data:'].includes(new URL(r.url()).protocol) && r.method() !== 'GET')
      errors.push(r.method())
  })
  await page.goto(process.env.SITE || 'http://127.0.0.1:48137/')
})
test.afterEach(() => {
  expect(errors).toEqual([])
})
test('game, microphone capture, pause, result, reload, export, deletion', async ({ page }) => {
  await page.locator('input[type=file]').setInputFiles(sample())
  await button(page, 'Save song').click()
  await page.getByRole('button', { name: /^Game/ }).click()
  await button(page, 'Room check').click()
  // Chromium's fake microphone emits a periodic loud beep.
  await expect(page.getByText(/Room noise measured|Loud room detected/)).toBeVisible()
  await button(page, 'Start game').click()
  await button(page, 'Pause').click()
  await button(page, 'Play').click()
  await expect(page.getByText('Your performance')).toBeVisible({ timeout: 9000 })
  await button(page, 'Library').click()
  await page.reload()
  await page.getByText('Test song').click()
  await expect(page.getByText(/Past games/)).toBeVisible()
  const dl = page.waitForEvent('download')
  await button(page, 'Export song').click()
  expect((await dl).suggestedFilename()).toBe('Test song.karaoke')
  await button(page, 'Delete song').click()
  await button(page, 'Remove').click()
  await expect(page.getByText('Drop your first song here')).toBeVisible()
})
test('mobile, LRC, invalid package and maker', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 760 })
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'bad.zip', mimeType: 'application/zip', buffer: Buffer.from('oops') })
  await expect(page.getByRole('alert')).toBeVisible()
  await button(page, 'Close').click()
  await page.locator('input[type=file]').setInputFiles([
    { name: 'a.wav', mimeType: 'audio/wav', buffer: wave() },
    { name: 'a.lrc', mimeType: 'text/plain', buffer: Buffer.from('[00:00.1]One two') },
  ])
  await button(page, 'Play once').click()
  await button(page, 'Play').click()
  await expect(button(page, 'Pause')).toBeVisible()
  await button(page, 'Exit player').click()
  await page.getByText('Make a song').click()
  await expect(page.getByLabel('Agent prompt')).toHaveValue(/cross-correlation/)
  await page.locator('select').first().selectOption('2')
  await expect(page.getByLabel('Agent prompt')).toHaveValue(/Demucs/)
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(375)
})
for (const file of (process.env.LOCAL_PACKAGES || '').split(',').filter(Boolean)) {
  test('local import ' + file, async ({ page }) => {
    await page.locator('input[type=file]').setInputFiles(file)
    await button(page, 'Save song').click()
    const part = page.getByLabel('Vocal part')
    if (await part.count()) await part.selectOption('1')
    await page.getByRole('button', { name: /^Practice/ }).click()
    await button(page, 'Guide melody').click()
    await page.getByLabel('Jump to phrase').selectOption('3')
    await button(page, 'Play').click()
    await expect(button(page, 'Pause')).toBeVisible()
    await page.waitForTimeout(1900)
    await button(page, 'Loop phrase').click()
    await expect(button(page, 'Loop phrase')).toHaveAttribute('aria-pressed', 'true')
    await button(page, 'Pause').click()
    await button(page, 'Exit player').click()
  })
}
test('a synthetic A4 reaches the real worklet, detector and score', async ({ page }) => {
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const ac = new AudioContext()
      await ac.resume()
      const out = ac.createMediaStreamDestination()
      const osc = ac.createOscillator()
      osc.frequency.value = 440
      const gain = ac.createGain()
      gain.gain.setValueAtTime(0, ac.currentTime)
      gain.gain.setValueAtTime(0.15, ac.currentTime + 2)
      osc.connect(gain)
      gain.connect(out)
      osc.start()
      return out.stream
    }
  })
  await page.locator('input[type=file]').setInputFiles(sample())
  await button(page, 'Save song').click()
  await page.getByRole('button', { name: /^Game/ }).click()
  await button(page, 'Room check').click()
  await expect(page.getByText(/Room noise measured/)).toBeVisible()
  await button(page, 'Start game').click()
  await expect(page.getByText(/440 Hz/)).toBeVisible()
  await expect(page.getByText('Your performance')).toBeVisible({ timeout: 9000 })
  const score = await page.locator('dialog h1').innerText()
  expect(parseInt(score)).toBeGreaterThan(90)
})
test('backup contains playable packages and batch restore skips duplicates', async ({ page }) => {
  const file = sample()
  await page.locator('input[type=file]').setInputFiles([file, { ...file, name: 'copy.karaoke' }])
  await button(page, 'Save songs').click()
  await button(page, 'Settings').click()
  const dl = page.waitForEvent('download')
  await button(page, 'Export library').click()
  const path = await (await dl).path()
  const { unzipSync } = await import('fflate')
  const entries = unzipSync((await import('node:fs')).readFileSync(path))
  expect(Object.keys(entries)).toHaveLength(1)
  expect(unzipSync(Object.values(entries)[0])['a.wav'].length).toBe(wave().length)
})
