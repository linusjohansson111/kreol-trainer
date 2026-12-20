"""The filter loop: newest recordings first, resuming each from its doneUntilSec, until the
deadline. Each speech segment is checked for music, then its language (check 1: a creole), then
decoded with the mfe, fra and eng adapters (check 2: Kreol, not French or English); only Kreol
speech is kept. Logs only ids, counts
and durations: the workflow's log is public."""

import time
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Protocol

from . import library as lib
from . import rules
from .lines import WINDOW, plan_window, to_line


class Engine(Protocol):
    def duration(self, audio: Path) -> float: ...
    def load(self, audio: Path, start: float, length: float) -> Any: ...
    def speech(self, window: Any) -> list[tuple[float, float]]:
        """Speech segments in the window, in seconds from its start."""
        ...

    def music(self, window: Any, t0: float, t1: float) -> list[rules.Sound]:
        """How music, speech and singing sound in each 10 s chunk of the segment."""
        ...

    def languages(self, window: Any, t0: float, t1: float) -> dict[str, float]:
        """Language-ID probabilities of the segment: the likeliest few, and the creoles'."""
        ...

    def decode(self, window: Any, t0: float, t1: float, lang: str) -> rules.Decoding: ...


@dataclass
class Verdict:
    """What the checks found in one segment. dropped names the check that failed, if one did."""

    dropped: str | None = None  # "short", "music", "language", "adapters" or "empty"
    sound: list[rules.Sound] = field(default_factory=list)
    languages: dict[str, float] = field(default_factory=dict)
    scores: dict[str, float] = field(default_factory=dict)
    words: list[rules.Word] = field(default_factory=list)


def judge(engine: Engine, window: Any, t0: float, t1: float, vocabulary: set[str]) -> Verdict:
    """Runs the checks on the segment [t0, t1) of the window, cheapest first: language ID only on
    segments with no music, the adapters only on segments that pass language ID."""
    v = Verdict()
    if t1 - t0 < rules.MIN_SEGMENT_SEC:
        v.dropped = "short"
        return v
    v.sound = engine.music(window, t0, t1)
    if not rules.music_ok(v.sound):
        v.dropped = "music"
        return v
    v.languages = engine.languages(window, t0, t1)
    if not rules.lid_ok(v.languages):
        v.dropped = "language"
        return v
    decodings = {lang: engine.decode(window, t0, t1, lang) for lang in rules.ADAPTERS}
    v.scores = {lang: rules.score(d) for lang, d in decodings.items()}
    if not rules.adapters_ok(v.scores):
        v.dropped = "adapters"
        return v
    v.words = rules.draft_words(decodings[rules.LANG], decodings["fra"], vocabulary)
    if not v.words:
        v.dropped = "empty"
    return v


# Called with each judged segment, in seconds of the recording (the gate logs them).
Trace = Callable[[float, float, Verdict], None]


@dataclass
class Report:
    started: dict[str, float] = field(default_factory=dict)  # id -> doneUntilSec it resumed at
    completed: dict[str, str] = field(default_factory=dict)  # id -> filtered or rejected
    failed: list[str] = field(default_factory=list)
    audio_sec: float = 0.0  # recording time covered
    speech_sec: float = 0.0  # of which judged as speech
    kept_sec: float = 0.0  # of which kept
    busy_sec: float = 0.0  # wall time spent on it
    out_of_time: bool = False


def log(msg: str) -> None:
    print(msg, flush=True)


def filter_item(
    audio: Path,
    engine: Engine,
    vocabulary: set[str],
    partial: dict,
    clock: Callable[[], float],
    deadline: float,
    report: Report,
    trace: Trace | None = None,
) -> bool:
    """Continues one recording from partial["doneUntilSec"], adding its kept lines to
    partial["lines"]. Returns True once it's complete, False when the deadline stopped it."""
    duration = engine.duration(audio)
    while partial["doneUntilSec"] < duration - 0.01:
        start = partial["doneUntilSec"]
        if clock() >= deadline:
            return False
        end = min(start + WINDOW, duration)
        window = engine.load(audio, start, end - start)
        found = [(start + a, start + b) for a, b in engine.speech(window)]
        segments, following = plan_window(found, start, end, duration)
        for t0, t1 in segments:
            if clock() >= deadline:
                return False
            v = judge(engine, window, t0 - start, t1 - start, vocabulary)
            line = None if v.dropped else to_line(t0, t1, v.words, duration)
            if line:
                partial["lines"].append(line)
                partial["keptSec"] = round(partial["keptSec"] + t1 - t0, 3)
                report.kept_sec += t1 - t0
            else:
                reason = v.dropped or "empty"
                partial["dropped"][reason] = partial["dropped"].get(reason, 0) + 1
                partial["droppedSec"] = round(partial["droppedSec"] + t1 - t0, 3)
            if trace:
                trace(t0, t1, v)
            report.speech_sec += t1 - t0
            report.audio_sec += t1 - partial["doneUntilSec"]
            partial["doneUntilSec"] = round(t1, 3)
        report.audio_sec += min(following, duration) - partial["doneUntilSec"]
        partial["doneUntilSec"] = round(min(following, duration), 3)
    return True


