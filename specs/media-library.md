# media-library

## Goal

In Listen, a Library lists every recording in my private `kreol-media` GitHub repo: the Spoken Morisien Corpus, Radio One's "Enquête en Direct" and Radio Plus's "Allô Maurice". Tapping one downloads it once to the device and plays it with its transcript in the normal Listen player, with tap-to-translate. Machine-made transcripts are clearly labeled as unverified drafts.

## Out of scope

- Getting recordings into the repo (`radio-capture`, `paradisec-import`) and transcribing them (`transcribe-ci`).
- The existing own-recordings flow (Add recording), which stays as is.

## Touches

- `src/views/listen.ts`, `src/views/settings.ts`, `src/media.ts` (IndexedDB blobs) and `src/sync.ts` (token reuse). New `src/library.ts`.
- `Line` in `src/subs.ts`: `{t0, t1, text}`, in seconds.

## Shared interface: the private repo `linusjohansson111/kreol-media`, branch `library`

- `index.json` is `{"version": 1, "items": [Item]}`. An Item is `{id, title, source: "paradisec" | "soundcloud" | "allo-maurice", date: "YYYY-MM-DD", durationSec, audio: "audio/<id>.m4a", bytes, transcript: "transcripts/<id>.json" | null, transcriptKind: "human" | "machine-draft" | null, credit}`.
- `audio/<id>.m4a`: AAC-LC, mono, 16 kHz, 24 kbps, under 100 MB.
- `transcripts/<id>.json`: `{"lines": [Line]}`.

## Decisions

- **One token.** Settings explains making a fine-grained GitHub token with Gists read/write plus Contents read-only on `kreol-media`, which replaces the gist-only token. A gist-only token keeps syncing, and the Library then says it needs Contents access. Reason: the user wants it simple, and no extra secrets.
- **Read through the GitHub contents API** with the raw media type. It allows browser requests and handles files up to 100 MB. The index refreshes on opening Listen and works offline from cache.
- **Download on tap** with progress, store in IndexedDB, and request `navigator.storage.persist()`. Show each download's size, and allow removing a download.
- **Library transcripts stay out of the sync gist.** Each device fetches and caches them from `kreol-media`; only the user's own line edits are stored, as a small override record. Reason: a 3-hour transcript in the gist would slow every sync.
- **Labels.** "Machine draft, unverified" on `machine-draft` items, "Human transcript" on `human` ones, and "No transcript yet" when there's none. Each item shows its `credit`.
- Newest first, with a source filter. Everything here is private: nothing from `kreol-media` is ever written to the public repo or the Pages build.

## Acceptance criteria

- When `index.json` is malformed or has unknown fields, the system shall skip bad items and show the rest (unit test).
- When a transcript file loads, the system shall produce the same `Line[]` that Listen plays (unit test).
- When the GitHub API is mocked with a fixture index, audio and transcript, tapping an item shall download, play and show the transcript with its label, and after an offline reload it shall still play (Playwright).
- When the token lacks Contents access, the Library shall say so, and sync shall keep working (Playwright with a mocked 403).
- When a library item is opened, the system shall not add its lines to the `clips` collection unless the user edits them (unit test).

## Done when

The Playwright scenario above passes against the mocked API, and `.claude/check` passes.

## Shipping

Landing is pre-approved by the user (2026-12-16): when the ship skill reaches the step that asks whether to land, don't ask; land. Pushing main is the user's job (a hook blocks it), so don't push main.
