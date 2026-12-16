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
test('guided sync measures an echo, saves sensitivity, and keeps the last good timing on failure', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  // Simulate a physical loopback through a delay node. Exercise the same worklet,
  // browser media stream, clock and detector used by the actual player.
  await page.evaluate(() => {
    const connect = AudioNode.prototype.connect
    let output: MediaStreamAudioDestinationNode
    AudioNode.prototype.connect = function (this: AudioNode, dest: AudioNode, ...args: number[]) {
      if (dest instanceof AudioDestinationNode && this instanceof GainNode) {
        const ac = this.context as AudioContext
        output = ac.createMediaStreamDestination()
        const delay = ac.createDelay(1)
        delay.delayTime.value = 0.18
        const level = ac.createGain()
        level.gain.value = 0.2
        connect.call(this, delay as never)
        delay.connect(level)
        level.connect(output)
        Object.assign(window, {
          mute: () => {
            level.gain.value = 0
          },
        })
      }
      return Reflect.apply(connect, this, [dest, ...args])
    } as typeof connect
    navigator.mediaDevices.getUserMedia = async () => output.stream
  })
  await page.locator('input[type=file]').setInputFiles(sample())
  await button(page, 'Save song').click()
  await page.getByRole('button', { name: /^Practice/ }).click()
  await button(page, 'Sync voice').click()
  await page.getByLabel('Mic sensitivity').selectOption('Soft voice')
  await button(page, 'Auto sync').click()
  await expect(page.getByText('Speakers synced')).toBeVisible({ timeout: 10500 })
  const current = () => page.evaluate(() => JSON.parse(localStorage.getItem('encore-mic-v1')!))
  const saved = await current()
  expect(saved.delay).toBeGreaterThanOrEqual(170)
  expect(saved.delay).toBeLessThan(260)
  expect(saved.sensitivity).toBe('Soft voice')
  await page.evaluate(() => (window as unknown as { mute: () => void }).mute())
  await button(page, 'Auto sync').click()
  await expect(page.getByRole('alert')).toContainText('timing is unchanged', { timeout: 10500 })
  expect(await current()).toEqual(saved)
  await button(page, 'Headphones').click()
  await button(page, 'Sync to beat').click()
  await button(page, 'Cancel check').click()
  await expect(page.getByRole('alert')).toHaveText('Sound check cancelled.')
  expect(await current()).toEqual(saved)
  expect(await page.locator('dialog').evaluate((d) => d.scrollWidth - d.clientWidth)).toBe(0)
})
test('headphone sync fits six vocal entrances against the audio clock', async ({ page }) => {
  await page.evaluate(() => {
    // Model a headphone user who sings short pulses in time with the last
    // six beats. None of the test signal itself reaches the microphone.
    let ac: AudioContext,
      input: MediaStreamAudioDestinationNode,
      count = 0
    const make = AudioContext.prototype.createGain
    AudioContext.prototype.createGain = function () {
      ac = this
      return make.call(this)
    }
    navigator.mediaDevices.getUserMedia = async () => {
      input = ac.createMediaStreamDestination()
      return input.stream
    }
    const original = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (when = 0, ...params: number[]) {
      Reflect.apply(original, this, [when, ...params])
      if (++count <= 2) return
      const voice = ac.createOscillator()
      const volume = ac.createGain()
      volume.gain.value = 0.08
      voice.frequency.value = 254
      voice.connect(volume).connect(input)
      voice.start(when + 0.135)
      voice.stop(when + 0.245)
    }
  })
  await page.locator('input[type=file]').setInputFiles(sample())
  await button(page, 'Save song').click()
  await page.getByRole('button', { name: /^Game/ }).click()
  await button(page, 'Headphones').click()
  await button(page, 'Sync to beat').click()
  await expect(page.getByText('Headphones synced')).toBeVisible({ timeout: 16500 })
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('encore-mic-v1')!))
  expect(saved.delay).toBeGreaterThanOrEqual(125)
  expect(saved.delay).toBeLessThan(215)
  await page.getByText('Fine-tune timing').click()
  await button(page, 'Voice earlier').click()
  const adjusted = await page.evaluate(() => JSON.parse(localStorage.getItem('encore-mic-v1')!))
  expect(adjusted.delay).toBe(saved.delay + 20)
})
