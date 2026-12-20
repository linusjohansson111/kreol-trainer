# Kreol speech filter for the media gist

Every recording in the private media gist (description "Kreol trainer media") is checked segment by segment so that only Kreol speech survives: French, English, any other language, music, songs and jingles are dropped. The kept sentences are written as a draft with word timings and a flag on each pure French word, for Claude to review (`library-review`). The **Transcribe** workflow (`.github/workflows/transcribe.yml`) runs it nightly and on demand, on `main` only, in this public repo's free runners, and writes nothing unless the gate (below) rejects a known non-Kreol test set in the same job.

## Setup

The workflow needs one secret: a token with gist access only. The app's sync token works:

```sh
gh secret set GIST_TOKEN --repo linusjohansson111/kreol-trainer
```

Until it's set, or until the media gist exists, a run says so and stops. A token GitHub refuses fails the run.

## A run

1. **Find the media gist** (`kreol-transcribe preflight`): looks it up with `GET /gists`, masks its id in the log, and makes a shallow, blob-less, sparse clone in the runner's temporary space: only `index.json`, `transcribe-state.json` and the drafts are checked out. No recordings to do: the nightly run ends here.
2. **Fetch** (`kreol-transcribe fetch`): the gate's test sets and the French word list, into the runner's temporary space.
3. **Gate** (`kreol-transcribe selftest`): see below. If it fails, the job stops and the gist isn't touched.
4. **Filter** (`kreol-transcribe run`): recordings whose `status` is `recorded` or missing (whatever `transcriptKind` says), newest first. `filtered`, `rejected` and `reviewed` items are never redone. Each recording's audio is read out of git into temporary space one at a time.

Within a recording: decode 10 minutes at a time and find speech with Silero's voice-activity detector (segments of at most 20 s, split at pauses). A segment running into a window's last 2 s is left for the next window, which starts where it does. Each segment then goes through these checks, cheapest first, and is dropped at the first one it fails:

1. **Length:** under 1 s is too little to judge.
2. **Music:** an AudioSet classifier (`MIT/ast-finetuned-audioset-10-10-0.4593`, BSD-3-Clause) hears the segment 10 s at a time. Any singing (songs, jingles, choirs, rap), Kreol ones too, drops it. Music otherwise drops it unless speech clearly dominates in every chunk: talk over a quiet music bed stays, music on its own or competing with the voice goes. Radio talk shows run a bed under most of their speech (below).
3. **Language ID** (check 1): Meta's `facebook/mms-lid-512` (CC-BY-NC 4.0), the smallest MMS language ID that knows Mauritian Creole (`mfe`). A French creole, `mfe` or Haitian (`hat`), must be its top language, and the two together must reach probability P. It hears real Mauritian radio as Haitian far more often than as `mfe` (below); check 2 then tells Kreol from French and English.
4. **Adapters** (check 2): `facebook/mms-1b-all` (CC-BY-NC 4.0) decodes the segment with its `mfe`, `fra` and `eng` adapters. The `mfe` decoding's mean log-probability per frame must beat both others by at least M.
5. **Words:** the `mfe` decoding's CTC path gives each word its `t0` and `t1` (20 ms frames). The greedy path is the forced alignment of its own text. A segment with no words goes.

**French words:** a word gets `fr` only when, on its span, the `fra` decoding's mean log-probability beats `mfe`'s by at least the French margin, and `fra` reads it as a single word that is in the French word list and isn't spelled the Kreol way. Per-word detection is the least reliable part, so this errs toward not flagging: a missed French word still shows a valid Kreol spelling.

| Threshold                                                 | Value | Where               |
| --------------------------------------------------------- | ----- | ------------------- |
| P: `mfe` + `hat` language-ID probability, at least        | 0.8   | `rules.LID_MIN`     |
| M: `mfe`'s lead over `fra` and `eng`, per frame, at least | 0.005 | `rules.MARGIN`      |
| Music probability that counts as music                    | 0.2   | `rules.MUSIC_MAX`   |
| D: speech's lead over music to keep a bed, every chunk    | 0.1   | `rules.SPEECH_LEAD` |
| Singing probability, under                                | 0.2   | `rules.SINGING_MAX` |
| French margin, per frame, at least                        | 0.1   | `rules.FR_MARGIN`   |

P and M are tuned on the gate set, leaning toward dropping. The first gate run (2026-12-19) used P = M = 0 to log every score:

