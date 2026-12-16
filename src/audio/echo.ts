// Remove the app's own speaker output from the analysis channel only.
// Both inputs come from the same worklet, so their sample indices share a clock.
export class EchoFilter {
  private history: Float32Array
  private input = new Float32Array(480)
  private weights = new Float32Array(192)
  private saved = new Float32Array(192)
  private block = 0
  private refTime = 0
  private burst = 0
  private echoQuality = 0
  private pending = -1
  private lag = -1
  private firstTap = 0
  private trained = false
  private previous = 0
  private high = 0
  private maxLag: number

  constructor(private rate: number) {
    this.maxLag = Math.ceil(rate * 0.6)
    this.history = new Float32Array(this.maxLag + this.input.length + this.weights.length)
  }

  // Coarse search across the output history followed by single-sample refinement.
  // A difference signal gives transients more weight than repeating bass notes.
  private match(from: number, to: number, step: number, stride: number, whiten: number) {
    const r = this.history,
      x = this.input
    let peak = 0,
      lag = -1
    for (let offset = Math.max(0, from); offset <= Math.min(this.maxLag, to); offset += step) {
      const start = r.length - x.length - offset
      let xx = 0,
        rr = 0,
        xr = 0
      for (let i = 1; i < x.length; i += stride) {
        const a = x[i] - whiten * x[i - 1],
          b = r[start + i] - whiten * r[start + i - 1]
        xx += a * a
        rr += b * b
        xr += a * b
      }
      if (rr < 1e-7 || xx < 1e-9) continue
      const corr = Math.abs(xr) / Math.sqrt(xx * rr)
      if (corr > peak) {
        lag = offset
        peak = corr
      }
    }
    return { lag, peak }
  }

  // Replace mic with the residual when cancellation is useful. Return true
  // for music-dominated frames that should never count toward rhythm or pitch.
  process(mic: Float32Array, ref: Float32Array, delay: number, floor: number) {
    const r = this.history,
      n = mic.length,
      x = this.input
    r.copyWithin(0, n)
    x.copyWithin(0, n)
    x.set(mic, x.length - n)
    let energy = 0,
      reference = 0,
      output = 0
    for (let i = 0; i < n; i++) {
      this.high = 0.969 * (this.high + ref[i] - this.previous)
      this.previous = ref[i]
      r[r.length - n + i] = this.high
      energy += mic[i] * mic[i]
      output += this.high ** 2
    }
    this.block++
    if (output > 1e-8) this.refTime = this.maxLag + x.length
    else this.refTime -= n
    if (this.refTime <= 0 || energy < n * floor * floor * 2) {
      this.burst = 0
      return false
    }
    this.burst++
    const center = this.lag < 0 ? Math.round((delay * this.rate) / 1000) : this.lag
    const radius = this.lag < 0 ? Math.ceil(0.01 * this.rate) : 8
    let best = this.match(center - radius, center + radius, 1, 4, 0.35)
    // Reacquire a moved speaker or an uncalibrated wireless path. Reject
    // spurious matches by rechecking the candidate over the full window.
    if (
      (this.block % 9 === 0 || (this.lag < 0 && this.burst === 3)) &&
      (best.peak < 0.58 || this.echoQuality < 0.94)
    ) {
      const search = this.match(0, this.maxLag, 1, 6, 0.8)
      if (search.peak > 0.48) {
        const fine = this.match(search.lag - 3, search.lag + 3, 1, 1, 0.35)
        if (fine.peak > best.peak + 0.04 && (fine.peak > 0.8 || this.lag < 0)) best = fine
      }
    }
    const acquire = this.lag < 0 || Math.abs(best.lag - this.lag) > 8
    // Require consistent evidence before abandoning a learned room response.
    const confirmed =
      this.lag < 0 || !this.trained || Math.abs(best.lag - this.pending) <= 4 || best.peak > 0.975
    if (acquire) this.pending = best.lag
    if (
      acquire &&
      confirmed &&
      best.peak > 0.55 &&
      (best.peak > 0.94 || this.match(best.lag, best.lag, 1, 1, 0.9).peak > 0.67)
    ) {
      this.lag = best.lag
      this.firstTap = Math.max(0, this.lag - 12)
      this.weights.fill(0)
      this.trained = false
    }
    if (this.lag < 0) return false
    if (Math.abs(best.lag - this.lag) > 8) best = this.match(this.lag - 8, this.lag + 8, 1, 3, 0.35)
    const weights = this.weights,
      start = r.length - n - this.firstTap
    for (let i = 0; i < n; i++) reference += r[start + i] * r[start + i]
    if (reference < 1e-8) return false
    // Normalized least mean squares models the direct path and short
    // reflections. Freeze adaptation during double talk to protect a singer.
    const adapt = best.peak > 0.58
    const step = adapt ? (this.trained ? (best.peak > 0.9 ? 0.22 : 0.004) : 0.65) : 0
    if (step) this.saved.set(weights)
    let residual = 0,
      predicted = 0
    for (let i = 0; i < n; i++) {
      let estimate = 0,
        power = 1e-7
      const k = start + i
      for (let j = 0; j < weights.length; j++) {
        const sample = r[k - j]
        estimate += weights[j] * sample
        power += sample * sample
      }
      const err = mic[i] - estimate
      if (step) {
        const scale = (step * err) / power
        for (let j = 0; j < weights.length; j++) weights[j] += scale * r[k - j]
      }
      residual += err * err
      predicted += estimate * estimate
      mic[i] = err
    }
    // Do not let a newly entering voice alter an established room model.
    if (step && this.trained && residual > energy * 0.08 && this.echoQuality > 0.9) {
      weights.set(this.saved)
    } else this.echoQuality = 1 - residual / energy
    const learning = !this.trained && adapt
    if (adapt && residual < energy * 0.25) this.trained = true
    if (residual > energy * 1.25) {
      mic.set(x.subarray(x.length - n))
      if (predicted > energy * 4) {
        this.weights.fill(0)
        this.trained = false
      }
    }
    return (
      (learning && best.peak > 0.68) ||
      best.peak > 0.972 ||
      (best.peak > 0.52 && residual < Math.max(energy * 0.04, n * (floor * 1.7) ** 2))
    )
  }
}
