"""kreol-audio: generate card clips in CI, then pick batches and apply results locally.

  generate sample|full|cards --out DIR   (CI) clips + manifest.json into DIR
  determinism                           (CI) the same text twice gives the same audio
  verify [--deck]                       every manifest clip exists and is AAC mono
  batch [--dry-run]                     pending cards from the sync gist -> run the workflow
  apply RUN_ID|DIR                      merge a run's clips into public/audio
"""

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from . import manifest as mf
from .audio import decoded_pcm_hash, probe
from .batch import cards_from_doc, fetch_doc, select_batch
from .deck import load_deck
from .text import CH, normalize, unsupported

WORKFLOW = "audio.yml"
ARTIFACT = "card-audio"

# The sample gate: words to judge the voice by ear before the full deck.
SAMPLES = ["b-mo", "b-manze", "b-zanfan", "b-bonzour", "b-lakaz", "b-cheri", "b-marmay",
           "b-dimounn", "b-pa-ankor", "b-ki-manyer"]  # fmt: skip
CH_CHOICES = ["tsh", "sh", "ts"]


def warn(msg: str) -> None:
    prefix = "::warning::" if os.environ.get("GITHUB_ACTIONS") else "warning: "
    print(prefix + msg, file=sys.stderr)


def speakable(card_id: str, kr: str, ch: str = CH) -> str | None:
    """The text to synthesize, or None (with a warning) when the card can't be said."""
    spoken = normalize(kr, ch)
    bad = unsupported(spoken)
    if bad:
        warn(f"skipped {card_id} ({kr!r}): the voice has no letter for {bad!r}")
        return None
    return spoken


def parse_cards(text: str) -> list[tuple[str, str]]:
    """The cards input: a JSON object {"<card id>": "<kr>"}."""
    data = json.loads(text) if text.strip() else {}
    if not isinstance(data, dict):
        raise SystemExit('cards must be a JSON object {"<card id>": "<kr>"}')
    out = []
    for card_id, kr in data.items():
        if not mf.SAFE_ID.match(card_id) or not isinstance(kr, str) or not kr.strip():
            warn(f"skipped {card_id!r}: needs a plain id and Kreol text")
            continue
        out.append((card_id, kr))
    return out