- Outside Kreol, neither creole was ever the top language: `mfe` reached at most 0.004 over 384 French, English and Hindi segments, and `mfe` + `hat` at most 0.18 (Hindi; 0.12 French, 0.07 English). On the synthetic Kreol `mfe`'s median was 0.99, but 12 of 30 segments fell under 0.8, mostly short ones (some sentences sound like Haitian or French to the model).
- No non-Kreol segment reached check 2, so M is set from the Kreol side: `mfe`'s lead per frame was 0.002 to 0.125 (median 0.03; `eng` is often close, because blank frames dominate the mean). M = 0.005 still drops the closest calls.
- P = 0.8 and M = 0.005 kept 14 of the 25 synthetic sentences (56%) with `mfe` alone, 17 (68%) once `hat` counts, above the 50% the gate needs.
- Music: MUSAN's music never scored under 0.50, and the classifier's speech score never came within 0.22 of the music on it (speech at most 0.44). Speech sets: music at most 0.30 (Hindi), Kreol at most 0.012.
- The first real run (2026-12-19) dropped all three Allô Maurice hours as music: the show talks over a music bed nearly throughout (music 0.77, speech 0.81 at the median of 2627 s of speech in one hour). Dropping any music at 0.2 kept under 7% of its speech. Requiring speech to lead the music by 0.1 in every chunk keeps 857 s and 1674 s of speech in two of those hours, still drops every MUSAN segment (whose closest call has music 0.22 ahead), and lets all 101 FLEURS Hindi segments past the music check (language ID drops them).
- Language ID on real radio: past the music check, `mfe` never topped a segment of three real recordings (two Allô Maurice hours, one SoundCloud episode; at most 0.20, 0.15 and 0.37). The model heard Haitian in 47%, 59% and 83% of that speech, French in most of the rest. Where a creole topped, `mfe` + `hat` had a median of 0.96 to 1.0 and the `mfe` adapter led `fra` by a median of 0.15 to 0.27, so P = 0.8 and M = 0.005 keep 80%, 92% and 89% of those seconds. Where French topped, the `mfe` adapter led `fra` too (median 0.06 to 0.09): check 2 alone can't tell French radio speech from Kreol, so those segments stay dropped.
- The French margin isn't tuned by the gate. On the synthetic Kreol, words with a French cognate (`tro` > `trop`, `touzour` > `toujours`) led `fra` by at most 0.05. On FLEURS French (the gate's probe, not a check), 0.15 flagged 2 of 255 words and 0.1 flags 6, at twice the Kreol words' worst lead. On real radio 0.1 flagged 10 of 3308 kept words.

With these rules the second real run (2026-12-20) kept 176, 395 and 726 s of speech from three Allô Maurice hours (11, 33 and 68 lines) and dropped 2079 to 2491 s each, mostly as music (177 to 203 segments) and language (52 to 109). It filtered 206 minutes of audio in 239 (0.86 audio hours per runner hour on a 4-vCPU runner), so a 1 h recording takes about 70 minutes and the nightly run, after the gate's hour, fits about three.

No new segment starts after 5 h 25 min from the job's start (`--minutes`, at most 330, minus 5 min to save and push), so a job ends well before GitHub's 6 h limit. Progress is pushed after each finished recording and at the end.

## The gist's files

- A finished recording with at least one kept line gets `<id>.draft.json` and, in `index.json`, `status: "filtered"` and `draft: "<id>.draft.json"`. With no kept lines it gets `status: "rejected"`.
- `<id>.draft.json` is `{"version": 1, "lines": [{t0, t1, words: [{t0, t1, w, fr?}]}]}`, in seconds of the item's audio, in order. Every word falls inside its line; lines don't overlap. `w` is the Kreol (`mfe`) reading; `fr`, when present, is the French spelling of a word judged pure French.
- This tool no longer writes `<id>.lines.json`, `transcript` or `transcriptKind`: the published transcript is `library-review`'s.
- `transcribe-state.json` is this tool's own file: `partial` holds each unfinished recording's `doneUntilSec`, its kept lines so far, and its kept and dropped speech seconds, so the next run continues from there. `lastRun` records what the last run did.
- Pushes that the gist rejects (another writer got there first) are replayed onto its new tip: our files are written again, and our results are set on the fresh `index.json` item by item, skipping recordings that were removed or moved on from `recorded` meanwhile.

## The log is public

It carries ids, counts and durations only: never transcript text, titles or media URLs. Per recording that's its kept and dropped speech seconds and how many segments each check dropped. The gist id and the git auth header are masked, the token reaches git through the environment, and nothing is uploaded as an artifact. The secret is only given to scheduled and dispatched runs on `main`; there's no pull-request trigger and the job never runs on forks.

## The gate

It runs in the same job, before anything is written, on public sets fetched in CI and never committed, so their text and scores are logged (each set's segments in a collapsed group, for tuning):

- **French, English, Hindi:** the first 100, 100 and 50 clips of the FLEURS test splits (`google/fleurs`, CC-BY 4.0, a pinned revision).
- **Music:** a 30 s excerpt (from 30 s in) of each of MUSAN's first 50 music tracks (OpenSLR 17, CC-BY 4.0), streamed until it has them.
- **Kreol:** the synthetic episode: 150 of this repo's own MMS-TTS deck clips (`public/audio`), six to a sentence, about 2.5 minutes. Clips with letters the recognizer can't spell (c, j, q) are left out.
- **French word list:** the 50,000 most frequent words of French subtitles (`hermitdave/FrequencyWords`, CC-BY-SA 4.0, a pinned commit and checksum).

It fails unless:

1. Every French, English, Hindi and music clip comes out `rejected`.
2. A run with a 10 s limit stops mid-episode, and the next run continues from that `doneUntilSec`, keeps the first run's lines and finishes the episode as `filtered`.
3. The draft's lines fall inside the audio, in order, and every word inside its line.
4. At least half of the synthetic sentences are kept (kept lines cover at least half of a kept sentence).
5. The character error rate of the kept lines' `mfe` reading, against the kept sentences' text, is at most 25%.

The step summary reports each set's reject count and score ranges, the Kreol keep rate, the CER, and the speed. On 2026-12-20 it passed with French 100/100, English 100/100, Hindi 50/50 and music 50/50 rejected, 17 of 25 synthetic sentences kept (68%) at a CER of 17.5%. Its 71 minutes of audio took 37 to 73 minutes, depending on the runner's CPU.

## Locally

`uv sync --project tools/transcribe` installs only pytest; the unit tests run in `.claude/check`. `uv sync --project tools/transcribe --group model` adds torch, transformers and silero-vad, which only CI needs, plus ffmpeg from the system. The three models together need about 9 GB of memory.

GitHub disables scheduled workflows in a public repo after 60 days without a commit. Re-enable it from the Actions tab if that happens.
