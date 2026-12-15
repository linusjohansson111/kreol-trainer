"""public/audio/manifest.json: which clip each card has, and the kr it was generated from."""

import json
import re
from collections.abc import Iterable, Mapping
from pathlib import Path

from .deck import REPO

VOICE = "facebook/mms-tts-mfe"
AUDIO = REPO / "public" / "audio"
MANIFEST = AUDIO / "manifest.json"

# Ids become file names, and batch ids come from the sync gist.
SAFE_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]*$")

Manifest = dict


def empty() -> Manifest:
    return {"voice": VOICE, "clips": {}}


def load(path: Path = MANIFEST) -> Manifest:
    if not path.exists():
        return empty()
    m = json.loads(path.read_text(encoding="utf-8"))
    return {"voice": m.get("voice", VOICE), "clips": dict(m.get("clips", {}))}


def save(m: Manifest, path: Path = MANIFEST) -> None:
    doc = {"voice": m["voice"], "clips": dict(sorted(m["clips"].items()))}
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def pending(cards: Iterable[tuple[str, str]], m: Manifest) -> list[tuple[str, str]]:
    """The (id, kr) cards with no clip, or with a clip generated from different text."""
    clips: Mapping = m["clips"]
    return [(i, kr) for i, kr in cards if clips.get(i, {}).get("text") != kr]


def add(m: Manifest, card_id: str, kr: str) -> str:
    """Records a clip for the card and returns its file name."""
    if not SAFE_ID.match(card_id):
        raise ValueError(f"unsafe card id {card_id!r}")
    file = f"{card_id}.m4a"
    m["clips"][card_id] = {"file": file, "text": kr}
    return file