def run(
    folder: Path,
    engine: Engine,
    vocabulary: set[str],
    deadline: float,
    clock: Callable[[], float] = time.monotonic,
    fetch: Callable[[dict], Path] | None = None,
    checkpoint: Callable[[str], None] | None = None,
    trace: Callable[[str], Trace] | None = None,
    verbose: bool = True,
) -> Report:
    """Filters the recorded items in folder's index.json, newest first, until the deadline.
    fetch gives a recording's audio file (default: beside index.json). checkpoint is called
    after each finished recording and at the end, once the files are written. trace(id) gives
    a callback for that recording's segments."""
    fetch = fetch or (lambda item: folder / item["audio"])
    say = log if verbose else (lambda msg: None)
    index, state = lib.load_index(folder), lib.load_state(folder)
    stale = lib.drop_stale(state, index)
    if stale:
        say(f"forgot partial progress of {len(stale)} recordings (done elsewhere, or older format)")
    todo = lib.queue(index)
    say(f"{len(todo)} recordings to filter, {len(state['partial'])} partly done")
    report = Report()
    began = clock()
    for item in todo:
        if clock() >= deadline:
            report.out_of_time = True
            break
        item_id = item["id"]
        if not lib.still_needed(folder, item_id):  # a replayed push brought in another change
            state["partial"].pop(item_id, None)
            say(f"{item_id}: no longer recorded; skipped")
            continue
        partial = state["partial"].setdefault(item_id, lib.new_partial())
        report.started[item_id] = partial["doneUntilSec"]
        say(f"{item_id}: starting at {partial['doneUntilSec']:.1f} s")
        try:
            done = filter_item(fetch(item), engine, vocabulary, partial, clock, deadline, report,
                               trace(item_id) if trace else None)  # fmt: skip
        except Exception as e:  # one bad recording shouldn't stop the others
            log(f"::warning::{item_id}: failed ({type(e).__name__}); skipped this run")
            report.failed.append(item_id)
            continue
        finally:
            lib.write_json(folder / lib.STATE, state)
        if not done:
            say(f"{item_id}: out of time at {partial['doneUntilSec']:.1f} s, "
                f"{len(partial['lines'])} lines so far")  # fmt: skip
            report.out_of_time = True
            break
        result = lib.finish(folder, state, item_id)
        if result is None:
            say(f"{item_id}: removed or filtered elsewhere meanwhile; ours dropped")
            continue
        report.completed[item_id] = result
        say(f"{item_id}: {result}, {item_summary(partial)}")
        if checkpoint:
            checkpoint(f"{result.capitalize()}: {item_id}")
    report.busy_sec = clock() - began
    state["lastRun"] = {
        "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "completed": report.completed,
        "audioSec": round(report.audio_sec, 1),
        "speechSec": round(report.speech_sec, 1),
        "keptSec": round(report.kept_sec, 1),
        "busySec": round(report.busy_sec, 1),
    }
    lib.write_json(folder / lib.STATE, state)
    say(summary(report))
    if checkpoint:
        checkpoint("Filter progress")
    return report


def item_summary(partial: dict) -> str:
    """Counts and durations only: safe for the public log."""
    reasons = ", ".join(f"{k} {n}" for k, n in sorted(partial["dropped"].items()))
    return (
        f"{len(partial['lines'])} lines; kept {partial['keptSec']:.0f} s, dropped "
        f"{partial['droppedSec']:.0f} s of speech (segments dropped: {reasons or 'none'})"
    )


def summary(r: Report) -> str:
    rate = f", {r.audio_sec / r.busy_sec:.2f} audio hours per hour" if r.busy_sec > 0 else ""
    filtered = sum(1 for s in r.completed.values() if s == lib.FILTERED)
    return (
        f"{filtered} recordings filtered, {len(r.completed) - filtered} rejected, "
        f"{len(r.failed)} failed; {r.audio_sec / 60:.1f} min of audio "
        f"({r.speech_sec / 60:.1f} min speech, {r.kept_sec / 60:.1f} min kept) "
        f"in {r.busy_sec / 60:.1f} min{rate}"
    )
