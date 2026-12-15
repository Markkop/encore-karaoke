import type { Cue } from '../song'
import type { Frame } from './analysis'
export const levels = { Casual: [100, 0.18], Normal: [65, 0.12], Expert: [35, 0.075] }
export type Difficulty = keyof typeof levels
export const midi = (hz: number) => 69 + 12 * Math.log2(hz / 440)
export function cents(hz: number, note: number, exact: boolean) {
  const dist = midi(hz) - note
  return 100 * (exact ? dist : dist - 12 * Math.round(dist / 12))
}
export type Breakdown = { line: number; value: number; hint: string }
export type Result = {
  score: number
  pitch: number | null
  rhythm: number | null
  coverage: number | null
  best: number
  lines: Breakdown[]
}
const percent = (n: number, d: number) => (d ? Math.round(Math.min(1, n / d) * 100) : null)
type Count = { credit: number; voiced: number; error: number; timing?: number }
export class Score {
  private next = 0
  private ticks = new Set<number>()
  private counts: Count[]
  private attacks: Cue[]
  private attackIndex = 0
  private indices: Map<Cue, number>
  private tolerance: number
  private window: number
  combo = 0
  best = 0
  judgment = ''
  judged = -10
  constructor(
    public cues: Cue[],
    difficulty: Difficulty,
    public exact: boolean,
  ) {
    ;[this.tolerance, this.window] = levels[difficulty]
    this.counts = cues.map(() => ({ credit: 0, voiced: 0, error: 0 }))
    this.attacks = cues.filter((c) => !c.pitch)
    this.indices = new Map(cues.map((c, i) => [c, i]))
  }
  private weight(c: Cue) {
    return c.pitch ? Math.max(1, Math.round((c.end - c.start) * 100)) : 25
  }
  private fraction(i: number) {
    return Math.min(1, this.counts[i].credit / this.weight(this.cues[i]))
  }
  feed(f: Frame) {
    const t = f.time
    if (f.attack && !f.bleed) {
      const a = f.attackTime ?? t
      while (
        this.attackIndex < this.attacks.length &&
        this.attacks[this.attackIndex].start < a - this.window
      )
        this.attackIndex++
      let index = this.attackIndex
      while (
        index + 1 < this.attacks.length &&
        Math.abs(a - this.attacks[index + 1].start) < Math.abs(a - this.attacks[index].start)
      )
        index++
      const cue = this.attacks[index]
      if (cue && Math.abs(a - cue.start) <= this.window) {
        const c = this.counts[this.indices.get(cue)!]
        c.timing = a - cue.start
        c.credit = 25 * (1 - 0.6 * (Math.abs(c.timing) / this.window) ** 2)
        this.attackIndex = index + 1
      }
    }
    while (this.next < this.cues.length && this.cues[this.next].end <= t) this.next++
    const n = this.cues[this.next]
    const tick = Math.round(t * 100)
    if (n?.pitch && t >= n.start && f.hz && !f.bleed && !this.ticks.has(tick)) {
      this.ticks.add(tick)
      const c = this.counts[this.next],
        err = cents(f.hz, n.pitch, this.exact)
      c.voiced++
      c.error += err
      c.credit += Math.max(0, Math.min(1, 1.3 - (Math.abs(err) / this.tolerance) * 0.85))
    }
    this.advance(t)
  }
  private finished = 0
  advance(t: number) {
    while (this.finished < this.cues.length && this.cues[this.finished].end + this.window < t) {
      const v = this.fraction(this.finished++)
      this.combo = v >= 0.45 ? this.combo + 1 : 0
      this.best = Math.max(this.best, this.combo)
      this.judgment = v >= 0.9 ? 'Perfect' : v >= 0.72 ? 'Great' : v >= 0.45 ? 'Good' : 'Miss'
      this.judged = t
    }
  }
  result(): Result {
    this.advance(Infinity)
    let possible = 0,
      voice = 0,
      pitch = 0,
      beats = 0,
      rhythm = 0
    const parts = new Map<
      number,
      { total: number; points: number; voiced: number; err: number; timing: number; notes: number }
    >()
    this.cues.forEach((n, i) => {
      const c = this.counts[i],
        w = this.weight(n),
        v = this.fraction(i) * w
      const line = parts.get(n.line) ?? { total: 0, points: 0, voiced: 0, err: 0, timing: 0, notes: 0 }
      line.points += v
      line.total += w
      if (n.pitch) {
        possible += w
        pitch += v
        voice += Math.min(w, c.voiced)
        line.voiced += c.voiced
        line.err += c.error
        line.notes += w
      } else {
        beats += w
        rhythm += v
        line.timing += c.timing ?? 0
      }
      parts.set(n.line, line)
    })
    return {
      score: percent(pitch + rhythm, possible + beats) ?? 0,
      pitch: percent(pitch, possible),
      rhythm: percent(rhythm, beats),
      coverage: percent(voice, possible),
      best: this.best,
      lines: Array.from(parts, ([line, c]) => ({
        line,
        value: percent(c.points, c.total)!,
        hint:
          c.points / c.total > 0.9
            ? 'Excellent'
            : c.notes
              ? c.voiced < c.notes * 0.6
                ? 'Hold longer'
                : c.err / c.voiced > 10
                  ? 'Sharp'
                  : c.err / c.voiced < -10
                    ? 'Flat'
                    : 'Steady the pitch'
              : c.timing > 0.02
                ? 'Late'
                : c.timing < -0.02
                  ? 'Early'
                  : 'Check rhythm',
      })),
    }
  }
}