def generate(mode: str, out: Path, cards_text: str) -> None:
    from .synth import Voice

    out.mkdir(parents=True, exist_ok=True)
    voice = Voice()
    if mode == "sample":
        by_id = {c.id: c.kr for c in load_deck()}
        lines = []
        for n, card_id in enumerate(SAMPLES, 1):
            kr = by_id[card_id]
            for ch in CH_CHOICES if "ch" in kr.lower() else [CH]:
                spoken = speakable(card_id, kr, ch)
                if spoken is None:
                    continue
                name = f"{n:02d}-{card_id[2:]}" + (f"-{ch}" if "ch" in kr.lower() else "")
                voice.render(spoken, out / f"{name}.m4a")
                lines.append(f"{name}.m4a\t{kr}\t{spoken}")
        (out / "samples.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
        print(f"{len(lines)} sample clips in {out}")
        return

    m = mf.load()
    if mode == "full":
        cards = [(c.id, c.kr) for c in load_deck()]
    else:
        cards = parse_cards(cards_text)
    todo = mf.pending(cards, m)
    made = 0
    for card_id, kr in todo:
        spoken = speakable(card_id, kr)
        if spoken is None:
            continue
        voice.render(spoken, out / mf.add(m, card_id, kr))
        made += 1
    mf.save(m, out / "manifest.json")
    print(f"{made} of {len(todo)} pending cards generated ({len(cards)} given) into {out}")


def determinism() -> None:
    from .synth import Voice

    voice = Voice()
    with tempfile.TemporaryDirectory() as tmp:
        a, b = Path(tmp, "a.m4a"), Path(tmp, "b.m4a")
        for path in (a, b):
            voice.render("bonzour", path)
        ha, hb = decoded_pcm_hash(a), decoded_pcm_hash(b)
    print(f"decoded PCM sha256: {ha} / {hb}")
    if ha != hb:
        raise SystemExit("the same text gave different audio")


def verify(folder: Path, deck: bool) -> None:
    m = mf.load(folder / "manifest.json")
    problems = []
    if deck:
        ids = {c.id for c in load_deck()}
        missing = sorted(ids - m["clips"].keys())
        if missing:
            problems.append(f"{len(missing)} deck cards have no clip: {', '.join(missing[:10])}")
    for card_id, entry in m["clips"].items():
        path = folder / entry["file"]
        if not path.exists():
            problems.append(f"{card_id}: {entry['file']} is missing")
            continue
        codec, channels = probe(path)
        if (codec, channels) != ("aac", 1):
            problems.append(f"{card_id}: {entry['file']} is {codec} with {channels} channels")
    for p in problems:
        print(p, file=sys.stderr)
    if problems:
        raise SystemExit(f"{len(problems)} problems in {folder}")
    print(f"{len(m['clips'])} clips in {folder}: all AAC mono")


def batch(dry_run: bool) -> None:
    cards = select_batch(cards_from_doc(fetch_doc()), mf.load())
    if not cards:
        print("Every card in the gist already has its clip.")
        return
    for card_id, kr in cards.items():
        speakable(card_id, kr)
    payload = json.dumps(cards, ensure_ascii=False)
    print(f"{len(cards)} cards need clips: {payload}")
    if dry_run:
        return
    subprocess.run(
        ["gh", "workflow", "run", WORKFLOW, "-f", "mode=cards", "-f", f"cards={payload}"],
        check=True,
    )
    print(
        "Started. When it's done: gh run list --workflow audio.yml, then\n"
        "  uv run --project tools/audio kreol-audio apply <run id>"
    )


def merge_run(src: Path, dest: Path = mf.AUDIO) -> tuple[int, int]:
    """Copies the clips in a downloaded artifact folder into dest and records them in dest's
    manifest, keeping every other entry. Returns (clips added, entries in the manifest)."""
    got = mf.load(src / "manifest.json")
    m = mf.load(dest / "manifest.json")
    dest.mkdir(parents=True, exist_ok=True)
    n = 0
    for card_id, entry in got["clips"].items():
        clip = src / entry["file"]
        if clip.exists():  # generated in this run; the rest were already in the repo
            shutil.copyfile(clip, dest / mf.add(m, card_id, entry["text"]))
            n += 1
    mf.save(m, dest / "manifest.json")
    return n, len(m["clips"])


def apply(source: str) -> None:
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(source)
        if not folder.is_dir():
            subprocess.run(
                ["gh", "run", "download", source, "-n", ARTIFACT, "-D", tmp], check=True
            )
            folder = Path(tmp)
        n, total = merge_run(folder)
    print(f"{n} clips added to {mf.AUDIO}; the manifest lists {total}")


def main(argv: list[str] | None = None) -> None:
    p = argparse.ArgumentParser(prog="kreol-audio", description=__doc__,
                                formatter_class=argparse.RawDescriptionHelpFormatter)  # fmt: skip
    sub = p.add_subparsers(dest="cmd", required=True)
    g = sub.add_parser("generate", help="(CI) generate clips")
    g.add_argument("mode", choices=["sample", "full", "cards"])
    g.add_argument("--out", type=Path, required=True)
    g.add_argument("--cards", default="", help='cards mode: {"<card id>": "<kr>"}')
    sub.add_parser("determinism", help="(CI) check the same text gives the same audio")
    v = sub.add_parser("verify", help="check every clip exists and is AAC mono")
    v.add_argument("--dir", type=Path, default=mf.AUDIO)
    v.add_argument("--deck", action="store_true", help="also require a clip for every deck card")
    b = sub.add_parser("batch", help="send the gist's pending cards to the workflow")
    b.add_argument("--dry-run", action="store_true", help="only print the cards")
    a = sub.add_parser("apply", help="merge a workflow run's clips into public/audio")
    a.add_argument("source", help="run id, or a folder holding a downloaded artifact")
    args = p.parse_args(argv)

    if args.cmd == "generate":
        generate(args.mode, args.out, args.cards)
    elif args.cmd == "determinism":
        determinism()
    elif args.cmd == "verify":
        verify(args.dir, args.deck)
    elif args.cmd == "batch":
        batch(args.dry_run)
    elif args.cmd == "apply":
        apply(args.source)
