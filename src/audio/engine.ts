import type { Item, Part } from '../song'
import { targets } from '../song'
import { Score, type Difficulty, type Result } from './score'
import type { Frame, Sensitivity } from './analysis'
import { type Check, duration, ping, quietTime, pulseCount, pulseLength, interval } from './sync'
export type Mode = 'Sing' | 'Practice' | 'Game'
export type Settings = {
  delay: number
  echoDelay?: number
  synced?: 'speakers' | 'headphones' | 'manual'
  sensitivity: Sensitivity
  display: number
  exact: boolean
  guard: boolean
  difficulty: Difficulty
}
export const defaults: Settings = {
  delay: 80,
  sensitivity: 'Auto',
  display: 0,
  exact: false,
  guard: true,
  difficulty: 'Normal',
}
export const settingsKey = 'encore-mic-v1'
export function settings(): Settings {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(settingsKey) || '{}') }
  } catch {
    return { ...defaults }
  }
}
export class Engine {
  context: AudioContext
  private master: GainNode
  private guide: GainNode
  private source?: AudioBufferSourceNode
  private buffer?: AudioBuffer
  private mic?: MediaStream
  private worklet?: AudioWorkletNode
  private worker?: Worker
  private registered = false
  private anchor = 0
  private position = 0
  private voices: OscillatorNode[] = []
  private micSource?: MediaStreamAudioSourceNode
  private nextNote = 0
  private timer = 0
  private lastFrame = 0
  private acceptFrom = 0
  private ended = false
  private pending?: Promise<void>
  private disposed = false
  private testSources: AudioBufferSourceNode[] = []
  private measuring?: {
    start: number
    complete: (m: { delay?: number; floor?: number; error?: string }) => void
  }
  check?: { kind: Check; start: number }
  input?: Frame
  private clipUntil = 0
  get clipping() {
    return this.context.currentTime < this.clipUntil
  }
  cues: ReturnType<typeof targets>
  duration: number
  playing = false
  listening = false
  looping?: [number, number]
  score?: Score
  trace: Frame[] = []
  latest?: Frame
  level = 0
  guideOn = false
  onChange = () => {}
  onError = (_message: string) => {}
  onFinish = (_result?: Result) => {}
  constructor(
    public item: Item,
    public part: Part,
    public mode: Mode,
    public config: Settings,
  ) {
    this.cues = targets(part)
    this.duration = item.song.duration
    this.context = new AudioContext({ latencyHint: 'interactive' })
    this.master = this.context.createGain()
    this.master.gain.value = 0.8
    this.master.connect(this.context.destination)
    this.guide = this.context.createGain()
    this.guide.gain.value = 0
    this.guide.connect(this.master)
    this.context.onstatechange = () => {
      if (this.playing && this.context.state !== 'running')
        this.interrupt('Audio was interrupted. Resume to continue.')
    }
  }
  async unlock() {
    if (this.context.state !== 'running') await this.context.resume()
  }
  async load() {
    if (this.buffer) return
    this.pending ??= this.item.audio
      .arrayBuffer()
      .then((data) => this.context.decodeAudioData(data))
      .then((b) => {
        if (Math.abs(b.duration - this.duration) > 0.5) throw Error('Audio duration mismatch.')
        this.duration = b.duration
        this.buffer = b
      })
      .catch(() => {
        this.pending = undefined
        throw Error('Could not decode the backing. Check the audio format and duration.')
      })
    return this.pending
  }
  time(display = false) {
    if (!this.playing) return this.position
    let now = this.context.currentTime
    if (display) {
      const stamp = this.context.getOutputTimestamp?.()
      if (
        stamp?.performanceTime &&
        stamp.contextTime !== undefined &&
        Math.abs(performance.now() - stamp.performanceTime) < 300
      )
        now = stamp.contextTime + (performance.now() - stamp.performanceTime) / 1000
      else now -= (this.context.outputLatency || 0) + (this.context.baseLatency || 0)
      now += this.config.display / 1000
    }
    return Math.min(this.duration, now - this.anchor)
  }
  async start() {
    if (this.playing || this.disposed) return
    await this.unlock()
    await this.load()
    if (this.disposed || this.playing) return
    if (this.mode === 'Game' && !this.listening) throw Error('Enable the microphone for Game.')
    if (this.position >= this.duration) this.position = 0
    if (this.mode === 'Game' && !this.score)
      this.score = new Score(this.cues, this.config.difficulty, this.config.exact)
    this.ended = false
    const src = this.context.createBufferSource()
    src.buffer = this.buffer!
    src.connect(this.master)
    const intro = this.position === 0 && this.mode !== 'Sing' ? 2 : 0
    this.anchor = this.context.currentTime + 0.06 + intro - this.position
    src.start(this.anchor + this.position, this.position)
    this.source = src
    this.nextNote = this.cues.findIndex((n) => n.end > this.position)
    if (this.nextNote < 0) this.nextNote = this.cues.length
    this.trace = []
    this.latest = undefined
    this.acceptFrom = this.lastFrame = this.context.currentTime
    this.worker?.postMessage({ reset: true })
    this.playing = true
    this.tick()
    this.timer = window.setInterval(() => this.tick(), 50)
    this.onChange()
  }
  private tick() {
    if (!this.playing) return
    const t = this.context.currentTime - this.anchor
    if (this.mode === 'Game' && this.context.currentTime - this.lastFrame > 0.6) {
      this.interrupt('Microphone processing fell behind. Switched to Practice.')
      return
    }
    if (this.looping && t >= this.looping[1]) {
      this.seek(this.looping[0])
      return
    }
    while (this.nextNote < this.cues.length && this.cues[this.nextNote].start < t + 0.4) {
      const n = this.cues[this.nextNote++]
      if (n.pitch && n.end > t)
        this.tone(
          Math.max(this.anchor + Math.max(this.position, n.start), this.context.currentTime),
          this.anchor + n.end,
          440 * 2 ** ((n.pitch - 69) / 12),
          0.18,
          this.guide,
        )
    }
    if (t >= this.duration + Math.max(0.12, this.config.delay / 1000 + 0.09) && !this.ended) {
      this.ended = true
      this.pause()
      this.position = this.duration
      const result = this.score?.result()
      this.score = undefined
      this.onFinish(result)
    }
  }
  private tone(start: number, end: number, hz: number, volume: number, out: GainNode) {
    if (end - start < 0.005) return
    const o = this.context.createOscillator(),
      g = this.context.createGain()
    o.frequency.value = hz
    g.gain
      .setValueAtTime(0, start)
      .linearRampToValueAtTime(volume, Math.min(start + 0.012, (start + end) / 2))
      .setValueAtTime(volume, Math.max((start + end) / 2, end - 0.02))
      .linearRampToValueAtTime(0, end)
    o.connect(g)
    g.connect(out)
    o.start(start)
    o.stop(end)
    this.voices.push(o)
    o.onended = () => {
      o.disconnect()
      g.disconnect()
      this.voices = this.voices.filter((v) => v !== o)
    }
  }
  toggleGuide() {
    this.guideOn = !this.guideOn
    this.guide.gain.setTargetAtTime(this.guideOn ? 1 : 0, this.context.currentTime, 0.014)
    this.onChange()
  }
  pause() {
    this.position = Math.max(0, this.time())
    this.playing = false
    clearInterval(this.timer)
    this.source?.stop()
    this.source?.disconnect()
    this.source = undefined
    for (const o of this.voices) o.stop()
    this.voices = []
    this.onChange()
  }
  practice() {
    if (this.mode === 'Game') {
      this.mode = 'Practice'
      this.score = undefined
      this.onChange()
    }
  }
  seek(at: number) {
    const replay = this.playing
    this.practice()
    this.pause()
    this.position = Math.min(this.duration, Math.max(0, at))
    this.trace = []
    this.latest = undefined
    if (replay) this.start().catch((e) => this.onError(e.message))
    this.onChange()
  }
  interrupt(message: string) {
    this.pause()
    this.practice()
    this.onError(message)
  }
  update(config: Settings) {
    this.config = config
    this.worker?.postMessage({
      delay: config.echoDelay ?? config.delay,
      guard: config.guard,
      sensitivity: config.sensitivity,
    })
  }
  async enable() {
    await this.unlock()
    if (this.listening) return
    if (!navigator.mediaDevices?.getUserMedia || !this.context.audioWorklet)
      throw Error('Microphone access requires a supported browser on HTTPS.')
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
      video: false,
    })
    if (this.disposed) {
      stream.getTracks().forEach((t) => t.stop())
      return
    }
    this.mic = stream
    try {
      if (!this.registered) {
        await this.context.audioWorklet.addModule('/capture.js')
        this.registered = true
      }
      if (this.disposed) return
      const node = (this.worklet = new AudioWorkletNode(this.context, 'encore-capture', {
        numberOfInputs: 2,
        numberOfOutputs: 1,
        outputChannelCount: [1],
      }))
      const worker = (this.worker = new Worker(new URL('./process.worker.ts', import.meta.url), {
        type: 'module',
      }))
      const { port1, port2 } = new MessageChannel()
      const rate = this.context.sampleRate
      worker.postMessage(
        {
          port: port1,
          rate: rate / Math.max(1, Math.round(rate / 12000)),
          delay: this.config.echoDelay ?? this.config.delay,
          sensitivity: this.config.sensitivity,
          guard: this.config.guard,
        },
        [port1],
      )
      node.port.postMessage(port2, [port2])
      this.micSource = this.context.createMediaStreamSource(stream)
      this.micSource.connect(node, 0, 0)
      this.master.connect(node, 0, 1)
      node.connect(this.context.destination)
      stream.getTracks()[0].onended =
        worker.onerror =
        node.onprocessorerror =
          () => {
            this.interrupt('Microphone disconnected. Check the input and reconnect.')
            this.disable()
          }
      worker.onmessage = ({ data }) => {
        if (data.measurement) {
          if (this.measuring?.start === data.start) this.measuring?.complete(data.measurement)
        } else this.frame(data)
      }
      this.listening = true
      this.onChange()
    } catch (e) {
      this.disable()
      throw e
    }
  }
  private frame(f: Frame & { peakTime: number }) {
    this.input = f
    if (f.clipping) this.clipUntil = f.peakTime + 0.5
    this.level = Math.max(f.rawLevel ?? f.level, this.level * 0.87)
    if (!this.playing || f.peakTime < this.acceptFrom) return
    if (this.score && f.peakTime - this.lastFrame > 0.1) {
      this.interrupt('Microphone signal dropped out. Switched to Practice.')
      return
    }
    this.lastFrame = f.peakTime
    const shift = this.anchor + this.config.delay / 1000
    f.time -= shift
    if (f.attackTime !== undefined) f.attackTime -= shift
    this.trace.push(f)
    while (this.trace.length > 200) this.trace.shift()
    this.latest = f
    this.score?.feed(f)
  }
  async calibrate(kind: Check) {
    this.pause()
    await this.enable()
    if (!this.worker || this.disposed || this.measuring) throw Error('Microphone unavailable.')
    const start = this.context.currentTime + 0.25
    this.check = { kind, start }
    this.onChange()
    const rate = this.context.sampleRate
    const buffer = this.context.createBuffer(1, Math.ceil(rate * pulseLength), rate)
    const samples = buffer.getChannelData(0)
    for (let i = 0; i < samples.length; i++) samples[i] = ping(i / rate)
    for (let i = 0; i < pulseCount(kind); i++) {
      const source = this.context.createBufferSource()
      source.buffer = buffer
      source.connect(this.master)
      this.testSources.push(source)
      source.start(start + quietTime + interval * i)
    }
    const measurement = await new Promise<{ delay?: number; floor?: number; error?: string }>(
      (resolve) => {
        // Web Audio can progress more slowly than wall time under load.
        // Only fail an active measurement if the input or worker stalls.
        const deadline = start + duration(kind) + 2
        let lastInput = this.input
        let lastProgress = performance.now()
        const watchdog = window.setInterval(() => {
          if (this.input !== lastInput) {
            lastProgress = performance.now()
            lastInput = this.input
          }
          if (performance.now() - lastProgress > 3000 || this.context.currentTime > deadline)
            this.cancelCheck('Sound check interrupted. Check your microphone and retry.')
        }, 250)
        this.measuring = {
          start,
          complete: (m) => {
            clearInterval(watchdog)
            resolve(m)
          },
        }
        this.worker!.postMessage({ check: kind, start })
      },
    )
    this.measuring = undefined
    this.check = undefined
    this.stopTestSounds()
    this.onChange()
    if (measurement.error) throw Error(measurement.error)
    if (measurement.floor !== undefined && measurement.floor > 0.07)
      throw Error('Loud room detected. Reduce background noise and retry.')
    if (kind !== 'room' && measurement.delay === undefined)
      throw Error(
        kind === 'speakers'
          ? 'Could not hear consistent tones. Raise the speaker volume slightly or try Headphones. Your timing is unchanged.'
          : 'Keep the first two beats quiet, then say “ta” on six beats. Try again at a steady pace. Your timing is unchanged.',
      )
    return measurement.delay
  }
  private stopTestSounds() {
    for (const source of this.testSources) {
      source.stop()
      source.disconnect()
    }
    this.testSources = []
  }
  cancelCheck(message = 'Sound check cancelled.') {
    if (!this.measuring) return
    this.worker?.postMessage({ cancel: true })
    this.stopTestSounds()
    this.measuring.complete({ error: message })
  }
  disable() {
    this.cancelCheck()
    this.input = undefined
    this.clipUntil = 0
    this.mic?.getTracks().forEach((t) => t.stop())
    this.mic = undefined
    if (this.worklet) {
      this.master.disconnect(this.worklet)
      this.worklet.disconnect()
      this.worklet = undefined
    }
    this.micSource?.disconnect()
    this.micSource = undefined
    this.worker?.terminate()
    this.worker = undefined
    this.listening = false
    this.latest = undefined
    this.level = 0
    this.trace = []
    this.onChange()
  }
  close() {
    this.disposed = true
    this.pause()
    this.disable()
    this.context.close()
  }
}
