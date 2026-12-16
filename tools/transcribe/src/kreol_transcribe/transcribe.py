"""The transcription loop: newest recordings first, resuming each from its doneUntilSec, until
the deadline. Logs only ids, counts and durations: the workflow's log is public."""

import time
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Protocol

from . import library as lib
from .lines import WINDOW, plan_window, to_line


class Engine(Protocol):
    def duration(self, audio: Path) -> float: ...
    def load(self, audio: Path, start: float, length: float) -> Any: ...
    def speech(self, window: Any) -> list[tuple[float, float]]:
        """Speech segments in the window, in seconds from its start."""
        ...

    def recognize(self, window: Any, t0: float, t1: float) -> str: ...


@dataclass
class Report:
    started: dict[str, float] = field(default_factory=dict)  # id -> doneUntilSec it resumed at
    completed: list[str] = field(default_factory=list)
    failed: list[str] = field(default_factory=list)
    audio_sec: float = 0.0  # recording time covered
    speech_sec: float = 0.0  # of which decoded as speech
    busy_sec: float = 0.0  # wall time spent on it
    out_of_time: bool = False


def log(msg: str) -> None:
    print(msg, flush=True)


def transcribe_item(
    audio: Path,
    engine: Engine,
    partial: dict,
    clock: Callable[[], float],
    deadline: float,
    report: Report,
) -> bool:
    """Continues one recording from partial["doneUntilSec"], adding to partial["lines"].
    Returns True once it's complete, False when the deadline stopped it."""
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
            text = engine.recognize(window, t0 - start, t1 - start)
            line = to_line(t0, t1, text, duration)
            if line:
                partial["lines"].append(line)
            report.speech_sec += t1 - t0
            report.audio_sec += t1 - partial["doneUntilSec"]
            partial["doneUntilSec"] = round(t1, 3)
        report.audio_sec += min(following, duration) - partial["doneUntilSec"]
        partial["doneUntilSec"] = round(min(following, duration), 3)
    return True


def run(
    folder: Path,
    engine: Engine,
    deadline: float,
    clock: Callable[[], float] = time.monotonic,
    fetch: Callable[[dict], Path] | None = None,
    checkpoint: Callable[[str], None] | None = None,
) -> Report:
    """Transcribes the recordings in folder's index.json, newest first, until the deadline.
    fetch gives a recording's audio file (default: beside index.json). checkpoint is called
    after each finished recording and at the end, once the files are written."""
    fetch = fetch or (lambda item: folder / item["audio"])
    index, state = lib.load_index(folder), lib.load_state(folder)
    stale = lib.drop_stale(state, index)
    if stale:
        log(f"forgot partial progress of {len(stale)} recordings that no longer need it")
    todo = lib.queue(index)
    log(f"{len(todo)} recordings need a transcript, {len(state['partial'])} partly done")
    report = Report()
    began = clock()
    for item in todo:
        if clock() >= deadline:
            report.out_of_time = True
            break
        item_id = item["id"]
        if not lib.still_needed(folder, item_id):  # a replayed push brought in another change
            state["partial"].pop(item_id, None)
            log(f"{item_id}: no longer needs a transcript; skipped")
            continue
        partial = state["partial"].setdefault(item_id, {"doneUntilSec": 0.0, "lines": []})
        report.started[item_id] = partial["doneUntilSec"]
        log(f"{item_id}: starting at {partial['doneUntilSec']:.1f} s")
        try:
            done = transcribe_item(fetch(item), engine, partial, clock, deadline, report)
        except Exception as e:  # one bad recording shouldn't stop the others
            log(f"::warning::{item_id}: failed ({type(e).__name__}); skipped this run")
            report.failed.append(item_id)
            continue
        finally:
            lib.write_json(folder / lib.STATE, state)
        if not done:
            log(f"{item_id}: out of time at {partial['doneUntilSec']:.1f} s, "
                f"{len(partial['lines'])} lines so far")  # fmt: skip
            report.out_of_time = True
            break
        n = len(partial["lines"])
        if not lib.finish(folder, state, item_id):
            log(f"{item_id}: removed or transcribed elsewhere meanwhile; ours dropped")
            continue
        report.completed.append(item_id)
        log(f"{item_id}: complete, {n} lines")
        if checkpoint:
            checkpoint(f"Machine-draft transcript: {item_id}")
    report.busy_sec = clock() - began
    state["lastRun"] = {
        "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "completed": report.completed,
        "audioSec": round(report.audio_sec, 1),
        "speechSec": round(report.speech_sec, 1),
        "busySec": round(report.busy_sec, 1),
    }
    lib.write_json(folder / lib.STATE, state)
    log(summary(report))
    if checkpoint:
        checkpoint("Transcription progress")
    return report


def summary(r: Report) -> str:
    rate = f", {r.audio_sec / r.busy_sec:.2f} audio hours per hour" if r.busy_sec > 0 else ""
    return (
        f"{len(r.completed)} recordings completed, {len(r.failed)} failed; "
        f"{r.audio_sec / 60:.1f} min of audio ({r.speech_sec / 60:.1f} min speech) "
        f"in {r.busy_sec / 60:.1f} min{rate}"
    )
