"""The media gist: a private gist found by its description, written through a local git clone.

Writers commit and push to the gist's default branch; a rejected push pulls with rebase and
retries. The gist id is never stored in the repo: it's looked up with gh, and the local clone
remembers it.
"""

import fcntl
import json
import logging
import shutil
import subprocess
import time
from collections.abc import Callable, Generator
from contextlib import contextmanager
from pathlib import Path

from . import index as ix

DESCRIPTION = "Kreol trainer media"
ATTEMPTS = 6

log = logging.getLogger(__name__)


def _run(args: list[str], cwd: Path | None = None, check: bool = True, input: str | None = None):
    p = subprocess.run(args, cwd=cwd, input=input, capture_output=True, text=True)
    if check and p.returncode != 0:
        raise RuntimeError(f"{' '.join(args[:3])} failed: {p.stderr.strip()}")
    return p


def find_gist_id() -> str | None:
    jq = f'.[] | select(.description == "{DESCRIPTION}") | .id'
    found = _run(["gh", "api", "--paginate", "gists", "--jq", jq]).stdout.split()
    if len(found) > 1:
        raise SystemExit(f"{len(found)} gists are described {DESCRIPTION!r}: keep one")
    return found[0] if found else None


def create_gist() -> str:
    body = {"description": DESCRIPTION, "public": False,
            "files": {ix.INDEX: {"content": ix.dumps(ix.empty())}}}  # fmt: skip
    gist_id = _run(["gh", "api", "gists", "--method", "POST", "--input", "-", "--jq", ".id"],
                   input=json.dumps(body)).stdout.strip()  # fmt: skip
    log.info("created the private gist %r", DESCRIPTION)
    return gist_id


@contextmanager
def locked(root: Path) -> Generator[None]:
    """One writer at a time on this computer (the recorder and a SoundCloud fetch can overlap)."""
    root.mkdir(parents=True, exist_ok=True)
    with open(root / "lock", "w") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        yield


class Gist:
    def __init__(self, root: Path):
        self.root = root
        self.clone = root / "gist"

    def _git(self, *args: str, check: bool = True):
        return _run(["git", *args], cwd=self.clone, check=check)

    @property
    def id(self) -> str:
        url = self._git("remote", "get-url", "origin").stdout.strip()
        return url.rstrip("/").removesuffix(".git").rsplit("/", 1)[-1]

    @property
    def branch(self) -> str:
        return self._git("rev-parse", "--abbrev-ref", "HEAD").stdout.strip()

    def _ensure_clone(self) -> None:
        if (self.clone / ".git").exists():
            return
        gist_id = find_gist_id() or create_gist()
        self.root.mkdir(parents=True, exist_ok=True)
        _run(["git", "clone", "-q", f"https://gist.github.com/{gist_id}.git", str(self.clone)])

    def _sync(self) -> None:
        self._git("fetch", "-q", "origin")
        self._git("reset", "-q", "--hard", f"origin/{self.branch}")
        self._git("clean", "-qfd")

    def index(self) -> dict:
        """The current index.json on GitHub."""
        with locked(self.root):
            self._ensure_clone()
            self._sync()
            return ix.load(self.clone / ix.INDEX)

    def checkout(self, names: list[str], dest: Path) -> dict:
        """The current index.json on GitHub, with copies of the named files (those that exist)
        in dest, taken together so they match."""
        with locked(self.root):
            self._ensure_clone()
            self._sync()
            dest.mkdir(parents=True, exist_ok=True)
            for name in names:
                if ix.SAFE_NAME.match(name) and (self.clone / name).is_file():
                    shutil.copyfile(self.clone / name, dest / name)
            return ix.load(self.clone / ix.INDEX)

    def publish(self, apply: Callable[[Path], None], message: str) -> bool:
        """Applies a change to a fresh clone, commits and pushes it. On a rejected push, pulls with
        rebase and retries; if the rebase conflicts, starts again from the new tip. False when the
        change was already there."""
        with locked(self.root):
            self._ensure_clone()
            self._sync()
            if not self._commit(apply, message):
                return False
            for attempt in range(ATTEMPTS):
                push = self._git("push", "-q", "origin", f"HEAD:{self.branch}", check=False)
                if push.returncode == 0:
                    return True
                if "size quota" in push.stderr:
                    raise RuntimeError("GitHub refuses pushes: the gist is over its size quota (about "
                                       "100 MB), even for pushes that would shrink it")  # fmt: skip
                lines = push.stderr.strip().splitlines()
                reason = [ln.strip() for ln in lines if ln.startswith("remote:")] or lines[-1:]
                log.warning("push rejected, retrying: %s", " / ".join(reason))
                time.sleep(2 * (attempt + 1))
                if self._git("pull", "-q", "--rebase", "origin", self.branch, check=False).returncode:
                    self._git("rebase", "--abort", check=False)
                    self._sync()
                    if not self._commit(apply, message):
                        return False
            raise RuntimeError(f"could not push {message!r} after {ATTEMPTS} attempts")

    def _commit(self, apply: Callable[[Path], None], message: str) -> bool:
        apply(self.clone)
        self._git("add", "-A")
        if self._git("diff", "--cached", "--quiet", check=False).returncode == 0:
            return False
        self._git("commit", "-q", "-m", message)
        return True

    def squash(self, message: str) -> None:
        """Replaces the gist's history with one commit of its current files, so removed audio
        stops taking space. Force-pushes only if nobody pushed in the meantime."""
        with locked(self.root):
            self._ensure_clone()
            for _ in range(ATTEMPTS):
                self._sync()
                old = self._git("rev-parse", "HEAD").stdout.strip()
                new = self._git("commit-tree", "HEAD^{tree}", "-m", message).stdout.strip()
                lease = f"--force-with-lease={self.branch}:{old}"
                push = self._git("push", "-q", lease, "origin", f"{new}:refs/heads/{self.branch}",
                                 check=False)  # fmt: skip
                if push.returncode == 0:
                    self._sync()
                    self._git("reflog", "expire", "--expire=now", "--all")
                    self._git("gc", "-q", "--prune=now")
                    log.info("squashed the gist's history to one commit")
                    return
                log.warning("squash push rejected (%s), retrying", push.stderr.strip())
                time.sleep(2)
            raise RuntimeError(f"could not squash after {ATTEMPTS} attempts")


