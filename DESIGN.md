---
name: Kreol Morisien trainer
description: A quiet, bright iPhone app for learning Mauritian Creole, where the word on the card is the only loud thing.
colors:
  white: "#ffffff"
  fill: "#f3f4f6"
  fill-pressed: "#e9ebef"
  hairline: "#e6e8ec"
  separator: "#dcdfe4"
  ink: "#111318"
  ink-soft: "#3d424b"
  muted: "#6a6f78"
  edge: "#868b94"
  daylight-blue: "#2a63f0"
  daylight-blue-pressed: "#1f52d4"
  blue-tint: "#edf2ff"
  again-red: "#c8322b"
  red-tint: "#fdeeed"
  french-amber: "#a15500"
typography:
  headword:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, system-ui, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "44px"
    fontWeight: 600
    lineHeight: 1.12
    letterSpacing: "-0.02em"
  headword-long:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, system-ui, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "34px"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  large-title:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, system-ui, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "34px"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-0.02em"
  title:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, system-ui, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "28px"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-0.02em"
  prompt:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, system-ui, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "28px"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  subtitle:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, system-ui, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "24px"
    fontWeight: 500
    lineHeight: 1.4
  section-title:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, system-ui, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "22px"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.01em"
  meaning:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, system-ui, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "22px"
    fontWeight: 500
    lineHeight: 1.3
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, system-ui, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "17px"
    fontWeight: 400
    lineHeight: 1.4
  button:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, system-ui, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "16px"
    fontWeight: 600
  secondary:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, system-ui, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.4
  label:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, system-ui, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "13px"
    fontWeight: 600
  meta:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, system-ui, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    fontFeature: "tnum"
  tab-label:
    fontFamily: "-apple-system, BlinkMacSystemFont, SF Pro Text, system-ui, Segoe UI, Roboto, Helvetica Neue, Arial, sans-serif"
    fontSize: "11px"
    fontWeight: 500
    letterSpacing: "0.01em"
rounded:
  tag: "6px"
  small: "10px"
  control: "12px"
  grade: "14px"
  card: "16px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  gutter: "16px"
  lg: "20px"
  xl: "24px"
  section: "32px"
components:
  button-primary:
    backgroundColor: "{colors.daylight-blue}"
    textColor: "{colors.white}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    height: "44px"
    padding: "0 16px"
  button-primary-hover:
    backgroundColor: "{colors.daylight-blue-pressed}"
  button-secondary:
    backgroundColor: "{colors.fill}"
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    height: "44px"
    padding: "0 16px"
  button-secondary-hover:
    backgroundColor: "{colors.fill-pressed}"
  button-header:
    backgroundColor: "{colors.blue-tint}"
    textColor: "{colors.daylight-blue}"
    rounded: "{rounded.small}"
    height: "36px"
    padding: "0 12px"
  button-confirm-destructive:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.white}"
    rounded: "{rounded.control}"
    height: "44px"
  grade:
    backgroundColor: "{colors.fill}"
    textColor: "{colors.ink}"
    rounded: "{rounded.grade}"
    height: "60px"
  grade-good:
    backgroundColor: "{colors.daylight-blue}"
    textColor: "{colors.white}"
    rounded: "{rounded.grade}"
    height: "60px"
  study-card:
    backgroundColor: "{colors.white}"
    textColor: "{colors.ink}"
    typography: "{typography.headword}"
    rounded: "{rounded.card}"
    padding: "8px 24px 16px"
  chip:
    backgroundColor: "{colors.fill}"
    textColor: "{colors.ink-soft}"
    rounded: "{rounded.pill}"
    height: "36px"
    padding: "0 14px"
  chip-on:
    backgroundColor: "{colors.blue-tint}"
    textColor: "{colors.daylight-blue}"
    rounded: "{rounded.pill}"
    height: "36px"
  field:
    backgroundColor: "{colors.white}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    height: "44px"
    padding: "10px 12px"
  group:
    backgroundColor: "{colors.fill}"
    rounded: "{rounded.card}"
    padding: "8px 16px"
  speaker:
    backgroundColor: "{colors.blue-tint}"
    textColor: "{colors.daylight-blue}"
    rounded: "{rounded.pill}"
    size: "44px"
  play:
    backgroundColor: "{colors.daylight-blue}"
    textColor: "{colors.white}"
    rounded: "{rounded.pill}"
    size: "64px"
