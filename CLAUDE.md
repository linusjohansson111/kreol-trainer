# Kreol Morisien trainer

A personal iPhone home-screen web app for learning Mauritian Creole: spaced-repetition cards, a Listen player for recordings with synced subtitles, and a deck editor. Single user. It's being rebuilt from the claude.ai prototype in `handoff/`.

## Commands

- `npm run dev`: dev server. `.claude/check`: typecheck + Biome lint + Vitest + the pytest suites of `tools/audio`, `tools/transcribe` and `tools/media`. `npm run build`: static build into `dist/`.
- `npm run e2e`: Playwright check of Listen's Library against a mocked GitHub (builds into a temp folder; not part of `.claude/check`).
- `npx biome check --write .` fixes formatting and lint.
- Card audio: `uv run --project tools/audio kreol-audio` (see `tools/audio/README.md`).
- Media transcripts: the Transcribe workflow, nightly on `main` (see `tools/transcribe/README.md`). Its log is public: print only ids, counts and durations.
- Media gist (SoundCloud episodes, the daily Allô Maurice hour, recordings handed over with `add`, and Claude's review and `publish` with the `review-library` skill): `uv run --project tools/media kreol-media` (see `tools/media/README.md`). Cron runs an installed copy: after changing `tools/media`, rerun `uv tool install --force --reinstall ./tools/media`.

## handoff/

The original single-file app and its notes (`handoff/README.md`). It's reference material to port from, not built or linted.

## data/

- `data/deck.txt`: the built-in deck, the source of truth for card content. Lines are `id|kr|ipa|en|note` (note optional). A `#Group` line sets the group for the lines after it. Line order is the order new cards are introduced.

## Gotchas

- Card ids are stored explicitly in `data/deck.txt`. Never change an existing id: progress, sync records and audio files (`<id>.m4a`) are keyed by it. Editing a card's Kreol text keeps its id.
- Hosting is GitHub Pages from a public repo, so builds use a relative base (`base: "./"`). Never put user data (progress, transcripts, tokens) in the repo: it lives on the device and in the user's private GitHub Gist.
- `public/audio/manifest.json` is bundled into the JS at build time (`virtual:audio-manifest` in `vite.config.ts`), so startup never fetches it; new clips need a rebuild.
- The build inlines the CSS into `index.html` (`inline-css` in `vite.config.ts`); the script stays a separate file on purpose (see `specs/instant-nav.md`).
- Card audio is pre-generated with Meta's MMS-TTS Mauritian model (`facebook/mms-tts-mfe`, CC-BY-NC 4.0, credited in the app). It doesn't run on the phone. Its alphabet is Lortograf spelling (no c, j or q).
- Listen's Library reads the user's second private gist, "Kreol trainer media" (`src/library.ts`): found by listing gists, files read from `gist.githubusercontent.com`. Never call `GET /gists/<media gist id>`: it returns every file's content. Listen lists only `status: "reviewed"` items and plays only a version 2 `<id>.lines.json` (words with `en` and `fr`), so nothing unchecked plays. Downloads live in IndexedDB and nothing about the Library syncs; the old `clips` and `gloss` sync records are left in the gist, unused.
- The French Web Speech voice and the "say-as" respellings from the handoff are intentionally dropped.
- The Claude features in the handoff (`window.claude.use`: sample, tts, db, assets) are intentionally dropped.
- iOS Safari is the target: test audio playback, safe areas and standalone (home-screen) mode with iPhone in mind.
- Every push to `main` deploys to Pages (`.github/workflows/pages.yml`). The service worker (`src/sw.ts`, typechecked by `tsconfig.sw.json`) precaches every built file, clips included, and answers clip range requests itself. A new deploy installs in the background (checked on launch and on resume) and shows on the launch after that, with no reload. App icons are generated at build time from `public/icon.svg`.
