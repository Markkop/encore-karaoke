import { Detector, type Sensitivity } from './analysis'
import { Probe } from './sync'
let delay = 0,
  guard = true,
  sensitivity: Sensitivity = 'Auto',
  detector: Detector
let probe: Probe | undefined
let previousFloor = 0
self.onmessage = ({ data }) => {
  if (data.port) {
    detector = new Detector(data.rate)
    data.port.onmessage = ({ data: frame }: MessageEvent) => {
      const result = detector.feed(frame.mic, frame.ref, frame.end, delay, !!probe, guard, sensitivity)
      self.postMessage({ ...result, peakTime: frame.end })
      if (probe) {
        const measurement = probe.push(frame)
        if (measurement) {
          detector = new Detector(detector.rate)
          detector.floor =
            'floor' in measurement && measurement.floor <= 0.07 ? measurement.floor : previousFloor
          self.postMessage({ measurement, start: probe.start })
          probe = undefined
        }
      }
    }
  }
  if (data.check) {
    previousFloor = detector.floor
    probe = new Probe(data.check, data.start, detector.rate)
  }
  if (data.cancel && probe) {
    probe = undefined
    detector = new Detector(detector.rate)
    detector.floor = previousFloor
  }
  if (data.reset) {
    const floor = detector.floor
    detector = new Detector(detector.rate)
    detector.floor = floor
  }
  if (data.delay !== undefined) delay = data.delay
  if (data.guard !== undefined) guard = data.guard
  if (data.sensitivity) sensitivity = data.sensitivity
}
