import { expect, it } from 'vitest'
import { Detector, type Frame } from '../src/audio/analysis'
import { Score, cents } from '../src/audio/score'
import { fromLrc, validate } from '../src/song'
const input = (hz: number, offset = 0, n = 480, amp = 0.1) =>
  Float32Array.from({ length: n }, (_, i) => {
    const t = (2 * Math.PI * (i + offset) * hz) / 12000
    return amp * (Math.sin(t) + 0.3 * Math.sin(2 * t) + 0.17 * Math.sin(3 * t))
  })
it('benchmarks both pitch algorithms on synthetic harmonics', () => {
  for (const method of ['nsdf', 'yin'] as const) {
    const d = new Detector(12000, method)
    let ok = 0
    const start = performance.now()
    for (let i = 0; i < 600; i++) {
      const hz = 70 * 2 ** ((i % 60) / 16)
      const estimate = d.pitch(input(hz, i)).hz
      if (estimate && Math.abs(1200 * Math.log2(estimate / hz)) < 50) ok++
    }
    console.log(method, ok, 'of 600 clean frames, ms per frame', (performance.now() - start) / 600)
    expect(ok).toBeGreaterThanOrEqual(570)
  }
})
function stream(signal: (i: number) => Float32Array, ref?: (i: number) => Float32Array) {
  const d = new Detector(12000)
  return Array.from({ length: 200 }, (_, i) =>
    d.feed(signal(i), ref?.(i) ?? new Float32Array(120), (i + 1) / 100, 80),
  )
}
it('rejects silence, short clicks, and correlated backing while keeping quiet notes', () => {
  const silent = () => new Float32Array(120)
  const clicks = stream((i) => (i % 10 ? silent() : input(330, 0, 120)))
  expect(clicks.some((f) => f.attack || f.hz)).toBe(false)
  const tone = (i: number) => input(220, i * 120, 120, 0.018)
  const quiet = stream(tone)
  expect(quiet.filter((f) => f.voice).length).toBeGreaterThan(180)
  expect(quiet.filter((f) => f.attack)).toHaveLength(1)
  const bleed = stream((i) => (i >= 8 ? tone(i - 8) : silent()), tone)
  expect(bleed.filter((f) => f.voice || f.attack).length).toBeLessThan(2)
})
it('matches rhythm attacks once, preserving syncopation', () => {
  const beats = [0.07, 0.38, 0.61, 0.96, 1.38, 1.75]
  const score = new Score(
    beats.map((start, i) => ({ start, end: start + 0.1, pitch: 0, word: i, line: 0 })),
    'Normal',
    false,
  )
  const frames = stream((i) =>
    beats.some((b) => i * 0.01 >= b && i * 0.01 < b + 0.11)
      ? input(310, i * 120, 120)
      : new Float32Array(120),
  )
  frames.forEach((f) => score.feed(f))
  expect(score.result().rhythm).toBeGreaterThan(97)
  expect(score.best).toBe(6)
})
it('gives identical scores at any render rate with missed draws and duplicated frames', () => {
  const frames = stream((i) => input(440, i * 120, 120))
  function score(hz: number) {
    const s = new Score([{ line: 0, start: 0.1, end: 1.9, pitch: 69, word: 0 }], 'Normal', true)
    const queue = [...frames]
    for (let j = 0; j < hz * 3; j++) {
      if (j % 5 === 0) continue
      while (queue.length && queue[0].time < j / hz) {
        const f: Frame = queue.shift()!
        s.feed(f)
        s.feed(f)
      }
    }
    return s.result()
  }
  expect(score(30)).toEqual(score(60))
  expect(score(60)).toEqual(score(120))
  expect(score(30).score).toBeGreaterThan(98)
  expect(cents(220, 69, false)).toBe(0)
  expect(cents(220, 69, true)).toBe(-1200)
})
it('reads enhanced words, rejects overlap and supports several timestamps', () => {
  const s = fromLrc('[ti:Test]\n[00:00.10]<00:00.10>one <00:00.70>two\n[00:02][00:06]repeat', 'a.wav', 9)
  expect(s.lyrics[0].lines).toHaveLength(3)
  expect(s.lyrics[0].lines[0].words[1].start).toBe(0.7)
  s.lyrics[0].lines[0].end = 3
  expect(() => validate(s)).toThrow(/overlaps/)
})
it('keeps stationary noise out of scores after calibration', () => {
  let state = 101
  const d = new Detector(12000)
  let hits = 0
  for (let i = 0; i < 1000; i++) {
    const noise = Float32Array.from({ length: 120 }, (_, j) => {
      state = (state * 16807) % 2147483647
      return (
        (state / 2147483647 - 0.5) * 0.012 +
        0.012 * Math.sin((2 * Math.PI * (i * 120 + j) * 100) / 12000)
      )
    })
    const f = d.feed(noise, new Float32Array(120), i * 0.01, 0, i < 120)
    if (i >= 120 && (f.voice || f.attack)) hits++
  }
  expect(hits).toBe(0)
})
it('finds quiet entrances and vibrato across 60 phrases at 10 dB signal-to-noise', () => {
  const detector = new Detector(12000),
    empty = new Float32Array(120)
  let phase = 0,
    seed = 3,
    hits = 0,
    voiced = 0,
    spurious = 0
  const onsets: number[] = []
  function noise() {
    seed = (seed * 16807) % 2147483647
    return (seed / 2147483647 - 0.5) * Math.sqrt(12) * 0.03 * 10 ** -0.5
  }
  for (let i = -120; i < 6000; i++) {
    const pos = (i + 200) % 100
    const pitch = 38 + (Math.floor(i / 100) % 36)
    const hz = 440 * 2 ** ((pitch - 69 + 0.26 * Math.sin((2 * Math.PI * 5 * i) / 100)) / 12)
    const active = i >= 0 && pos >= 10 && pos < 86
    const signal = Float32Array.from(empty, () => {
      phase += (2 * Math.PI * hz) / 12000
      const tone = 0.035 * (Math.sin(phase) + 0.57 * Math.sin(2 * phase) + 0.33 * Math.sin(3 * phase))
      return noise() + (active ? tone : 0)
    })
    const f = detector.feed(signal, empty, (i + 1) / 100, 0, i < 0)
    if (i < 0) continue
    if (pos >= 16 && pos < 86) {
      voiced++
      if (Math.abs(1200 * Math.log2(f.hz / hz)) < 50) hits++
    }
    if (!active && pos > 88 && f.hz) spurious++
    if (f.attack) onsets.push(f.attackTime!)
  }
  expect(hits / voiced).toBeGreaterThan(0.95)
  expect(spurious).toBe(0)
  expect(onsets).toHaveLength(60)
  onsets.forEach((time, i) => expect(Math.abs(time - i - 0.1)).toBeLessThan(0.08))
}, 20000)
