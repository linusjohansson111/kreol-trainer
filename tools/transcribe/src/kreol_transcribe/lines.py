"""Speech segments to subtitle lines, and how a long recording is walked through in windows."""

import math

WINDOW = 600.0  # seconds of audio decoded and searched for speech at a time
EDGE = 2.0  # speech ending this close to a window's end may be cut off: the next window redoes it


def clean(text: str) -> str:
    return " ".join(text.split())


def to_line(t0: float, t1: float, text: str, duration: float) -> dict | None:
    """One decoded segment as a line {t0, t1, text}, in seconds inside [0, duration].
    None for a segment that decoded to nothing."""
    text = clean(text)
    t0 = math.floor(max(0.0, t0) * 100) / 100
    t1 = math.floor(min(t1, duration) * 100) / 100
    if not text or t1 <= t0:
        return None
    return {"t0": t0, "t1": t1, "text": text}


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
