"""kreol-transcribe: machine-draft transcripts for the private media gist, in this public repo's
GitHub Actions. Logs carry only ids, counts and durations.

  preflight --clone DIR      find the media gist and clone it; say whether there's work
  run --clone DIR            transcribe the gist's recordings, newest first, until the time limit
  selftest                   the synthetic episode: a short-limit run, a resumed run, then CER
"""

import argparse
import json
import os
import shutil
import sys
import tempfile
import time
import urllib.error
from collections.abc import Callable, Iterable
from pathlib import Path

from . import library as lib
from .gist import Clone, find_gist, git_env, list_gists, mask
from .transcribe import run, summary

LIMIT_MIN = 330  # a job stops before 5 h 30 min (GitHub kills it at 6 h)
RESERVE_SEC = 300  # no new segment starts in a run's last 5 minutes: time to save and push
MAX_CER = 0.25
REPO = "linusjohansson111/kreol-trainer"


def notice(msg: str) -> None:
    print(("::notice::" if os.environ.get("GITHUB_ACTIONS") else "") + msg, flush=True)


def output(**values: str) -> None:
    """Step outputs for the workflow ($GITHUB_OUTPUT), when there is one."""
    path = os.environ.get("GITHUB_OUTPUT")
    if path:
        with open(path, "a", encoding="utf-8") as f:
            f.writelines(f"{k}={v}\n" for k, v in values.items())


def step_summary(text: str) -> None:
    path = os.environ.get("GITHUB_STEP_SUMMARY")
    if path:
        with open(path, "a", encoding="utf-8") as f:
            f.write(text + "\n")


def no_token_message() -> str:
    repo = os.environ.get("GITHUB_REPOSITORY", REPO)
    return (
        "GIST_TOKEN isn't set, so there's nothing to transcribe. Add a token with gist access "
        f"only (the app's sync token works): gh secret set GIST_TOKEN --repo {repo}"
    )


def connect(
    token: str, clone_dir: Path, lister: Callable[[str], Iterable[dict]] = list_gists
) -> Clone | None:
    """The media gist's clone in clone_dir (cloned unless it's there), or None, with a notice,
    when there's no token or no gist yet."""
    if not token:
        notice(no_token_message())
        return None
    try:
        gist = find_gist(lister(token))
    except urllib.error.HTTPError as e:
        raise SystemExit(f"::error::GitHub refused GIST_TOKEN (HTTP {e.code}): replace it") from None
    if gist is None:
        notice('No gist described "Kreol trainer media" yet, so there\'s nothing to transcribe.')
        return None
    mask(gist.id)
    env = git_env(gist, token)
    if (clone_dir / ".git").exists():
        return Clone(clone_dir, env)
    return Clone.clone(gist.url, clone_dir, env)


def preflight(token: str, clone_dir: Path, lister=list_gists) -> bool:
    """True when the media gist has recordings to transcribe."""
    clone = connect(token, clone_dir, lister)
    if clone is None:
        return False
    todo = lib.queue(lib.load_index(clone.path))
    print(f"{len(todo)} recordings need a transcript", flush=True)
    return bool(todo)


def cmd_preflight(clone_dir: Path) -> None:
    work = preflight(os.environ.get("GIST_TOKEN", ""), clone_dir)
    output(work=str(work).lower())


def cmd_run(clone_dir: Path, started: float, minutes: float) -> None:
    clone = connect(os.environ.get("GIST_TOKEN", ""), clone_dir)
    if clone is None:
        return
    from .engine import Engine

    deadline = started + min(minutes, LIMIT_MIN) * 60 - RESERVE_SEC
    engine = Engine()
    audio_dir = Path(os.environ.get("RUNNER_TEMP", tempfile.gettempdir())) / "kreol-audio"

    def fetch(item: dict) -> Path:
        shutil.rmtree(audio_dir, ignore_errors=True)  # one recording on disk at a time
        return clone.fetch_audio(item, audio_dir)

    report = run(clone.path, engine, deadline, time.time, fetch, clone.publish)
    shutil.rmtree(audio_dir, ignore_errors=True)
    step_summary(summary(report))


