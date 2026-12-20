# instant-cards

## Goal

Flipping a card and grading it are instant: the answer, or the next card, is fully shown in the very next frame. No other interaction waits on an animation either. Today the code is fast, but animations hold the content back: a flip takes 347 ms and a grade 431 ms before everything is shown. Opening a tab plays a 166 ms entrance.

## Out of scope

- Speaker playback (`instant-audio`).
- Tab-switch JS work, the Deck list, search and startup (`instant-nav`).
- Changing the layout, colors or type of the redesign. Only motion and the card loop's speed change.

## Touches

- `src/views/cards.ts` (flip, grade, rendering the next card) and `src/styles.css` (every `transition` and `animation`).
- Benchmark: `npm run build && npm run perf` (`scripts/perf.mjs`). `readyMs` runs from a real tap's pointerdown until the result is in the DOM and laid out. `settledMs` runs until every animation it started has finished.

## Budgets

10× the baseline, at the default CPU ×4:

| Metric                 | Baseline  | Budget                                  |
| ---------------------- | --------- | --------------------------------------- |
| `card:flip` settledMs  | 347.4     | ≤ 34.7                                  |
| `card:grade` settledMs | 431.0     | ≤ 43.1                                  |
| `card:grade` readyMs   | 18.4      | ≤ 1.8                                   |
| `card:flip` readyMs    | 4.1       | ≤ 1                                     |
| `tab:*` settledMs      | up to 166 | equal to that tab's readyMs (no motion) |

If a budget is physically out of reach, measure the floor in the same setup (for example swapping one prebuilt node). Then land within 1.5× of it, and explain the floor with numbers in the ship summary.

## Decisions

- **Instant over motion.** The user's top priority is that the app feels instant, so no content waits on an animation. Remove the entrance, reveal, stagger and fade animations, including `card-in`, `reveal` and its delays, view entrances, and sheet and bar slide-ins. Feedback that doesn't hold content back, such as a press state, may change instantly with no transition. The flip shows the answer in the next frame.
- **Prepare the next card ahead.** While a card is showing, the next card's DOM is already built off-screen, so grading swaps it in instead of rendering. Rebuild that spare after the swap, at idle time.
- **The card and the grade buttons act on `pointerdown`,** with `click` kept for keyboard and accessibility, and never acting twice. Add `touch-action: manipulation`.
- **Changed 2026-12-20, at the user's request: the card flips on `click`, when the finger lifts, not on `pointerdown`.** Flipping on press showed the answer for a moment whenever a touch turned into a scroll. The grade buttons still act on `pointerdown`.
- Keep the reduced-motion rule. It becomes moot, since nothing animates.

## Acceptance criteria

- `npm run perf` shall meet every budget above, or the floor rule.
- When the card receives `pointerdown`, the system shall flip it in that event, and the following `click` shall not flip it back (Playwright test).
- When a grade button receives `pointerdown`, the system shall grade once and show the next card in that event (Playwright test).
- `grep -nE "animation|transition" src/styles.css` shall list only `none`, zero durations, or the reduced-motion block.
- `.claude/check` shall pass, with no existing test's expectations changed.

## Done when

`npm run build && npm run perf` meets the budgets (or the floor rule). Put the before/after table in the ship summary.

## Shipping

Landing is pre-approved by the user (2026-12-16): when the ship skill reaches the step that asks whether to land, don't ask; land. Pushing main is the user's job (a hook blocks it), so don't push main.
