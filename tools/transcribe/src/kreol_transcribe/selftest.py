"""The synthetic test episode: this repo's own MMS-TTS deck clips (public/audio), strung into
sentences with known text. It's public, so its text is safe to log."""

import json
import re
import subprocess
from pathlib import Path

from . import library as lib
from .cer import normalize

ID = "test-synthetic"
CLIPS = 150
PER_SENTENCE = 6
WORD_GAP = 0.25  # seconds: inside a speech segment
SENTENCE_GAP = 1.2  # seconds: ends one
RATE = 16_000
# The recognizer's alphabet has no c (nor j or q), so clips it can't spell are left out.
SPELLABLE = re.compile(r"^[abd-ik-pr-z' ]+$")


def pick_clips(manifest: dict, n: int = CLIPS) -> list[tuple[str, str]]:
    """n deck clips spread evenly over the manifest (by id), as (file, text)."""
    usable = sorted(
        (card_id, entry)
        for card_id, entry in manifest["clips"].items()
        if SPELLABLE.match(normalize(entry["text"]))
    )
    step = max(1, len(usable) // n)
    return [(e["file"], normalize(e["text"])) for _, e in usable[::step][:n]]


def sentences(texts: list[str], per: int = PER_SENTENCE) -> list[list[str]]:
    return [texts[i : i + per] for i in range(0, len(texts), per)]


def reference(texts: list[str]) -> str:
    return " ".join(texts)


def silence(seconds: float) -> bytes:
    return b"\0\0" * int(seconds * RATE)


def pcm(path: Path) -> bytes:
    return subprocess.run(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-i", str(path),
         "-f", "s16le", "-ac", "1", "-ar", str(RATE), "pipe:1"],
        check=True,
        capture_output=True,
    ).stdout  # fmt: skip


def build(clips_dir: Path, folder: Path) -> str:
    """Writes the episode (AAC-LC mono 16 kHz 24 kbps, like the gist's audio) and an index.json
    listing it into folder. Returns its reference text."""
    manifest = json.loads((clips_dir / "manifest.json").read_text(encoding="utf-8"))
    picked = pick_clips(manifest)
    audio = bytearray(silence(0.5))
    for group in sentences([f for f, _ in picked]):
        for n, name in enumerate(group):
            audio += pcm(clips_dir / name) + silence(WORD_GAP if n < len(group) - 1 else 0)
        audio += silence(SENTENCE_GAP)
    folder.mkdir(parents=True, exist_ok=True)
    out = folder / f"{ID}.m4a"
    subprocess.run(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
         "-f", "s16le", "-ar", str(RATE), "-ac", "1", "-i", "pipe:0",
         "-c:a", "aac", "-profile:a", "aac_low", "-b:a", "24k", "-ac", "1", str(out)],
        input=bytes(audio),
        check=True,
    )  # fmt: skip
    item = {
        "id": ID,
        "title": "Synthetic test episode (deck clips)",
        "source": "paradisec",
        "date": "2000-01-01",
        "durationSec": round(len(audio) / 2 / RATE, 2),
        "audio": out.name,
        "bytes": out.stat().st_size,
        "transcript": None,
        "transcriptKind": None,
        "credit": "Meta MMS-TTS (facebook/mms-tts-mfe), CC-BY-NC 4.0",
    }
    lib.write_json(folder / lib.INDEX, {"version": 1, "items": [item]})
    return reference([text for _, text in picked])


def check_lines(lines: list[dict], duration: float) -> list[str]:
    """Problems with the line times: each inside [0, duration], in order, not overlapping."""
    problems = []
    prev = 0.0
    for n, line in enumerate(lines):
        if not (0 <= line["t0"] < line["t1"] <= duration):
            problems.append(f"line {n}: {line['t0']}-{line['t1']} is outside 0-{duration}")
        if line["t0"] < prev:
            problems.append(f"line {n}: starts at {line['t0']}, before the last ended ({prev})")
        prev = line["t1"]
    return problems
