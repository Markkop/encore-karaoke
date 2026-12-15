# Prepare a song locally

Work outside the repository. Use Python 3.10+ with FFmpeg and ffprobe on your PATH. The optional analysis and MIDI tools use uv for pinned Python dependencies. Initial dependency installation requires network access. None of these scripts submit recordings to an API.

## Start with timed lyrics

Keep the instrumental and LRC together. Run from the repository root. Replace the paths with your files.

```sh
python3 tools/karaoke.py lrc ~/song/backing.mp3 ~/song/lyrics.lrc
python3 tools/karaoke.py validate ~/song/song.json
python3 tools/karaoke.py pack ~/song/song.json ~/song/first.karaoke
```

Import the result in the website. All tools create new output files and refuse to overwrite existing ones. Keep the unedited source. Correct title, artist, language, repeats, line endings and estimated word boundaries in the draft. If your audio has no timed lyrics, start with [the agent prompt](../prompts/make-song.md) and one of [paired recordings](../prompts/paired.md), [one mix](../prompts/mix.md) or [timed material](../prompts/timed.md).

## Add pitch

Use one of these commands with a chart already containing timed words. Keep the new JSON next to the backing. Part indices start at zero, MIDI channels at one.

```sh
uv run --python 3.12 tools/midi.py ~/song/song.json ~/song/lead.mid ~/song/melody.json --channel 1 --offset 0
uv run --python 3.12 tools/analyze.py ~/song/song.json ~/song/lead-draft.json --lead ~/song/aligned-vocal.wav --part 0
uv run --python 3.12 tools/analyze.py ~/song/song.json ~/song/mix-draft.json --mix ~/song/matching-mix.wav
```

The MIDI tool follows tempo changes, adds the offset in seconds and intersects a monophonic channel with lyric words. Choose a solo channel. The audio tool estimates stable voiced intervals with Praat. A lead must already be aligned. In mix mode, the tool measures lag in three windows, rejects unstable alignment and subtracts a gain-matched backing for analysis. A separately mastered mix can leave significant instrument residue. With only a full mix, use a local separator before this step. Separation and language-specific forced alignment require separate tools.

Review each draft in Practice. Simplify vibrato, fix octave errors, remove backing harmonies and flag rap lines. Verify the opening, middle and ending by ear. Pack the reviewed draft with the same command, substituting its path for song.json. The archive always names the chart song.json.

## File format

A .karaoke file is a ZIP containing song.json and the single backing named in the manifest. The packer adds its SHA-256. MP3 and WAV are preferred. Other codecs depend on the browser. Use files under 95 MiB and 12 minutes. Charts are limited to 3 MB. Check the [JSON Schema](../public/song.schema.json) and use the validator for timing constraints.

- Use seconds from the decoded backing start, including lead-in silence. Round to milliseconds. Changing the backing requires a new alignment check.
- Each lyrics entry has a unique id, a human-readable label and ordered non-overlapping lines. The first word starts the line. Each line ends explicitly. A word ends at the next word by default.
- Set section for navigation and aside for a secondary response. Notes have start, end, MIDI pitch and a zero-based word index. More than one note may refer to a word. Keep notes ordered within their phrase. Leave silence and breaths empty.
- Set rhythm to true for a spoken line. Word starts become attack targets. For lyrics-only lines omit both notes and rhythm. When available, set tempo.bpm and tempo.firstBeat, or supply an increasing beats array in seconds for a changing tempo.
- Save separate tracks for different languages, using independent timings. Record any uncertain timings and edits in a private review file kept next to the package.
