# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

One person, the owner, learning Kreol Morisien (Mauritian Creole). They study on an iPhone opened from the home screen, and sometimes on a computer. Sessions are short and frequent: a few minutes of cards, or listening to a recording a tutor or friend made.

## Product Purpose

A personal trainer for Mauritian Creole. Spaced-repetition cards (1,206 built-in words and phrases, ranked by estimated frequency) that play real Mauritian audio; a Listen player for the user's own recordings with time-synced Creole subtitles and tap-to-translate; a deck editor. Progress follows the user between devices through their private GitHub Gist. Success: the user studies daily without friction and hears correct pronunciation.

## Positioning

Built for one language that general apps don't cover. Card audio is generated ahead of time with Meta's MMS-TTS Mauritian voice, so the app never falls back to a French voice. Listen works with any recording the user brings, transcript included.

## Operating Context

- iOS Safari in standalone (home-screen) mode is the main target: safe areas, audio playback rules, one-handed use.
- Desktop browser with keyboard: Space flips, 1–4 grade, S speaks.
- Recordings come from italki tutors, voice notes from Mauritian friends, or files on the device; transcripts as .srt/.vtt or pasted text.

## Capabilities and Constraints

- Cards: Again / Hard / Good / Easy, SM-2-like intervals ported unchanged from the prototype. Two due cards to one new card. 20 new cards per day by default, "Learn 10 more".
- Listen: subtitles, word follow, loop line, pause after each line, speed, tap-to-sync timing, edit lines, copy as SRT, word bar with meaning edit and "+ Card".
- Deck: search, group filter, edit, hide, reset, custom cards. Settings: new cards per day, autoplay, sync token, reset progress.
- Static site on GitHub Pages from a public repo. User data stays on the device and in the user's private gist.
- Terminology: Kreol words use Lortograf spelling. "Card", "deck", "recording", "line", "meaning".

## Brand Commitments

- Name: "Kreol Morisien trainer".
- Mood: calm, focused study. Clean, minimal, modern and bright, like a well-made native iPhone app; bottom tab bar (Cards, Listen, Deck).
- Light only: the app stays bright even when the device is in dark mode. System font only, no web fonts.
- Never the exercise-book look (ruled paper, serif or handwritten type, red-pen marks, notebook covers): the owner saw it and hated it (2026-12-16).
- About must credit the voice: Meta MMS-TTS (`facebook/mms-tts-mfe`), CC-BY-NC 4.0.

## Evidence on Hand

- `data/deck.txt`: real card content (Kreol, IPA, English, notes). The IPA is approximate and not checked by a native speaker; say so in About.
- No recordings ship with the app; Listen starts empty.

## Product Principles

- Study never waits on the network.
- Real pronunciation or none: show "audio pending" rather than a wrong voice.
- The card is the focus; everything else steps back during a session.
- Keep the prototype's study behavior; change how it looks, not how it schedules.
