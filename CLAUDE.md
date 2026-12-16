# Kreol Morisien trainer

A personal iPhone home-screen web app for learning Mauritian Creole: spaced-repetition cards, a Listen player for recordings with synced subtitles, and a deck editor. Single user. It's being rebuilt from the claude.ai prototype in `handoff/`.

## Commands

- `npm run dev`: dev server. `.claude/check`: typecheck + Biome lint + Vitest + the audio generator's pytest. `npm run build`: static build into `dist/`.
- `npx biome check --write .` fixes formatting and lint.
- Card audio: `uv run --project tools/audio kreol-audio` (see `tools/audio/README.md`).

## handoff/

The original single-file app and its notes (`handoff/README.md`). It's reference material to port from, not built or linted.

## data/

- `data/deck.txt`: the built-in deck, the source of truth for card content. Lines are `id|kr|ipa|en|note` (note optional). A `#Group` line sets the group for the lines after it. Line order is the order new cards are introduced.
- `data/glossary.txt`: extra `kr|en` meanings for Listen's tap-to-translate, used alongside the single-word cards.

## Gotchas

- Card ids are stored explicitly in `data/deck.txt`. Never change an existing id: progress, sync records and audio files (`<id>.m4a`) are keyed by it. Editing a card's Kreol text keeps its id.
- Hosting is GitHub Pages from a public repo, so builds use a relative base (`base: "./"`). Never put user data (progress, transcripts, tokens) in the repo: it lives on the device and in the user's private GitHub Gist.
- Card audio is pre-generated with Meta's MMS-TTS Mauritian model (`facebook/mms-tts-mfe`, CC-BY-NC 4.0, credited in the app). It doesn't run on the phone. Its alphabet is Lortograf spelling (no c, j or q).
- The French Web Speech voice and the "say-as" respellings from the handoff are intentionally dropped.
- The Claude features in the handoff (`window.claude.use`: sample, tts, db, assets) are intentionally dropped.
- iOS Safari is the target: test audio playback, safe areas and standalone (home-screen) mode with iPhone in mind.
- Every push to `main` deploys to Pages (`.github/workflows/pages.yml`). The service worker (`src/sw.ts`, typechecked by `tsconfig.sw.json`) precaches every built file, clips included, and answers clip range requests itself. A new deploy installs in the background (checked on launch and on resume) and shows on the launch after that, with no reload. App icons are generated at build time from `public/icon.svg`.
