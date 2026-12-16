---

version: 1
slug: "index-html"
primary_target: "index.html"
related_targets: ["src/styles.css"]
---

# Surface brief: Kreol Morisien trainer app shell (Cards, Listen, Deck, Settings)

- Scope: the whole single-page app: Cards session, Listen library and player, Deck list and editor, Settings, sheets, word bar, toast, app icon.
- Mode: Operate. One user, iPhone home-screen app first, desktop with keyboard second.
- Job: short, frequent study sessions; hear real pronunciation; read and translate own recordings.
- Constraints: iOS Safari standalone, safe areas, 44 px targets; light theme only, even in system dark mode; system font only, nothing to load offline; bottom tab bar on phones, side rail at 900 px and up; standard controls only. Behavior, data, sync, audio and tests stay exactly as they are.
- Redesign (2026-12-16, specs/redesign.md): the exercise-book world is the anti-reference. The user saw it and hated it. No paper, ruling, serif, red pen, notebook covers, texture or handwriting.
- Open: none. The brief pins the world; no decision round ran.

## Direction contract

- THESIS: A well-made native iPhone app: white, quiet and exact, where the word on the card is the only loud thing. It refuses the exercise-book costume and the gamified flashcard app (streaks, mascots, colour everywhere).
- OWN-WORLD: White ground, near-black ink (#111318), cool grey fills (#F3F4F6) for every contained surface, hairlines only where rows meet. One blue (#2A63F0, a 4.5:1 rendition of #2F6BFF) for primary actions, the active tab, the playing line, translated words and switched-on state. Red only for Again and errors. The flashcard is the one elevated white object, with a very soft shadow; sheets, word bar and toast float the same way. System font (SF Pro), 16 px radii on cards and sheets, 12 px on buttons and fields, pills for chips.
- STORY: Open the app and the next word is already on the card; tap anywhere on it to have the answer fade in beneath, grade with the thumb, hear the word from the blue speaker. In Listen the current line is set large, the word being spoken carries a blue underline, and a tapped word turns into its blue English meaning.
- FIRST VIEWPORT: Cards on a 390 x 844 phone: one muted 13 px line (left, due, new, direction) with a hairline progress track; one white card filling the height, the group label small and muted top left, a 44 px blue-tint speaker top right, the Kreol headword at 44 px semibold centred just above the middle; four grade buttons above the tab bar, Good filled blue; translucent white tab bar with Cards in blue. Signature move: the answer rises 4 px and fades in under a headword that never moves.
- FORM: seed: none (pinned): "clean, minimal, modern and bright, like a well-made native iPhone app", "White or near-white background and near-black text. One vivid accent (a clean blue, around #2F6BFF)", "iOS-style bottom tab bar with icons and labels", "Minimal chrome around the flashcard: session stats shrink to one quiet line."
- FINISH: "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
