# Media gist

Fills the private media gist, described **"Kreol trainer media"**, that the app's Library reads: Radio One's "Enquête en Direct" from SoundCloud, and Radio Plus's "Allô Maurice" recorded live every morning. Private study only: audio and metadata go to that gist and nowhere else, never into this repo.

The gist is flat: `index.json`, `<id>.m4a` (AAC-LC, mono, 16 kHz, 24 kbps) and `<id>.lines.json` transcripts (written by `transcribe-ci`). It's found by its description with `gh`, created if missing, and cloned over git into `~/.local/share/kreol-media/gist/`, with working files and logs beside it. Pushes go through gh's git credential helper; a rejected push pulls with rebase and retries.

## Commands

From the repo root, `kreol-media` is `uv run --project tools/media kreol-media`.

- `kreol-media fetch-soundcloud` adds the 50 newest episodes whose title contains "Enquête en Direct" (ignoring case and accents) from `soundcloud.com/r1_maurice`, its playlists included, skipping ids already in the index. `--dry-run` only lists them. Ids are `sc-<upload date>-<permalink slug>`.
- `kreol-media record-allo-maurice` records Radio Plus's live stream for 3 hours, uploads it as `allo-<date>` (Mauritius date) with no transcript, then keeps only the 30 newest Allô Maurice recordings, squashing the gist's history to one commit so it actually shrinks. Logs go to `~/.local/share/kreol-media/logs/allo-<date>.log`.
- `kreol-media record-allo-maurice --duration 10` is the end-to-end check: any duration under 3 hours records, uploads `allo-test-<date>`, reads it back through the GitHub API, then removes it.

## The daily recording

Allô Maurice runs 06:00 to 09:00 Mauritius time (UTC+4, no daylight saving time): 03:00 in Swedish winter, 04:00 in summer. To install or update the cron job, from the repo root:

```sh
uv tool install --force --reinstall ./tools/media   # a copy cron can run, independent of this checkout
kreol-media install-cron
```

It adds a marked block to your crontab with `CRON_TZ=Indian/Mauritius` and `0 6 * * *`, then sets `CRON_TZ` back to the local zone for any line below it. Cron's output goes to `logs/cron.log`.

**The computer must be awake at that time.** A sleeping laptop records nothing, and the morning is lost.

A dropped stream reconnects inside ffmpeg; if ffmpeg gives up, a new part starts and the parts are joined, so the recording still ends at 09:00. Every reconnect and gap is logged.

## The stream

`https://stream.radio.co/s8cc7a5da4/listen` is the stream Radio Plus's own site plays (`live.radioplus.mu/webradio`, "Listen live to Radio Plus"). Checked on 2026-12-16: its ICY headers say `icy-name: Radio Plus Ltd` and `icy-url: https://radioplus.defimedia.info/`, radio.co's status for the station shows "Radio Plus - Écouté ou pou tendé", and a 60-second test recording worked. The station also runs `https://stream.radioplus.mu:8000/radio.mp3` (`icy-name: RadioPlus`, listed on radio-browser.info), which is unused. If the stream moves, change `STREAM_URL` in `src/kreol_media/record.py` only after the same checks.

## SoundCloud

As of 2026-12-16, only one "Enquête en Direct" episode is public on `r1_maurice` (29 October 2024). The station's replay playlists list hundreds of hours, but none of their tracks are playable from here.
