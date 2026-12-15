# Kreol Morisien trainer

A personal iPhone home-screen web app for learning Mauritian Creole: spaced-repetition cards, a Listen player for recordings with synced subtitles, and a deck editor. Single user. It's being rebuilt from the claude.ai prototype in `handoff/`.

## Commands

- `npm run dev`: dev server. `.claude/check`: typecheck + Biome lint + Vitest. `npm run build`: static build into `dist/`.
- `npx biome check --write .` fixes formatting and lint.

## handoff/

The original single-file app and its notes (`handoff/README.md`). It's reference material to port from, not built or linted. The deck data (`RAW` in `handoff/index.html`, `data/ranked.json`) is the source of truth for card content until it's moved into `src/`.

## Gotchas

- A card's id is `b-` + a slug of its Kreol text. Changing the Kreol text changes the id, which orphans that card's progress and its audio file (audio is named by card id).
- Hosting is GitHub Pages from a public repo, so builds use a relative base (`base: "./"`). Never put user data (progress, transcripts, tokens) in the repo: it lives on the device and in the user's private GitHub Gist.
- Card audio is pre-generated with Meta's MMS-TTS Mauritian model (`facebook/mms-tts-mfe`, CC-BY-NC 4.0, credited in the app). It doesn't run on the phone. Its alphabet is Lortograf spelling (no c, j or q).
- The French Web Speech voice and the "say-as" respellings from the handoff are intentionally dropped.
- The Claude features in the handoff (`window.claude.use`: sample, tts, db, assets) are intentionally dropped.
- iOS Safari is the target: test audio playback, safe areas and standalone (home-screen) mode with iPhone in mind.
