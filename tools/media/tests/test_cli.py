"""The CLI against a real git "gist": a local bare repository standing in for GitHub."""

import json
import shutil
import subprocess
from array import array
from datetime import datetime
from pathlib import Path

import pytest

from kreol_media import added, cli, record
from kreol_media import index as ix
from kreol_media.audio import ENCODE, FFMPEG, RATE, probe
from kreol_media.gist import Gist

needs_ffmpeg = pytest.mark.skipif(
    not (shutil.which("ffmpeg") and shutil.which("ffprobe")), reason="ffmpeg not installed"
)
ID = "allo-test-2026-12-19"


def git(*args: str, cwd: Path | None = None) -> str:
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout


class FakeGitHub:
    """A bare repo as the gist's origin, already cloned where kreol-media keeps its clone."""

    def __init__(self, tmp: Path):
        self.remote = tmp / "remote.git"
        git("init", "-q", "--bare", "-b", "main", str(self.remote))
        self.seed = tmp / "seed"
        git("clone", "-q", str(self.remote), str(self.seed))
        self.commit({ix.INDEX: ix.dumps(ix.empty())}, "Kreol trainer media")
        git("clone", "-q", str(self.remote), str(cli.data_dir() / "gist"))

    def commit(self, files: dict[str, str | bytes | Path], message: str) -> None:
        if git("--git-dir", str(self.remote), "branch", "--list", "main").strip():
            git("fetch", "-q", "origin", cwd=self.seed)  # kreol-media may have squashed meanwhile
            git("reset", "-q", "--hard", "origin/main", cwd=self.seed)
        for name, content in files.items():
            if isinstance(content, Path):
                shutil.copyfile(content, self.seed / name)
            elif isinstance(content, bytes):
                (self.seed / name).write_bytes(content)
            else:
                (self.seed / name).write_text(content, encoding="utf-8")
        git("add", "-A", cwd=self.seed)
        git("commit", "-q", "-m", message, cwd=self.seed)
        git("push", "-q", "origin", "HEAD:main", cwd=self.seed)

    def files(self) -> list[str]:
        return sorted(git("--git-dir", str(self.remote), "ls-tree", "--name-only", "main").split())

    def read(self, name: str) -> str:
        return git("--git-dir", str(self.remote), "show", f"main:{name}")

    def export(self, name: str, dest: Path) -> Path:
        blob = subprocess.run(["git", "--git-dir", str(self.remote), "show", f"main:{name}"],
                              check=True, capture_output=True).stdout  # fmt: skip
        dest.write_bytes(blob)
        return dest

    def index(self) -> dict:
        return json.loads(self.read(ix.INDEX))

    def commits(self) -> int:
        return int(git("--git-dir", str(self.remote), "rev-list", "--count", "main"))


@pytest.fixture
def github(tmp_path, monkeypatch):
    monkeypatch.setenv("XDG_DATA_HOME", str(tmp_path / "data"))
    (tmp_path / "gitconfig").write_text("[user]\n\tname = test\n\temail = test@example.com\n")
    monkeypatch.setenv("GIT_CONFIG_GLOBAL", str(tmp_path / "gitconfig"))
    monkeypatch.setenv("GIT_CONFIG_NOSYSTEM", "1")
    yield FakeGitHub(tmp_path)
    for handler in list(cli.log.handlers):
        cli.log.removeHandler(handler)
        handler.close()


def tone(path: Path, seconds: float) -> Path:
    subprocess.run([*FFMPEG, "-f", "lavfi", "-i", f"sine=frequency=440:duration={seconds}",
                    "-ac", "1", "-ar", str(RATE), *ENCODE, str(path)], check=True)  # fmt: skip
    return path


def pcm(path: Path) -> array:
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-f", "s16le", "-ac", "1",
                          "-ar", str(RATE), "-"], check=True, capture_output=True).stdout  # fmt: skip
    return array("h", raw)


def loudness(samples: array, t0: float, t1: float) -> float:
    part = samples[round(t0 * RATE) : round(t1 * RATE)]
    return sum(abs(s) for s in part) / len(part)


def w(t0, t1, text, fr=None):
    return {"t0": t0, "t1": t1, "w": text, **({"fr": fr} if fr else {})}


