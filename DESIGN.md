---

name: Kreol Morisien trainer
description: A pupil's exercise book for learning Mauritian Creole.
colors:
paper: "#f7f8fd"
paper-dark: "#0f1330"
sheet: "#ffffff"
sheet-dark: "#161b3d"
sheet-2: "#eef0f9"
ink: "#1a1f4d"
ink-dark: "#eceefb"
ink-2: "#454b75"
pencil: "#62678a"
pencil-dark: "#959cc4"
hair: "#e0e3f1"
hair-2: "#cdd2ea"
blue-ink: "#2b3fae"
blue-ink-dark: "#9aaaff"
blue-fill-dark: "#4d63dc"
blue-tint: "#e8ebfb"
red-pen: "#c92f2a"
red-pen-dark: "#ff8277"
red-tint: "#fcebea"
cover-red: "#d64a3c"
cover-blue: "#3a6fd8"
cover-green: "#2f9461"
cover-yellow: "#e0aa22"
cover-violet: "#7b4fc4"
cover-orange: "#e2762c"
typography:
headword:
fontFamily: "Alegreya, Iowan Old Style, Georgia, serif"
fontSize: "clamp(42px, 13vw, 58px)"
fontWeight: 700
lineHeight: "64px"
letterSpacing: "-0.01em"
subtitle:
fontFamily: "Alegreya, Iowan Old Style, Georgia, serif"
fontSize: "25px"
fontWeight: 500
lineHeight: "32px"
page-title:
fontFamily: "-apple-system, SF Pro Text, Segoe UI, Roboto, sans-serif"
fontSize: "32px"
fontWeight: 700
lineHeight: 1.1
letterSpacing: "-0.02em"
meaning:
fontFamily: "-apple-system, SF Pro Text, Segoe UI, Roboto, sans-serif"
fontSize: "22px"
fontWeight: 650
lineHeight: "32px"
body:
fontFamily: "-apple-system, SF Pro Text, Segoe UI, Roboto, sans-serif"
fontSize: "17px"
fontWeight: 400
lineHeight: 1.45
label:
fontFamily: "-apple-system, SF Pro Text, Segoe UI, Roboto, sans-serif"
fontSize: "13px"
fontWeight: 600
rounded:
chip: "999px"
control: "12px"
grade: "14px"
stage: "18px"
card: "22px"
spacing:
rule: "32px"
subrule: "8px"
gutter: "16px"
margin-indent: "64px"
components:
button-primary:
backgroundColor: "{colors.blue-ink}"
textColor: "{colors.sheet}"
rounded: "{rounded.control}"
height: "44px"
padding: "0 16px"
button-secondary:
backgroundColor: "{colors.sheet}"
textColor: "{colors.ink}"
rounded: "{rounded.control}"
height: "44px"
padding: "0 16px"
grade-good:
backgroundColor: "{colors.blue-ink}"
textColor: "{colors.sheet}"
rounded: "{rounded.grade}"
height: "62px"
grade-again:
backgroundColor: "{colors.sheet}"
textColor: "{colors.red-pen}"
rounded: "{rounded.grade}"
height: "62px"
chip-on:
backgroundColor: "{colors.blue-tint}"
textColor: "{colors.blue-ink}"
rounded: "{rounded.chip}"
height: "36px"
speaker:
backgroundColor: "{colors.blue-ink}"
textColor: "{colors.sheet}"
rounded: "{rounded.chip}"
size: "52px"
---

# Design System: Kreol Morisien trainer

## Overview

**Creative North Star: "The Exercise Book"**

The trainer is a pupil's French-ruled cahier, not a flashcard app. Kreol is written in pen on Seyès-ruled paper; English meanings arrive in the teacher's red pen. Blue-black ink is the voice of the app, and the ruling appears only on the surfaces where Kreol is studied: the card and the Listen subtitle stage. Everything around them is plain, quiet paper with standard iOS-style controls.

Dark mode is the ink-blue cover of the same book, not an inverted page. The user rejected a sterile, clinical look; calm comes from restraint in the chrome, not from removing character from the page.

**Key Characteristics:**

- Kreol is written (Alegreya), English is printed (system face).
- Text sits exactly on the ruling: `src/views/ruling.ts` moves the ruling under the Kreol baseline and pads following lines onto the next rule.
- Meanings appear in red pen, written in left to right.
- During a session the card is the only thing at full strength.

## Colors

Cool white paper, blue-black ink, one blue for action and one red for meaning; cahier cover colours mark deck groups. Every colour pairs a light and a dark value through `light-dark()` in `src/styles.css`.

### Primary

