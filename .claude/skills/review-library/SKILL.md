---
name: review-library
description: Reviews filtered recordings in the media gist line by line, cuts everything that isn't real Kreol, gives every kept word an English meaning, and publishes the cut audio to the Library. Also adds any audio or video (a file or a link) to the pipeline. Use when the user asks to process, review or publish new recordings, or hands over a recording to add.
---
The user doesn't speak Kreol, so a wrong transcript would teach them wrong Kreol. **Cutting beats guessing.**

Run `kreol-media` from the repo root as `uv run --project tools/media kreol-media` (the installed copy that cron runs may be older). Transcript text stays on this machine and in the private gist: never put it in the repo, a commit, an issue, a web tool or a log. Report only ids, counts and minutes.

## A recording to add

When the user hands over a file or a link (audio or video): `kreol-media add <file-or-link> [--title T]`. It uploads the audio only as `add-<date>-<slug>`, status `recorded`. The nightly Transcribe workflow filters it into a draft; to filter it sooner, offer `gh workflow run transcribe.yml --ref main`. It can be reviewed once `review-list` shows it.

## Reviewing

1. `kreol-media review-list`: the `filtered` recordings, newest first. Review the ones the user named, otherwise all of them, newest first.
2. Read the draft 100 lines at a time, to the end: `kreol-media review-show <id> --from N`. Each line shows `#<index> <start>-<end> (<n> words)`, then its words; a word with a French candidate shows it as `word[fr:mot]`.
3. Decide each line:
   - **Cut** it unless the whole line reads as real, sensible Kreol Morisien. One garbled word, a non-word, a French or English sentence, a broken fragment or a line that doesn't make sense is enough to cut it. Words can't be corrected, only cut with their line. When unsure, cut.
   - **Keep** it otherwise, and give **every** word `en`: its English meaning in this sentence, short (`"I"`, `"Sunday"`, `"to go"`). For grammar words, give their role in brackets: `pe` → `"(ongoing)"`, `ti` → `"(past)"`, `pou` → `"(future)"` or `"for"`, as the sentence uses it.
   - Set `"fr": true` only on a word shown with `[fr:…]`, and only when that French word is clearly what's meant in this sentence. Then the Library shows the French spelling. Otherwise `"fr": false`.
4. After each block of 100 lines, write its kept lines to `~/.local/share/kreol-media/review/<id>.part-<NNNN>.json` (`NNNN` the block's first line, zero-padded), and `{"lines": []}` when nothing is kept:
   ```json
   {"lines": [
     {"i": 12, "words": [{"fr": false, "en": "I"}, {"fr": false, "en": "(ongoing)"}, {"fr": false, "en": "to go"}, {"fr": true, "en": "school"}]}
   ]}
   ```
   `i` is the line's `#` index, and `words` has exactly one entry per draft word, in order. A line not listed is cut.
5. Join the parts into the review file:
   `jq -s '{lines: (map(.lines) | add)}' ~/.local/share/kreol-media/review/<id>.part-*.json > ~/.local/share/kreol-media/review/<id>.json`
6. `kreol-media publish <id>`. It checks the review against the draft and names the first problem (fix that part, join again, rerun). Then it cuts the audio to the kept lines with 0.6 s pauses, uploads it with the transcript, deletes the draft and squashes the gist's history so the uncut audio is gone. A review that keeps nothing rejects the recording and removes its audio.
7. Report each recording in one line: kept and cut lines, minutes of speech kept of the total, and the published minutes (from publish's last log line).
