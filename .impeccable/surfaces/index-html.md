---

version: 1
slug: "index-html"
primary_target: "index.html"
related_targets: ["src/styles.css"]
---

# Surface brief: Kreol Morisien trainer app shell (Cards, Listen, Deck, Settings)

- Scope: the whole single-page app: Cards session, Listen library and player, Deck list and editor, Settings.
- Mode: Operate. One user, iPhone home-screen app first, desktop with keyboard second.
- Job: short, frequent study sessions; hear real pronunciation; read and translate own recordings.
- Constraints: iOS Safari standalone, safe areas, light and dark following the system; bottom tab bar on phones, side rail at 900px and up; standard controls only.
- Answers from the user (2026-12-16): sterile/clinical would feel wrong; a quiet progress line during sessions; light and dark equally important (follow system).
- Open: the decision page round stayed unanswered while building; the assigned direction was built. If the user later picks another card, restyle tokens and the card/stage treatment.

## Direction contract

- THESIS: The trainer is a pupil's exercise book, not a flashcard app. Kreol is written in pen on Seyès-ruled paper, and English meanings arrive in the teacher's red pen. It refuses the grey, clinical utility look of the category.
- OWN-WORLD: Cool white paper and blue-black fountain ink; the ink-blue cahier cover in dark mode. Faint violet Seyès ruling with a red margin rule on the study surfaces only. Red pen for meanings and Again; blue ink for primary actions. Cahier cover colours (red, blue, green, yellow, violet, orange) mark deck groups. Alegreya for every Kreol word, the system face for everything English.
- STORY: Open the app and the next word is already on the page; tap to have the answer written in under it, grade with the thumb, hear the word. In Listen the current subtitle line is written on the same ruled paper and any word turns into its red-pen meaning when tapped.
- FIRST VIEWPORT: Cards tab on a 390 x 844 phone: a pencil-grey progress line (left, due, new, direction) and a 2 px meter; one ruled card filling the height with the group cover tab, speaker or "Audio pending", the Kreol headword sitting exactly on a rule in the upper third; four grade buttons above the tab bar, Good in blue ink. Signature move: ruling aligned to the text baselines by ruling.ts, and the answer written in with a left-to-right clip.
- FORM: grounded candidate 4 of 7 (school exercise book), seed:2c06460469ed913f. Raises: transit diagram (the card alone at full strength, session chrome in pencil), Japanese dense web (hairline word list for the 1,206-card deck), type specimen (card face ranked by scale alone).
- FINISH: "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
