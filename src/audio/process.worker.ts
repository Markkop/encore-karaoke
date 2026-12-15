import { Detector } from './analysis'
let delay = 0,
  learn = false,
  guard = true,
  detector: Detector
self.onmessage = ({ data }) => {
  if (data.port) {
    detector = new Detector(data.rate)
    data.port.onmessage = ({ data: frame }: MessageEvent) => {
      const result = detector.feed(frame.mic, frame.ref, frame.end, delay, learn, guard)
      self.postMessage({ ...result, peakTime: frame.end })
    }
  }
  if (data.reset) {
    const floor = detector.floor
    detector = new Detector(detector.rate)
    detector.floor = floor
  }
  if (data.delay !== undefined) delay = data.delay
  if (data.learn !== undefined) learn = data.learn
  if (data.guard !== undefined) guard = data.guard
}
