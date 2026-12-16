# instant-audio

## Goal

When I tap a speaker, on a card, a Deck row or a word in Listen, the Kreol word sounds instantly, with no perceptible delay on my iPhone. Today every tap swaps the `src` of one `<audio>` element. iPhone Safari then sets up a new media pipeline (range requests through the service worker, then decoding) before any sound, which takes roughly 150–400 ms.

## Out of scope

- Tab switching, startup and the Deck list rendering (`instant-nav`).
- The audio manifest loading (`loadManifest`, also `instant-nav`).
- Clip generation, the clips themselves, and the service worker's precache.

## Touches

- `src/audio.ts` (`ClipPlayer`) and `src/app.ts` (`play`, `wordClip`, `clip`).
- The speaker handlers in `src/views/cards.ts`, `deck.ts`, `listen.ts` and `editor.ts`.
- Benchmark: `npm run build && npm run perf` (`scripts/perf.mjs`). It times from a tap's first pointerdown to the first audio start, whether an `<audio>` element's `playing` event or `AudioBufferSourceNode.start`.

## Decisions

- **Web Audio playback from decoded buffers.** One `AudioContext`. Clips are fetched (served from the precache) and decoded into `AudioBuffer`s ahead of time, so a tap only starts an `AudioBufferSourceNode`: no network, no decoding, no media pipeline. Reason: it's the only way to get iPhone latency down to the hardware floor (~10–20 ms).
- **Prefetch what's about to be tapped.** That's the current card plus the next 5 in the queue (refreshed whenever the queue changes), Deck rows as they scroll into view, and the words of the active Listen line. A bounded cache (~100 buffers, least recently used first out) keeps memory in check. Reason: anything not yet decoded when tapped falls back to waiting on a fetch.
- **Play on `pointerdown`,** not `click`, for every speaker button. The following click must not play it twice. The keyboard shortcut (S) is unchanged. Reason: it saves the finger-down time of a tap.
- **iOS rules.** Resume the `AudioContext` inside the first user gesture anywhere in the app. Set `navigator.audioSession.type = "playback"` where supported, so the silent switch doesn't mute clips (the current `<audio>` element plays in silent mode too). A card's autoplay before the first tap after launch may stay silent, which is a platform rule and the same as today.
- A new clip stops the one playing. If Web Audio is unavailable or a decode fails, the existing `<audio>` element path plays the clip.

## Acceptance criteria

- When a speaker receives `pointerdown` and its clip is decoded, the system shall start playback synchronously inside that event handler (unit test with a fake `AudioContext`).
- When the card queue is built or advances, the system shall fetch and decode the clips of the current card and the next 5 (unit test).
- When more than the cache limit of clips has been decoded, the system shall evict the least recently used (unit test).
- When a speaker is tapped, the system shall play the clip exactly once, even though `pointerdown` and `click` both fire (unit or Playwright test).
- When Web Audio is unavailable, the system shall play through the `<audio>` element (unit test).
- `npm run perf` shall report `tapToAudioMs.card` and `tapToAudioMs.deckRow` ≤ 1.5 ms at the default CPU ×4 (10×). The baseline is 16.6 and 17.4 ms in Chromium; on iPhone the gain is much larger.

## Done when

`npm run build && npm run perf` shows tap-to-audio ≤ 1.5 ms for cards and Deck rows, and a Playwright run confirms a second tap on the same clip makes no `/audio/` request. Put the before/after numbers in the ship summary.

## Shipping

Landing is pre-approved by the user (2026-12-16): when the ship skill reaches the step that asks whether to land, don't ask; land. Pushing main is the user's job (a hook blocks it), so don't push main.
