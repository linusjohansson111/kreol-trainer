"""The test gate, run in the job before anything is written to the gist. Fails unless the filter
keeps at least half of the synthetic Kreol episode's sentences (with a resumed run, sound times
and a character error rate of at most 25%) and rejects every French, English, Hindi and music
clip. Every set is public, so each segment's scores are logged, for tuning the thresholds."""

import json
import shutil
import statistics
import sys
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

from . import gateset
from . import library as lib
from . import rules
from . import selftest as st
from .cer import cer
from .transcribe import Engine, Trace, Verdict, run

MAX_CER = 0.25
MIN_KEEP = 0.5  # of the synthetic episode's sentences


def music(v: Verdict) -> float:
    return max(c.music for c in v.sound)


def lead(v: Verdict) -> float:
    """Speech's smallest lead over music in any chunk (negative: music ahead)."""
    return min(c.speech - c.music for c in v.sound)


def singing(v: Verdict) -> float:
    return max(c.singing for c in v.sound)


def describe(t0: float, t1: float, v: Verdict) -> str:
    parts = [f"{t0:7.1f}-{t1:7.1f}"]
    if v.sound:
        parts.append(f"music {music(v):.2f} speech lead {lead(v):+.2f} singing {singing(v):.2f}")
    if v.languages:
        ranked = sorted(v.languages.items(), key=lambda kv: -kv[1])
        parts.append("lid " + " ".join(f"{k} {p:.2f}" for k, p in ranked))
    if v.scores:
        parts.append("adapters " + " ".join(f"{k} {s:.3f}" for k, s in v.scores.items()))
    flagged = [f"{w.text}>{w.fra} {w.margin:+.2f}{' FR' if w.fr else ''}"
               for w in v.words if w.margin > 0]  # fmt: skip
    if flagged:
        parts.append("fra-leaning words: " + ", ".join(flagged))
    parts.append(f"dropped ({v.dropped})" if v.dropped else "kept")
    return "  ".join(parts)


@dataclass
class Tally:
    """Every judged segment of one set, for its log group and its score ranges."""

    verdicts: list[Verdict] = field(default_factory=list)

    def trace(self, item_id: str) -> Trace:
        def record(t0: float, t1: float, v: Verdict) -> None:
            self.verdicts.append(v)
            print(f"{item_id} {describe(t0, t1, v)}", flush=True)

        return record

    def ranges(self) -> str:
        heard = [v for v in self.verdicts if v.sound]
        creole = [rules.creole(v.languages) for v in self.verdicts if v.languages]
        margin = [
            v.scores["mfe"] - max(s for k, s in v.scores.items() if k != "mfe")
            for v in self.verdicts
            if v.scores
        ]
        reasons: dict[str, int] = {}
        for v in self.verdicts:
            key = v.dropped or "kept"
            reasons[key] = reasons.get(key, 0) + 1
        counts = ", ".join(f"{k} {n}" for k, n in sorted(reasons.items()))
        words = [w.margin for v in self.verdicts for w in v.words]
        return "; ".join([f"{len(self.verdicts)} segments ({counts})",
                          spread("music", [music(v) for v in heard]),
                          spread("speech lead over music", [lead(v) for v in heard]),
                          spread("singing", [singing(v) for v in heard]),
                          spread("creole LID", creole), spread("mfe margin", margin),
                          spread("kept words' fra margin", words)])  # fmt: skip


def spread(name: str, values: list[float]) -> str:
    if not values:
        return f"{name}: none"
    q = statistics.quantiles(values, n=10) if len(values) > 1 else values * 9
    return f"{name}: min {min(values):.3f}, p10 {q[0]:.3f}, median {q[4]:.3f}, " \
           f"p90 {q[8]:.3f}, max {max(values):.3f} ({len(values)})"  # fmt: skip


def group(title: str) -> None:
    print(f"::group::{title}", flush=True)


def end_group() -> None:
    print("::endgroup::", flush=True)


def cpu() -> str:
    try:
        for line in Path("/proc/cpuinfo").read_text().splitlines():
            if line.startswith("model name"):
                return line.split(":", 1)[1].strip()
    except OSError:
        pass
    return "unknown CPU"


def synthetic(engine: Engine, vocabulary: set[str], clips: Path, folder: Path,
              first_run_sec: float, problems: list[str]) -> tuple[str, float, float]:  # fmt: skip
    """Resume, the draft's times, the keep rate and the CER on the synthetic episode. Returns
    its result line, and its audio and busy seconds."""
    from .engine import probe_duration

    spoken = st.build(clips, folder)
    duration = probe_duration(folder / f"{st.ID}.m4a")
    n_words = sum(len(s.text.split()) for s in spoken)
    print(f"synthetic episode: {duration:.1f} s, {len(spoken)} sentences, {n_words} words",
          flush=True)  # fmt: skip
    tally = Tally()
    group("Synthetic Kreol episode: every segment")
    first = run(folder, engine, vocabulary, time.time() + first_run_sec, time.time,
                trace=tally.trace)  # fmt: skip
    partial = lib.load_state(folder)["partial"].get(st.ID)
    if first.completed or not partial or partial["doneUntilSec"] <= 0:
        end_group()
        raise SystemExit(f"the {first_run_sec:g} s run should stop mid-episode; shorten it")
    done, before = partial["doneUntilSec"], partial["lines"]
    second = run(folder, engine, vocabulary, float("inf"), time.time, trace=tally.trace)
    end_group()

    if second.started.get(st.ID) != done:
        problems.append(f"the second run started at {second.started.get(st.ID)}, not {done}")
    if second.completed != {st.ID: lib.FILTERED}:
        problems.append(f"the second run didn't filter the episode: {second.completed}")
    draft_path = folder / lib.draft_name(st.ID)
    draft = json.loads(draft_path.read_text(encoding="utf-8")) if draft_path.exists() else {}
    lines = draft.get("lines", [])
    if draft and draft.get("version") != lib.DRAFT_VERSION:
        problems.append(f"the draft's version is {draft.get('version')}")
    if lines[: len(before)] != before:
        problems.append("the second run changed the first run's lines")
    problems += st.check_lines(lines, duration)
    kept = st.kept_sentences(spoken, lines)
    rate = sum(kept) / len(kept)
    if rate < MIN_KEEP:
        problems.append(f"kept {sum(kept)} of {len(kept)} Kreol sentences, under {MIN_KEEP:.0%}")
    ref, hyp = st.kept_text(spoken, lines)
    score = cer(ref, hyp) if ref else 1.0
    if score > MAX_CER:
        problems.append(f"CER {score:.1%} is over {MAX_CER:.0%}")
    french = sum(1 for line in lines for w in line["words"] if "fr" in w)
    print(f"reference (kept clips): {ref}\nhypothesis (mfe reading): {hyp}", flush=True)
    result = (
        f"Synthetic Kreol: kept {sum(kept)} of {len(kept)} sentences ({rate:.0%}), CER {score:.1%} "
        f"over the {len(ref)} characters kept, {len(lines)} lines, {french} words flagged French. The "
        f"first run stopped at {done:.1f} s of {duration:.1f} s; the second resumed there. "
        f"Scores: {tally.ranges()}"
    )
    return result, first.audio_sec + second.audio_sec, first.busy_sec + second.busy_sec


