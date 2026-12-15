# app-rebuild

## Goal

On my iPhone and my computer I study the Kreol deck with spaced-repetition cards that play real Mauritian audio. I listen to my own recordings with synced subtitles and tap-to-translate, and I manage the deck, all in a calm, focused, iPhone-native design. My progress follows me between devices through a private GitHub Gist.

## Out of scope

- Generating audio (`card-audio`). Offline service worker, web app manifest, icons and deploy (`pages-pwa`).
- Claude features (`window.claude.use`), the French Web Speech voice and the say-as field. All are dropped.
- Grammar, sentence cards, speaking practice, migrating claude.ai progress, syncing media files.

## Touches

- `handoff/index.html`: the behavior to port (Cards, Listen, Deck, settings). `handoff/README.md` describes it.
- `data/deck.txt` (`id|kr|ipa|en|note`, `#Group` lines) and `data/glossary.txt` (`kr|en`), read at build time.
- `src/main.ts` (entry), `src/text.ts` (`norm`), and `index.html` `<body>`. `pages-pwa` owns `<head>` additions.
- Audio interface, produced by `card-audio`: `audio/manifest.json` (relative to the app base) is `{"voice": string, "clips": {"<card id>": {"file": "<card id>.m4a", "text": "<kr it was generated from>"}}}`, and the clips live at `audio/<file>`. The manifest may be absent.
- Sync interface, also read by `card-audio`: one private gist holding the file `kreol-trainer-sync.json`, containing `{"version": 1, "collections": {"srs": {}, "cards": {}, "gloss": {}, "clips": {}, "meta": {}}}`. Every record carries `updatedAt` (ms epoch). A deletion is `{"deleted": true, "updatedAt": …}`. `cards` records are keyed by card id: `{kr, en, ipa?, note?, group?, custom?: true, hidden?: true, updatedAt}`.

## Decisions

- **Port the behavior unchanged.** That covers the `sched()` intervals and ease rules, queue interleaving (2 due : 1 new), new cards per day (default 20), "Learn 10 more", re-inserting a card due within 25 min, the keyboard shortcuts (Space, 1–4, S), card direction, and every Listen and Deck feature. Reason: it works, and the user hasn't used it enough to want changes.
- **Fresh visual design with the impeccable skill.** Mood: calm, focused study. iPhone-native, with a bottom tab bar (Cards, Listen, Deck), safe areas, light and dark. Reason: the user asked for a fresh direction.
- **Audio comes only from the manifest.** A card has audio when its manifest entry exists and the entry's `text` equals the card's current `kr`. Otherwise it shows "audio pending". The Kreol side auto-plays when shown, and a setting turns that off. Listen's word bar plays a word's card clip when one exists. Reason: the goal is hearing correct pronunciation.
- **Storage.** Timestamped records in localStorage (collections `srs`, `cards`, `gloss`, `clips`, `meta`). Listen media blobs go in IndexedDB, keyed by clip id. Reason: media survives a reload, and the records are what sync.
- **Sync.** The user pastes a GitHub token (gist scope) in Settings, and it's stored only on the device. The app finds its gist by file name, or creates it as private. It syncs on launch, on return to the foreground, and debounced after changes. Merge is last-write-wins per record by `updatedAt`, with tombstones for deletions. A failed sync never blocks study, and Settings shows the last sync time or the error. Reason: the user's choice.
- Custom card ids are `c-<slug>-<base36 time>`, so they never collide with the built-in `b-` ids. Editing a card keeps its id. The prototype's `DECKV` wipe is dropped, since progress starts fresh.
- About credits the voice: Meta MMS-TTS (`facebook/mms-tts-mfe`), CC-BY-NC 4.0.
- Split the code into modules (deck, scheduler, store, sync, media, views), with unit tests for the pure parts.

## Acceptance criteria

- When the app loads, the system shall build 1,206 cards from `data/deck.txt` in file order, with their groups.
- When a card is graded Again, Hard, Good or Easy, the system shall return the same `{ivl, ease, reps, due}` as the prototype's `sched()` (unit test with a table of cases).
- When a session starts, the system shall queue due cards interleaved two-to-one with at most (new per day − new introduced today) new cards (unit test).
- When the speaker is pressed and the card's manifest entry matches its `kr`, the system shall play that clip. Where there is no matching entry, it shall show "audio pending" and play nothing.
- When an .srt or .vtt file is imported, or text is pasted one line per sentence, the system shall produce the same lines and timings as the prototype (unit test).
- When a subtitle word is tapped, the system shall toggle it to its English meaning: user meanings first, then single-word cards, then the glossary, including the prototype's "-la" and compound rules (unit test).
- When the page is reloaded after a recording was added, the system shall play it without asking for the file again.
- When two record sets are merged, the system shall keep the newer `updatedAt` per record and keep tombstones (unit test).
- When sync fails because the network is down or the token is bad, the system shall keep working locally and show the error in Settings.
- While the viewport is phone-sized, the system shall show a bottom tab bar that clears the safe-area insets.
- `grep -rE "window\.claude|speechSynthesis" src` shall return nothing.

## Done when

In the dev build, two browser profiles that share one token and a real private gist end up with the same card schedule and the same custom card after grading and adding on one and syncing both. A recording with an imported .srt still plays with tap-to-translate after a reload.

## Shipping

Landing is pre-approved by the user (2026-12-15): when the ship skill reaches the step that asks whether to land, don't ask; land. Pushing main is the user's job (a hook blocks it), so don't push main. Pushing this feature branch to origin is fine.
