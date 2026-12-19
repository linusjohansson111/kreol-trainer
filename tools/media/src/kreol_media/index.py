"""The media gist's index.json: {"version": 1, "items": [Item]}, items keyed by id.

Other writers (the Transcribe workflow, paradisec-import) share the file, so unknown fields and
items are kept as they are. An item's `status` moves recorded -> filtered (the nightly filter adds
a `draft`) -> reviewed (`publish`, with a transcript), or to rejected; a missing status means
recorded.
"""

import json
import re
from pathlib import Path

INDEX = "index.json"
SAFE_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")


def empty() -> dict:
    return {"version": 1, "items": []}


def load(path: Path) -> dict:
    if not path.exists():
        return empty()
    doc = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(doc, dict) or not isinstance(doc.get("items"), list):
        raise ValueError(f"{path} is not an index: needs an items list")
    return doc


def dumps(doc: dict) -> str:
    return json.dumps(doc, ensure_ascii=False, indent=2) + "\n"


def save(doc: dict, path: Path) -> None:
    path.write_text(dumps(doc), encoding="utf-8")


def item_ids(doc: dict) -> set[str]:
    return {it["id"] for it in doc["items"] if isinstance(it, dict) and isinstance(it.get("id"), str)}


def make_item(item_id: str, title: str, source: str, date: str, duration: float, size: int,
              credit: str) -> dict:  # fmt: skip
    return {
        "id": item_id,
        "title": title,
        "source": source,
        "date": date,
        "durationSec": round(duration, 1),
        "audio": f"{item_id}.m4a",
        "bytes": size,
        "transcript": None,
        "transcriptKind": None,
        "credit": credit,
        "status": "recorded",
    }


def status(item: dict) -> str:
    return item.get("status") or "recorded"


def find(doc: dict, item_id: str) -> dict | None:
    return next((it for it in doc["items"] if isinstance(it, dict) and it.get("id") == item_id), None)


def reviewed(item: dict, transcript: str, size: int, duration: float) -> dict:
    """The item after `publish`: its audio replaced by the cut, its draft gone."""
    new = {k: v for k, v in item.items() if k != "draft"}
    new.update(status="reviewed", audio=f"{item['id']}.m4a", bytes=size,
               durationSec=round(duration, 1), transcript=transcript, transcriptKind=None)  # fmt: skip
    return new


def rejected(item: dict) -> dict:
    """The item after a review that kept nothing: no audio, no draft, no transcript."""
    new = {k: v for k, v in item.items() if k != "draft"}
    new.update(status="rejected", audio=None, bytes=0, transcript=None, transcriptKind=None)
    return new


def upsert(doc: dict, item: dict) -> dict | None:
    """Replaces the item with the same id in place, or appends it, and returns the replaced item.
    Nothing of the old item is kept: new audio makes its status, draft and transcript wrong."""
    items = doc["items"]
    for i, old in enumerate(items):
        if isinstance(old, dict) and old.get("id") == item["id"]:
            items[i] = item
            return old
    items.append(item)
    return None


def remove(doc: dict, ids: set[str]) -> list[dict]:
    """Drops the items with these ids and returns them."""
    gone = [it for it in doc["items"] if isinstance(it, dict) and it.get("id") in ids]
    doc["items"] = [it for it in doc["items"] if not (isinstance(it, dict) and it.get("id") in ids)]
    return gone


def files_of(item: dict) -> list[str]:
    """The gist files an item owns: its audio, transcript and draft, when they're plain file
    names."""
    names = [item.get("audio"), item.get("transcript"), item.get("draft")]
    return [n for n in names if isinstance(n, str) and SAFE_NAME.match(n) and n != INDEX]


def audio_bytes(item: object) -> int:
    """The size of the item's audio in the gist; 0 when it has none."""
    if not isinstance(item, dict) or not isinstance(item.get("audio"), str):
        return 0
    size = item.get("bytes")
    return size if isinstance(size, int) and not isinstance(size, bool) and size > 0 else 0


def prune_selection(items: list, budget: int, source: str = "allo-maurice") -> list[str]:
    """Ids of the oldest items from `source` (by date, then id), whatever their status, to remove
    so that all the audio in the gist, every item's, fits in `budget` bytes. None when even
    removing all of them wouldn't be enough."""
    mine = [it for it in items if isinstance(it, dict) and it.get("source") == source
            and isinstance(it.get("id"), str)]  # fmt: skip
    mine.sort(key=lambda it: (str(it.get("date", "")), it["id"]))
    total = sum(audio_bytes(it) for it in items)
    if total - sum(audio_bytes(it) for it in mine) > budget:
        return []  # removing them all wouldn't be enough: keep them
    gone = []
    for it in mine:
        if total <= budget:
            break
        gone.append(it["id"])
        total -= audio_bytes(it)
    return gone
