"""Reads data/deck.txt: `id|kr|ipa|en|note` lines, with `#Group` lines in between."""

from dataclasses import dataclass
from pathlib import Path

REPO = Path(__file__).resolve().parents[4]
DECK = REPO / "data" / "deck.txt"


@dataclass(frozen=True)
class Card:
    id: str
    kr: str


def parse_deck(text: str) -> list[Card]:
    cards: list[Card] = []
    seen: set[str] = set()
    # Fields are taken as they are, like the app's parseDeck, so a clip's text matches its kr.
    for n, line in enumerate(text.split("\n"), 1):
        if not line.strip() or line.startswith("#"):
            continue
        fields = line.split("|")
        if len(fields) < 2 or not fields[0].strip() or not fields[1].strip():
            raise ValueError(f"deck line {n}: expected id|kr|ipa|en|note, got {line!r}")
        card = Card(fields[0], fields[1])
        if card.id in seen:
            raise ValueError(f"deck line {n}: duplicate id {card.id}")
        seen.add(card.id)
        cards.append(card)
    return cards


def load_deck(path: Path = DECK) -> list[Card]:
    return parse_deck(path.read_text(encoding="utf-8"))
