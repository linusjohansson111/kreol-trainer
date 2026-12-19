# listen-play-only

## Goal

Listen becomes a play-only player for my Library. It lists only recordings that Claude has reviewed, shows each word as it's spoken, and gives pure French words their own colour and French spelling. Tapping any word shows its English meaning in another colour. There's nothing to type, add or edit.

## Out of scope

- The tools that filter, review and publish (`kreol-filter`, `library-review`). The cards, deck and editor views.
- Deleting old `clips` or `gloss` records from the sync gist: they're left untouched, just unused. Deleting them is irreversible and gains nothing.

## Touches

- `src/views/listen.ts`, `src/library.ts` (`LibItem`, `parseIndex`, `parseTranscript`, `Library`, `libKey`/`saveLibLines`/diff helpers) and its tests, `src/media.ts`, `src/subs.ts`, `src/app.ts` (glossary), `src/gloss.ts` and its test, `data/glossary.txt`, `scripts/e2e.mjs`.
- `CLAUDE.md`: the `data/glossary.txt` entry and the Library gotcha about `lib:` patches.
- It reads the index `status` (`specs/kreol-filter.md`), the source `"added"`, and `<id>.lines.json` version 2 (`specs/library-review.md`).

## Decisions

- **What's listed:** the Library lists only items with `status: "reviewed"` and a version 2 transcript. Anything else, including an unknown transcript version, stays hidden. Reason: nothing unfiltered may ever play.
- **Clearing the device:** on launch, the app deletes stored downloads (`library` and `transcripts`) of items that aren't listed or whose `bytes` changed. It also deletes own recordings (`files`). Reason: audio from before the filter is already on the phone.
- **Controls:** play and pause, a seek bar, back and forward (previous and next sentence), and a transcript that follows playback and can be scrolled by hand. That's all.
- **Words:** the word under the playhead (`t0`..`t1`) is highlighted and animated, following DESIGN.md and respecting reduced motion. Kreol words are plain. A word with `fr: true` shows its `w` in the French colour. Tapping any word swaps it in place to its `en` in a translation colour, and a second tap swaps it back. The French, translation and current-word styles must be clearly distinct and readable in light and dark.
- **Removed:** own uploads and the add flow, the transcript paste, the line editor, Sync timing, the word bar with "Add meaning", the word-clip button, `lib:` line-edit patches (no longer read or written), the glossary (`data/glossary.txt`, `src/gloss.ts`, `app.glossary`, the `gloss` collection) and the machine-draft labels.

## Acceptance criteria

- When the index has items whose status is missing, `recorded`, `filtered`, `rejected` and `reviewed`, the Library shall list only the `reviewed` one.
- When the device holds a download of an item that isn't listed or whose `bytes` changed, launching shall delete it.
- When the playback time is inside a word's `t0`..`t1`, that word shall carry the current-word state.
- When a word has `fr: true`, it shall render its `w` with the French style.
- When any word is tapped, it shall show its `en` with the translation style, and a second tap shall restore it.
- Listen shall contain no file input, text input, textarea, add button, line editor or sync control (a DOM test).
- `.claude/check` passes with the glossary and line-edit code removed.

## Done when

`npm run e2e`, against a mocked GitHub with a version 2 fixture, shows the reviewed recording playing: one word highlighted in sync, a French word coloured, a tapped word showing English. The non-reviewed fixtures are absent.

## Shipping

Landing is pre-approved by the user (2026-12-19): when the ship skill reaches the step that asks whether to land, don't ask; land. Pushing main is the user's job (a hook blocks it), so don't push main.