---

# Design System: Kreol Morisien trainer

## Overview

**Creative North Star: "The Daylight Card"**

A white card read in daylight. The app is a well-made native iPhone app: white ground, near-black text, cool grey fills for anything contained, and one blue. Nothing on screen pretends to be an object from somewhere else; there is no paper, no ink, no texture. The Kreol word on the card is the only large, heavy thing in a session, and everything around it steps back to a muted 13 px line.

The world borrows only what a native app would: the system font (SF Pro on iPhone), an iOS tab bar with icons and labels, large titles on the top-level pages, inset grouped settings, bottom sheets, and a translucent tab bar that content scrolls under. Familiarity is the point: the owner should know where everything is before noticing the look.

It refuses the old exercise-book costume (ruled paper, a serif "handwriting" face, red-pen meanings, coloured notebook covers) and the gamified flashcard app (streaks, mascots, confetti, colour everywhere). It is light only, even when the phone is in dark mode.

**Key Characteristics:**

- White ground, grey fills (#f3f4f6), hairlines only where rows meet.
- One blue (#2a63f0) for the few things that act or are live; red (#c8322b) only for Again and errors.
- System font only, nothing to load offline; a 44 px headword leads every card.
- 16 px corners on cards, groups and sheets; 12 px on buttons and fields; pills for chips.
- Short, quiet motion: the answer fades in under a headword that never moves.

## Colors

A near-monochrome palette of white, cool greys and near-black, with one clean daylight blue and a red kept for two jobs.

### Primary

- **Daylight Blue** (#2a63f0): a 4.5:1-safe rendition of #2F6BFF (5.07:1 on white, 4.61:1 on the grey fill). Primary actions (Save, Good, play, the header action), the active tab, the word being spoken and the playing transcript line, translated words, switched-on chips and switches, links and the back button. Pressed and hover: **Pressed Blue** (#1f52d4).
- **Blue Tint** (#edf2ff): the ground for the speaker button, switched-on chips, translated-word pills, the playing transcript line and the done mark.

### Neutral

- **White** (#ffffff): the page, the flashcard, sheets, the toast and text fields.
- **Fill** (#f3f4f6): every contained surface that isn't floating: settings groups, the recordings list, the subtitle stage, grade buttons, secondary buttons and chips. **Fill Pressed** (#e9ebef) is its hover and pressed state.
- **Hairline** (#e6e8ec) between list rows on white; **Separator** (#dcdfe4) between rows inside a grey group.
- **Ink** (#111318): text, the headword, icons on the transport.
- **Ink Soft** (#3d424b): secondary text, the direction picker, field labels.
- **Muted** (#6a6f78): labels, IPA, metadata, inactive tabs, list speakers (4.59:1 on the fill).
- **Edge** (#868b94): the boundary of anything that must be found as a control: text fields, selects and the off switch (3.38:1 on white, 3.11:1 on the fill). Also the colour of subtitle words not yet spoken (24 px, large text).

### Semantic

- **Again Red** (#c8322b): the Again label and error text (sync failures, form errors), with **Red Tint** (#fdeeed) behind form errors.
- **French Amber** (#a15500): pure French words in a Listen transcript, always in italics too (5.0:1 on the grey fill, 4.9:1 on the blue tint). Amber stays apart from the blue for red-green colour blindness.

### Named Rules

**The One Blue Rule.** Blue marks what acts or what is live right now, nothing else. If an element is neither a primary action, the current tab, the spoken or playing text, a translated word, nor a switched-on state, it is not blue.

**The Two Reds Rule.** Red means Again or an error. Destructive actions are not red: they lose their fill, carry a trash glyph and sit apart on the left, and their confirmation button is filled ink (#111318).

**The Fill, Not Frame Rule.** Contained surfaces are grey fills without borders. A border appears only where a control must be identified at 3:1 (fields, selects, the off switch); hairlines appear only where list rows meet.

## Typography

**Font:** the system stack only (`-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, …, sans-serif`), so SF Pro on iPhone and nothing to download. Kreol and English share the face; hierarchy comes from size, weight and tone.

### Hierarchy

- **Headword** (600, 44px, 1.12, -0.02em): the Kreol word on the card; drops to **Headword Long** (34px) when the Kreol is longer than 12 characters, balanced across lines.
- **Large Title** (700, 34px, 1.1, -0.02em): Deck and Listen page titles. **Title** (700, 28px): the open recording's title, balanced.
- **Prompt** (600, 28px, 1.2): the English front when cards run English first.
- **Subtitle** (500, 24px, 1.4): the current line in the Listen stage, centred and balanced.
- **Section Title** (700, 22px, 1.25): sheet titles, the done state. Transcript heading is 20px.
- **Meaning** (500, 22px, 1.3): the English answer on the card.
- **Body** (400, 17px, 1.4): rows, fields, list Kreol (600), settings rows.
- **Button** (600, 16px; 15px on small buttons and chips): every button label.
- **Secondary** (400, 15px): English under list rows, notes and the About copy. Settings footers are 13px Muted.
- **IPA** (400, 17px, Muted): directly under the headword.
- **Label** (600, 13px): group titles and field labels. **Meta** (400, 13px, tabular figures): counts, intervals, times, list meta.
- **Tab Label** (500, 11px): tab bar.

### Named Rules

**The Loud Word Rule.** In a session the headword is the only text above 28px and the only thing at weight 600 that size. Session counts stay at 13px Muted; if a new element competes with the headword, it is too big.

## Layout

One column, 16px gutters plus safe-area insets, capped at 640px of content. Spacing steps are 4, 8, 12, 16, 20, 24 and 32px; more space sits above a group title (28px) than below it (8px). Cards fill the viewport between the one-line session header and the tab bar, with the grade row's height reserved so nothing shifts on reveal. Settings and the recordings list are inset grouped lists; the deck is a plain list with hairlines. Every touch target is at least 44px: small buttons and chips extend their hit area with a transparent pseudo-element. At 900px and wider the tab bar becomes an 88px left rail and the card column narrows to 560px.

## Elevation & Depth

Flat by default, with tonal layering (white on grey, grey on white). Exactly one in-page object is lifted, the flashcard; floating layers use a second, stronger shadow.

**Shadow Vocabulary:**

- **Card** (`0 0 0 1px rgb(17 19 24 / 0.05), 0 1px 2px rgb(17 19 24 / 0.04), 0 10px 30px -8px rgb(17 19 24 / 0.1)`): the flashcard only.
- **Float** (`0 0 0 1px rgb(17 19 24 / 0.05), 0 2px 6px rgb(17 19 24 / 0.05), 0 16px 40px -10px rgb(17 19 24 / 0.2)`): sheets, the toast.
- **Tab bar**: white at 90% with a 20px backdrop blur and a 1px hairline on top, so content reads through as it scrolls under.

**The One Lifted Card Rule.** Only the flashcard casts a shadow on the page. Groups, the stage, lists and buttons are flat fills.

## Shapes

Gently rounded, never sharp and never blobby: 16px on cards, groups, the stage, the media box and sheets (top corners only on phones); 14px on grade buttons; 12px on buttons, fields and transcript lines; 10px on small buttons; 6–7px on tags and translated-word pills; full pills on chips; circles for the speaker (44px), icon buttons (44px), the play button (64px) and the done mark (56px). Icons are authored line icons on a 24px grid at a 1.8 stroke with round caps; filled shapes only for play, pause, skip and the speaker cone.

## Components

### Study Card

The one lifted object. White, 16px corners, the Card shadow. Top row: group label (Meta) and a "New" tag on the left, the 44px blue-tint speaker on the right ("Audio pending" pill when there is no clip). Front and answer are centred together, so the headword sits above centre and never moves. The answer (IPA, meaning, note) fades in and rises 4px over 240ms, staggered 40ms. A muted "Tap to show the answer" sits at the bottom and fades out on reveal.

### Grade Buttons

Four equal grey fills, 60px tall, 14px corners: label (Button) over interval (12px, tabular). Again's label is red; Good is filled blue with white text. Hidden but reserving their row until the card is turned; they fade in over 180ms.

### Buttons

- **Primary**: blue fill, white 16px/600 label, 44px, 12px corners. Hover and pressed: Pressed Blue. Press scales to 0.97.
- **Secondary**: grey fill, ink label. Inside a grey group or panel it flips to white.
- **Header action** ("New card"): blue tint with a blue label, so the large title keeps the lead.
- **Destructive** ("Hide card", "Delete card"): no fill, ink label with a trash glyph, on the left of the sheet actions. The confirm button in a confirmation sheet is filled ink.
- **Disabled**: 40% opacity, no press.

### Chips

Pills, 36px face with a 44px hit area, grey fill, 15px/500 Ink Soft. Switched on: blue tint, blue 600 label and a check glyph, so the state never rests on colour alone.

### Inputs

White, 1px Edge border, 12px corners, 44px, 17px text (no iOS zoom). Focus: blue border plus a 3px blue ring at 22%. Placeholder in Muted. Selects carry a Muted chevron. The card-direction picker shows plain 13px text with a chevron and puts a transparent 16px select on top. Switches are iOS-sized (51 × 31): Edge track off, blue on, white knob.

### Navigation

Tab bar: three tabs (Cards, Listen, Deck), 26px line icons over 11px labels, Muted when inactive and blue when current. Sub-pages (Settings) use a blue "‹ Deck" back and a centred 17px/600 title; the player uses "‹ Recordings" over a 28px title.

### Lists and Groups

Deck rows: Kreol (17px/600) over English (15px, Muted), status right (new in Ink Soft, due in Ink 600, intervals Muted), a quiet grey speaker; hairlines between rows. Settings and recordings: grey groups with 16px corners and inset separators; action rows carry a chevron.

### Listen Stage

The player only plays: play and pause, a seek bar, previous and next sentence, and a transcript that follows playback (scrolling it by hand pauses the following for a few seconds). The current line sits large and centred on a grey stage. Kreol words are plain Ink; a pure French word is French Amber in italics. The word being said turns blue as a 2px underline sweeps in under it (220ms); with reduced motion the colour still fades but the underline just appears. A tapped word becomes a blue-tint pill holding its English meaning (white on the playing line), and a second tap restores it.

### Sheets and Toast

Bottom sheets: white, 16px top corners, Float shadow, a 30% ink backdrop; they rise 24px and fade in over 280ms. Titles in Section Title; actions right-aligned (Cancel secondary, Save primary). The toast floats at the top in white with the Float shadow, 15px/500 ink.

## Do's and Don'ts

### Do:

- **Do** keep the page white (#ffffff) and put contained surfaces on the grey fill (#f3f4f6).
- **Do** use Daylight Blue (#2a63f0) only for primary actions, the current tab, spoken or playing text, translated words and switched-on state.
- **Do** keep session chrome to one 13px Muted line so the 44px headword leads.
- **Do** give every control a 44px target, and every field, select and off switch a 3:1 Edge (#868b94) boundary.
- **Do** pair every state colour with a non-colour cue (a check, an underline, a word).
- **Do** keep motion under 300ms with the ease-out curve `cubic-bezier(0.22, 1, 0.36, 1)`; with reduced motion, keep fades and drop movement.

### Don't:

- **Don't** bring back the exercise book: no ruled lines, paper colours, serif or handwritten faces, red-pen meanings, notebook-cover colours or textures.
- **Don't** add a dark theme; the app stays light when the device is dark (`color-scheme: only light`).
- **Don't** load web fonts; the system stack is the type.
- **Don't** colour destructive actions red; red is for Again and errors.
- **Don't** add shadows to anything but the flashcard and floating layers, or borders to anything that isn't a control.
- **Don't** add streaks, mascots, confetti or other gamification.
