import { Unzip, UnzipInflate, strFromU8, strToU8, zipSync } from 'fflate'
import { validate, fromLrc, audioName, type Song } from './song'
const limit = 96 * 1024 * 1024
function unpack(buf: Uint8Array) {
  const parts = new Map<string, Uint8Array>()
  let count = 0,
    size = 0,
    done = 0
  const zip = new Unzip((file) => {
    if (++count > 40 || file.name.includes('..') || /^[/\\]|\\|:/.test(file.name))
      throw Error('Unsafe or oversized archive.')
    const name = file.name.split('/').at(-1)!
    if (!name || (!audioName.test(name) && name !== 'song.json')) return
    if (parts.has(name)) throw Error('Duplicate file in package.')
    parts.set(name, new Uint8Array())
    const chunks: Uint8Array[] = []
    let bytes = 0
    file.ondata = (err, data, final) => {
      if (err) throw err
      size += data.length
      bytes += data.length
      if (size > limit || (name === 'song.json' && bytes > 3e6))
        throw Error('Package exceeds the unpacked size limit.')
      chunks.push(data)
      if (final) {
        const out = new Uint8Array(bytes)
        let pos = 0
        for (const c of chunks) {
          out.set(c, pos)
          pos += c.length
        }
        parts.set(name, out)
        done++
      }
    }
    file.start()
  })
  zip.register(UnzipInflate)
  for (let i = 0; i < buf.length; i += 4096) zip.push(buf.subarray(i, i + 4096), i + 4096 >= buf.length)
  if (done !== parts.size) throw Error('Incomplete archive.')
  return parts
}
async function hash(data: Uint8Array) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', data as Uint8Array<ArrayBuffer>)),
    (b) => b.toString(16).padStart(2, '0'),
  ).join('')
}
self.onmessage = async ({ data }) => {
  try {
    if (data.item) {
      const { audio, song } = data.item
      const bytes = new Uint8Array(await audio.arrayBuffer())
      const archive = zipSync(
        { 'song.json': strToU8(JSON.stringify(song)), [song.audio.backing]: bytes },
        { level: 0 },
      )
      self.postMessage(new Blob([archive as Uint8Array<ArrayBuffer>], { type: 'application/zip' }))
      return
    }
    const files: File[] = data.files
    if (files.length > 40 || files.reduce((n, f) => n + f.size, 0) > limit)
      throw Error('Use files under 96 MB in total.')
    if (files.length === 1 && audioName.test(files[0].name))
      throw Error('Select the audio and its .lrc or song.json together.')
    const parts =
      files.length === 1
        ? unpack(new Uint8Array(await files[0].arrayBuffer()))
        : new Map(
            await Promise.all(
              files.map(async (f) => [f.name, new Uint8Array(await f.arrayBuffer())] as const),
            ),
          )
    const chart = parts.get('song.json')
    const lrc = [...parts.keys()].find((f) => /\.lrc$/i.test(f))
    const track = [...parts.keys()].find((f) => audioName.test(f))
    let song: Song
    if (chart && chart.length <= 3e6) song = validate(JSON.parse(strFromU8(chart)))
    else if (lrc && track && parts.get(lrc)!.length <= 1e6)
      song = fromLrc(strFromU8(parts.get(lrc)!), track, data.duration)
    else
      throw Error('Select a .karaoke package, or backing audio together with song.json or an LRC file.')
    const bytes = parts.get(song.audio.backing)
    if (!bytes?.length) throw Error('Missing ' + song.audio.backing + '. Choose it with song.json.')
    const sha256 = await hash(bytes)
    if (song.audio.sha256 && song.audio.sha256 !== sha256)
      throw Error('Backing checksum differs. Check the recording used for timing.')
    song.audio.sha256 = sha256
    const id = await hash(strToU8(JSON.stringify(song)))
    self.postMessage({
      song,
      id,
      audio: new Blob([bytes as Uint8Array<ArrayBuffer>]),
      added: Date.now(),
      favorite: false,
    })
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : 'Cannot read package.' })
  }
}
