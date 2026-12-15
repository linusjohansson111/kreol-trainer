# card-audio

## Goal

Every card plays a clip of the word spoken by a Mauritian Creole voice (Meta's MMS model) instead of a robotic French one. The clips are generated ahead of time in GitHub Actions and ship with the app. Cards I add myself get theirs in a batch when I ask.

## Out of scope

- Playing audio in the app (`app-rebuild`), offline caching (`pages-pwa`), synthesis on the device, human recordings, IPA changes.

## Touches

- `data/deck.txt`: input, read-only. Lines are `id|kr|ipa|en|note`, plus `#Group` lines.
- `public/audio/`: new output, which Vite serves at `audio/`.
- `.github/workflows/`: new audio workflow. `.claude/check` and `.claude/setup`: add the generator's tests.
- Output interface, read by `app-rebuild`: `public/audio/manifest.json` is `{"voice": "facebook/mms-tts-mfe", "clips": {"<card id>": {"file": "<card id>.m4a", "text": "<kr the clip was generated from>"}}}`.
- Batch input interface, written by `app-rebuild`: the private sync gist file `kreol-trainer-sync.json`. Its `collections.cards` records are keyed by card id: `{kr, custom?, hidden?, deleted?, updatedAt, …}`.

## Decisions

- **Python with uv in `tools/audio/`.** The model stack (torch, transformers) sits in an optional group that only CI installs. `.claude/setup` and `.claude/check` run the pure-Python tests without it. Reason: this machine has ~600 MB of free RAM, and setup runs in every worktree.
- **Generation runs in GitHub Actions** (manual trigger, Ubuntu runner) and outputs a workflow artifact. Clips get committed to `public/audio/` from a checkout, never pushed by CI. `workflow_dispatch` only works once the workflow is on the default branch, so during development the sample run may use a push trigger on the feature branch. Reason: the local machine can't run the model reliably.
- **Incremental.** A card is pending when it has no manifest entry, or its entry's `text` differs from its current `kr`. The same run handles the full deck and later batches.
- **Text normalization to the model's alphabet** (a–z without c, j or q, plus space, `'` and `-`): lowercase, and strip `?!…` and other punctuation. "ch" (cheri, fache, letchi, pa fache) needs a mapping, chosen by ear during the sample gate. A card that still has characters outside the alphabet is reported and skipped, never silently mangled.
- **Fixed random seed**, so regenerating gives the same audio. Reason: VITS is stochastic, and this keeps diffs stable.
- **Output:** AAC `.m4a`, mono, ~24–32 kbps, with leading and trailing silence trimmed. Reason: Safari on iPhone plays it, and the whole deck stays around 15 MB.
- **Sample gate first:** about 10 clips (mo, manze, zanfan, bonzour, lakaz, cheri, marmay, dimounn, pa ankor, Ki manyer?) for the user to judge by ear before the full deck is generated. If they're rejected, stop and report back. There is no fallback voice.
- **Batch for user cards:** one documented local command reads the sync gist through `gh` (the user's gh auth has gist scope) and produces the workflow's cards input. It selects cards that aren't deleted or hidden and are pending.

## Acceptance criteria

- When selecting pending cards against an existing manifest, the system shall pick exactly the cards with no entry, or with an entry whose `text` differs from `kr` (unit test).
- When normalizing every card in `data/deck.txt`, the system shall output only characters in the model's vocab, and report zero unsupported cards (unit test).
- When the workflow runs in sample mode, it shall produce the ~10 sample clips as a downloadable artifact.
- When the workflow runs in full mode, it shall produce one `.m4a` for each pending card, plus a manifest covering every id in `data/deck.txt`.
- When the same text is generated twice, the system shall produce identical audio (compare hashes of the decoded PCM).
- When given the sync gist's cards, the system shall generate clips only for pending custom or edited cards that aren't deleted or hidden, and merge them into the manifest without dropping existing entries.
- `.claude/check` shall run the generator tests without torch installed.

## Done when

The user approved the samples by ear, and `public/audio/manifest.json` lists a clip for all 1,206 ids in `data/deck.txt`, with `ffprobe` reporting AAC mono for every file.

## Shipping

Landing is pre-approved by the user (2026-12-15): when the ship skill reaches the step that asks whether to land, don't ask; land. Pushing main is the user's job (a hook blocks it), so don't push main. Pushing this feature branch to origin is fine. The sample gate is the exception: it still needs the user's by-ear approval, so ask the user for that.
