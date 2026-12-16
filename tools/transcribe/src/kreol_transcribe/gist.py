"""The private media gist, over the GitHub API (to find it) and git (to read and write it).

This runs in a public repo's Actions, so nothing here prints titles, text or URLs: the gist id
and the auth header are masked in the log, and git gets the token through the environment,
never on its command line or in .git/config."""

import base64
import json
import os
import subprocess
import time
import urllib.request
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from pathlib import Path

from . import library as lib

API = "https://api.github.com"
DESCRIPTION = "Kreol trainer media"
# Only these are checked out; audio is read from git one recording at a time.
SPARSE = ["/" + lib.INDEX, "/" + lib.STATE, "/*.lines.json"]
BOT = "github-actions[bot]"
BOT_EMAIL = "41898282+github-actions[bot]@users.noreply.github.com"


@dataclass
class Gist:
    id: str
    owner: str

    @property
    def url(self) -> str:
        return f"https://gist.github.com/{self.id}.git"


def in_actions() -> bool:
    return os.environ.get("GITHUB_ACTIONS") == "true"


def mask(value: str) -> None:
    if in_actions() and value:
        print(f"::add-mask::{value}", flush=True)


def list_gists(token: str) -> Iterator[dict]:
    """The token owner's gists, from GET /gists (metadata only: never GET /gists/<id>, which
    returns every file's content)."""
    page = 1
    while True:
        req = urllib.request.Request(
            f"{API}/gists?per_page=100&page={page}",
            headers={
                "Authorization": f"Bearer {token}",
                "Accept": "application/vnd.github+json",
                "X-GitHub-Api-Version": "2022-11-28",
                "User-Agent": "kreol-transcribe",
            },
        )
        with urllib.request.urlopen(req, timeout=30) as resp:
            batch = json.load(resp)
        yield from batch
        if len(batch) < 100:
            return
        page += 1


def find_gist(gists: Iterable[dict]) -> Gist | None:
    """The first gist described "Kreol trainer media", or None."""
    for g in gists:
        if g.get("description") == DESCRIPTION:
            return Gist(g["id"], g["owner"]["login"])
    return None


def git_env(gist: Gist, token: str) -> dict[str, str]:
    """Environment that authenticates git to gist.github.com with the token."""
    basic = base64.b64encode(f"{gist.owner}:{token}".encode()).decode()
    mask(basic)
    config = {
        "http.https://gist.github.com/.extraheader": f"Authorization: Basic {basic}",
        "credential.helper": "",
        "user.name": BOT,
        "user.email": BOT_EMAIL,
    }
    env = dict(os.environ, GIT_TERMINAL_PROMPT="0", GIT_CONFIG_COUNT=str(len(config)))
    for n, (key, value) in enumerate(config.items()):
        env[f"GIT_CONFIG_KEY_{n}"] = key
        env[f"GIT_CONFIG_VALUE_{n}"] = value
    return env


class Clone:
    """A sparse, blob-less shallow clone: index.json, the state and the lines files are
    checked out; audio is fetched one recording at a time."""

    def __init__(self, path: Path, env: dict[str, str] | None = None) -> None:
        self.path = path
        self.env = env

    def git(self, *args: str, capture: bool = False, check: bool = True) -> str:
        out = subprocess.run(
            ["git", "-C", str(self.path), *args],
            env=self.env,
            check=check,
            stdout=subprocess.PIPE if capture else None,
            text=True,
        )
        return out.stdout if capture else ""

    @classmethod
    def clone(cls, url: str, path: Path, env: dict[str, str] | None = None) -> "Clone":
        subprocess.run(
            ["git", "clone", "--quiet", "--depth", "1", "--filter=blob:none", "--no-checkout",
             url, str(path)],
            env=env,
            check=True,
        )  # fmt: skip
        c = cls(path, env)
        c.git("sparse-checkout", "set", "--no-cone", *SPARSE)
        c.git("checkout", "--quiet")
        return c

    @property
    def branch(self) -> str:
        return self.git("symbolic-ref", "--short", "HEAD", capture=True).strip()

    def fetch_audio(self, item: dict, dest: Path) -> Path:
        """Copies one recording's audio out of git into dest (the runner's temporary space)."""
        dest.mkdir(parents=True, exist_ok=True)
        out = dest / item["audio"]
        with out.open("wb") as f:
            subprocess.run(
                ["git", "-C", str(self.path), "cat-file", "blob", f"HEAD:{item['audio']}"],
                env=self.env,
                check=True,
                stdout=f,
            )
        return out

    def show(self, rev: str, name: str) -> bytes | None:
        out = subprocess.run(
            ["git", "-C", str(self.path), "show", f"{rev}:{name}"],
            env=self.env,
            capture_output=True,
        )
        return out.stdout if out.returncode == 0 else None

    def commit(self, message: str) -> bool:
        """Commits every change in the checked-out files. False when there was nothing to commit."""
        self.git("add", "-A")
        if not self.git("status", "--porcelain", capture=True).strip():
            return False
        self.git("commit", "--quiet", "-m", message)
        return True

    def push(self) -> bool:
        res = subprocess.run(
            ["git", "-C", str(self.path), "push", "--quiet", "origin", f"HEAD:{self.branch}"],
            env=self.env,
        )
        return res.returncode == 0

    def replay(self, message: str) -> None:
        """Rebases our last commit onto the gist's current tip. The files we wrote are ours, and
        index.json is merged item by item, so another writer's changes to it never conflict with
        ours: our transcripts are set on the fresh index, skipping recordings that were removed or
        got a transcript meanwhile."""
        branch = self.branch
        changed = self.git("diff", "--name-only", "HEAD~1", "HEAD", capture=True).split()
        files = {name: self.show("HEAD", name) for name in changed if name != lib.INDEX}
        ours = {
            it["id"]: it["transcript"]
            for it in json.loads(self.show("HEAD", lib.INDEX) or b'{"items": []}')["items"]
            if it.get("transcriptKind") == lib.MACHINE
        }
        before = json.loads(self.show("HEAD~1", lib.INDEX) or b'{"items": []}')["items"]
        ours = {i: n for i, n in ours.items() if not any(
            it["id"] == i and it.get("transcriptKind") == lib.MACHINE for it in before)}  # fmt: skip
        self.git("fetch", "--quiet", "--depth", "1", "origin", branch)
        self.git("reset", "--quiet", "--hard", "FETCH_HEAD")
        index = lib.load_index(self.path)
        applied = set(lib.apply_transcripts(index, ours))
        lib.write_json(self.path / lib.INDEX, index)
        for name, data in files.items():
            if name.endswith(".lines.json") and name[: -len(".lines.json")] not in applied:
                continue
            if data is None:
                (self.path / name).unlink(missing_ok=True)
            else:
                (self.path / name).write_bytes(data)
        self.commit(message)

    def publish(self, message: str, attempts: int = 5) -> bool:
        """Commits and pushes, replaying onto the new tip when the push is rejected.
        False when there was nothing to publish."""
        if not self.commit(message):
            return False
        for attempt in range(attempts):
            if self.push():
                return True
            print(f"push rejected; replaying onto the gist's new tip ({attempt + 1})", flush=True)
            time.sleep(2 * (attempt + 1))
            self.replay(message)
        raise SystemExit(f"the gist rejected {attempts} pushes")