def rejects(engine: Engine, vocabulary: set[str], name: str, data: Path, folder: Path,
            problems: list[str]) -> tuple[str, float, float]:  # fmt: skip
    """Runs one non-Kreol set through the filter: every clip must come out rejected."""
    folder.mkdir(parents=True, exist_ok=True)
    shutil.copy(data / name / lib.INDEX, folder / lib.INDEX)
    source = data / name
    fetch: Callable[[dict], Path] = lambda item: source / item["audio"]  # noqa: E731
    tally = Tally()
    group(f"{name}: every segment")
    r = run(folder, engine, vocabulary, float("inf"), time.time, fetch, trace=tally.trace,
            verbose=False)  # fmt: skip
    end_group()
    statuses = [lib.status(it) for it in lib.load_index(folder)["items"]]
    rejected = statuses.count(lib.REJECTED)
    if r.failed:
        problems.append(f"{name}: {len(r.failed)} clips failed")
    if rejected < len(statuses):
        problems.append(f"{name}: kept speech from {len(statuses) - rejected} of {len(statuses)}")
    result = (
        f"{name}: rejected {rejected} of {len(statuses)} clips ({r.speech_sec:.0f} s of speech, "
        f"{r.kept_sec:.0f} s kept). Scores: {tally.ranges()}"
    )
    return result, r.audio_sec, r.busy_sec


def french_probe(engine: Engine, vocabulary: set[str], data: Path, clips: int = 10) -> str:
    """Not a check: how the French flag fares on words known to be French. Decodes the first
    French clips' segments with mfe and fra, past the checks that would drop them."""
    margins, flagged = [], 0
    folder = data / "french"
    group(f"French flag on {clips} French clips: every word with fra ahead")
    for item in lib.load_index(folder)["items"][:clips]:
        audio = folder / item["audio"]
        window = engine.load(audio, 0.0, engine.duration(audio))
        for a, b in engine.speech(window):
            if b - a < rules.MIN_SEGMENT_SEC:
                continue
            mfe, fra = (engine.decode(window, a, b, lang) for lang in (rules.LANG, "fra"))
            for w in rules.draft_words(mfe, fra, vocabulary):
                margins.append(w.margin)
                flagged += bool(w.fr)
                if w.margin > 0:
                    print(f"{item['id']} {w.text}>{w.fra} {w.margin:+.2f}{' FR' if w.fr else ''}")
    end_group()
    return (f"French flag on French speech ({clips} FLEURS clips, not a check): {flagged} of "
            f"{len(margins)} words flagged at a margin of {rules.FR_MARGIN}; "
            f"{spread('fra margin', margins)}")  # fmt: skip


def main(engine_factory: Callable[[], Engine], clips: Path, work: Path, data: Path,
         first_run_sec: float, report: Callable[[str], None]) -> None:  # fmt: skip
    shutil.rmtree(work, ignore_errors=True)
    vocabulary = gateset.load_words(data)
    began = time.time()
    engine = engine_factory()
    print(f"models loaded in {time.time() - began:.0f} s on {cpu()}", flush=True)
    problems: list[str] = []
    results, audio, busy = [], 0.0, 0.0
    jobs = [lambda: synthetic(engine, vocabulary, clips, work / "kreol", first_run_sec, problems)]
    jobs += [lambda n=n: rejects(engine, vocabulary, n, data, work / n, problems)
             for n in gateset.SETS]  # fmt: skip
    for job in jobs:
        result, a, b = job()
        print(result, flush=True)
        results.append(result)
        audio, busy = audio + a, busy + b
    results.append(french_probe(engine, vocabulary, data))
    print(results[-1], flush=True)
    speed = f"{audio / busy:.2f} audio hours per hour" if busy else "no time"
    results.append(f"Gate: {audio / 60:.0f} min of audio in {busy / 60:.0f} min ({speed}) "
                   f"on {cpu()}; {'passed' if not problems else 'FAILED'}.")  # fmt: skip
    print(results[-1], flush=True)
    report("\n\n".join(results))
    for p in problems:
        print(f"::error::{p}", file=sys.stderr, flush=True)
    if problems:
        raise SystemExit(f"{len(problems)} gate problems: nothing will be written to the gist")
