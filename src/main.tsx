import React, { useEffect, useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  LibraryBig,
  WandSparkles,
  Settings2,
  ArrowUpFromLine,
  Heart,
  Search,
  ArrowDownWideNarrow,
  HardDrive,
  AudioLines,
  Music2,
  Download,
  Trash2,
  ChevronRight,
  Mic,
  Play,
  LoaderCircle,
  FileMusic,
  ShieldCheck,
  Headphones,
  Plus,
  Check,
} from 'lucide-react'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/bricolage-grotesque'
import '@fontsource/lobster/latin-400.css'
import { type Item, clock, targets } from './song'
import { backup, saveBatch, save, list, remove, read, download, historyFor, type Run } from './library'
import { type Mode, settingsKey } from './audio/engine'
import { Maker } from './Maker'
import { Modal, message } from './ui'
import { Player } from './Player'
import './style.css'
const repo = 'https://github.com/Markkop/encore-karaoke'
function Header({ maker, open }: { maker: boolean; open: () => void }) {
  return (
    <header>
      <div className="wrap row spread">
        <a className="brand row" href="#">
          <svg width="36" height="36" viewBox="0 0 40 40">
            <path
              d="M4 17v7m8-13v18m8-24v30m8-23v16m8-12v7"
              fill="none"
              stroke="currentColor"
              strokeWidth="4.6"
              strokeLinecap="round"
            />
          </svg>
          Encore
        </a>
        <nav className="row">
          <a href="#" className={!maker ? 'active' : ''}>
            <LibraryBig />
            Library
          </a>
          <a href="#make" className={maker ? 'active' : ''}>
            <WandSparkles />
            Song maker
          </a>
        </nav>
        <div className="row actions">
          <a
            href={repo}
            target="_blank"
            rel="noreferrer"
            title="GitHub"
            aria-label="GitHub"
            className="icon"
          >
            <svg viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 1.3a11 11 0 0 0-3.48 21.43c.55.1.75-.24.75-.53v-2.06c-3.06.67-3.7-1.3-3.7-1.3-.5-1.27-1.22-1.61-1.22-1.61-1-.69.08-.68.08-.68 1.1.08 1.68 1.14 1.68 1.14.99 1.68 2.59 1.2 3.22.91.1-.71.39-1.2.7-1.47-2.44-.28-5.01-1.22-5.01-5.44 0-1.2.43-2.19 1.14-2.96-.11-.28-.49-1.4.11-2.92 0 0 .93-.3 3.03 1.13a10.7 10.7 0 0 1 5.5 0c2.1-1.43 3.03-1.13 3.03-1.13.6 1.52.22 2.64.11 2.92a4.26 4.26 0 0 1 1.14 2.96c0 4.23-2.58 5.16-5.03 5.43.4.34.75 1 .75 2.04v3.04c0 .29.2.64.76.53A11 11 0 0 0 12 1.3Z" />
            </svg>
          </a>
          <button className="icon" aria-label="Settings" title="Settings" onClick={open}>
            <Settings2 />
          </button>
        </div>
      </div>
    </header>
  )
}
type Session = { item: Item; part: number; mode: Mode; temporary: boolean }
function Choices({
  item,
  start,
  del,
}: {
  item: Item
  start: (mode: Mode, part: number) => void
  del: () => void
}) {
  const [part, set] = useState(0),
    [history, runs] = useState<Run[]>([])
  const song = item.song
  const scored = targets(song.lyrics[part]).length > 0
  useEffect(() => {
    historyFor(item.id)
      .then(runs)
      .catch(() => {})
  }, [item])
  const recent = history.filter((h) => h.part === song.lyrics[part].id)
  return (
    <>
      <p>
        {song.artist || 'Unknown artist'} · {clock(song.duration)}
      </p>
      {song.lyrics.length > 1 && (
        <label>
          Vocal part
          <select value={part} onChange={(e) => set(+e.target.value)}>
            {song.lyrics.map((p, i) => (
              <option key={p.id} value={i}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {(['Sing', 'Practice', 'Game'] as Mode[]).map((mode, i) => (
        <button
          key={mode}
          disabled={i === 2 && !scored}
          className="choice"
          onClick={() => start(mode, part)}
        >
          {[<Play />, <Headphones />, <Mic />][i]}
          <span>
            {mode}
            <small>
              {
                [
                  'Follow the lyrics without a microphone.',
                  'Loop phrases and check your pitch.',
                  scored
                    ? 'Earn points for pitch and rhythm.'
                    : 'Add notes or rhythm cues to unlock scoring.',
                ][i]
              }
            </small>
          </span>
          <ChevronRight />
        </button>
      ))}
      {recent.length > 0 && (
        <details>
          <summary>Past games · {recent.length}</summary>
          {[...new Set(recent.map((h) => h.difficulty))].map((level) => (
            <p key={level}>
              {level} · Best{' '}
              {Math.max(...recent.filter((r) => r.difficulty === level).map((r) => r.result.score))}%
            </p>
          ))}
          {recent.slice(0, 8).map((r) => (
            <small key={r.key}>
              {new Date(r.date).toLocaleDateString()} · {r.difficulty} · {r.result.score}%
            </small>
          ))}
        </details>
      )}
      <div className="row spread">
        <button onClick={() => download(item)}>
          <Download />
          Export song
        </button>
        <button className="icon danger" aria-label="Delete song" onClick={del}>
          <Trash2 />
        </button>
      </div>
    </>
  )
}
function App() {
  const [maker, setMaker] = useState(location.hash === '#make'),
    [items, update] = useState<Item[]>([]),
    [modal, show] = useState(''),
    [error, warn] = useState(''),
    [busy, working] = useState(false),
    [drag, dragging] = useState(false)
  const [focus, select] = useState<Item>(),
    [session, play] = useState<Session>(),
    [query, search] = useState(''),
    [favorites, filter] = useState(false),
    [sort, order] = useState('Recent')
  const [batch, setBatch] = useState<Item[]>([])
  const picker = useRef<HTMLInputElement>(null)
  const refresh = () =>
    list()
      .then(update)
      .catch(() => warn('Local storage is unavailable. Import for one-time playback.'))
  useEffect(() => {
    refresh()
    const change = () => {
      setMaker(location.hash === '#make')
      show('')
      play(undefined)
      window.scrollTo(0, 0)
    }
    addEventListener('hashchange', change)
    return () => removeEventListener('hashchange', change)
  }, [])
  const close = () => {
    setBatch([])
    show('')
    warn('')
  }
  const pick = () => picker.current?.click()
  async function load(files: File[]) {
    if (!files.length || busy) return
    working(true)
    warn('')
    show('import')
    try {
      if (files.length > 1 && files.every((f) => /\.(karaoke|zip)$/i.test(f.name))) {
        const candidates = new Map<string, Item>()
        for (const file of files) {
          const item = await read([file])
          if (!items.some((old) => old.id === item.id)) candidates.set(item.id, item)
        }
        if (!candidates.size) throw Error('These songs are already in your library.')
        setBatch(Array.from(candidates.values()))
        show('batch')
        return
      }
      const item = await read(files)
      const found = items.find((i) => i.id === item.id)
      select(found ?? item)
      show(found ? 'choose' : 'preview')
    } catch (e) {
      warn(message(e))
    } finally {
      working(false)
    }
  }
  function start(mode: Mode, part: number, temporary = false) {
    close()
    play({ item: focus!, mode, part, temporary })
  }
  async function add() {
    try {
      await save(focus!)
      await refresh()
      show('choose')
      warn('')
      filter(false)
      search('')
      if (maker) {
        history.replaceState(null, '', location.pathname)
        setMaker(false)
      }
    } catch {
      warn('Storage unavailable or full. Free space or play once.')
    }
  }
  const visible = items
    .filter(
      (i) =>
        (!favorites || i.favorite) &&
        (i.song.title + ' ' + i.song.artist).toLowerCase().includes(query.trim().toLowerCase()),
    )
    .sort((a, b) =>
      sort === 'Recent'
        ? b.added - a.added
        : sort === 'Title'
          ? a.song.title.localeCompare(b.song.title)
          : a.song.artist.localeCompare(b.song.artist),
    )
  if (session) return <Player {...session} exit={() => play(undefined)} />
  return (
    <div
      className="page"
      onDragOver={(e) => {
        e.preventDefault()
        dragging(true)
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget) dragging(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        dragging(false)
        load(Array.from(e.dataTransfer.files))
      }}
    >
      <Header maker={maker} open={() => show('settings')} />
      <input
        hidden
        multiple
        type="file"
        ref={picker}
        accept=".karaoke,.zip,.json,.lrc,audio/*"
        onChange={(e) => {
          load(Array.from(e.target.files ?? []))
          e.target.value = ''
        }}
      />
      {maker ? (
        <Maker open={pick} />
      ) : (
        <main className="wrap">
          <section className="hero">
            <img className="heroArt" alt="" src="/microphone.svg" />
            <div className="copy">
              <h1>
                Sing your <em>heart out.</em>
              </h1>
              <p>
                Turn your favorite songs into karaoke with synced lyrics, live pitch feedback and
                scoring.
              </p>
              <div className="row">
                <button className="black" onClick={pick}>
                  <ArrowUpFromLine />
                  Import song
                </button>
                <a href="#make" className="outline button">
                  <WandSparkles />
                  Make a song
                </a>
              </div>
            </div>
          </section>
          <div className="row spread toolbar">
            <h2>
              Your library <span className="count">{items.length}</span>
            </h2>
            <div className="row tools">
              <label className="search">
                <Search />
                <input
                  type="search"
                  aria-label="Search songs"
                  value={query}
                  placeholder="Search songs"
                  onChange={(e) => search(e.target.value)}
                />
              </label>
              <button
                className="icon"
                title="Favorites"
                aria-label="Favorites"
                aria-pressed={favorites}
                onClick={() => filter(!favorites)}
              >
                <Heart fill={favorites ? 'currentColor' : 'none'} />
              </button>
              <label className="sort icon" title={'Sort by ' + sort}>
                <ArrowDownWideNarrow />
                <select aria-label="Sort songs" value={sort} onChange={(e) => order(e.target.value)}>
                  <option>Recent</option>
                  <option>Title</option>
                  <option>Artist</option>
                </select>
              </label>
            </div>
          </div>
          {visible.length ? (
            <div className="songs">
              {visible.map((i) => (
                <article key={i.id}>
                  <button
                    className="song"
                    onClick={() => {
                      select(i)
                      show('choose')
                    }}
                  >
                    <span
                      className="cover"
                      style={{
                        backgroundColor: ['#ffb7a3', '#c1aeff', '#f8da76', '#95d8c3'][
                          parseInt(i.id[0], 16) % 4
                        ],
                      }}
                    >
                      <Music2 />
                    </span>
                    <span>
                      <b>{i.song.title}</b>
                      <small>
                        {i.song.artist || 'Unknown artist'} · {clock(i.song.duration)}
                      </small>
                    </span>
                  </button>
                  <button
                    className="icon"
                    aria-label={'Favorite ' + i.song.title}
                    aria-pressed={i.favorite}
                    onClick={() =>
                      save({ ...i, favorite: !i.favorite })
                        .then(refresh)
                        .catch((e) => warn(message(e)))
                    }
                  >
                    <Heart fill={i.favorite ? 'currentColor' : 'none'} />
                  </button>
                </article>
              ))}
            </div>
          ) : items.length ? (
            <div className="empty">
              <h3>No matching songs</h3>
              <button
                onClick={() => {
                  filter(false)
                  search('')
                }}
              >
                Clear filters
              </button>
            </div>
          ) : (
            <button className="empty" onClick={pick}>
              <img src="/records.svg" alt="" />
              <h3>Drop your first song here</h3>
              <span>
                Drag in a .karaoke file or <u>browse files</u>
              </span>
              <small>Also accepts audio with LRC or song.json</small>
            </button>
          )}
          {!modal && error && <p role="alert">{error}</p>}
        </main>
      )}
      <footer className="wrap row">
        <HardDrive />
        Songs stay in this browser <span>·</span> No sign-in or uploads
      </footer>
      {drag && <div className="drag">Drop to import</div>}
      {modal && (
        <Modal
          title={
            (
              {
                batch: 'Import songs',
                import: 'Import song',
                choose: focus?.song.title,
                preview: 'Add to library',
                settings: 'Settings',
                delete: 'Remove song?',
                clear: 'Clear library?',
              } as Record<string, string>
            )[modal]
          }
          close={() => {
            if (!busy) close()
          }}
        >
          {error && <p role="alert">{error}</p>}
          {modal === 'import' &&
            (busy ? (
              <p className="row">
                <LoaderCircle className="spin" />
                Checking files…
              </p>
            ) : (
              <>
                <p>
                  Select a .karaoke or .zip package, or choose an audio file together with its song.json
                  or .lrc file.
                </p>
                <button className="primary" onClick={pick}>
                  <FileMusic />
                  Choose files
                </button>
              </>
            ))}
          {modal === 'batch' && (
            <>
              <p>
                {batch.length} new songs ·{' '}
                {Math.round(batch.reduce((sum, i) => sum + i.audio.size, 0) / 1048576)} MB. Duplicates
                are skipped.
              </p>
              <button
                disabled={busy}
                className="primary"
                onClick={async () => {
                  working(true)
                  try {
                    await saveBatch(batch)
                    await refresh()
                    close()
                    filter(false)
                    search('')
                    location.hash = ''
                  } catch {
                    warn('Could not save the batch. Check free space and try again.')
                  } finally {
                    working(false)
                  }
                }}
              >
                Save songs
              </button>
            </>
          )}
          {modal === 'preview' && focus && (
            <>
              <h3>{focus.song.title}</h3>
              <p>
                {focus.song.artist} · {clock(focus.song.duration)} ·{' '}
                {focus.song.lyrics.map((p) => p.label).join(', ')}
              </p>
              <p>
                {focus.song.lyrics.some((p) => targets(p).length)
                  ? 'Includes scoring cues.'
                  : 'Lyrics only. Add a melody chart for Game.'}{' '}
                Keep a backup of your files. Clearing browser storage removes saved songs.
              </p>
              <div className="row">
                <button className="primary" onClick={add}>
                  <Plus />
                  Save song
                </button>
                <button onClick={() => start('Sing', 0, true)}>Play once</button>
              </div>
            </>
          )}
          {modal === 'choose' && focus && (
            <Choices item={focus} start={start} del={() => show('delete')} />
          )}
          {modal === 'settings' && (
            <>
              <h3 className="row">
                <ShieldCheck />
                Local storage
              </h3>
              <p>
                {items.length} songs ·{' '}
                {(items.reduce((s, i) => s + i.audio.size, 0) / 1048576).toFixed(1)} MB of audio. Export
                songs from their menus before clearing site data. Mic audio is never saved.
              </p>
              <button
                disabled={busy || !items.length}
                onClick={async () => {
                  working(true)
                  try {
                    await backup(items)
                  } catch (e) {
                    warn(message(e))
                  } finally {
                    working(false)
                  }
                }}
              >
                <Download />
                {busy ? 'Preparing backup…' : 'Export library'}
              </button>
              <small>
                Unzip your backup and select all .karaoke files together to restore songs. Scores and
                favorites stay in this browser.
              </small>
              <h3 className="row">
                <AudioLines />
                Microphone
              </h3>
              <p>
                Choose Sync voice in Practice or Game to measure your timing, check the room and adjust
                mic sensitivity. Audio stays on this device.
              </p>
              <button
                onClick={() => {
                  localStorage.removeItem(settingsKey)
                  close()
                }}
              >
                <Check />
                Reset audio settings
              </button>
              <button className="danger" disabled={busy || !items.length} onClick={() => show('clear')}>
                <Trash2 />
                Clear library
              </button>
            </>
          )}
          {(modal === 'delete' || modal === 'clear') && (
            <>
              <p>
                This will permanently remove {modal === 'clear' ? 'every song' : focus?.song.title} and
                associated scores from this browser.
              </p>
              <div className="row">
                <button onClick={close}>Cancel</button>
                <button
                  className="danger"
                  onClick={async () => {
                    await remove(modal === 'delete' ? focus?.id : undefined)
                    await refresh()
                    close()
                  }}
                >
                  Remove
                </button>
              </div>
            </>
          )}
        </Modal>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
