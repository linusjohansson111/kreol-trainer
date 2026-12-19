"""Claude's review of a filtered recording, and the published transcript built from it.

The draft (`<id>.draft.json`, written by the nightly filter) is
`{"version": 1, "lines": [{t0, t1, words: [{t0, t1, w, fr?}]}]}` in seconds of the item's audio,
where `fr` is a word's French candidate. The review (`review/<id>.json`, written by Claude) is
`{"lines": [{"i": <draft line index>, "words": [{"fr": bool, "en": "..."}]}]}`: one entry per kept
line, its words matching the draft line's one to one. Lines it doesn't list are cut.

The published transcript (`<id>.lines.json`) is
`{"version": 2, "lines": [{t0, t1, words: [{t0, t1, w, fr?: true, en}]}]}` in seconds of the cut
audio: the kept lines joined in order, PAUSE seconds apart.
"""

from itertools import pairwise

from .audio import RATE

PAUSE = 0.6
PAUSE_SAMPLES = round(PAUSE * RATE)
Kept = list[tuple[int, list[dict]]]  # (draft line index, review words), in draft order


class ReviewError(ValueError):
    pass


def _num(x: object) -> bool:
    return isinstance(x, int | float) and not isinstance(x, bool) and x >= 0


def check_draft(draft: object) -> list[dict]:
    """The draft's lines, after checking its shape."""
    if not isinstance(draft, dict) or draft.get("version") != 1 or not isinstance(draft.get("lines"), list):
        raise ReviewError("the draft isn't a version 1 draft")
    for n, line in enumerate(draft["lines"]):
        ok = isinstance(line, dict) and _num(line.get("t0")) and _num(line.get("t1"))
        ok = ok and line["t0"] < line["t1"] and isinstance(line.get("words"), list)
        ok = ok and all(isinstance(w, dict) and isinstance(w.get("w"), str) and _num(w.get("t0"))
                        and _num(w.get("t1")) and (w.get("fr") is None or isinstance(w["fr"], str))
                        for w in line["words"])  # fmt: skip
        if not ok:
            raise ReviewError(f"draft line {n} is malformed")
    return draft["lines"]


def check(review: object, lines: list[dict]) -> Kept:
    """The kept lines as (draft line index, review words), in draft order, after checking the
    review against the draft's lines. Raises ReviewError naming the first problem."""
    if not isinstance(review, dict) or not isinstance(review.get("lines"), list):
        raise ReviewError('the review needs a "lines" list')
    kept: dict[int, list[dict]] = {}
    for entry in review["lines"]:
        i = entry.get("i") if isinstance(entry, dict) else None
        if not isinstance(i, int) or isinstance(i, bool) or not 0 <= i < len(lines):
            raise ReviewError(f"unknown line index {i!r}: the draft has lines 0-{len(lines) - 1}")
        if i in kept:
            raise ReviewError(f"line {i} is listed twice")
        words, draft_words = entry.get("words"), lines[i]["words"]
        if not isinstance(words, list) or len(words) != len(draft_words):
            got = len(words) if isinstance(words, list) else "no"
            raise ReviewError(f"line {i}: {got} words, but the draft line has {len(draft_words)}")
        for n, (word, dw) in enumerate(zip(words, draft_words, strict=True)):
            fr = word.get("fr", False) if isinstance(word, dict) else None
            en = word.get("en") if isinstance(word, dict) else None
            if not isinstance(fr, bool):
                raise ReviewError(f"line {i} word {n}: fr must be true or false")
            if fr and not dw.get("fr"):
                raise ReviewError(f"line {i} word {n}: fr is true, but the draft has no French candidate")
            if not isinstance(en, str) or not en.strip():
                raise ReviewError(f"line {i} word {n}: needs an English meaning")
        kept[i] = words
    order = sorted(kept)
    for a, b in pairwise(order):
        if lines[b]["t0"] < lines[a]["t1"]:
            raise ReviewError(f"draft lines {a} and {b} overlap")
    return [(i, kept[i]) for i in order]


def rebase(lines: list[dict], kept: Kept) -> tuple[list[tuple[int, int]], list[dict], float]:
    """The source sample ranges to keep, the published lines in the cut audio's time, and the
    cut audio's length in seconds. Words stay inside their line."""
    stretches, out, pos = [], [], 0
    for k, (i, words) in enumerate(kept):
        line = lines[i]
        if k:
            pos += PAUSE_SAMPLES
        start, end = round(line["t0"] * RATE), round(line["t1"] * RATE)
        t0, t1 = round(pos / RATE, 3), round((pos + end - start) / RATE, 3)
        shift = (pos - start) / RATE
        new_words = []
        for dw, rw in zip(line["words"], words, strict=True):
            w0 = min(max(round(dw["t0"] + shift, 3), t0), t1)
            w1 = min(max(round(dw["t1"] + shift, 3), w0), t1)
            word: dict = {"t0": w0, "t1": w1, "w": dw["fr"] if rw.get("fr") else dw["w"]}
            if rw.get("fr"):
                word["fr"] = True
            word["en"] = rw["en"].strip()
            new_words.append(word)
        stretches.append((start, end))
        out.append({"t0": t0, "t1": t1, "words": new_words})
        pos += end - start
    return stretches, out, pos / RATE


def fit(lines: list[dict], end: float) -> None:
    """Clamps every time to the audio's real end (AAC may round it a few ms short)."""
    for line in lines:
        for obj in [line, *line["words"]]:
            obj["t0"], obj["t1"] = min(obj["t0"], end), min(obj["t1"], end)


def transcript(lines: list[dict]) -> dict:
    return {"version": 2, "lines": lines}


def speech_seconds(lines: list[dict]) -> float:
    return sum(line["t1"] - line["t0"] for line in lines)


def _clock(t: float) -> str:
    m, s = divmod(t, 60)
    return f"{int(m)}:{s:04.1f}"


def show(lines: list[dict], start: int = 0, count: int | None = None) -> str:
    """Numbered draft lines for reading: times, word count, and each word with its French
    candidate in brackets."""
    end = len(lines) if count is None else min(len(lines), start + count)
    out = []
    for i in range(start, end):
        line = lines[i]
        words = " ".join(w["w"] + (f"[fr:{w['fr']}]" if w.get("fr") else "") for w in line["words"])
        out.append(f"#{i} {_clock(line['t0'])}-{_clock(line['t1'])} ({len(line['words'])} words)")
        out.append(f"  {words}")
    return "\n".join(out)
