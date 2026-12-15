export type Word = { text: string; start: number; end?: number }
export type Note = { start: number; end: number; pitch: number; word: number }
export type Line = {
  section?: string
  words: Word[]
  end: number
  notes?: Note[]
  rhythm?: boolean
  aside?: string
}
export type Part = { id: string; label: string; lines: Line[] }
export type Song = {
  format: 'karaoke-song'
  version: 1
  title: string
  artist: string
  duration: number
  audio: { backing: string; sha256?: string }
  tempo?: { bpm: number; firstBeat: number }
  beats?: number[]
  lyrics: Part[]
}
export type Item = { id: string; song: Song; audio: Blob; added: number; favorite: boolean }
export const first = (l: Line) => l.words[0].start
export const phrase = (l: Line) => l.words.map((w) => w.text).join(' ')
export const clock = (t: number) =>
  Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0')
export const audioName = /^[^/\\]+\.(mp3|wav|flac|m4a|ogg|opus|aac)$/i
export const maximum = 720
function ensure(condition: unknown, message: string): asserts condition {
  if (!condition) throw Error(message)
}
const label = (s: unknown, max = 150) => typeof s === 'string' && s.trim().length > 0 && s.length <= max
const range = (n: number, min: number, max: number) => Number.isFinite(n) && n >= min && n <= max
export function validate(s: Song) {
  ensure(s?.format === 'karaoke-song' && s.version === 1, 'Choose a karaoke-song v1 manifest.')
  ensure(
    label(s.title) && typeof s.artist === 'string' && s.artist.length <= 150,
    'Check song title and artist.',
  )
  ensure(
    label(s.audio?.backing) &&
      !s.audio.backing.includes('..') &&
      !s.audio.backing.includes(':') &&
      audioName.test(s.audio.backing),
    'Name a backing audio file in song.json.',
  )
  ensure(range(s.duration, 0.1, maximum), 'Use a track up to 12 minutes long.')
  ensure(
    Array.isArray(s.lyrics) && s.lyrics.length && s.lyrics.length <= 20,
    'Include at least one lyrics track.',
  )
  if (s.tempo)
    ensure(
      range(s.tempo.bpm, 20, 400) && range(s.tempo.firstBeat, -10, s.duration),
      'Check tempo and first beat.',
    )
  if (s.beats)
    ensure(
      Array.isArray(s.beats) &&
        s.beats.every((b, i) => range(b, 0, s.duration) && (!i || b > s.beats![i - 1])),
      'Check beat positions.',
    )
  const ids = new Set<string>()
  for (const p of s.lyrics) {
    ensure(
      label(p?.id) &&
        !ids.has(p.id) &&
        label(p.label) &&
        Array.isArray(p.lines) &&
        p.lines.length &&
        p.lines.length <= 5000,
      'Give each part a unique ID, label and timed lyrics.',
    )
    ids.add(p.id)
    let prev = 0
    p.lines.forEach((l, i) => {
      const where = p.label + ', line ' + (i + 1)
      ensure(
        l && Array.isArray(l.words) && l.words.length > 0 && l.words.length <= 150,
        where + ' needs timed words.',
      )
      ensure(
        range(l.end, prev, s.duration + 0.05) && first(l) >= prev,
        where + ' overlaps another line or exceeds the audio.',
      )
      ensure(
        (l.section === undefined || typeof l.section === 'string') &&
          (l.aside === undefined || typeof l.aside === 'string') &&
          (l.rhythm === undefined || typeof l.rhythm === 'boolean'),
        where + ' has invalid metadata.',
      )
      l.words.forEach((w, j) => {
        const end = l.words[j + 1]?.start ?? l.end
        ensure(
          label(w.text, 500) &&
            range(w.start, 0, l.end) &&
            w.start < end &&
            (w.end === undefined || (w.end > w.start && range(w.end, 0, end + 0.001))),
          where + ' has invalid word ' + (j + 1) + '.',
        )
      })
      let last = Math.max(0, first(l) - 0.001)
      ensure(l.notes === undefined || Array.isArray(l.notes), where + ' has invalid notes.')
      for (const n of l.notes ?? []) {
        ensure(
          range(n.start, last, l.end) &&
            range(n.end, n.start + 0.001, l.end + 0.001) &&
            range(n.pitch, 24, 96) &&
            Number.isInteger(n.word) &&
            l.words[n.word],
          where + ' has an invalid or overlapping note.',
        )
        last = n.end
      }
      prev = l.end
    })
  }
  return s
}
export function targets(p: Part) {
  return p.lines.flatMap((l, line) =>
    l.rhythm
      ? l.words.map((w, i) => ({
          line,
          start: w.start,
          end: w.end ?? l.words[i + 1]?.start ?? l.end,
          pitch: 0,
          word: i,
        }))
      : (l.notes ?? []).map((n) => ({ ...n, line })),
  )
}
export type Cue = ReturnType<typeof targets>[number]
export function fromLrc(text: string, name: string, duration: number): Song {
  const meta = (key: string) => text.match(new RegExp('\\[' + key + ':([^\\]]+)\\]', 'i'))?.[1].trim()
  const offset = Number(meta('offset') || 0) / 1000
  const time = (m: RegExpMatchArray) => Math.max(0, +m[1] * 60 + Number(m[2]) + offset)
  const entries = text
    .split(/\r?\n/)
    .flatMap((row) => {
      const value = row.replace(/\[[^\]]*\]/g, '').trim()
      return value
        ? [...row.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)].map((m) => ({ start: time(m), value }))
        : []
    })
    .sort((a, b) => a.start - b.start)
  const lines = entries.map(({ value, start }, i) => {
    const end = Math.min(entries[i + 1]?.start ?? duration, start + 7, duration)
    const enhanced = [...value.matchAll(/<(\d+):(\d+(?:\.\d+)?)>([^<]*)/g)].filter((m) => m[3].trim())
    const words = enhanced.length
      ? enhanced.map((m) => ({ text: m[3].trim(), start: time(m) }))
      : value.split(/\s+/).map((text, j, a) => ({ text, start: start + ((end - start) * j) / a.length }))
    return { words, end }
  })
  if (!lines.length) throw Error('No timed lyrics found. Use LRC lines starting with [mm:ss.xx].')
  return validate({
    format: 'karaoke-song',
    version: 1,
    title: meta('ti') || name.replace(/\.[^.]+$/, ''),
    artist: meta('ar') || '',
    duration,
    audio: { backing: name },
    lyrics: [{ id: 'main', label: 'Lead', lines }],
  })
}
