# media-library

## Goal

In Listen, a Library lists every recording in my private media gist: the Spoken Morisien Corpus, Radio One's "Enquête en Direct" and Radio Plus's "Allô Maurice". Tapping one downloads it once to the device and plays it with its transcript in the normal Listen player, with tap-to-translate. Machine-made transcripts are clearly labeled as unverified drafts. It uses the same GitHub token the app already syncs with: nothing new to set up.

## Out of scope

- Getting recordings into the gist (`radio-capture`, `paradisec-import`) and transcribing them (`transcribe-ci`).
- The existing own-recordings flow (Add recording), which stays as is.

## Touches

- `src/views/listen.ts`, `src/views/settings.ts`, `src/media.ts` (IndexedDB blobs) and `src/sync.ts` (the GitHub client and token). New `src/library.ts`.
- `Line` in `src/subs.ts`: `{t0, t1, text}`, in seconds.

## Shared interface: the media gist

The user's GitHub database is gists; the sync gist holds `kreol-trainer-sync.json`. Media lives in a second private gist with the description **"Kreol trainer media"**, owned by the same account. It's kept apart because GitHub's gist API returns every file's content on each read and write of a gist, and audio would make every sync huge. Gists are flat (no folders):

- `index.json` is `{"version": 1, "items": [Item]}`. An Item is `{id, title, source: "paradisec" | "soundcloud" | "allo-maurice", date: "YYYY-MM-DD", durationSec, audio: "<id>.m4a", bytes, transcript: "<id>.lines.json" | null, transcriptKind: "human" | "machine-draft" | null, credit}`.
- `<id>.m4a`: AAC-LC, mono, 16 kHz, 24 kbps, under 100 MB. `<id>.lines.json`: `{"lines": [Line]}`.

## Decisions

- **Find the gist** with the existing token: `GET /gists`, matching on the description. **Read files** from `https://gist.githubusercontent.com/<owner>/<gistId>/raw/<file>`. That's verified to allow browser requests (`access-control-allow-origin: *`), and the CDN caches it for up to 5 minutes, which is fine for media. Never call `GET /gists/<mediaGistId>`: it would return every file's content.
- **Download on tap** with progress, store in IndexedDB (typed `audio/mp4`), and request `navigator.storage.persist()`. Show each download's size, and allow removing a download. Downloaded items play offline.
- **Library transcripts stay out of the sync gist.** Each device fetches and caches them from the media gist; only the user's own line edits are stored, as a small override record. Reason: a 3-hour transcript in the sync gist would slow every sync.
- **Labels.** "Machine draft, unverified" on `machine-draft` items, "Human transcript" on `human` ones, and "No transcript yet" when there's none. Each item shows its `credit`.
- Newest first, with a source filter. Nothing from the media gist is ever written to the public repo or the Pages build.

## Acceptance criteria

- When `index.json` is malformed or has unknown fields, the system shall skip bad items and show the rest (unit test).
- When a `.lines.json` file loads, the system shall produce the same `Line[]` that Listen plays (unit test).
- When the GitHub API and gist raw URLs are mocked with a fixture index, audio and transcript, tapping an item shall download, play and show the transcript with its label, and after an offline reload it shall still play (Playwright).
- When the app syncs, the system shall never request the media gist through `api.github.com/gists/<id>` (test).
- When a library item is opened, the system shall not add its lines to the `clips` collection unless the user edits them (unit test).

## Done when

The Playwright scenario passes against the mocks, and `.claude/check` passes.

## Shipping

Landing is pre-approved by the user (2026-12-16): when the ship skill reaches the step that asks whether to land, don't ask; land. Pushing main is the user's job (a hook blocks it), so don't push main.