def cmd_selftest(clips: Path, work: Path, first_run_sec: float) -> None:
    """Fails unless a run with a short time limit stops mid-episode, the next run continues from
    its doneUntilSec, the line times fit the audio, and the CER is at most 25%."""
    from . import selftest as st
    from .cer import cer
    from .engine import Engine, probe_duration

    shutil.rmtree(work, ignore_errors=True)
    ref = st.build(clips, work)
    duration = probe_duration(work / f"{st.ID}.m4a")
    print(f"synthetic episode: {duration:.1f} s, {len(ref.split())} words", flush=True)
    engine = Engine()
    problems = []

    first = run(work, engine, time.time() + first_run_sec, time.time)
    partial = lib.load_state(work)["partial"].get(st.ID)
    if first.completed or not partial or partial["doneUntilSec"] <= 0:
        raise SystemExit(f"the {first_run_sec:g} s run should stop mid-episode; shorten it")
    done, before = partial["doneUntilSec"], partial["lines"]

    second = run(work, engine, float("inf"), time.time)
    if second.started.get(st.ID) != done:
        problems.append(f"the second run started at {second.started.get(st.ID)}, not {done}")
    if second.completed != [st.ID]:
        problems.append("the second run didn't complete the episode")
    lines = json.loads((work / lib.lines_name(st.ID)).read_text(encoding="utf-8"))["lines"]
    if lines[: len(before)] != before:
        problems.append("the second run changed the first run's lines")
    problems += st.check_lines(lines, duration)
    hyp = " ".join(line["text"] for line in lines)
    score = cer(ref, hyp)
    if score > MAX_CER:
        problems.append(f"CER {score:.1%} is over {MAX_CER:.0%}")

    audio = first.audio_sec + second.audio_sec
    busy = first.busy_sec + second.busy_sec
    speech = first.speech_sec + second.speech_sec
    result = (
        f"Synthetic episode: CER {score:.1%} over {len(ref)} characters, {len(lines)} lines. "
        f"The first run stopped at {done:.1f} s of {duration:.1f} s ({len(before)} lines); "
        f"the second resumed there. {audio / busy:.2f} audio hours per hour "
        f"({speech / busy:.2f} hours of speech per hour)."
    )
    print(f"reference:  {ref}\nhypothesis: {hyp}\n{result}", flush=True)
    step_summary(result)
    for p in problems:
        print(f"::error::{p}", file=sys.stderr, flush=True)
    if problems:
        raise SystemExit(f"{len(problems)} self-test problems")


def main(argv: list[str] | None = None) -> None:
    p = argparse.ArgumentParser(prog="kreol-transcribe", description=__doc__,
                                formatter_class=argparse.RawDescriptionHelpFormatter)  # fmt: skip
    sub = p.add_subparsers(dest="cmd", required=True)
    pf = sub.add_parser("preflight", help="find and clone the media gist; is there work?")
    pf.add_argument("--clone", type=Path, required=True)
    r = sub.add_parser("run", help="(CI) transcribe the gist's recordings until the time limit")
    r.add_argument("--clone", type=Path, required=True)
    r.add_argument("--started", type=float, default=time.time(), help="job start, epoch seconds")
    r.add_argument("--minutes", type=float, default=LIMIT_MIN, help=f"at most {LIMIT_MIN}")
    s = sub.add_parser("selftest", help="(CI) the synthetic episode: resume and CER")
    s.add_argument("--clips", type=Path, default=Path("public/audio"))
    s.add_argument("--work", type=Path, default=Path(tempfile.gettempdir()) / "kreol-selftest")
    s.add_argument("--first-run-seconds", type=float, default=10)
    args = p.parse_args(argv)

    if args.cmd == "preflight":
        cmd_preflight(args.clone)
    elif args.cmd == "run":
        cmd_run(args.clone, args.started, args.minutes)
    elif args.cmd == "selftest":
        cmd_selftest(args.clips, args.work, args.first_run_seconds)
