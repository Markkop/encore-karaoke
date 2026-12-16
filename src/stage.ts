import { type Engine } from './audio/engine'
import type { Cue } from './song'
import { midi, cents, levels } from './audio/score'
// Keep every pitch change, but label a lyric occurrence only once.
// Group by chart indices so repeated words and identical lines stay distinct.
export function wordSpans(cues: Cue[]) {
  const groups = new Map<string, Cue>()
  for (const cue of cues) {
    const key = cue.line + '/' + cue.word
    const span = groups.get(key)
    if (!span) groups.set(key, { ...cue })
    else {
      span.end = cue.end
      // Label below the lowest note of a run so later notes cannot obscure it.
      span.pitch = Math.min(span.pitch, cue.pitch)
    }
  }
  return [...groups.values()]
}
export function stage(canvas: HTMLCanvasElement, e: Engine) {
  const ctx = canvas.getContext('2d')!
  const labels = wordSpans(e.cues)
  const pitches = e.cues.filter((n) => n.pitch).map((n) => n.pitch)
  const low = pitches.length ? Math.min(...pitches) - 3 : 49,
    high = pitches.length ? Math.max(...pitches) + 3 : 71
  let w = 0,
    h = 0,
    d = 1
  function resize() {
    w = canvas.clientWidth
    h = canvas.clientHeight
    d = Math.min(2, window.devicePixelRatio)
    canvas.width = w * d
    canvas.height = h * d
    ctx.setTransform(d, 0, 0, d, 0, 0)
  }
  resize()
  const ro = new ResizeObserver(resize)
  ro.observe(canvas)
  function draw(t: number) {
    const x0 = w * 0.23,
      px = Math.max(72, w / 5.7),
      y = (p: number) => 16 + ((high - p) / (high - low)) * (h - 46)
    const x = (s: number) => x0 + (s - t) * px
    const tone = (p: number) => (p ? y(p) : h * 0.55)
    ctx.clearRect(0, 0, w, h)
    ctx.lineWidth = 1
    function line(x1: number, y1: number, x2: number, y2: number, color: string) {
      ctx.beginPath()
      ctx.moveTo(x1, y1)
      ctx.lineTo(x2, y2)
      ctx.strokeStyle = color
      ctx.stroke()
    }
    for (let p = Math.ceil(low); p <= high; p++) if (p % 2 === 0) line(0, y(p), w, y(p), '#ffffff0e')
    const song = e.item.song
    const tempo = song.tempo
    if (song.beats) {
      for (const b of song.beats) if (b >= t - 2 && b <= t + 5) line(x(b), 0, x(b), h, '#ffffff16')
    } else if (tempo) {
      const step = 60 / tempo.bpm,
        base = tempo.firstBeat
      for (let i = Math.floor((t - base - 2) / step); i * step + base < t + 5; i++)
        line(x(i * step + base), 0, x(i * step + base), h, i % 4 ? '#ffffff10' : '#ffffff26')
    }

    ctx.font = '500 13px "DM Sans Variable"'
    for (const cue of e.cues) {
      if (cue.end < t - 2) continue
      if (x(cue.start) > w) break
      const isCurrent = cue.start <= t && cue.end > t

      const width = Math.max((cue.end - cue.start) * px - 2, 3),
        left = x(cue.start),
        cy = tone(cue.pitch)
      ctx.fillStyle = cue.end < t ? '#635a73' : isCurrent ? '#ffdd75' : cue.pitch ? '#c4a4ff' : '#ff897c'
      ctx.beginPath()
      ctx.roundRect(left, cy - 5, width, 10, 5)
      ctx.fill()
    }
    ctx.fillStyle = '#dad5e3'
    for (const span of labels) {
      if (x(span.end) < 0) continue
      if (x(span.start) > w) break
      const width = (span.end - span.start) * px - 4
      const text = e.part.lines[span.line].words[span.word].text
      if (width >= Math.min(32, ctx.measureText(text).width * 0.85))
        ctx.fillText(text, x(span.start), tone(span.pitch) + 22, width)
    }
    line(x0, 0, x0, h, '#fff5d9')
    let last: undefined | [number, number]
    let index = e.cues.findIndex((c) => c.end > t - 2)
    if (index < 0) index = e.cues.length
    ctx.lineWidth = 3
    for (const f of e.trace) {
      if (!f.hz || f.time < t - 2) {
        last = undefined
        continue
      }
      let pitch = midi(f.hz)
      while (index < e.cues.length && e.cues[index].end <= f.time) index++
      const cue = e.cues[index]
      const target = cue && cue.start <= f.time ? cue.pitch : 0
      if (!e.config.exact) pitch += 12 * Math.round(((target || (low + high) / 2) - pitch) / 12)
      const a = x(f.time),
        b = y(pitch)
      const color =
        target && Math.abs(cents(f.hz, target, e.config.exact)) < levels[e.config.difficulty][0]
          ? '#8ef6bc'
          : '#fff3db'
      if (last && Math.abs(b - last[1]) < h * 0.3) line(last[0], last[1], a, b, color)
      last = [a, b]
    }
    if (last) {
      ctx.fillStyle = '#fff'
      ctx.beginPath()
      ctx.arc(...last, 5, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  return { draw, stop: () => ro.disconnect() }
}
