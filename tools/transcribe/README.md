# Transcripts for the media gist

Every recording in the private media gist (description "Kreol trainer media") that has no transcript gets a machine-draft one from Meta's MMS speech recognizer with its Mauritian Creole adapter (`facebook/mms-1b-all`, `mfe`, CC-BY-NC 4.0). The **Transcribe** workflow (`.github/workflows/transcribe.yml`) runs it nightly and on demand, on `main` only, in this public repo's free runners.

## Setup

The workflow needs one secret: a token with gist access only. The app's sync token works:

```sh
gh secret set GIST_TOKEN --repo linusjohansson111/kreol-trainer
```

Until it's set, or until the media gist exists, a run says so and stops. A token GitHub refuses fails the run.

## A run

1. **Find the media gist** (`kreol-transcribe preflight`): looks it up with `GET /gists`, masks its id in the log, and makes a shallow, blob-less, sparse clone in the runner's temporary space: only `index.json`, `transcribe-state.json` and the `.lines.json` files are checked out. No recordings to do: the nightly run ends here.
2. **Self-test** (`kreol-transcribe selftest`): see below. If it fails, the gist isn't touched.
3. **Transcribe** (`kreol-transcribe run`): recordings with no transcript (`transcriptKind` null), newest first. `human` and `machine-draft` items are never redone. Each recording's audio is read out of git into temporary space one at a time.

Within a recording: decode 10 minutes at a time, find speech with Silero's voice-activity detector (segments of at most 20 s, split at pauses), decode each segment into one line `{t0, t1, text}`, and drop the segments that decode to nothing. A segment running into a window's last 2 s is left for the next window, which starts where it does.

No new segment starts after 5 h 25 min from the job's start (`--minutes`, at most 330, minus 5 min to save and push), so a job ends well before GitHub's 6 h limit. Progress is pushed after each finished recording and at the end.

## The gist's files

- `<id>.lines.json` (`{"lines": [{t0, t1, text}]}`, seconds) and the item's `transcript` and `transcriptKind: "machine-draft"` are written only when a recording is complete.
- `transcribe-state.json` is this tool's own file: `partial` holds each unfinished recording's `doneUntilSec` and its lines so far, so the next run continues from there. `lastRun` records what the last run did.
- Pushes that the gist rejects (another writer got there first) are replayed onto its new tip: our files are written again, and our transcripts are set on the fresh `index.json` item by item, skipping recordings that were removed or got a transcript meanwhile.

## The log is public

It carries ids, counts and durations only: never transcript text, titles or media URLs. The gist id and the git auth header are masked, the token reaches git through the environment, and nothing is uploaded as an artifact. The secret is only given to scheduled and dispatched runs on `main`; there's no pull-request trigger and the job never runs on forks.

## Self-test

The synthetic episode is 150 of this repo's own MMS-TTS deck clips (`public/audio`), six to a sentence, about 2.5 minutes. Clips with letters the recognizer can't spell (c, j, q) are left out. It's public, so its text is printed. In one job:

1. A run with a 10 s limit must stop mid-episode.
2. The next run must continue from that `doneUntilSec`, keep the first run's lines, and finish.
3. Every line must fall inside the audio, in order, and the character error rate against the known text must be at most 25%.

The step summary reports the CER and the speed in audio hours per runner hour. First CI run (2026-12-16, 4 vCPU): CER 22.8%, 1.0 audio hours per runner hour (0.76 hours of speech per hour). Radio is mostly speech, so a nightly job covers roughly 4 hours of audio.

## Locally

`uv sync --project tools/transcribe` installs only pytest; the unit tests run in `.claude/check`. `uv sync --project tools/transcribe --group model` adds torch, transformers and silero-vad, which only CI needs, plus ffmpeg from the system.

GitHub disables scheduled workflows in a public repo after 60 days without a commit. Re-enable it from the Actions tab if that happens.
