"""Picks the user's own cards that need clips, from the private sync gist."""

import json
import subprocess

from .manifest import Manifest, pending

SYNC_FILE = "kreol-trainer-sync.json"


def select_batch(cards: dict, m: Manifest) -> dict[str, str]:
    """{id: kr} for the gist's card records that are live (not deleted or hidden), have Kreol
    text, and are pending: custom cards and edited built-in cards with no matching clip."""
    live = [
        (card_id, r["kr"])
        for card_id, r in cards.items()
        if isinstance(r, dict)
        and not r.get("deleted")
        and not r.get("hidden")
        and isinstance(r.get("kr"), str)
        and r["kr"].strip()
    ]
    return dict(pending(live, m))


def cards_from_doc(text: str) -> dict:
    """The `collections.cards` records of the sync file's text."""
    doc = json.loads(text) if text.strip() else {}
    return doc.get("collections", {}).get("cards", {})


def _gh(*args: str) -> str:
    return subprocess.run(["gh", *args], check=True, capture_output=True, text=True).stdout


def fetch_doc() -> str:
    """The sync file's text, read with the user's gh login (it needs the gist scope)."""
    ids = _gh(
        "api",
        "--paginate",
        "/gists?per_page=100",
        "--jq",
        f'.[] | select(.files["{SYNC_FILE}"]) | .id',
    ).split()
    if not ids:
        raise SystemExit(f"No gist holds {SYNC_FILE}. Sync the app once first.")
    return _gh("gist", "view", ids[0], "--raw", "--filename", SYNC_FILE)