DRAFT = {"version": 1, "lines": [
    {"t0": 1.0, "t1": 3.0, "words": [w(1.0, 1.5, "mo"), w(1.6, 2.9, "kontan")]},
    {"t0": 5.0, "t1": 8.5, "words": [w(5.1, 5.6, "li"), w(5.7, 6.4, "dimanch", "dimanche"), w(6.5, 8.5, "lekol")]},
    {"t0": 10.0, "t1": 12.0, "words": [w(10.0, 12.0, "blabla")]},
]}  # fmt: skip


def filtered_item(github: FakeGitHub, tmp: Path) -> None:
    item = {**ix.make_item(ID, "Test", "allo-maurice", "2026-12-19", 20.0, 0, "C"),
            "status": "filtered", "draft": f"{ID}.draft.json"}  # fmt: skip
    audio = tone(tmp / "src.m4a", 20)
    item["bytes"] = audio.stat().st_size
    github.commit({f"{ID}.m4a": audio, f"{ID}.draft.json": json.dumps(DRAFT),
                   ix.INDEX: ix.dumps({"version": 1, "items": [item]})}, f"Add {ID}")  # fmt: skip


def write_review(lines: list) -> None:
    path = cli.review_file(ID)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"lines": lines}), encoding="utf-8")


@needs_ffmpeg
def test_publish_cuts_the_audio_to_the_kept_lines_and_squashes(github, tmp_path):
    filtered_item(github, tmp_path)
    write_review([
        {"i": 1, "words": [{"fr": False, "en": "he"}, {"fr": True, "en": "Sunday"}, {"fr": False, "en": "school"}]},
        {"i": 0, "words": [{"fr": False, "en": "I"}, {"fr": False, "en": "happy"}]},
    ])  # fmt: skip
    cli.publish(ID)

    assert github.commits() == 1
    assert github.files() == sorted([ix.INDEX, f"{ID}.m4a", f"{ID}.lines.json"])
    [item] = github.index()["items"]
    assert item["status"] == "reviewed" and "draft" not in item
    assert (item["audio"], item["transcript"]) == (f"{ID}.m4a", f"{ID}.lines.json")
    audio = github.export(item["audio"], tmp_path / "out.m4a")
    assert item["bytes"] == audio.stat().st_size
    duration = probe(audio)["duration"]
    assert duration == pytest.approx(2.0 + 0.6 + 3.5, abs=0.2)
    assert item["durationSec"] == pytest.approx(duration, abs=0.1)

    doc = json.loads(github.read(item["transcript"]))
    assert doc["version"] == 2
    assert [[x["w"] for x in line["words"]] for line in doc["lines"]] == [["mo", "kontan"], ["li", "dimanche", "lekol"]]
    assert doc["lines"][1]["words"][1] == {"t0": 3.3, "t1": 4.0, "w": "dimanche", "fr": True, "en": "Sunday"}
    for line in doc["lines"]:
        assert 0 <= line["t0"] < line["t1"] <= duration
        for word in line["words"]:
            assert line["t0"] <= word["t0"] <= word["t1"] <= line["t1"]
            assert word["en"]

    samples = pcm(audio)
    assert loudness(samples, 2.1, 2.5) < 50  # the pause
    assert loudness(samples, 0.5, 1.5) > 1000 and loudness(samples, 3.0, 5.5) > 1000

    github.commit({"other.txt": "x"}, "Someone else pushed")
    cli.publish(ID)  # a rerun, as after a failed squash, only squashes
    assert github.commits() == 1 and github.index()["items"] == [item]


@needs_ffmpeg
def test_publish_with_nothing_kept_rejects_the_item_and_removes_its_audio(github, tmp_path):
    filtered_item(github, tmp_path)
    write_review([])
    cli.publish(ID)
    assert github.commits() == 1
    assert github.files() == [ix.INDEX]
    [item] = github.index()["items"]
    assert (item["status"], item["audio"], item["bytes"]) == ("rejected", None, 0)
    assert "draft" not in item


@needs_ffmpeg
def test_publish_refuses_a_bad_review_and_leaves_the_gist_alone(github, tmp_path):
    filtered_item(github, tmp_path)
    write_review([{"i": 2, "words": [{"fr": True, "en": "nonsense"}]}])
    with pytest.raises(SystemExit, match="no French candidate"):
        cli.publish(ID)
    assert github.commits() == 2
    assert github.index()["items"][0]["status"] == "filtered"


