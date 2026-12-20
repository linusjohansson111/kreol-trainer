"""The media gist's files: index.json, <id>.m4a, <id>.draft.json, and this tool's
transcribe-state.json, which holds the partial progress of unfinished recordings.

An item's status is "recorded" (also when it's missing), "filtered", "rejected" or "reviewed".
This tool moves recorded items to filtered (with a draft) or rejected, and never touches the
others."""

import json
import re
from pathlib import Path

INDEX = "index.json"
STATE = "transcribe-state.json"
RECORDED, FILTERED, REJECTED = "recorded", "filtered", "rejected"
DRAFT_VERSION = 1
SAFE_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")


def draft_name(item_id: str) -> str:
    return f"{item_id}.draft.json"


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


def status(item: dict) -> str:
    """Missing means recorded, whatever transcriptKind says."""
    return item.get("status") or RECORDED


def needs_filter(item: dict) -> bool:
    return status(item) == RECORDED


def is_safe(item: dict) -> bool:
    """Ids and audio names become file names in a flat gist: no paths."""
    return bool(SAFE_NAME.match(str(item.get("id", "")))) and bool(
        SAFE_NAME.match(str(item.get("audio", "")))
    )


def queue(index: dict) -> list[dict]:
    """The recordings to filter, newest first (ties by id)."""
    todo = [it for it in index["items"] if needs_filter(it) and is_safe(it)]
    return sorted(todo, key=lambda it: (str(it.get("date", "")), it["id"]), reverse=True)


def new_partial() -> dict:
    return {"doneUntilSec": 0.0, "lines": [], "keptSec": 0.0, "droppedSec": 0.0, "dropped": {}}


def current(partial: object) -> bool:
    """Whether partial progress is this filter's: the old transcriber's has no counts and
    lines of text instead of words, so a recording it left half done starts again."""
    return (
        isinstance(partial, dict)
        and new_partial().keys() <= partial.keys()
        and all(isinstance(line, dict) and "words" in line for line in partial["lines"])
    )


def drop_stale(state: dict, index: dict) -> list[str]:
    """Forgets partial progress for recordings that were removed or filtered elsewhere, and
    any the old transcriber left."""
    live = {it["id"] for it in index["items"] if needs_filter(it)}
    stale = [i for i, partial in state["partial"].items() if i not in live or not current(partial)]
    for i in stale:
        del state["partial"][i]
    return stale


def finish(folder: Path, state: dict, item_id: str) -> str | None:
    """Ends a completed recording in index.json, as it is on disk now (a replayed push may have
    changed it): filtered, with its draft written, when it kept a line, otherwise rejected.
    Returns the new status, or None, writing no draft, when the recording was removed or moved
    on meanwhile."""
    partial = state["partial"].pop(item_id)
    index = load_index(folder)
    name = draft_name(item_id) if partial["lines"] else None
    done = bool(apply_results(index, {item_id: name}))
    if done:
        if name:
            write_json(folder / name, {"version": DRAFT_VERSION, "lines": partial["lines"]})
        write_json(folder / INDEX, index)
    write_json(folder / STATE, state)
    return (FILTERED if name else REJECTED) if done else None


def still_needed(folder: Path, item_id: str) -> bool:
    """Whether index.json on disk still lists the recording as recorded."""
    return any(it["id"] == item_id and needs_filter(it) for it in load_index(folder)["items"])


def apply_results(remote: dict, ours: dict[str, str | None]) -> list[str]:
    """Sets our results ({item id: draft file, or None for rejected}) on the remote index, by id.
    Skips items that are gone or no longer recorded. Returns the ids applied."""
    applied = []
    for item in remote["items"]:
        if item["id"] not in ours or not needs_filter(item):
            continue
        name = ours[item["id"]]
        item["status"] = FILTERED if name else REJECTED
        if name:
            item["draft"] = name
        applied.append(item["id"])
    return applied


def results(before: dict, after: dict) -> dict[str, str | None]:
    """The items `after` moved on from recorded: {id: draft file, or None for rejected}."""
    was_recorded = {it["id"] for it in before["items"] if needs_filter(it)}
    return {
        it["id"]: it.get("draft") if status(it) == FILTERED else None
        for it in after["items"]
        if it["id"] in was_recorded and status(it) in (FILTERED, REJECTED)
    }
