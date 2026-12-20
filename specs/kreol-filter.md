# kreol-filter

## Goal

Every recording in my media gist is checked segment by segment so that only Kreol speech survives: French, English, any other language, music, songs and jingles are dropped. The kept sentences come with word timings and a flag on each pure French word, ready for Claude to review. It runs nightly in GitHub Actions and refuses to publish anything unless it rejects a known non-Kreol test set.

## Out of scope

- The review, the final audio cut and publishing (`library-review`). The app (`listen-play-only`). Card audio.
- Writing `<id>.lines.json`: that file now belongs to `library-review`. This feature stops writing machine-draft transcripts.

## Touches

- `tools/transcribe/`: the `Engine` protocol (`transcribe.py`) and `engine.py`, the queue (`library.py`), `selftest.py`, `cli.py`, `README.md`.
- `.github/workflows/transcribe.yml`, and the media gist (below).

## Shared interface: the media gist

- An index Item gains `status`: `"recorded" | "filtered" | "rejected" | "reviewed"`. When it's missing, treat it as `"recorded"`, whatever `transcriptKind` says. This feature moves `recorded` to `filtered` (and adds `draft: "<id>.draft.json"`) or to `rejected`. It never touches `filtered`, `rejected` or `reviewed` items.
- `<id>.draft.json` is `{"version": 1, "lines": [{t0, t1, words: [{t0, t1, w, fr?}]}]}`, in seconds of the item's current audio, in order. `w` is the Kreol (`mfe`) reading. `fr`, when present, is the French spelling of a word judged pure French.

## Decisions

- **Speech only:** Silero VAD as now, plus a speech/music check (the implementer picks the model; its licence must allow private use). Any segment with singing in it is dropped, and music otherwise only where speech doesn't clearly dominate it. Reason: the user wants no songs or jingles, Kreol ones included, but Kreol radio talk runs over a music bed (changed 2026-12-20 after the first real run kept nothing of three Allô Maurice hours).
- **Language, check 1:** `facebook/mms-lid-*` (512 or larger, the smallest that knows `mfe`). A segment passes only if a French creole (`mfe` or Haitian `hat`) is its top language and the two together reach probability P. Reason: the model hears real Mauritian radio as Haitian, almost never as `mfe` (changed 2026-12-20, same run).
- **Language, check 2:** decode each segment that passed check 1 with the `mfe`, `fra` and `eng` adapters of `mms-1b-all`. Keep it only if the `mfe` decoding's mean log-probability beats both of the others by at least M. Reason: the user asked for every segment to be transcribed as part of the check. Both checks must agree, and anything doubtful is dropped.
- **P and M** are tuned on the gate set, leaning toward dropping (reported in the README).
- **Word timings:** CTC forced alignment of the `mfe` text, one `{t0, t1}` per word.
- **French words:** flag a word `fr` only when the `fra` adapter clearly wins over `mfe` on that word's span and its `fra` reading is a single word in a French word list (public licence, fetched in CI) that differs from the Kreol reading. Conservative, because per-word detection is the least reliable part. A missed French word still shows a valid Kreol spelling.
- **Test gate,** run in the same job before anything is written. Inputs: known French, English and Hindi speech (FLEURS test splits, CC-BY 4.0) and music (MUSAN, CC), fetched in CI and never committed, plus the existing synthetic Kreol episode. Counts are at least 100 French, 100 English, 50 Hindi and 50 music clips. These sets are public, so their results may be logged.
- **Compute:** run language ID first, and run the adapters only on segments it keeps. A 1 h recording must finish in one nightly run. If it doesn't, split the work across a job matrix. Resume through `transcribe-state.json` as now.
- **Public log:** still only ids, counts and durations, plus kept and dropped speech seconds per recording.

## Acceptance criteria

- Unit tests cover: the keep/drop rule from LID and adapter scores, the French-flag rule, status transitions (missing or `recorded` becomes `filtered` or `rejected`; other statuses are never redone), the draft format, and resuming.
- When the gate runs, the system shall reject every French, English, Hindi and music clip, and keep at least 50% of the synthetic Kreol sentences.
- When the gate fails, the job shall fail before writing anything to the gist.
- When a recording finishes with at least one kept line, the system shall write `<id>.draft.json` and set `status: "filtered"` and `draft`. With no kept lines, it shall set `status: "rejected"`.
- Every draft word shall fall inside its line's `t0`..`t1`, in order. Lines shall not overlap.
- The existing synthetic-episode CER check (≤ 25%, on the `mfe` reading) still passes.
- A real run's log shall contain no transcript text, titles or media URLs.

## Done when

A CI run passes the gate: report the reject counts per set and the Kreol keep rate. Then a real nightly or dispatched run filters at least one gist recording into a draft with a clean log: report the kept and dropped durations and the audio hours per runner hour.

## Shipping

Landing is pre-approved by the user (2026-12-19): when the ship skill reaches the step that asks whether to land, don't ask; land. Pushing main is the user's job (a hook blocks it), so don't push main.
