import { useState } from 'react'
import { Copy, ArrowUpFromLine, Check } from 'lucide-react'
import main from '../prompts/make-song.md?raw'
import paired from '../prompts/paired.md?raw'
import timed from '../prompts/timed.md?raw'
import mix from '../prompts/mix.md?raw'
export function Maker({ open }: { open: () => void }) {
  const [kind, choose] = useState(0),
    [copied, set] = useState('')
  const prompt = [paired, timed, mix][kind] + '\n' + main
  return (
    <main className="wrap maker">
      <h1>Song maker</h1>
      <p>
        Choose your starting files. Copy the instructions into a coding agent with access to your local
        folder. Give it your lyrics and recordings, then import the finished package here.
      </p>
      <label>
        What do you have?
        <select
          value={kind}
          onChange={(e) => {
            choose(+e.target.value)
            set('')
          }}
        >
          <option value={0}>Instrumental and vocal mix</option>
          <option value={1}>Backing and timed lyrics or MIDI</option>
          <option value={2}>One full recording</option>
        </select>
      </label>
      <textarea aria-label="Agent prompt" readOnly value={prompt} onFocus={(e) => e.target.select()} />
      <div className="row spread">
        <div className="row">
          <button
            className="primary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(prompt)
                set('Copied')
              } catch {
                set('Select the prompt and copy manually.')
              }
            }}
          >
            {copied === 'Copied' ? <Check /> : <Copy />} {copied === 'Copied' ? 'Copied' : 'Copy prompt'}
          </button>
          <a
            href="https://github.com/Markkop/encore-karaoke/tree/main/tools"
            target="_blank"
            rel="noreferrer"
          >
            Preparation tools
          </a>
        </div>
        <button onClick={open}>
          <ArrowUpFromLine />
          Import song
        </button>
      </div>
      {copied && copied !== 'Copied' && <p>{copied}</p>}
      <small>
        Encore has no connection to your agent. Choose a local agent if you need offline processing and
        check its privacy settings before sharing files. Already have audio and an LRC file? Select both
        in Import song for lyrics-only playback.
      </small>
    </main>
  )
}
