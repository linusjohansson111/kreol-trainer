# instant-nav

## Goal

Switching tabs (Cards, Listen, Deck, Settings), searching the Deck and opening the app are instant: about 10× faster than today. Today the Deck tab rebuilds its whole list every time it's shown, every search keystroke re-renders it, and startup waits up to 1.2 s for the audio manifest before showing the first card.

## Out of scope

- Speaker playback (`instant-audio`), which owns `ClipPlayer` and the speaker handlers.
- Card flip and grade, and removing animations and transitions (`instant-cards`). This feature makes the JS work fast; `instant-cards` makes the content appear without motion delays.
- Any change to the look or to behavior.

## Touches

- `src/main.ts` (`route`, startup), `index.html` (tab bar) and `src/audio.ts` (`loadManifest` only).
- The `show`/`render` paths of `src/views/deck.ts`, `cards.ts`, `listen.ts` and `settings.ts`, and `src/styles.css` (layout containment only).
- Benchmark: `npm run build && npm run perf` (`scripts/perf.mjs`). `readyMs` runs from a real tap's pointerdown until the result is in the DOM and laid out.

## Budgets

10× the baseline, at the default CPU ×4:

| Metric                  | Baseline | Budget                  | Measured (2026-12-16) |
| ----------------------- | -------- | ----------------------- | --------------------- |
| `tab:deck` readyMs      | 91.5     | ≤ 9.2                   | 3.6–4.0               |
| `tab:listen` readyMs    | 33.0     | ≤ 3.3                   | 2.0–2.2               |
| `tab:settings` readyMs  | 31.6     | ≤ 3.2                   | 2.0–2.2               |
| `tab:cards` readyMs     | 25.3     | ≤ 2.5                   | 1.4–1.8               |
| `deckSearchKeystrokeMs` | 23.0     | ≤ 4.8 (1.5 × floor 3.2) | 4.2–5.0               |
| `startupMs`             | 53.7     | ≤ 35 (1.5 × floor 23.5) | 42–44 (not met)       |

If a budget is physically out of reach, measure its floor in the same benchmark setup: for example a blank page served by the same service worker for startup, or toggling `hidden` on an empty view for tabs. Then land within 1.5× of that floor, and explain the floor with numbers in the ship summary.

Measured after rebasing onto instant-audio and instant-cards. Floors, measured the same way at CPU ×4 (medians of 15 or more runs):

- Search: a keystroke whose only work is toggling `hidden` on one row of the built list takes 3.0–3.2 ms (laying out a 1,200-row list and restyling the row); the app takes 4.2 ms in the same harness, and `npm run perf` varies from 4.4 to 5.9 ms between runs. Splitting the list into chunks of 100 only brought that to 2.5 ms.
- Startup: a blank page served by the same service worker that inserts the card inline takes 16.7 ms. The same page with this app's CSS inlined and a one-line module script, the minimum for this app's shape, takes 22–23.5 ms. The app takes 42–44 ms (45–48 ms for the baseline build, measured alternately with it). What's left is the app's own work before the first card: about 12 ms of JS (evaluating the bundle, parsing the deck and the manifest, building the queue and the card) and 6.5 ms for the first style and layout.
- Tried and dropped for startup: inlining the script into index.html (+14 ms: Chrome keeps compiled code for scripts the service worker serves, not for inline ones), parsing the deck at build time (JSON.parse of the parsed deck takes 1.1 ms, parsing deck.txt 1.2 ms), and code-splitting the other tabs (no measurable change once they're set up in idle time).

## Decisions

- **Showing a tab only toggles visibility.** A view re-renders only what changed while it was hidden (a dirty flag set from store changes), never a full rebuild on show. Use CSS containment (`contain`, `content-visibility`) so showing a view doesn't lay out the others.
- **Build the Deck list once.** Searching and the group filter hide and show the existing rows against a precomputed lowercase index; HTML is never rebuilt. A row's status updates only when its card changed. Offscreen rows use `content-visibility: auto` with an intrinsic size. If the first build is too slow, render the first screenful synchronously and the rest in idle chunks, before the Deck is first opened.
- **The tab bar and the Settings gear act on `pointerdown`,** like native iOS tab bars, with `click` kept for keyboard and accessibility, and never navigating twice. Add `touch-action: manipulation` on interactive elements.
- **Startup never waits on a fetch.** Import the audio manifest at build time (clips are committed and need a redeploy anyway) and drop the 1.2 s race in `main.ts`. Render the Cards view first. Load the code for Listen, Deck, Settings and the editor after the first card is on screen (dynamic import or idle-time init), if that's what it takes to reach the startup budget.

## Acceptance criteria

- `npm run perf` shall meet every budget above, or the floor rule.
- When the app starts, the system shall render the first card without awaiting any network or cache fetch (Playwright check with `/audio/manifest.json` blocked).
- When a tab bar item receives `pointerdown`, the system shall switch to that view in the same event, and the following `click` shall not navigate again (Playwright test).
- When a card is graded, edited or synced while the Deck is hidden, the Deck shall show the change the next time it's opened (test).
- `.claude/check` shall pass, with no existing test's expectations changed.

## Done when

`npm run build && npm run perf` meets the budgets (or the floor rule). Put the before/after table in the ship summary.

## Shipping

Landing is pre-approved by the user (2026-12-16): when the ship skill reaches the step that asks whether to land, don't ask; land. Pushing main is the user's job (a hook blocks it), so don't push main.
