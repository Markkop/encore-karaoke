import { openDB, type DBSchema } from 'idb'
import { audioName, type Item } from './song'
import type { Result } from './audio/score'
export type Run = {
  id: string
  key: string
  date: number
  part: string
  difficulty: string
  result: Result
}
interface Library extends DBSchema {
  songs: { key: string; value: Item }
  runs: { key: string; value: Run; indexes: { song: string } }
}
const db = openDB<Library>('encore', 1, {
  upgrade(d) {
    d.createObjectStore('songs', { keyPath: 'id' })
    d.createObjectStore('runs', { keyPath: 'key' }).createIndex('song', 'id')
  },
})
export const list = async () => (await db).getAll('songs')
export const historyFor = async (id: string) =>
  (await (await db).getAllFromIndex('runs', 'song', id)).sort((a, b) => b.date - a.date)
export const saveRun = async (run: Run) => (await db).put('runs', run)
export async function save(item: Item) {
  await (await db).put('songs', item)
  navigator.storage?.persist?.().catch(() => {})
}
export async function remove(id?: string) {
  const tx = (await db).transaction(['songs', 'runs'], 'readwrite')
  const songs = tx.objectStore('songs'),
    runs = tx.objectStore('runs')
  if (!id) {
    await songs.clear()
    await runs.clear()
  } else {
    await songs.delete(id)
    for (const key of await runs.index('song').getAllKeys(id)) await runs.delete(key)
  }
  await tx.done
}
function processFiles<T>(data: unknown) {
  return new Promise<T>((resolve, reject) => {
    const worker = new Worker(new URL('./files.worker.ts', import.meta.url), { type: 'module' })
    const timer = setTimeout(() => fail('Import took too long.'), 30000)
    function stop() {
      clearTimeout(timer)
      worker.terminate()
    }
    function fail(s: string) {
      stop()
      reject(Error(s))
    }
    worker.onerror = () => fail('Cannot read this file. Check the format.')
    worker.onmessage = (e) => {
      stop()
      if (e.data.error) fail(e.data.error)
      else resolve(e.data)
    }
    worker.postMessage(data)
  })
}
function lengthOf(blob: Blob) {
  return new Promise<number>((resolve, reject) => {
    const a = new Audio(),
      url = URL.createObjectURL(blob)
    const timer = setTimeout(() => finish(false), 10000)
    function finish(ok: boolean) {
      clearTimeout(timer)
      URL.revokeObjectURL(url)
      a.onloadedmetadata = a.onerror = null
      if (ok && Number.isFinite(a.duration)) resolve(a.duration)
      else reject(Error('Unsupported audio. Try an MP3 or WAV file.'))
    }
    a.onloadedmetadata = () => finish(true)
    a.onerror = () => finish(false)
    a.preload = 'metadata'
    a.src = url
  })
}
export async function read(files: File[]) {
  const track = files.find((f) => audioName.test(f.name))
  const duration = track ? await lengthOf(track) : 0
  const item = await processFiles<Item>({ files, duration })
  const actual = track?.name === item.song.audio.backing ? duration : await lengthOf(item.audio)
  if (Math.abs(actual - item.song.duration) > 0.5)
    throw Error('Audio and chart duration differ by more than half a second. Check the version.')
  return item
}
export async function download(item: Item) {
  const blob = await processFiles<Blob>({ item })
  const a = document.createElement('a')
  a.download = item.song.title.replace(/[^\p{L}\p{N} ._-]/gu, '_') + '.karaoke'
  a.href = URL.createObjectURL(blob)
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}

// Put the individual, portable packages in a single download. Work one song at a
// time so large audio buffers are not all copied into the worker together.
export async function backup(items: Item[]) {
  const { Zip, ZipPassThrough } = await import('fflate')
  const chunks: BlobPart[] = []
  const archive = new Zip((err, data, done) => {
    if (err) throw err
    chunks.push(data as Uint8Array<ArrayBuffer>)
    if (done) {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob(chunks, { type: 'application/zip' }))
      a.download = 'Encore-library.zip'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 10000)
    }
  })
  for (const [i, item] of items.entries()) {
    const blob = await processFiles<Blob>({ item })
    const name = item.song.title.replace(/[^\p{L}\p{N} _-]/gu, '_').slice(0, 80)
    const file = new ZipPassThrough(i + 1 + '-' + name + '.karaoke')
    archive.add(file)
    const reader = blob.stream().getReader()
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      file.push(value)
    }
    file.push(new Uint8Array(), true)
  }
  archive.end()
}
export async function saveBatch(items: Item[]) {
  const tx = (await db).transaction('songs', 'readwrite')
  for (const item of items) tx.store.add(item)
  await tx.done
  navigator.storage?.persist?.().catch(() => {})
}
