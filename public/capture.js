// Decimate into fixed-size batches. Keep correlation, pitch and game logic off the audio thread.
class Capture extends AudioWorkletProcessor {
  constructor(opts) {
    super()
    this.port.onmessage = (e) => {
      this.sink = e.data
    }
    this.step = Math.max(1, Math.round(sampleRate / 12000))
    this.size = Math.round(sampleRate / this.step / 100)
    this.mic = new Float32Array(this.size)
    this.ref = new Float32Array(this.size)
    this.index = this.count = this.sum = this.mix = 0
  }
  process(inputs) {
    const input = inputs[0]?.[0],
      ref = inputs[1] || []
    if (!input) return true
    for (let i = 0; i < input.length; i++) {
      this.sum += input[i]
      this.mix += ((ref[0]?.[i] || 0) + (ref[1]?.[i] ?? ref[0]?.[i] ?? 0)) / 2
      if (++this.count < this.step) continue
      this.mic[this.index] = this.sum / this.step
      this.ref[this.index] = this.mix / this.step
      this.sum = this.mix = this.count = 0
      if (++this.index === this.size) {
        this.sink?.postMessage({
          mic: this.mic,
          ref: this.ref,
          end: (currentFrame + i + 1) / sampleRate,
        })
        this.index = 0
      }
    }
    return true
  }
}
registerProcessor('encore-capture', Capture)
