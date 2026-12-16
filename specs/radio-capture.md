# radio-capture

## Goal

My private media gist gets the 50 newest "Enquête en Direct" episodes from Radio One's SoundCloud, plus a recording of Radio Plus's "Allô Maurice" every day, captured live from 06:00 to 09:00 Mauritius time by a script that cron runs on my computer.

## Out of scope

- Transcription (`transcribe-ci`), the app's Library UI (`media-library`) and the PARADISEC corpus (`paradisec-import`).

## Touches

- New `tools/media/`: a Python uv project beside `tools/audio/`. Add its pure tests to `.claude/check` and its install to `.claude/setup`.
- The user's crontab, and the media gist (below). It doesn't exist yet: create it as a private (secret) gist with the description "Kreol trainer media" and an initial `index.json`. Don't create anything else on GitHub. The private repo `kreol-media` made earlier is abandoned: don't use it.

## Shared interface: the media gist

A second private gist, separate from the sync gist (`kreol-trainer-sync.json`), owned by the user's account, with the description **"Kreol trainer media"**. Flat files:

- `index.json` is `{"version": 1, "items": [Item]}`. An Item is `{id, title, source: "paradisec" | "soundcloud" | "allo-maurice", date: "YYYY-MM-DD", durationSec, audio: "<id>.m4a", bytes, transcript: "<id>.lines.json" | null, transcriptKind: "human" | "machine-draft" | null, credit}`.
- `<id>.m4a`: AAC-LC, mono, 16 kHz, 24 kbps, under 100 MB. `<id>.lines.json`: `{"lines": [{t0, t1, text}]}`, in seconds.
- Writers clone the gist over git (`https://gist.github.com/<id>.git`, authenticated with gh's credential helper), commit, and push to its default branch. They pull with rebase and retry on a rejected push (`transcribe-ci` writes too). Upsert items by `id`, and never touch another item's transcript.

## Decisions

- **Private study only (the user's decision, 2026-12-16).** Audio and metadata go only to the media gist: never into this public repo, its Pages build, CI logs or artifacts. Keep the local gist clone and working files in `~/.local/share/kreol-media/`.
- **SoundCloud.** Use yt-dlp (pinned in the uv project) on `https://soundcloud.com/r1_maurice`. Take tracks whose title contains "Enquête en Direct", matched ignoring case and accents. Pick the 50 newest by upload date, newest first; if fewer exist, take all and report the count. Skip ids already in the index. Ids are `sc-<YYYY-MM-DD>-<slug>`. Credit: "Radio One Maurice, Enquête en Direct (SoundCloud)".
- **Allô Maurice stream.** Find Radio Plus's official live-stream URL (radioplus.mu or Defimedia player, station directories as a cross-check). Verify it before relying on it: a 60-second test recording, plus the station name from the stream's ICY metadata or response headers. Never guess. If no verifiable URL can be found, stop and report what was tried.
- **Recorder.** A `record-allo-maurice` command captures exactly 3 h with ffmpeg reconnect options, so a dropped stream resumes into the same recording (gaps get logged). It then transcodes, uploads with transcript `null`, and logs to `~/.local/share/kreol-media/logs/`. Ids are `allo-<YYYY-MM-DD>`. Credit: "Radio Plus, Allô Maurice (live recording)".
- **Cron, every day (the user's choice):** `CRON_TZ=Indian/Mauritius` and `0 6 * * *`. Mauritius has no daylight saving time; in Sweden that's 03:00 in winter and 04:00 in summer. Install it in the user's crontab (crond is active). Document that the computer must be awake then: a sleeping laptop records nothing.
- **Retention.** Keep the 30 newest Allô Maurice recordings. When pruning, remove the old files and entries, and squash the gist's history to a single commit (force-push the media gist only) so it actually shrinks. SoundCloud and PARADISEC items are kept.

## Acceptance criteria

- Unit tests: title matching (accents, case), newest-50 selection, id generation, index upsert, pruning selection, and the generated cron line.
- When the SoundCloud fetch runs, the media gist's `index.json` shall list the newest 50 matching episodes, or all if there are fewer, each with an audio file whose `ffprobe` duration matches `durationSec` within 1 s.
- When `record-allo-maurice --duration 10` runs, it shall record 10 s from the verified stream, upload a test item, then remove it (end-to-end check).
- `crontab -l` shall contain the recorder line with `CRON_TZ=Indian/Mauritius`.
- `git grep` in this repo shall find no audio, gist ids or credentials.

## Done when

The media gist's `index.json` lists the SoundCloud episodes, the 10-second end-to-end recording check passed, and the crontab line is installed. Report the stream URL and how it was verified.

## Shipping

Landing is pre-approved by the user (2026-12-16): when the ship skill reaches the step that asks whether to land, don't ask; land. Pushing main is the user's job (a hook blocks it), so don't push this repo's main.
