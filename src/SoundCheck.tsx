import { useEffect, useState, type ReactNode } from 'react'
import { Headphones, Mic, Volume2, AudioLines, Check } from 'lucide-react'
import { type Engine, type Settings } from './audio/engine'
import { type Check as CheckKind, quietTime, interval, duration } from './audio/sync'

export function meterValue(level: number) {
  return Math.max(0, Math.min(1, 1 + (20 * Math.log10(Math.max(level, 1e-6))) / 72))
}

type Controls = {
  engine: Engine
  busy: boolean
  level: number
  configure: (changes: Partial<Settings>) => void
  check: (kind: CheckKind) => void
  clear: () => void
  alerts: ReactNode
}

export function SoundCheck({ engine: e, busy, level, configure, check, clear, alerts }: Controls) {
  const cfg = e.config
  const [route, choose] = useState<'speakers' | 'headphones'>(
    cfg.synced === 'headphones' ? 'headphones' : 'speakers',
  )
  const [elapsed, set] = useState(0)
  const test = e.check
  useEffect(() => {
    if (!test) {
      set(0)
      return
    }
    const timer = window.setInterval(() => set(Math.max(0, e.context.currentTime - test.start)), 40)
    return () => clearInterval(timer)
  }, [e, test])
  const beat = Math.floor((elapsed - quietTime) / interval)
  const status = !e.listening
    ? 'Mic off'
    : e.clipping
      ? 'Too loud · back up'
      : e.input?.voice
        ? 'Voice detected'
        : level < 0.001
          ? 'Quiet'
          : 'Input detected'
  const prompt =
    beat < 0 || test?.kind === 'room'
      ? 'Measuring the room · stay quiet'
      : test?.kind === 'speakers'
        ? 'Listening for tone ' + Math.min(beat + 1, 4) + ' of 4'
        : beat < 2
          ? 'Listen · ' + (beat + 1) + ' of 2'
          : 'Say “ta” · ' + Math.min(beat - 1, 6) + ' of 6'
  return (
    <>
      <section className="sound-check">
        <div className="row spread">
          <b>Voice sync</b>
          {cfg.synced && (
            <small className="row">
              <Check />
              {cfg.synced === 'manual'
                ? 'Adjusted'
                : cfg.synced === 'speakers'
                  ? 'Speakers synced'
                  : 'Headphones synced'}
            </small>
          )}
        </div>
        <div className="sync-path">
          <button
            disabled={busy}
            aria-pressed={route === 'speakers'}
            onClick={() => {
              choose('speakers')
              clear()
            }}
          >
            <Volume2 />
            Speakers
          </button>
          <button
            disabled={busy}
            aria-pressed={route === 'headphones'}
            onClick={() => {
              choose('headphones')
              clear()
            }}
          >
            <Headphones />
            Headphones
          </button>
        </div>
        {test ? (
          <div className="test-progress">
            <strong aria-live="polite">{prompt}</strong>
            <progress aria-label="Sound check progress" value={elapsed} max={duration(test.kind)} />
            <button onClick={() => e.cancelCheck()}>Cancel check</button>
          </div>
        ) : (
          <>
            <p>
              {route === 'speakers'
                ? 'Stay quiet while four tones play through your speakers. We’ll measure how long they take to reach your mic.'
                : 'Listen for two beats, then say “ta” along with the next six. Keep a steady rhythm to match scoring to your voice.'}
            </p>
            <button disabled={busy} className="sync-action" onClick={() => check(route)}>
              <AudioLines />
              {route === 'speakers' ? 'Auto sync' : 'Sync to beat'}
            </button>
          </>
        )}
        <div className="check-messages" aria-live="polite">
          {alerts}
        </div>
      </section>
      <section className="mic-check">
        <div className="row spread">
          <b>Mic sensitivity</b>
          <small>{status}</small>
        </div>
        <meter aria-label="Microphone level" min={0} max={1} value={meterValue(level)} />
        <div className="row">
          <select
            aria-label="Mic sensitivity"
            disabled={busy}
            value={cfg.sensitivity}
            onChange={(ev) => configure({ sensitivity: ev.target.value as Settings['sensitivity'] })}
          >
            <option>Auto</option>
            <option>Soft voice</option>
            <option>Loud room</option>
          </select>
          <button disabled={busy} onClick={() => check('room')}>
            <Mic />
            Room check
          </button>
        </div>
        <small>
          {cfg.sensitivity === 'Soft voice'
            ? 'Picks up quieter notes. Use headphones if the music leaks in.'
            : cfg.sensitivity === 'Loud room'
              ? 'Ignores more background sound. Sing close to the mic.'
              : 'Stay quiet for Room check, then sing a note to test your mic.'}
        </small>
        <label className="guard">
          <input
            type="checkbox"
            disabled={busy}
            checked={cfg.guard}
            onChange={(ev) => configure({ guard: ev.target.checked })}
          />
          Filter backing music and guide
        </label>
      </section>
      <details className="adjustments">
        <summary>Fine-tune timing</summary>
        <small>
          If your trace looks late, move it earlier. Voice sync affects scoring. Lyrics advance only
          moves the display.
        </small>
        <div className="row">
          <button
            disabled={busy || cfg.delay >= 600}
            onClick={() => configure({ delay: Math.min(600, cfg.delay + 20), synced: 'manual' })}
          >
            Voice earlier
          </button>
          <button
            disabled={busy || cfg.delay <= 0}
            onClick={() => configure({ delay: Math.max(0, cfg.delay - 20), synced: 'manual' })}
          >
            Voice later
          </button>
        </div>
        {(['delay', 'display'] as const).map((k) => (
          <label key={k}>
            {k === 'delay' ? 'Mic delay' : 'Lyrics advance'} · {cfg[k]} ms
            <input
              type="range"
              min={k === 'delay' ? 0 : -500}
              max={k === 'delay' ? 600 : 500}
              step={1}
              value={cfg[k]}
              disabled={busy}
              onChange={(ev) =>
                configure(
                  k === 'delay'
                    ? { delay: +ev.target.value, synced: 'manual' }
                    : { display: +ev.target.value },
                )
              }
            />
          </label>
        ))}
      </details>
    </>
  )
}
