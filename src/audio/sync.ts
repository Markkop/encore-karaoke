export type Check = 'room' | 'speakers' | 'headphones'
export const interval = 0.76
export const quietTime = 1.2
export const pulseLength = 0.065
export function pulseCount(kind: Check) {
  return kind === 'headphones' ? 8 : kind === 'speakers' ? 4 : 0
}
export function duration(kind: Check) {
  return quietTime + pulseCount(kind) * interval
}

// A short frequency sweep gives a distinctive correlation peak even when
// the speaker response is uneven. Window the ends to avoid sharp clicks.
export function ping(t: number) {
  const u = t / pulseLength
  if (u < 0 || u >= 1) return 0
  return 0.32 * Math.sin(Math.PI * u) ** 2 * Math.sin(2 * Math.PI * t * (430 + u * 1200))
}
function median(values: number[]) {
  const a = values.slice().sort((a, b) => a - b)
  return (a[Math.floor(a.length / 2)] + a[Math.floor((a.length - 1) / 2)]) / 2
}
export function consensus(values: number[], kind: Check) {
  const min = kind === 'speakers' ? 3 : 4
  const tolerance = kind === 'speakers' ? 10 : 55
  const center = median(values)
  const inliers = values.filter((n) => Math.abs(n - center) <= tolerance)
  if (inliers.length < min) return undefined
  return Math.round(Math.max(0, Math.min(600, median(inliers))))
}

// Search only the mic response following this pulse. Check the actual output
// rather than assuming it was rendered at the scheduled sample.
function matchPulse(mic: Float32Array, ref: Float32Array, at: number, rate: number, floor: number) {
  const count = Math.round(rate * pulseLength)
  let power = 0,
    energy = 0
  for (let j = 0; j < count; j++) {
    power += ref[at + j] ** 2
    energy += mic[at + j] ** 2
  }
  if (power < 0.001) return
  let best = 0.38,
    offset: number | undefined
  for (let lag = 0; lag <= rate * 0.6; lag++) {
    const pos = at + lag
    if (energy > count * Math.max(1e-8, floor * floor * 1.3)) {
      let dot = 0
      for (let j = 0; j < count; j++) dot += mic[pos + j] * ref[at + j]
      const corr = Math.abs(dot) / Math.sqrt(power * energy)
      if (corr > best) {
        best = corr
        offset = lag
      }
    }
    energy += mic[pos + count] ** 2 - mic[pos] ** 2
  }
  if (offset !== undefined) return (offset * 1000) / rate
}

function windows(mic: Float32Array, rate: number) {
  const out: number[] = []
  const size = Math.round(rate * 0.005)
  for (let i = 0; i + size <= mic.length; i += size) {
    let energy = 0
    for (let j = 0; j < size; j++) energy += mic[i + j] ** 2
    out.push(Math.sqrt(energy / size))
  }
  return { out, step: size / rate }
}

// Analyze only a few seconds in the worker. No mic samples leave it.
export function measure(kind: Check, mic: Float32Array, ref: Float32Array, rate: number) {
  const { out, step } = windows(mic, rate)
  const noise = out
    .slice(Math.ceil(0.2 / step), Math.floor((quietTime - 0.08) / step))
    .sort((a, b) => a - b)
  const floor = Math.max(0.00005, noise[Math.floor(noise.length * 0.65)])
  const offsets: number[] = []
  if (kind === 'speakers') {
    for (let i = 0; i < pulseCount(kind); i++) {
      const lag = matchPulse(mic, ref, Math.round((quietTime + i * interval) * rate), rate, floor)
      if (lag !== undefined) offsets.push(lag)
    }
  } else if (kind === 'headphones') {
    // Two count-in beats, then six short syllables. Allow modest anticipation.
    const silent = out.slice(
      Math.ceil(quietTime / step),
      Math.floor((quietTime + interval * 2 - 0.12) / step),
    )
    const threshold = Math.max(0.00045, 3 * floor, Math.max(...silent) * 1.3)
    for (let i = 2; i < pulseCount(kind); i++) {
      const beat = quietTime + i * interval
      for (let j = Math.round((beat - 0.09) / step); j * step <= beat + 0.6; j++) {
        if (out[j] > threshold && out[j + 1] > threshold && out[j + 2] > threshold) {
          offsets.push((j * step - beat) * 1000)
          break
        }
      }
    }
  }
  return { floor, delay: consensus(offsets, kind), count: offsets.length }
}

export class Probe {
  private mic: Float32Array
  private ref: Float32Array
  private received = 0
  constructor(
    readonly kind: Check,
    readonly start: number,
    readonly rate: number,
  ) {
    this.mic = new Float32Array(Math.ceil(duration(kind) * rate))
    this.ref = new Float32Array(this.mic.length)
  }
  push(frame: { end: number; mic: Float32Array; ref: Float32Array }) {
    const end = Math.round((frame.end - this.start) * this.rate)
    if (end <= 0) return
    const from = end - frame.mic.length
    const start = Math.max(0, from)
    const count = Math.min(end, this.mic.length) - start
    if (count > 0) {
      this.received += count
      this.mic.set(frame.mic.subarray(start - from, start - from + count), start)
      this.ref.set(frame.ref.subarray(start - from, start - from + count), start)
    }
    if (end >= this.mic.length) {
      if (this.received < this.mic.length * 0.97)
        return { error: 'Microphone interrupted. Try the check again.' }
      return measure(this.kind, this.mic, this.ref, this.rate)
    }
  }
}
