# library-review

## Goal

When I ask Claude Code to process new recordings, it reads each filtered draft and cuts every sentence that isn't real, sensible Kreol. It confirms pure French words and writes an English meaning for every word in context. It then rebuilds the audio from the kept sentences only and publishes it to my Library. I can also hand Claude any audio or video, as a file or a link, and it enters the same pipeline. Allô Maurice records 1 h a day.

## Out of scope

- The language filter and drafts (`kreol-filter`). The app (`listen-play-only`). Card audio.
- Any Anthropic API key or nightly translation: the review runs only when I ask, in a session.

## Touches

- `tools/media/`: `cli.py`, `index.py` (`make_item`, `files_of`, `prune_selection`), `gist.py` (`publish`, `squash`), `record.py`, `audio.py`, `README.md`.
- A new project skill, `.claude/skills/review-library/SKILL.md`. The `CLAUDE.md` Commands line for media.
- The media gist: `status` and `<id>.draft.json` as defined in `specs/kreol-filter.md`.

## Shared interface: the published transcript

- `<id>.lines.json` is `{"version": 2, "lines": [{t0, t1, words: [{t0, t1, w, fr?: true, en}]}]}`, in seconds of the published (cut) audio. `w` is the displayed word: the Kreol spelling, or the French spelling when `fr` is true. `en` is its English meaning in that sentence.
- After publishing, the item has `status: "reviewed"`, `transcript: "<id>.lines.json"`, and `audio`, `bytes` and `durationSec` of the cut file. `draft` is removed.
- A new source, `"added"`, covers recordings I hand to Claude.

## Decisions

- **`kreol-media review-list`** lists `filtered` items, newest first, with id, date, duration and line count.
- **`kreol-media review-show <id> [--from N] [--count M]`** prints numbered draft lines with each word's French candidate. It's for Claude to read locally. Transcript text never leaves the machine except to the private gist.
- **The review file**, written by Claude at `~/.local/share/kreol-media/review/<id>.json`, is `{"lines": [{"i": <draft line index>, "words": [{"fr": bool, "en": "…"}]}]}`. It has one entry per kept line, and its words match the draft line's words one to one. `fr: true` is allowed only where the draft has a French candidate. Any line not listed is cut.
- **`kreol-media publish <id>`** checks the review against the draft. It joins the kept lines' `[t0, t1]` stretches in order, with 0.6 s of silence between them (short fades, no padding beyond `t0`/`t1`), in the usual AAC format, and rebases all times. It replaces `<id>.m4a`, writes `<id>.lines.json`, updates the item and deletes the draft. It then squashes the gist history so the original audio is really gone. If no lines are kept, it sets `status: "rejected"` and removes the audio.
- **The skill** walks the newest `filtered` recordings, or the ones I name. For each line, Claude cuts it if it doesn't read as real, sensible Kreol, and a garbled word is enough. Claude confirms a French candidate only when the French word is clearly what's meant in that sentence. Claude gives every kept word an English meaning in context. It then writes the review file, publishes, and reports kept and cut lines and minutes per recording. Reason: the user doesn't speak Kreol, so a wrong transcript would teach wrong Kreol. Cutting beats guessing.
- **`kreol-media add <file-or-url> [--title T]`** reads a local file, or a link through yt-dlp. It keeps only the audio, converts it to the library format, and uploads it as source `"added"`, id `add-<date>-<slug>`, `status: "recorded"`, so the nightly filter picks it up.
- **Allô Maurice** records 06:00–07:00 Mauritius time (1 h). A `--test` flag replaces the "shorter than the show means test" rule. Every upload (`record-allo-maurice`, `fetch-soundcloud`, `add`) sets `status: "recorded"`. Rotation removes the oldest Allô Maurice items, whatever their status, until all the gist's audio is under 80 MB, and deletes their drafts too. It runs before each upload (`record-allo-maurice`, `add`). Reason (changed 2026-12-19, during implementation): GitHub refused every push once the gist reached 106 MB ("above its size quota"), so 30 hours (about 330 MB) can't fit. To get under it, the three 3 h recordings of 17-19 December were trimmed to 06:00-07:00.

## Acceptance criteria

- Unit tests cover: review validation (unknown line index, word-count mismatch, `fr` on a word with no candidate), time rebasing, the status transitions, rotation removing drafts, `add` ids, and the 1 h default.
- When `publish` runs on a draft and review, the audio's duration shall equal the kept stretches plus the pauses (±0.2 s), and every word shall fall inside its line and inside the audio.
- When `publish` succeeds, the gist shall have no draft for the item, and its history shall be a single commit.
- When the review keeps no lines, `publish` shall set `status: "rejected"` and remove the item's audio.
- When `add` gets a video link, it shall upload audio only, with `status: "recorded"`.

## Done when

End to end on an `allo-test` item: a short recording, a draft (a real one if `kreol-filter` has landed, otherwise a fixture), the skill run, then `publish`. Reading the gist back through the GitHub API shows `status: "reviewed"`, a v2 transcript and the expected audio duration. Then remove the test item. Reinstall the cron copy (`uv tool install --force --reinstall ./tools/media`) and check the crontab block still starts at 06:00.

## Shipping

Landing is pre-approved by the user (2026-12-19): when the ship skill reaches the step that asks whether to land, don't ask; land. Pushing main is the user's job (a hook blocks it), so don't push main.
