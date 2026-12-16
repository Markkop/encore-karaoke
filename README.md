# Encore

[Open Encore](https://encore-karaoke-ten.vercel.app) · [Song preparation](tools/README.md) · [Agent prompts](prompts/) · [Format](public/song.schema.json)

Karaoke for your own music. Encore is a static website with a local song library, word highlighting, a scrolling pitch lane and single-player scoring. No registration, media uploads, API keys or analytics. This repository contains no recordings or commercial song charts.

## Sing a song

1. Choose **Import song**. Select a `.karaoke` or `.zip` package. You can also select an instrumental together with a timed `.lrc` file or `song.json` in one file picker.
2. Check the song and duration. **Play once** opens the first part without saving. **Save song** keeps it in this browser. Select a language or part when the song has several.
3. **Sing** follows the lyrics without a mic. **Practice** adds phrase loops, replay, a synthesized guide for pitched notes and optional live mic feedback. **Game** requires a chart with note or rhythm targets and a microphone.
4. Choose **Sync voice** in Practice or Game. For speakers, choose **Auto sync** and stay quiet for four tones. For headphones, choose **Sync to beat**, listen to two beats, then say “ta” on each of the next six. The app applies consistent results automatically and keeps your existing timing when a check fails.
5. Gold marks the current target, lavender marks upcoming notes and coral marks spoken rhythm cues. The live trace turns green within the selected pitch tolerance. Use Space to play or pause outside controls. Arrow keys seek five seconds. Seeking or looping ends a scored attempt and opens Practice. After a game, select any phrase to practice it.

Only the app files are served by Vercel. Audio, lyrics, favorites and scores live in IndexedDB for this site and browser profile. Mic samples are analyzed in memory and discarded. **Settings → Export library** saves a ZIP of portable song packages. Unzip it and import those packages together to restore songs. Scores, favorites and calibration stay on the device. Clearing site data, private browsing or storage pressure can erase the library. Keep originals. The app needs a connection to load.

## Check your mic

Both sync tests sample room noise before playing tones. **Room check** also works on its own. Stay quiet while measuring, then sing a sustained note and look for **Voice detected**. Start with **Auto**, try **Soft voice** if quiet notes disappear, or **Loud room** if background sounds trigger the detector. Move back if the meter warns that you are too loud.

Leave **Filter backing music and guide** on when using speakers. It uses the actual backing and guide output to reduce their contribution to scoring. It does not change what you hear. Headphones usually give the most reliable readings. Headphone sync estimates your timing from repeated vocal attacks, which includes your own tendency to anticipate or follow the beat. Recheck after changing your input or output device. Under **Fine-tune timing**, use **Voice earlier** if your trace appears late, or **Voice later** if it appears early. Lyrics advance moves the display separately.

## Make a package with an agent

Open **Song maker** and select the material you have. Copy the resulting prompt to your own coding agent. Give it a working directory, files you can use and your transcript. Check where that agent processes data. For fully local preparation, use a local agent and local models. The website never contacts an AI service.

For manual preparation, see [the Python toolkit](tools/README.md). Plain LRC has estimated word boundaries. Enhanced LRC preserves embedded word times. Add notes or spoken cues to enable Game. One package supports several lyric tracks sharing the same backing. Optional vocal stems in other karaoke-song v1 packages are ignored and omitted from exports.

## Audio and scoring

Web Audio schedules the backing and melody. Rendering uses the audio output timestamp where available. An AudioWorklet sends timestamped mic and output reference blocks to a dedicated worker. It removes low frequency rumble, gates against measured noise, tracks music leakage up to 600 ms and subtracts predicted speaker echoes with an adaptive filter and estimates a fundamental with normalized autocorrelation. The analysis step is about 10 ms. The test suite also benchmarks YIN. Rendering never awards points.

| Difficulty | Pitch tolerance | Attack window |
| --- | ---: | ---: |
| Casual | 100 cents | ±180 ms |
| Normal | 65 cents | ±120 ms |
| Expert | 35 cents | ±75 ms |

Pitched notes earn duration-weighted partial credit, including an allowance for natural pitch variation. Octaves are interchangeable unless exact octave is enabled. Spoken words need distinct vocal attacks near the actual cue. Each attack can score once. Each rhythm cue has the weight of a quarter-second pitched note. Rests are unscored. Sustain measures the fraction of pitched time with detected voicing. A combo counts consecutive cues with at least 45% credit.

**Limits.** Intended for a single lead voice. The detector evaluates pitch and timing, without checking words or pronunciation. Room reflections, speakers, harmonic instruments, background voices, very low or high notes, and variable Bluetooth delay can affect scoring. Use headphones when possible. The backing filter can suppress a voice similar to the guide. Disable it with headphones if needed. Run Practice for unreliable setups. Automated checks use synthetic signals and Chromium. Physical-device latency, long-session performance and cross-browser microphone quality still need measurement.

## Develop

Use Node 24 and npm.

```sh
npm ci
npm run dev
npm test
npm run build
npx playwright install chromium --only-shell
npm run e2e
python3 tools/check_release.py
```

The browser suite runs against the static build on a temporary loopback origin with production headers and generated test audio. To exercise extra local packages, set LOCAL_PACKAGES to a comma-separated list of paths outside this checkout. Set SITE to run against an existing deployment. Never add personal files to the repository or Vercel project.

Vercel builds with Vite and serves `dist/`. No functions, database or environment variables are needed. Runtime dependencies and font notices are in [NOTICE.txt](public/NOTICE.txt). Source code is MIT licensed.
