# Media gist

Fills the private media gist, described **"Kreol trainer media"**, that the app's Library reads: Radio One's "Enquête en Direct" from SoundCloud, Radio Plus's "Allô Maurice" recorded live every morning, and any recording handed over with `add`. Claude reviews each one and publishes only the real Kreol in it. Private study only: audio, transcripts and metadata go to that gist and nowhere else, never into this repo.

The gist is flat: `index.json`, `<id>.m4a` (AAC-LC, mono, 16 kHz, 24 kbps), `<id>.draft.json` drafts (written by the nightly filter, `tools/transcribe`) and `<id>.lines.json` transcripts (written by `publish`). It's found by its description with `gh`, created if missing, and cloned over git into `~/.local/share/kreol-media/gist/`, with working files, reviews and logs beside it. Pushes go through gh's git credential helper; a rejected push pulls with rebase and retries.

Each item's `status` moves along: every upload is `recorded`; the nightly filter makes it `filtered` (with a `draft`) or `rejected`; `publish` makes it `reviewed` (or `rejected` when the review keeps nothing). A missing status means `recorded`.

## Commands

From the repo root, `kreol-media` is `uv run --project tools/media kreol-media`.

- `kreol-media fetch-soundcloud` adds the 50 newest episodes whose title contains "Enquête en Direct" (ignoring case and accents) from `soundcloud.com/r1_maurice`, its playlists included, skipping ids already in the index. `--dry-run` only lists them. Ids are `sc-<upload date>-<permalink slug>`.
- `kreol-media record-allo-maurice` records Radio Plus's live stream for 1 hour and uploads it as `allo-<date>` (Mauritius date). Logs go to `~/.local/share/kreol-media/logs/allo-<date>.log`. `--duration SECONDS` changes the length.
- `kreol-media record-allo-maurice --test` is the end-to-end check: it records 10 s (or `--duration`), uploads `allo-test-<date>`, reads it back through the GitHub API, then removes it. With `--keep` the test item stays, to take it through a review.
- `kreol-media add <file-or-link> [--title T]` uploads any audio or video, a local file or a link yt-dlp can read, as `add-<date>-<slug of the title>` (local date) with source `added`. Only its audio is kept, in the library format. The title defaults to the file name or the link's title. Playlists are refused.
- `kreol-media review-list`, `review-show <id> [--from N] [--count M]` and `publish <id>`: see "Reviewing" below.

**Rotation.** GitHub refuses every push to a gist over its size quota (about 100 MB; this one hit it at 106 MB). So before each upload, `record-allo-maurice` and `add` remove the oldest Allô Maurice recordings, whatever their status, until all the gist's audio is under 80 MB (and under 95 MB with the upload; when removing them all wouldn't be enough, none are removed), deleting their audio, drafts and transcripts and squashing the gist's history to one commit so it actually shrinks. That leaves room for one new hour (about 11 MB). An upload that would still take the gist past 95 MB is refused, and the file stays in `work/`. A failed rotation doesn't stop an upload that fits. Reviewed recordings take less: only their kept Kreol. Once over the quota, GitHub refuses every push, even a removal, and the tool says so: the way out is a new gist (back up the files, delete the gist, let the tool create a new one and push them back), as done on 2026-12-19.

## The daily recording

The recording runs 06:00 to 07:00 Mauritius time (UTC+4, no daylight saving time): 03:00 in Swedish winter, 04:00 in summer. To install or update the cron job, from the repo root:

```sh
uv tool install --force --reinstall ./tools/media   # a copy cron can run, independent of this checkout
kreol-media install-cron
```

It adds a marked block to your crontab with `CRON_TZ=Indian/Mauritius` and `0 6 * * *`, then sets `CRON_TZ` back to the local zone for any line below it. Cron's output goes to `logs/cron.log`.

**The computer must be awake at that time.** A sleeping laptop records nothing, and the morning is lost.

A dropped stream reconnects inside ffmpeg; if ffmpeg gives up, a new part starts and the parts are joined, so the recording still ends at 07:00. Every reconnect and gap is logged.

## Reviewing

Claude does this in a session when asked, with the `review-library` skill (`.claude/skills/review-library/SKILL.md`). No API key, nothing nightly.

- `kreol-media review-list` lists the `filtered` items, newest first: id, date, duration, and the draft's line count and minutes of speech.
- `kreol-media review-show <id> [--from N] [--count M]` prints the draft's numbered lines (100 by default), each word with its French candidate as `word[fr:mot]`. It's for reading on this machine only.
- The review, written by Claude at `~/.local/share/kreol-media/review/<id>.json`, is `{"lines": [{"i": <draft line index>, "words": [{"fr": bool, "en": "…"}]}]}`: one entry per kept line, its words matching the draft line's one to one, each with an English meaning. `fr: true` is allowed only where the draft has a French candidate. Lines not listed are cut.
- `kreol-media publish <id>` checks the review against the draft, then joins the kept lines' `[t0, t1]` stretches in order, with 0.6 s of silence between them and 20 ms fades at each cut, into the library format. It replaces `<id>.m4a`, writes `<id>.lines.json` (`{"version": 2, "lines": [{t0, t1, words: [{t0, t1, w, fr?: true, en}]}]}`, in seconds of the cut audio, `w` being the French spelling where `fr` is true), sets the item `reviewed` with the new `bytes` and `durationSec`, deletes the draft, and squashes the gist's history so the uncut audio is really gone. A review that keeps no lines sets `rejected` and removes the audio. Logs go to `logs/publish-<id>.log`: ids, counts and minutes only.

## The stream

`https://stream.radio.co/s8cc7a5da4/listen` is the stream Radio Plus's own site plays (`live.radioplus.mu/webradio`, "Listen live to Radio Plus"). Checked on 2026-12-16: its ICY headers say `icy-name: Radio Plus Ltd` and `icy-url: https://radioplus.defimedia.info/`, radio.co's status for the station shows "Radio Plus - Écouté ou pou tendé", and a 60-second test recording worked. The station also runs `https://stream.radioplus.mu:8000/radio.mp3` (`icy-name: RadioPlus`, listed on radio-browser.info), which is unused. If the stream moves, change `STREAM_URL` in `src/kreol_media/record.py` only after the same checks.

## SoundCloud

As of 2026-12-16, only one "Enquête en Direct" episode is public on `r1_maurice` (29 October 2024). The station's replay playlists list hundreds of hours, but none of their tracks are playable from here.
