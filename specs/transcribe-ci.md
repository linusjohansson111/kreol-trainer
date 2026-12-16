# transcribe-ci

## Goal

Every recording in my private media gist that has no transcript gets a machine-draft transcript from Meta's Mauritian Creole speech model, timed line by line so Listen can follow along. It runs automatically in GitHub Actions at no cost, newest recordings first.

## Out of scope

- Getting recordings in (`radio-capture`, `paradisec-import`) and the app's Library UI (`media-library`).
- Human transcripts (PARADISEC's), which are never overwritten.

## Touches

- New `tools/transcribe/`: a Python uv project. Its pure tests go in `.claude/check`; the model stack is installed only in CI (like `tools/audio`).
- New `.github/workflows/transcribe.yml` in this repo, and the media gist (below).

## Shared interface: the media gist

A second private gist, separate from the sync gist (`kreol-trainer-sync.json`), owned by the user's account, with the description **"Kreol trainer media"**. `radio-capture` creates it, and if it doesn't exist yet, this feature's run just does nothing. Flat files:

- `index.json` is `{"version": 1, "items": [Item]}`. An Item is `{id, title, source: "paradisec" | "soundcloud" | "allo-maurice", date: "YYYY-MM-DD", durationSec, audio: "<id>.m4a", bytes, transcript: "<id>.lines.json" | null, transcriptKind: "human" | "machine-draft" | null, credit}`.
- `<id>.m4a`: AAC-LC, mono, 16 kHz, 24 kbps. `<id>.lines.json`: `{"lines": [{t0, t1, text}]}`, in seconds.
- Writers clone the gist over git, commit, and push to its default branch. They pull with rebase and retry on a rejected push (`radio-capture` writes too). Upsert by `id`.

## Decisions

- **Model:** `facebook/mms-1b-all` with the `mfe` (Mauritian Creole) adapter, CC-BY-NC 4.0, used privately. Split the audio into speech segments of at most ~20 s with a voice-activity detector. Each decoded segment becomes one line with its `t0`/`t1`; drop empty segments.
- **Where it runs:** this public repo's Actions, which are unlimited and free with 4 vCPU / 16 GB runners. Gists can't run workflows, and private-repo minutes would cover only part of the audio. Triggers: nightly schedule plus manual dispatch, on `main` only. Never on pull requests or forks, so the secret is never exposed.
- **Secret:** `GIST_TOKEN`, a token with gist access only, added by the user as a repository secret. Until it exists, the workflow exits cleanly with a message saying how to add it (`gh secret set GIST_TOKEN`).
- **The public repo must not leak private media.** Never print transcript text, titles or audio details in logs; log only ids, counts and durations. Upload no artifacts. Keep the downloaded audio in the runner's temporary space only. Mask the gist id. Review the workflow output of a real run for leaks before landing.
- **Long episodes:** each job stops cleanly before 5 h 30 min. Partial progress per recording (`doneUntilSec` plus the lines so far) is saved in a `transcribe-state.json` file in the media gist, so a long backlog finishes over several nightly runs. The `.lines.json` file and `transcriptKind: "machine-draft"` are written only when an episode is complete. Newest recordings first.
- Never overwrite an item whose `transcriptKind` is `human`.

## Acceptance criteria

- Unit tests: segment-to-line conversion, resume from `doneUntilSec`, newest-first selection, skipping `human` items, and the no-gist and no-secret paths.
- When run on a synthetic test episode, built from this repo's own MMS TTS deck clips with known text (safe to log, since it's public), the transcript's character error rate against that text shall be ≤ 25%, and its line times shall fall inside the audio's duration.
- When a run hits its time limit mid-episode, the next run shall continue from `doneUntilSec` (shown with a short time limit).
- The workflow log of a real run shall contain no transcript text, titles or media URLs (checked).

## Done when

The synthetic test passes the CER bound in CI. Then either a real nightly run has transcribed at least one gist recording with a clean log, or the user has been told the exact `gh secret set GIST_TOKEN` command still needed. Report how many audio hours per runner hour it does.

## Shipping

Landing is pre-approved by the user (2026-12-16): when the ship skill reaches the step that asks whether to land, don't ask; land. Pushing main is the user's job (a hook blocks it), so don't push main.
