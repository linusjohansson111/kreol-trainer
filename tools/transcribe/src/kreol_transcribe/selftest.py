"""The gate's synthetic Kreol episode: this repo's own MMS-TTS deck clips (public/audio), strung
into sentences with known text and times, and the checks on what the filter makes of it. It's
public, so its text is safe to log."""

import json
import re
import subprocess
from dataclasses import dataclass, field
from pathlib import Path

from . import library as lib
from .cer import normalize

ID = "test-synthetic"
CLIPS = 150
PER_SENTENCE = 6
WORD_GAP = 0.25  # seconds: inside a speech segment
SENTENCE_GAP = 1.2  # seconds: ends one
LEAD = 0.5  # seconds of silence before the first sentence
RATE = 16_000
# The recognizer's alphabet has no c (nor j or q), so clips it can't spell are left out.
SPELLABLE = re.compile(r"^[abd-ik-pr-z' ]+$")


@dataclass
class Span:
    t0: float
    t1: float
    text: str


@dataclass
class Sentence(Span):
    clips: list[Span] = field(default_factory=list)  # each deck clip, with its own time


def pick_clips(manifest: dict, n: int = CLIPS) -> list[tuple[str, str]]:
    """n deck clips spread evenly over the manifest (by id), as (file, text)."""
    usable = sorted(
        (card_id, entry)
        for card_id, entry in manifest["clips"].items()
        if SPELLABLE.match(normalize(entry["text"]))
    )
    step = max(1, len(usable) // n)
    return [(e["file"], normalize(e["text"])) for _, e in usable[::step][:n]]


def sentences[T](items: list[T], per: int = PER_SENTENCE) -> list[list[T]]:
    return [items[i : i + per] for i in range(0, len(items), per)]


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


def build(clips_dir: Path, folder: Path) -> list[Sentence]:
    """Writes the episode (AAC-LC mono 16 kHz 24 kbps, like the gist's audio) and an index.json
    listing it into folder. Returns its sentences, with their times."""
    manifest = json.loads((clips_dir / "manifest.json").read_text(encoding="utf-8"))
    picked = pick_clips(manifest)
    audio = bytearray(silence(LEAD))
    spoken = []
    for group in sentences(picked):
        clips = []
        for n, (name, text) in enumerate(group):
            t0 = len(audio) / 2 / RATE
            audio += pcm(clips_dir / name)
            clips.append(Span(t0, len(audio) / 2 / RATE, text))
            audio += silence(WORD_GAP if n < len(group) - 1 else 0)
        text = reference([c.text for c in clips])
        spoken.append(Sentence(clips[0].t0, clips[-1].t1, text, clips))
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
        "status": lib.RECORDED,
        "credit": "Meta MMS-TTS (facebook/mms-tts-mfe), CC-BY-NC 4.0",
    }
    lib.write_json(folder / lib.INDEX, {"version": 1, "items": [item]})
    return spoken


def check_lines(lines: list[dict], duration: float) -> list[str]:
    """Problems with the draft's times: each line inside [0, duration], in order, not
    overlapping; each word inside its line, in order."""
    problems = []
    prev = 0.0
    for n, line in enumerate(lines):
        if not (0 <= line["t0"] < line["t1"] <= duration):
            problems.append(f"line {n}: {line['t0']}-{line['t1']} is outside 0-{duration}")
        if line["t0"] < prev:
            problems.append(f"line {n}: starts at {line['t0']}, before the last ended ({prev})")
        prev = line["t1"]
        last = line["t0"]
        for w in line.get("words") or [None]:
            if w is None:
                problems.append(f"line {n} has no words")
            elif not (last <= w["t0"] <= w["t1"] <= line["t1"]):
                problems.append(f"line {n}: a word at {w['t0']}-{w['t1']} is out of place")
            else:
                last = w["t1"]
    return problems


def overlap(a0: float, a1: float, b0: float, b1: float) -> float:
    return max(0.0, min(a1, b1) - max(a0, b0))


def kept_sentences(spoken: list[Sentence], lines: list[dict]) -> list[bool]:
    """A sentence is kept when kept lines cover at least half of it."""
    return [
        sum(overlap(s.t0, s.t1, line["t0"], line["t1"]) for line in lines) >= (s.t1 - s.t0) / 2
        for s in spoken
    ]


def kept_text(spoken: list[Sentence], lines: list[dict]) -> tuple[str, str]:
    """The text of the deck clips inside kept lines (by their midpoint), and the lines' mfe
    reading: the character error rate of exactly what was kept."""
    ref = reference([
        c.text
        for s in spoken
        for c in s.clips
        if any(line["t0"] <= (c.t0 + c.t1) / 2 <= line["t1"] for line in lines)
    ])  # fmt: skip
    return ref, " ".join(w["w"] for line in lines for w in line["words"])
