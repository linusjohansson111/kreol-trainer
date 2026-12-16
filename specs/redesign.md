# redesign

## Goal

The app looks clean, minimal, modern and bright, like a well-made native iPhone app. The current "pupil's exercise book" theme goes: the user saw it and hated it. Everything works exactly as before; only the look changes.

## Out of scope

- Any change to behavior, features, data, sync, audio or tests.
- The PWA manifest, service worker and deploy (`pages-pwa`).

## Touches

- `src/styles.css`, the view markup in `src/app.ts`, `src/ui.ts` and `src/views/`, and `src/icons.ts`.
- `src/fonts/` (removed).
- `DESIGN.md`, `PRODUCT.md` and `.impeccable/`: rewrite them for the new direction.
- If `pages-pwa` has landed: the icon's single SVG source and the `theme-color` meta, recolored to the new palette.

## Decisions

These are the brief. Don't ask the user design-taste questions.

**Use the impeccable skill (`~/.claude/skills/impeccable`) for the whole job.** The user asked for the UI design skills to make it really good, so this isn't a quick restyle. Run its setup (`impeccable context`, `reference/craft-floor.md`), then:

1. **Redesign** through `reference/new-work.md` and `reference/new-work-world.md`, treating the exercise-book look as the anti-reference. Mode: Operate. The pinned brief below wins over the skill's own taste.
2. **Document** the new world as `DESIGN.md` (`document`), and update `PRODUCT.md`.
3. **Refine** with `distill` and `quieter` (minimalism), `typeset`, `layout`, `adapt` (iPhone), and `animate` (subtle only).
4. **Assess** with `critique` (heuristic score) and `audit` (accessibility, responsive). Fix what they find and repeat until the critique has no significant issues.
5. **Polish** last (`polish`), verifying every view at iPhone size with `impeccable shot` or a browser.

- **Drop the exercise-book metaphor completely**: no paper, ruled lines, serif fonts (Alegreya), red-pen marks, colored notebook covers, or textured or handwritten touches. Reason: the user hated it.
- **Light, bright theme only.** White or near-white background and near-black text. One vivid accent (a clean blue, around `#2F6BFF`), used sparingly: primary actions, the active tab, the playing line, translated words. Red only for "Again" and errors. No dark theme, even when the device is in dark mode. Reason: the user asked for bright.
- **Type:** the system font stack only (SF Pro on iPhone), with no web fonts. Clear hierarchy: a large headword, a medium meaning, small muted labels and IPA. Reason: native, modern, and nothing to load offline.
- **Layout:** generous whitespace and few borders (hairlines or very soft shadows). Rounded corners around 16 px on cards and sheets. iOS-style bottom tab bar with icons and labels, safe-area insets, 44 px touch targets. Minimal chrome around the flashcard: session stats shrink to one quiet line. Reason: clean and minimal.
- **Motion:** short and subtle (the card flip stays), with reduced motion respected.

## Acceptance criteria

- `grep -rniE "alegreya|@font-face|fonts.googleapis" src index.html` shall return nothing, and `src/fonts/` shall be gone.
- When rendered at 390×844 with `prefers-color-scheme: dark` emulated, the system shall still show the light theme (Playwright screenshot check).
- Body text and controls shall meet WCAG AA contrast (4.5:1 for text, 3:1 for UI components) against their backgrounds.
- `.claude/check` shall pass, with no existing test changed.

## Done when

Playwright screenshots of the built app at 390×844 (Cards front and back, Listen with a transcript, Deck, Settings sheet) show a white background, the system font and the single blue accent. The agent looks at them itself, fixes anything that's cluttered or off-brief, and lists the screenshot paths in its summary.

## Shipping

Landing is pre-approved by the user (2026-12-16): when the ship skill reaches the step that asks whether to land, don't ask; land. Pushing main is the user's job (a hook blocks it), so don't push main.
