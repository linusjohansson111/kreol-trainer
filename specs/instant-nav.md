# instant-nav

## Goal

Switching tabs (Cards, Listen, Deck, Settings), searching the Deck and opening the app all feel instant. Today the Deck tab rebuilds its whole list every time it's shown (124 ms with the CPU slowed 4×), every search keystroke re-renders it, and startup waits up to 1.2 s for the audio manifest before showing the first card.

## Out of scope

- Speaker playback (`instant-audio`), which owns `ClipPlayer` and the speaker handlers.
- Any change to the look (the redesign stays as it is) or to behavior.

## Touches

- `src/main.ts` (`route`, startup), `index.html` (tab bar) and `src/audio.ts` (`loadManifest` only).
- The `show`/`render` paths of `src/views/deck.ts`, `cards.ts`, `listen.ts` and `settings.ts`, and `src/styles.css`.
- Benchmark: `npm run build && npm run perf` (`scripts/perf.mjs`). Baseline at CPU ×4: startup 85 ms; tab switch deck 124, listen 19.7, settings 22.2, cards 30.8 ms; Deck search keystroke 28.7 ms.

## Decisions

- **Showing a tab only toggles visibility.** A view re-renders only what changed while it was hidden (a dirty flag set from store changes), never a full rebuild on show. Reason: tab switches should do no work.
- **Build the Deck list once.** Searching and the group filter hide and show the existing rows against a precomputed lowercase index, instead of rebuilding HTML. A row's status ("due", "3 d") updates only when its card changed. Offscreen rows use `content-visibility: auto`. If the first build is too slow, render the first screenful synchronously and the rest in idle chunks.
- **The tab bar switches on `pointerdown`,** like native iOS tab bars, with `click` kept for keyboard and accessibility, and never navigating twice.
- **Startup never waits on a fetch.** Import the audio manifest at build time (clips are committed and need a redeploy anyway), so the first card renders straight away with its audio state known. Drop the 1.2 s race in `main.ts`.
- Keep the redesign's look. Replace a costly CSS effect (for example the tab bar's `backdrop-filter`) only when the benchmark or a profile shows it costs.

## Acceptance criteria

- `npm run perf` shall report every `tabSwitchMs` value ≤ 12 ms at CPU ×4 (Deck: 124 → ≤ 12).
- `npm run perf` shall report `deckSearchKeystrokeMs` ≤ 10 ms and `startupMs` ≤ 60 ms.
- When the app starts, the system shall render the first card without awaiting any network or cache fetch (unit test or a Playwright check with `/audio/manifest.json` blocked).
- When a tab bar item receives `pointerdown`, the system shall switch to that view in the same event, and the following `click` shall not navigate again (Playwright test).
- When a card is graded, edited or synced while the Deck is hidden, the Deck shall show the change the next time it's opened (test).
- `.claude/check` shall pass, with no existing test's expectations changed.

## Done when

`npm run build && npm run perf` meets every budget above. Put the before/after table in the ship summary.

## Shipping

Landing is pre-approved by the user (2026-12-16): when the ship skill reaches the step that asks whether to land, don't ask; land. Pushing main is the user's job (a hook blocks it), so don't push main.
