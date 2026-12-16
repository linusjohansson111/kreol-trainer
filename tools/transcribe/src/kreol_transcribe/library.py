"""The media gist's files: index.json, <id>.m4a, <id>.lines.json, and this tool's
transcribe-state.json, which holds the partial progress of unfinished recordings."""

import json
import re
from pathlib import Path

INDEX = "index.json"
STATE = "transcribe-state.json"
MACHINE = "machine-draft"
HUMAN = "human"
SAFE_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")


def lines_name(item_id: str) -> str:
    return f"{item_id}.lines.json"


def dump(obj: object) -> str:
    return json.dumps(obj, ensure_ascii=False, indent=2) + "\n"


def read_json(path: Path, default: dict) -> dict:
    if not path.exists():
        return default
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path: Path, obj: object) -> None:
    path.write_text(dump(obj), encoding="utf-8")


def load_index(folder: Path) -> dict:
    index = read_json(folder / INDEX, {"version": 1, "items": []})
    index.setdefault("items", [])
    return index


def load_state(folder: Path) -> dict:
    state = read_json(folder / STATE, {"version": 1})
    state.setdefault("partial", {})
    return state


def needs_transcript(item: dict) -> bool:
    """True for a recording with no transcript of any kind. Human and machine-draft
    transcripts are never redone."""
    return item.get("transcriptKind") is None and not item.get("transcript")


def is_safe(item: dict) -> bool:
    """Ids and audio names become file names in a flat gist: no paths."""
    return bool(SAFE_NAME.match(str(item.get("id", "")))) and bool(
        SAFE_NAME.match(str(item.get("audio", "")))
    )


def queue(index: dict) -> list[dict]:
    """The recordings to transcribe, newest first (ties by id)."""
    todo = [it for it in index["items"] if needs_transcript(it) and is_safe(it)]
    return sorted(todo, key=lambda it: (str(it.get("date", "")), it["id"]), reverse=True)


def drop_stale(state: dict, index: dict) -> list[str]:
    """Forgets partial progress for recordings that were removed or got a transcript elsewhere."""
    live = {it["id"] for it in index["items"] if needs_transcript(it)}
    stale = [i for i in state["partial"] if i not in live]
    for i in stale:
        del state["partial"][i]
    return stale


def finish(folder: Path, state: dict, item_id: str) -> bool:
    """Writes a completed recording's lines file and marks it machine-draft in index.json, as
    it is on disk now (a replayed push may have changed it). False, writing no lines, when the
    recording was removed or got a transcript meanwhile."""
    partial = state["partial"].pop(item_id)
    index = load_index(folder)
    name = lines_name(item_id)
    done = bool(apply_transcripts(index, {item_id: name}))
    if done:
        write_json(folder / name, {"lines": partial["lines"]})
        write_json(folder / INDEX, index)
    write_json(folder / STATE, state)
    return done


def still_needed(folder: Path, item_id: str) -> bool:
    """Whether index.json on disk still lists the recording without a transcript."""
    return any(it["id"] == item_id and needs_transcript(it) for it in load_index(folder)["items"])


def apply_transcripts(remote: dict, ours: dict[str, str]) -> list[str]:
    """Sets our transcripts ({item id: lines file}) on the remote index, upserting by id.
    Skips items that are gone or already have a transcript (a human one, say).
    Returns the ids applied."""
    applied = []
    for item in remote["items"]:
        name = ours.get(item["id"])
        if name and needs_transcript(item):
            item["transcript"] = name
            item["transcriptKind"] = MACHINE
            applied.append(item["id"])
    return applied
