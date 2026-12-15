// All analysis runs in a worker. Signals are downsampled to approximately 12 kHz.
export type Frame = {
  time: number
  hz: number
  level: number
  attack: boolean
  attackTime?: number
  bleed: boolean
  voice: boolean
}
export class Detector {
  private input = new Float32Array(768)
  private reference = new Float32Array(12000)
  private curve = new Float32Array(400)
  private high = 0
  private last = 0
  private envelope = 0
  private prevLevel = 0
  private lastAttack = -2
  private candidate = -2
  private warm = 0
  private active = false
  private lastPitch = 0
  floor = 0.002
  constructor(
    public rate: number,
    private algorithm: 'nsdf' | 'yin' = 'nsdf',
  ) {}
  // McLeod normalized square difference, or cumulative normalized difference for YIN.
  pitch(samples: Float32Array) {
    const n = samples.length,
      max = Math.min(Math.floor(n / 2), Math.ceil(this.rate / 64)),
      min = Math.floor(this.rate / 1100)
    let peak = 0,
      sum = 0
    const c = this.curve
    for (let lag = 1; lag <= max; lag++) {
      let xy = 0,
        xx = 0
      for (let i = 0; i < n - lag; i++) {
        const a = samples[i],
          b = samples[i + lag]
        xy += a * b
        xx += a * a + b * b
      }
      const diff = Math.max(0, xx - 2 * xy) / (n - lag)
      sum += diff
      c[lag] = this.algorithm === 'yin' ? 1 - (diff * lag) / (sum + 1e-10) : (2 * xy) / (xx + 1e-10)
      if (lag >= min) peak = Math.max(peak, c[lag])
    }
    for (let lag = min; lag < max; lag++) {
      const a = c[lag - 1],
        b = c[lag],
        d = c[lag + 1]
      if (b < Math.max(0.68, peak * 0.91) || b < a || b <= d) continue
      const hz = this.rate / (lag + (0.5 * (a - d)) / (a - 2 * b + d))
      return { hz, confidence: b }
    }
    return { hz: 0, confidence: 0 }
  }
  private leakage(delay: number) {
    const x = this.input,
      r = this.reference
    // Check nearby lags, including the guide tone, against what the app actually played.
    const end = r.length - Math.round((delay * this.rate) / 1000)
    let best = 0
    for (let lag = -Math.round(this.rate * 0.008); lag <= this.rate * 0.008; lag += 2) {
      const start = end - 384 - lag
      if (start < 0 || start + 384 > r.length) continue
      let ab = 0,
        aa = 0,
        bb = 0
      for (let i = 0; i < 384; i += 3) {
        const a = x[x.length - 384 + i],
          b = r[start + i]
        ab += a * b
        aa += a * a
        bb += b * b
      }
      if (bb > 1e-6) best = Math.max(best, Math.abs(ab) / Math.sqrt(aa * bb + 1e-12))
    }
    return best > 0.62
  }
  feed(
    mic: Float32Array,
    ref: Float32Array,
    end: number,
    delay: number,
    learn = false,
    guard = true,
  ): Frame {
    const x = this.input,
      r = this.reference
    x.copyWithin(0, mic.length)
    r.copyWithin(0, ref.length)
    r.set(ref, r.length - ref.length)
    let energy = 0
    for (let i = 0; i < mic.length; i++) {
      const v = mic[i]
      this.high = 0.969 * (this.high + v - this.last)
      this.last = v
      energy += this.high ** 2
      x[x.length - mic.length + i] = this.high
    }
    const level = Math.sqrt(energy / mic.length)
    if (learn) {
      this.floor = Math.max(0.00015, this.floor * 0.9 + level * 0.1)
    } else if (level < this.floor * 1.5)
      this.floor = Math.max(0.00015, this.floor * 0.997 + level * 0.003)
    const loud = level > Math.max(0.00065, this.floor * (this.active ? 1.65 : 2.15))
    const bleed = guard && loud && this.leakage(delay)
    const gated = loud && !bleed && !learn
    if (
      gated &&
      (level > this.envelope * 2.15 || (!this.active && level > this.prevLevel * 1.6)) &&
      end - this.lastAttack > 0.088
    )
      this.candidate = end
    this.envelope = Math.max(level * 0.7, this.envelope * 0.86 + level * 0.14)
    this.prevLevel = level
    this.active = gated
    this.warm = gated ? this.warm + 1 : 0
    const n = this.lastPitch && this.lastPitch < 125 ? 768 : 480
    const { hz, confidence } = gated ? this.pitch(x.subarray(x.length - n)) : { hz: 0, confidence: 0 }
    if (hz) this.lastPitch = hz
    const voice = !!hz && confidence > 0.69 && this.warm >= 3
    // Confirm attacks with a short burst of voicing or sustained unpitched speech energy.
    const attack =
      this.candidate > this.lastAttack &&
      end - this.candidate < 0.085 &&
      this.warm >= 3 &&
      (voice || (this.warm >= 5 && level > this.floor * 4))
    const attackTime = this.candidate - 0.005
    if (attack) this.lastAttack = end
    return {
      time: end - n / this.rate / 2,
      hz: voice ? hz : 0,
      level,
      attack,
      voice,
      bleed,
      ...(attack ? { attackTime } : {}),
    }
  }
}
