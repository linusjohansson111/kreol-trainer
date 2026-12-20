"""kreol-transcribe: keeps only the Kreol speech of the private media gist's recordings, as
drafts with word timings, in this public repo's GitHub Actions. Logs carry only ids, counts and
durations.

  preflight --clone DIR      find the media gist and clone it; say whether there's work
  fetch --data DIR           fetch the gate's test sets and the French word list
  selftest --data DIR        the gate: synthetic Kreol kept, French, English, Hindi and music dropped
  run --clone DIR --data DIR filter the gist's recordings, newest first, until the time limit
"""

import argparse
import os
import shutil
import tempfile
import time
import urllib.error
from collections.abc import Callable, Iterable
from pathlib import Path

from . import gateset
from . import library as lib
from .gist import Clone, find_gist, git_env, list_gists, mask
from .transcribe import run, summary

LIMIT_MIN = 330  # a job stops before 5 h 30 min (GitHub kills it at 6 h)
RESERVE_SEC = 300  # no new segment starts in a run's last 5 minutes: time to save and push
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
        "GIST_TOKEN isn't set, so there's nothing to filter. Add a token with gist access "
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
        notice('No gist described "Kreol trainer media" yet, so there\'s nothing to filter.')
        return None
    mask(gist.id)
    env = git_env(gist, token)
    if (clone_dir / ".git").exists():
        return Clone(clone_dir, env)
    return Clone.clone(gist.url, clone_dir, env)


def preflight(token: str, clone_dir: Path, lister=list_gists) -> bool:
    """True when the media gist has recordings to filter."""
    clone = connect(token, clone_dir, lister)
    if clone is None:
        return False
    todo = lib.queue(lib.load_index(clone.path))
    print(f"{len(todo)} recordings to filter", flush=True)
    return bool(todo)


def cmd_preflight(clone_dir: Path) -> None:
    work = preflight(os.environ.get("GIST_TOKEN", ""), clone_dir)
    output(work=str(work).lower())


def cmd_fetch(data: Path) -> None:
    gateset.fetch(data)


def cmd_run(clone_dir: Path, data: Path, started: float, minutes: float) -> None:
    clone = connect(os.environ.get("GIST_TOKEN", ""), clone_dir)
    if clone is None:
        return
    from .engine import Engine

    deadline = started + min(minutes, LIMIT_MIN) * 60 - RESERVE_SEC
    vocabulary = gateset.load_words(data)
    engine = Engine()
    audio_dir = Path(os.environ.get("RUNNER_TEMP", tempfile.gettempdir())) / "kreol-audio"

    def fetch(item: dict) -> Path:
        shutil.rmtree(audio_dir, ignore_errors=True)  # one recording on disk at a time
        return clone.fetch_audio(item, audio_dir)

    report = run(clone.path, engine, vocabulary, deadline, time.time, fetch, clone.publish)
    shutil.rmtree(audio_dir, ignore_errors=True)
    step_summary(summary(report))


def cmd_selftest(clips: Path, work: Path, data: Path, first_run_sec: float) -> None:
    from . import gate
    from .engine import Engine

    gate.main(Engine, clips, work, data, first_run_sec, step_summary)


def main(argv: list[str] | None = None) -> None:
    p = argparse.ArgumentParser(prog="kreol-transcribe", description=__doc__,
                                formatter_class=argparse.RawDescriptionHelpFormatter)  # fmt: skip
    sub = p.add_subparsers(dest="cmd", required=True)
    pf = sub.add_parser("preflight", help="find and clone the media gist; is there work?")
    pf.add_argument("--clone", type=Path, required=True)
    data = Path(tempfile.gettempdir()) / "kreol-gate"
    f = sub.add_parser("fetch", help="fetch the gate's test sets and the French word list")
    f.add_argument("--data", type=Path, default=data)
    r = sub.add_parser("run", help="(CI) filter the gist's recordings until the time limit")
    r.add_argument("--clone", type=Path, required=True)
    r.add_argument("--data", type=Path, default=data, help="where fetch put the word list")
    r.add_argument("--started", type=float, default=time.time(), help="job start, epoch seconds")
    r.add_argument("--minutes", type=float, default=LIMIT_MIN, help=f"at most {LIMIT_MIN}")
    s = sub.add_parser("selftest", help="(CI) the gate: Kreol kept, the test sets rejected")
    s.add_argument("--clips", type=Path, default=Path("public/audio"))
    s.add_argument("--work", type=Path, default=Path(tempfile.gettempdir()) / "kreol-selftest")
    s.add_argument("--data", type=Path, default=data, help="where fetch put the test sets")
    s.add_argument("--first-run-seconds", type=float, default=10)
    args = p.parse_args(argv)

    if args.cmd == "preflight":
        cmd_preflight(args.clone)
    elif args.cmd == "fetch":
        cmd_fetch(args.data)
    elif args.cmd == "run":
        cmd_run(args.clone, args.data, args.started, args.minutes)
    elif args.cmd == "selftest":
        cmd_selftest(args.clips, args.work, args.data, args.first_run_seconds)
