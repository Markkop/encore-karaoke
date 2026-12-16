import { useEffect, useRef, useState, useMemo } from 'react'
import {
  ArrowLeft,
  Play,
  Pause,
  Mic,
  MicOff,
  Settings2,
  Repeat,
  RotateCcw,
  Music2,
  Maximize,
  ChevronRight,
} from 'lucide-react'
import { type Item, first, phrase, clock } from './song'
import { type Mode, Engine, settings, settingsKey, type Settings } from './audio/engine'
import { levels, type Result } from './audio/score'
import { saveRun } from './library'
import { stage } from './stage'
import { Modal, message } from './ui'
import { SoundCheck, meterValue } from './SoundCheck'
import './player.css'
type Props = { item: Item; part: number; mode: Mode; temporary: boolean; exit: () => void }
export function Player({ item, part, mode, temporary, exit }: Props) {
  const [engine, set] = useState<Engine>()
  const [error, warn] = useState(''),
    [setup, show] = useState(mode === 'Game'),
    [busy, wait] = useState(false),
    [result, finish] = useState<Result>(),
    [time, update] = useState(0),
    [level, meter] = useState(0),
    [notice, say] = useState('')
  const [, tick] = useState(0)
  const canvas = useRef<HTMLCanvasElement>(null),
    page = useRef<HTMLDivElement>(null)
  const voice = item.song.lyrics[part]
  const lines = voice.lines
  const options = useMemo(
    () =>
      lines.map((l, i) => (
        <option key={i} value={i}>
          {clock(first(l))} · {l.section} {phrase(l)}
        </option>
      )),
    [lines],
  )
  const index = Math.min(
    lines.length - 1,
    Math.max(
      0,
      lines.findLastIndex((l) => first(l) <= time),
    ),
  )
  const current = time > lines[index].end && index + 1 < lines.length ? index + 1 : index
  const line = lines[current],
    next = lines[current + 1],
    until = first(line) - time
  const e = engine!
  async function run(fn: () => Promise<unknown>) {
    if (busy) return
    wait(true)
    warn('')
    say('')
    try {
      await fn()
    } catch (err) {
      warn(
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Microphone permission denied. Allow access in your browser or use Sing.'
          : message(err),
      )
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    const audio = new Engine(item, voice, mode, settings())
    set(audio)
    audio.onChange = () => tick((n) => n + 1)
    audio.onError = warn
    audio.onFinish = (r) => {
      if (!r) return
      finish(r)
      audio.disable()
      const cfg = audio.config
      if (!temporary)
        saveRun({
          id: item.id,
          key: crypto.randomUUID(),
          date: Date.now(),
          difficulty: cfg.difficulty + (cfg.exact ? ' · exact' : ' · any octave'),
          part: voice.id,
          result: r,
        }).catch(() => warn('Could not save this score.'))
    }
    function hidden() {
      if (document.hidden) {
        if (audio.playing) audio.pause()
        if (audio.listening) {
          audio.disable()
          warn('Microphone stopped while the page was hidden. Reconnect to continue.')
        }
      }
    }
    function changed() {
      if (audio.listening) {
        audio.interrupt('Audio devices changed. Select Sync voice to check the new setup.')
        audio.disable()
      }
    }
    document.addEventListener('visibilitychange', hidden)
    navigator.mediaDevices?.addEventListener('devicechange', changed)
    window.addEventListener('pagehide', hidden)
    return () => {
      audio.close()
      document.removeEventListener('visibilitychange', hidden)
      navigator.mediaDevices?.removeEventListener('devicechange', changed)
      window.removeEventListener('pagehide', hidden)
    }
  }, [item, voice, mode, temporary])
  const lane = engine && e.mode !== 'Sing' && e.cues.length > 0
  useEffect(() => {
    if (!engine) return
    const view = lane && canvas.current ? stage(canvas.current, e) : undefined
    let id = 0,
      last = -Infinity,
      ui = -Infinity
    function draw(now: number) {
      if (now - last >= 15) {
        const t = e.time(true)
        if (e.playing || now - last > 100 || last === -Infinity) {
          view?.draw(t)
          last = now
        }
        if (now - ui > 31) {
          update(t)
          meter(e.level)
          ui = now
        }
      }
      id = requestAnimationFrame(draw)
    }
    id = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(id)
      view?.stop()
    }
  }, [engine, lane])
  function toggle() {
    if (e.playing) e.pause()
    else if (e.mode === 'Game' && !e.listening) show(true)
    else run(() => e.start())
  }
  useEffect(() => {
    function key(k: KeyboardEvent) {
      if (
        !engine ||
        setup ||
        result ||
        k.repeat ||
        (k.target as HTMLElement).matches('input, select, button')
      )
        return
      if (k.code === 'Space') {
        k.preventDefault()
        toggle()
      }
      if (k.key === 'ArrowLeft' || k.key === 'ArrowRight')
        e.seek(e.time() + (k.key === 'ArrowLeft' ? -5 : 5))
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  if (!engine) return null
  function configure(p: Partial<Settings>) {
    const cfg = { ...e.config, ...p }
    e.update(cfg)
    tick((n) => n + 1)
    try {
      localStorage.setItem(settingsKey, JSON.stringify(cfg))
    } catch {
      warn('Settings will last for this session.')
    }
  }
  const cfg = e.config
  function jump(i: number, loop = false) {
    const at = Math.max(0, first(lines[i]) - 1.5)
    e.looping = loop ? [at, Math.min(e.duration, lines[i].end + 0.35)] : undefined
    e.seek(at)
  }
  function replay() {
    finish(undefined)
    e.seek(0)
    e.mode = 'Game'
    show(true)
  }
  const heading = (
    <div className="row spread player-heading">
      <button className="icon" aria-label="Exit player" onClick={exit}>
        <ArrowLeft />
      </button>
      <div className="title">
        <b>{item.song.title}</b>
        <small>
          {item.song.artist} · {e.mode} · {voice.label}
        </small>
      </div>
      <div className="row">
        {e.mode !== 'Sing' && (
          <button
            className="sync-button"
            title="Sound check and audio settings"
            disabled={busy}
            onClick={() => {
              e.pause()
              say('')
              warn('')
              show(true)
            }}
          >
            <Settings2 /> Sync voice
          </button>
        )}
        <button
          className="icon"
          aria-label="Fullscreen"
          onClick={() =>
            run(async () =>
              document.fullscreenElement ? document.exitFullscreen() : page.current!.requestFullscreen(),
            )
          }
        >
          <Maximize />
        </button>
      </div>
    </div>
  )
  const alerts = (
    <>
      {error && <p role="alert">{error}</p>}
      {notice && <p>{notice}</p>}
    </>
  )
  return (
    <div className="player" ref={page}>
      {heading}
      <div className="performance">
        <div className="row spread status">
          <span>
            {line.section || 'Lead'} {until > 1 && ' · In ' + Math.ceil(until) + 's'}
          </span>
          {e.listening && (
            <span className="row">
              <Mic /> <meter min={0} max={1} value={meterValue(level)} />{' '}
              {e.clipping
                ? 'Clipping'
                : e.latest?.bleed
                  ? 'Music filtered'
                  : e.latest?.hz
                    ? Math.round(e.latest.hz) + ' Hz'
                    : ''}
            </span>
          )}
          {e.score && (
            <b>
              {time - e.score.judged < 1 ? e.score.judgment : ''} × {e.score.combo}
            </b>
          )}
        </div>
        {lane && (
          <canvas
            ref={canvas}
            aria-label="Pitch lane. Gold is the current note. Coral marks rhythm cues."
          />
        )}
        <div className="lyrics">
          <h1>
            {line.words.map((word, i) => {
              const fraction = Math.max(
                0,
                Math.min(
                  1,
                  (time - word.start) /
                    ((word.end ?? line.words[i + 1]?.start ?? line.end) - word.start),
                ),
              )
              return (
                <span
                  key={i}
                  style={{
                    backgroundImage:
                      'linear-gradient(to right, #d0b4ff ' +
                      fraction * 100 +
                      '%, #fff ' +
                      fraction * 100 +
                      '%)',
                  }}
                >
                  {word.text}{' '}
                </span>
              )
            })}
          </h1>
          {line.aside && <p>{line.aside}</p>}
          <h3>{next ? phrase(next) : ' '}</h3>
        </div>
      </div>
      {!setup && alerts}
      {e.playing && time < 0 && <div className="countin">{Math.min(2, Math.ceil(-time))}</div>}
      <div className="transport">
        <div className="row">
          <span>{clock(Math.max(0, time))}</span>
          <input
            aria-label="Song position"
            type="range"
            min={0}
            max={e.duration}
            step=".01"
            value={Math.max(0, time)}
            onChange={(ev) => {
              e.looping = undefined
              e.seek(+ev.target.value)
            }}
          />
          <span>{clock(e.duration)}</span>
        </div>
        <div className="row controls">
          <button
            className="primary"
            aria-label={e.playing ? 'Pause' : 'Play'}
            disabled={busy}
            onClick={toggle}
          >
            {e.playing ? <Pause /> : <Play />}
            {e.playing ? 'Pause' : busy ? 'Loading…' : 'Play'}
          </button>
          <button title="Replay phrase" aria-label="Replay phrase" onClick={() => jump(current)}>
            <RotateCcw />
          </button>
          <button
            title="Loop phrase"
            aria-label="Loop phrase"
            aria-pressed={!!e.looping}
            onClick={() => {
              if (e.looping) {
                e.looping = undefined
                tick((n) => n + 1)
              } else jump(current, true)
            }}
          >
            <Repeat />
          </button>
          <select aria-label="Jump to phrase" value={current} onChange={(ev) => jump(+ev.target.value)}>
            {options}
          </select>
          {e.mode !== 'Sing' && (
            <>
              {e.cues.some((n) => n.pitch > 0) && (
                <button
                  aria-label="Guide melody"
                  aria-pressed={e.guideOn}
                  onClick={() => e.toggleGuide()}
                >
                  <Music2 />
                  <span>Guide</span>
                </button>
              )}
              <button
                disabled={busy}
                aria-label="Microphone"
                aria-pressed={e.listening}
                onClick={() => {
                  if (e.listening) {
                    e.practice()
                    e.disable()
                  } else {
                    e.pause()
                    show(true)
                  }
                }}
              >
                {e.listening ? <Mic /> : <MicOff />}
                <span>Mic</span>
              </button>
            </>
          )}
        </div>
        {e.mode === 'Game' && <small>Seeking or looping switches to Practice.</small>}
      </div>
      {setup && (
        <Modal
          title="Sound check"
          close={() => {
            if (e.check) e.cancelCheck()
            else if (!busy) {
              show(false)
              say('')
              warn('')
            }
          }}
        >
          <SoundCheck
            engine={e}
            busy={busy}
            level={level}
            configure={configure}
            alerts={alerts}
            clear={() => {
              say('')
              warn('')
            }}
            check={(kind) =>
              run(async () => {
                const delay = await e.calibrate(kind)
                if (delay === undefined) {
                  say('Room noise measured. Sing a note to check your level.')
                  return
                }
                configure({
                  delay,
                  synced: kind === 'speakers' ? 'speakers' : 'headphones',
                  echoDelay: kind === 'speakers' ? delay : undefined,
                })
                say('Timing saved. Recheck if you switch audio devices.')
              })
            }
          />
          {e.mode === 'Game' && (
            <>
              <label>
                Difficulty
                <select
                  disabled={!!e.score}
                  value={cfg.difficulty}
                  onChange={(ev) => configure({ difficulty: ev.target.value as Settings['difficulty'] })}
                >
                  {Object.keys(levels).map((l) => (
                    <option key={l}>{l}</option>
                  ))}
                </select>
              </label>
              <div>
                <input
                  id="octave"
                  type="checkbox"
                  checked={cfg.exact}
                  disabled={!!e.score}
                  onChange={(ev) => configure({ exact: ev.target.checked })}
                />{' '}
                <label style={{ display: 'inline' }} htmlFor="octave">
                  Require the written octave
                </label>
              </div>
            </>
          )}
          <button
            disabled={busy}
            className="primary"
            onClick={() =>
              run(async () => {
                await e.enable()
                await e.start()
                show(false)
              })
            }
          >
            {busy
              ? 'Checking audio…'
              : e.time() > 0 && e.time() < e.duration
                ? 'Resume'
                : e.mode === 'Game'
                  ? 'Start game'
                  : 'Start practice'}
            <ChevronRight />
          </button>
        </Modal>
      )}
      {result && (
        <Modal title="Your performance" close={exit}>
          <h1>{result.score}%</h1>
          <h3>
            {result.score >= 95
              ? 'S'
              : result.score >= 85
                ? 'A'
                : result.score >= 70
                  ? 'B'
                  : result.score >= 55
                    ? 'C'
                    : 'Keep practicing'}
          </h3>
          <p>
            Pitch {result.pitch ?? '—'}
            {result.pitch !== null && '%'} · Rhythm {result.rhythm ?? '—'}
            {result.rhythm !== null && '%'} · Sustain {result.coverage ?? '—'}
            {result.coverage !== null && '%'} · Best combo {result.best}
          </p>
          <div className="row">
            <button className="primary" onClick={replay}>
              Play again
            </button>
            <button onClick={exit}>Library</button>
          </div>
          <small>Select a phrase to practice it on repeat.</small>
          {result.lines.map((r) => (
            <button
              key={r.line}
              className="choice"
              onClick={() => {
                finish(undefined)
                jump(r.line, true)
                run(() => e.start())
              }}
            >
              <span>
                {phrase(lines[r.line])}
                <small>{r.hint}</small>
              </span>
              {r.value}%<ChevronRight />
            </button>
          ))}
        </Modal>
      )}
    </div>
  )
}