def test_publish_refuses_items_that_arent_filtered(github):
    item = ix.make_item(ID, "Test", "allo-maurice", "2026-12-19", 20.0, 3, "C")
    github.commit({ix.INDEX: ix.dumps({"version": 1, "items": [item]})}, "Add")
    write_review([])
    with pytest.raises(SystemExit, match="is recorded, not filtered"):
        cli.publish(ID)


@needs_ffmpeg
def test_add_a_video_link_uploads_its_audio_only_as_recorded(github, tmp_path, monkeypatch):
    video = tmp_path / "v.mkv"
    subprocess.run([*FFMPEG, "-f", "lavfi", "-i", "testsrc=duration=2:size=64x64:rate=5",
                    "-f", "lavfi", "-i", "sine=duration=2", "-c:v", "ffv1", "-c:a", "pcm_s16le",
                    "-shortest", str(video)], check=True)  # fmt: skip
    info = {"title": "Zistwar: Épisode 1", "uploader": "Someone", "webpage_url": "https://example.com/v"}
    monkeypatch.setattr(added, "download", lambda url, dest: (video, info))
    cli.add("https://example.com/v", None)

    today = datetime.now().astimezone().date().isoformat()
    [item] = github.index()["items"]
    assert item["id"] == f"add-{today}-zistwar-episode-1"
    assert (item["source"], item["status"], item["title"]) == ("added", "recorded", "Zistwar: Épisode 1")
    assert item["credit"] == "Someone, https://example.com/v"
    out = github.export(item["audio"], tmp_path / "a.m4a")
    streams = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_type", "-of", "csv=p=0",
                              str(out)], check=True, capture_output=True, text=True).stdout.split()  # fmt: skip
    assert streams == ["audio"]
    assert item["bytes"] == out.stat().st_size


def test_add_ids():
    assert added.item_id("2026-12-19", "Zistwar Lontan: Épisode 1!") == "add-2026-12-19-zistwar-lontan-episode-1"
    assert added.item_id("2026-12-19", "…") == "add-2026-12-19-recording"
    assert added.is_link("https://youtu.be/x") and not added.is_link("talk.mp3")


def test_record_defaults_to_the_one_hour_show(monkeypatch):
    calls = []
    monkeypatch.setattr(cli, "record_allo_maurice", lambda *a: calls.append(a))
    cli.main(["record-allo-maurice"])
    cli.main(["record-allo-maurice", "--duration", "10"])
    cli.main(["record-allo-maurice", "--test", "--keep"])
    cli.main(["record-allo-maurice", "--test", "--duration", "30"])
    assert record.SHOW_SECONDS == 3600
    assert calls == [(3600, False, False), (10, False, False), (10, True, True), (30, True, False)]
    with pytest.raises(SystemExit):
        cli.main(["record-allo-maurice", "--keep"])


def sized(item_id, size, source="allo-maurice"):
    return {**ix.make_item(item_id, item_id, source, item_id[-10:], 1.0, size, "C")}


def test_make_room_rotates_then_refuses_an_upload_that_wont_fit(github, tmp_path, monkeypatch):
    monkeypatch.setattr(cli, "GIST_BUDGET", 100)
    monkeypatch.setattr(cli, "GIST_LIMIT", 120)
    items = [sized("sc-2000-01-01", 50, "soundcloud"), sized("allo-2026-12-01", 30), sized("allo-2026-12-02", 30)]
    github.commit({ix.INDEX: ix.dumps({"version": 1, "items": items})}, "Items")
    upload = tmp_path / "new.m4a"
    cli.make_room(Gist(cli.data_dir()), 40, upload)  # 110 MB > min(100, 120 - 40): drop the oldest
    assert ix.item_ids(github.index()) == {"sc-2000-01-01", "allo-2026-12-02"}
    with pytest.raises(SystemExit, match="no room in the gist"):  # removing all wouldn't do: keep them
        cli.make_room(Gist(cli.data_dir()), 80, upload)
    assert ix.item_ids(github.index()) == {"sc-2000-01-01", "allo-2026-12-02"}
    with pytest.raises(SystemExit, match="no room"):  # a test upload doesn't rotate
        cli.make_room(Gist(cli.data_dir()), 41, upload, rotate=False)
