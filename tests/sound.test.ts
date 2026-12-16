import { expect, it } from 'vitest'
import { wordSpans } from '../src/stage'
import { Detector } from '../src/audio/analysis'
import { duration, interval, measure, ping, quietTime, pulseCount } from '../src/audio/sync'
it('labels each word once across pitches, including a short first note, and keeps repeated words', () => {
  const notes = [
    { line: 0, word: 0, pitch: 64, start: 0, end: 0.04 },
    { line: 0, word: 0, pitch: 60, start: 0.04, end: 0.4 },
    { line: 0, word: 1, pitch: 60, start: 0.4, end: 0.6 },
    { line: 1, word: 0, pitch: 60, start: 0.8, end: 1 },
  ]
  const labels = wordSpans(notes)
  expect(labels).toEqual([{ ...notes[0], pitch: 60, end: 0.4 }, notes[2], notes[3]])
  expect(notes[0].end).toBe(0.04)
})
function random() {
  let seed = 42
  return () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647 - 0.5
  }
}
it('measures speaker latency from reference sweeps through gain, noise, reflections and one missing pulse', () => {
  const noise = random()
  for (const rate of [11025, 12000]) {
    const ref = new Float32Array(Math.ceil(rate * duration('speakers')))
    const mic = Float32Array.from(ref, () => noise() * 0.004)
    const lag = Math.round(rate * 0.2374)
    for (let i = 0; i < pulseCount('speakers'); i++) {
      const start = Math.round((quietTime + i * interval) * rate)
      for (let j = 0; j < rate * 0.08; j++) {
        const sample = ping(j / rate)
        ref[start + j] = sample
        if (i !== 1) {
          mic[start + j + lag] -= 0.12 * sample
          mic[start + j + lag + 72] += 0.036 * sample
        }
      }
    }
    const result = measure('speakers', mic, ref, rate)
    expect(result.count).toBe(3)
    expect(result.delay).toBe(237)
    expect(measure('speakers', new Float32Array(ref.length), ref, rate).delay).toBeUndefined()
  }
})
it('fits headphone vocal timing with a missed beat and outlier and rejects inconsistent beats', () => {
  const rate = 12000
  function test(lags: number[]) {
    const mic = new Float32Array(duration('headphones') * rate)
    lags.forEach((lag, i) => {
      if (lag < 0) return
      const start = Math.round((quietTime + (i + 2) * interval + lag / 1000) * rate)
      for (let j = 0; j < 1200; j++) mic[start + j] = Math.sin(j / 9) * 0.018
    })
    return measure('headphones', mic, new Float32Array(mic.length), rate).delay
  }
  expect(test([120, 110, 130, -1, 390, 120])).toBe(120)
  expect(test([30, 110, 190, 270, 350, 430])).toBeUndefined()
  expect(test([])).toBeUndefined()
})
it('removes delayed speaker reflections and retains an overlapping singer even with the wrong initial delay', () => {
  const d = new Detector(12000)
  const randomSample = random()
  const backing = Float32Array.from(
    { length: 36000 },
    (_, i) =>
      0.07 * Math.sin((2 * Math.PI * 175 * i) / 12000) +
      0.04 * Math.sin((2 * Math.PI * 352 * i) / 12000) +
      randomSample() * 0.09,
  )
  let leaked = 0,
    sung = 0,
    wrong = 0
  for (let i = 0; i < 300; i++) {
    const mic = Float32Array.from({ length: 120 }, (_, j) => {
      const k = i * 120 + j
      return (
        (backing[k - 1749] ?? 0) * 0.42 +
        (backing[k - 1815] ?? 0) * 0.14 +
        randomSample() * 0.0003 +
        (i >= 120 && i < 230 ? 0.026 * Math.sin((2 * Math.PI * 280 * k) / 12000) : 0)
      )
    })
    const f = d.feed(mic, backing.subarray(i * 120, i * 120 + 120), (i + 1) / 100, 80)
    if ((i < 120 || i > 235) && (f.voice || f.attack)) leaked++
    if (i >= 125 && i < 230) {
      if (Math.abs(f.hz - 280) < 5) sung++
      else if (f.hz) wrong++
    }
  }
  expect(leaked).toBeLessThan(3)
  expect(sung).toBeGreaterThan(90)
  expect(wrong).toBeLessThan(4)
})
it('recognizes soft singing and separates it from moderate background sounds by sensitivity', () => {
  function count(preset: 'Soft voice' | 'Loud room') {
    const detector = new Detector(12000)
    let voiced = 0
    for (let i = 0; i < 80; i++) {
      const mic = Float32Array.from(
        { length: 120 },
        (_, j) => 0.0059 * Math.sin((2 * Math.PI * 250 * (120 * i + j)) / 12000),
      )
      if (detector.feed(mic, new Float32Array(120), (i + 1) / 100, 0, false, true, preset).voice)
        voiced++
    }
    return voiced
  }
  expect(count('Soft voice')).toBeGreaterThan(72)
  expect(count('Loud room')).toBe(0)
})