def add_item(item: dict, audio: Path) -> Callable[[Path], None]:
    """Uploads the item and its audio. An item with the same id is replaced, its old files
    (draft, transcript) deleted."""

    def apply(clone: Path) -> None:
        doc = ix.load(clone / ix.INDEX)
        if old := ix.upsert(doc, item):
            for name in ix.files_of(old):
                (clone / name).unlink(missing_ok=True)
        shutil.copyfile(audio, clone / item["audio"])
        ix.save(doc, clone / ix.INDEX)

    return apply


def remove_items(ids: set[str]) -> Callable[[Path], None]:
    def apply(clone: Path) -> None:
        doc = ix.load(clone / ix.INDEX)
        for item in ix.remove(doc, ids):
            for name in ix.files_of(item):
                (clone / name).unlink(missing_ok=True)
        ix.save(doc, clone / ix.INDEX)

    return apply


def apply_review(item_id: str, draft_text: str, audio: Path | None, transcript: dict | None,
                 duration: float = 0.0) -> Callable[[Path], None]:  # fmt: skip
    """Publishes a review: the cut audio and transcript replace the item's audio and draft. With
    no audio, the item is rejected and its audio and draft deleted. Refuses if the item or its
    draft changed since the draft was read."""

    def apply(clone: Path) -> None:
        doc = ix.load(clone / ix.INDEX)
        item = ix.find(doc, item_id)
        draft = item.get("draft") if item else None
        if (not item or ix.status(item) != "filtered" or not isinstance(draft, str)
                or not ix.SAFE_NAME.match(draft) or not (clone / draft).is_file()
                or (clone / draft).read_text(encoding="utf-8") != draft_text):  # fmt: skip
            raise RuntimeError(f"{item_id} changed on GitHub while it was being reviewed")
        for name in ix.files_of(item):
            (clone / name).unlink(missing_ok=True)
        if audio is None or transcript is None:
            new = ix.rejected(item)
        else:
            new = ix.reviewed(item, f"{item_id}.lines.json", audio.stat().st_size, duration)
            shutil.copyfile(audio, clone / new["audio"])
            text = json.dumps(transcript, ensure_ascii=False, separators=(",", ":")) + "\n"
            (clone / new["transcript"]).write_text(text, encoding="utf-8")
        doc["items"] = [new if it is item else it for it in doc["items"]]
        ix.save(doc, clone / ix.INDEX)

    return apply
