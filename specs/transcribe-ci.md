# transcribe-ci

## Goal

Every recording in my private `kreol-media` library that has no transcript gets a machine-draft transcript from Meta's Mauritian Creole speech model, timed line by line so Listen can follow along. It runs in GitHub Actions within the free private-repo minutes, newest recordings first, and picks up where it stopped when minutes run out.

## Out of scope

- Getting recordings in (`radio-capture`, `paradisec-import`) and the app's Library UI (`media-library`).
- Human transcripts (PARADISEC's), which are never overwritten.

## Touches

- New `tools/transcribe/`: a Python uv project. Its pure tests go in `.claude/check`; the model stack is installed only in CI (like `tools/audio`).
- `kreol-media` (private, branch `library`): a new `.github/workflows/transcribe.yml` and `transcribe-state.json`.

## Shared interface: `kreol-media`, branch `library`

- `index.json` is `{"version": 1, "items": [Item]}`. An Item is `{id, title, source: "paradisec" | "soundcloud" | "allo-maurice", date: "YYYY-MM-DD", durationSec, audio: "audio/<id>.m4a", bytes, transcript: "transcripts/<id>.json" | null, transcriptKind: "human" | "machine-draft" | null, credit}`.
- `audio/<id>.m4a`: AAC-LC, mono, 16 kHz, 24 kbps. `transcripts/<id>.json`: `{"lines": [{t0, t1, text}]}`, in seconds.
- Writers upsert by `id`, and pull with rebase and retry on a rejected push (`radio-capture` writes to the same repo).

## Decisions

- **Model:** `facebook/mms-1b-all` with the `mfe` (Mauritian Creole) adapter, CC-BY-NC 4.0, used privately. Split the audio into speech segments of at most ~20 s with a voice-activity detector. Each decoded segment becomes one line with its `t0`/`t1`; drop empty segments. Reason: it's the only public Mauritian Creole speech recognizer.
- **Where it runs:** a workflow in `kreol-media`, so the audio never touches a public repo or its logs and artifacts. It installs `tools/transcribe` from this public repo at a pinned commit SHA that exists on GitHub. Until `main` is pushed, that may be the pushed feature branch's SHA; leave a note saying when to bump it. Free private runners are 2 vCPU / 7 GB: load the model once per run.
- **Budget (the user chose free minutes, partial):** a nightly schedule plus a manual trigger. Each run stops cleanly before 50 minutes. `transcribe-state.json` tracks minutes used this month and stops new work at 1,800 of the 2,000 free minutes. Newest recordings first.
- **Resumable:** partial progress per recording (segments done up to `doneUntilSec`) is saved in `transcribe-state.json`, so a long episode finishes over several runs. The transcript file and `transcriptKind: "machine-draft"` are written only when the episode is complete.
- Never overwrite an item whose `transcriptKind` is `human`.

## Acceptance criteria

- Unit tests: segment-to-line conversion, the budget arithmetic (month rollover included), resume from `doneUntilSec`, newest-first selection, and that `human` items are skipped.
- When the workflow runs on a synthetic test episode, built from this repo's own MMS TTS deck clips with known text, the transcript's character error rate against that text shall be ≤ 25%, and its line times shall fall inside the audio's duration. Remove the test item afterwards.
- When a run hits its time limit mid-episode, the next run shall continue from `doneUntilSec`, not start over (shown in CI with a short time limit).
- No audio or transcript shall appear in this public repo or in any public workflow log or artifact.

## Done when

A real run in `kreol-media` transcribes the synthetic test episode within the CER bound, and the budget state shows the minutes used. Report the per-hour cost in runner minutes, so the user knows how many hours of audio a month the free minutes cover.

## Shipping

Landing is pre-approved by the user (2026-12-16): when the ship skill reaches the step that asks whether to land, don't ask; land. Pushing main is the user's job (a hook blocks it), so don't push main.