- **Blue Ink** (#2b3fae; #9aaaff text and #4d63dc fill in dark): primary buttons, Good, the speaker, the current tab, selected chips, the session meter.
- **Red Pen** (#c92f2a; #ff8277 in dark): English meanings on the card and in subtitles, Again, the Mark button, destructive actions, errors.

### Neutral

- **Paper** (#f7f8fd / #0f1330): the page ground.
- **Sheet** (#ffffff / #161b3d): cards, sheets, grouped rows, the stage.
- **Ink** (#1a1f4d / #eceefb): primary text and headwords.
- **Ink 2** (#454b75 / #bfc4e3): secondary text.
- **Pencil** (#62678a / #959cc4): counts, metadata, inactive tabs, hints.
- **Hairline** (#e0e3f1 / #283063) and **Hairline 2** (#cdd2ea / #353e78): list rules and control borders.

### Ruling

- **Seyès rule** (rgb(98 118 206 / 0.26)): every 32px. **Sub-rule** (rgb(98 118 206 / 0.07)): every 8px. **Margin** (rgb(208 49 45 / 0.38)): one vertical line at 47px.

### Covers

- **Cover red, blue, green, yellow, violet, orange** (#d64a3c, #3a6fd8, #2f9461, #e0aa22, #7b4fc4, #e2762c): one per deck group (Top 100, 101–250, 251–500, 501–1000, Phrases, user groups), drawn as a small cover tab beside the group name.

### Named Rules

**The Two Pens Rule.** Blue ink acts, red pen means. Never use red for decoration or blue for meanings.

**The Quiet Chrome Rule.** Session chrome (counts, direction picker, tab bar) stays in pencil so the card carries the screen.

## Typography

**Pen face:** Alegreya (self-hosted variable woff2, `src/fonts/`), fallback Iowan Old Style, Georgia. Every Kreol word uses it, set with `lang="mfe"`.
**Print face:** the system UI stack (SF Pro on iPhone). All English, labels, buttons and data.
**IPA:** the system stack with Noto Sans and DejaVu Sans fallbacks for IPA glyphs, in blue ink.

### Hierarchy

- **Headword** (Alegreya 700, 42–58px, 64px line): the Kreol word on a card.
- **Subtitle** (Alegreya 500, 25px, 32px line): the current line on the Listen stage.
- **Page title** (system 700, 32px, -0.02em): Deck, Listen; player titles at 26px; navigation titles 17px semibold.
- **Meaning** (system 650, 22px, 32px line, red pen): English on the card back.
- **Body** (system 400, 17px, 1.45): rows, settings, sheets.
- **Label** (system 600, 13–14px): tags, group titles, counts, grade intervals (tabular numerals).

**The Written-Printed Rule.** If it's Kreol, it's in Alegreya; if it's English, it's in the system face. A tapped subtitle word switches face along with its language.

## Layout

Single column, max 640px content plus 16px gutters, inside safe-area insets. Phones get a fixed bottom tab bar (54px plus the bottom inset); at 900px and up it becomes a 92px left rail and the Cards view narrows to 560px. The Cards view fills the viewport height so the grade buttons sit above the tab bar, within thumb reach. Ruled surfaces indent text to 64px, past the red margin. Vertical rhythm on ruled surfaces is the 32px rule; elsewhere spacing runs on 8px steps (8, 12, 16, 22, 26).

## Elevation & Depth

Mostly flat paper with one lift for objects you hold.

**Shadow Vocabulary**

- `--shadow-card` (`0 1px 0 rgb(26 31 77 / .06), 0 14px 32px -14px rgb(26 31 77 / .22)`): the card, the stage, the done page, the Listen guide.
- `--shadow-float` (`0 10px 34px -8px rgb(26 31 77 / .28)`): sheets, the word bar, toasts.

Lists and settings groups use hairlines and a 1px ring instead of shadows.

## Shapes

Gently rounded: 22px on cards and sheets, 18px on the stage and media, 14px on grade buttons and groups, 12px on controls, full pills for chips, the speaker and the direction picker. Group cover tabs are 10 x 13px with a darker spine.

## Components

- **Study card** (signature): white sheet, Seyès ruling masked to fade at the edges, red margin, cover tab and group name top left, speaker or "Audio pending" pill top right, headword on a rule in the upper third, answer (IPA, meaning, note) written in on tap with a 0.42s left-to-right clip.
- **Grade buttons**: four equal columns, 62px tall, label plus interval. Again is red-pen outlined, Good is filled blue ink, Hard and Easy are white. Hidden (no layout shift) until the card is turned.
- **Buttons**: 44px (36px small), 12px radius. Primary is filled blue ink; secondary is white with a hairline border that turns blue on hover; danger uses red text, danger-fill uses red. Press scales to 0.97; disabled is 45% opacity.
- **Speaker**: a 52px (40px small) blue-ink circle; when no clip matches it becomes a grey "Audio pending" pill that plays nothing.
- **Chips**: 36px pills; pressed state is blue tint with blue text (`aria-pressed`).
- **Word list**: hairline-separated rows, Kreol in pen above English in print, status at right (blue "due", intervals in pencil), cover tab at left.
- **Settings groups**: white grouped rows with 1px hairline ring, 52px rows, iOS-style switch in blue ink.
- **Sheets**: native `<dialog>` as a bottom sheet with a grab handle on phones, centered at 700px and up.
- **Word bar**: floating white panel above the tab bar with a faint red ring; word in pen, meaning in red pen, actions below.

## Do's and Don'ts

### Do:

- **Do** put new Kreol text on a ruled surface with a 32px line height and call `alignRuling` so it sits on the rules.
- **Do** use red pen (#c92f2a) for every English meaning shown against Kreol.
- **Do** keep session chrome in pencil (#62678a) and let the card be the strongest thing on screen.
- **Do** use the cover colours only to identify deck groups.

### Don't:

- **Don't** spread the ruling to lists, settings or sheets; it belongs to the study surfaces.
- **Don't** set English in Alegreya or Kreol in the system face.
- **Don't** add streaks, mascots, confetti or other gamification.
- **Don't** make the ruling darker than the 0.26 alpha rule; stronger, it reads as a costume.
