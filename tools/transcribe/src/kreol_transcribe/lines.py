"""Kept segments to draft lines, and how a long recording is walked through in windows."""

import math

from .rules import FRAME, Word

WINDOW = 600.0  # seconds of audio decoded and searched for speech at a time
EDGE = 2.0  # speech ending this close to a window's end may be cut off: the next window redoes it


def floor2(t: float) -> float:
    return math.floor(t * 100) / 100


def to_line(t0: float, t1: float, words: list[Word], duration: float) -> dict | None:
    """A kept segment [t0, t1) as a draft line {t0, t1, words: [{t0, t1, w, fr?}]}, in seconds
    inside [0, duration]. Every word falls inside the line, in order. None with no words."""
    lt0, lt1 = floor2(max(0.0, t0)), floor2(min(t1, duration))
    if not words or lt1 <= lt0:
        return None
    out = []
    for w in words:
        a = min(max(round(t0 + w.f0 * FRAME, 2), lt0), lt1)
        b = min(max(round(t0 + w.f1 * FRAME, 2), a), lt1)
        out.append({"t0": a, "t1": b, "w": w.text} | ({"fr": w.fr} if w.fr else {}))
    return {"t0": lt0, "t1": lt1, "words": out}


def plan_window(
    segments: list[tuple[float, float]], start: float, end: float, duration: float
) -> tuple[list[tuple[float, float]], float]:
    """Of the speech segments found in [start, end), the ones to decode now, and where the next
    window starts. A segment running into the window's last EDGE seconds may continue past it,
    so it's left for the next window, which starts where that segment does."""
    if end >= duration:
        return segments, duration
    cut = end - EDGE
    kept = [s for s in segments if s[1] <= cut]
    later = [s for s in segments if s[1] > cut]
    following = later[0][0] if later else cut
    return kept, max(following, kept[-1][1] if kept else start + EDGE)
