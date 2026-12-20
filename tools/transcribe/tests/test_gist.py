import json
import os
import subprocess
import urllib.error

import pytest

from kreol_transcribe import cli
from kreol_transcribe import library as lib
from kreol_transcribe.gist import Clone, Gist, find_gist

ENV = dict(
    os.environ,
    GIT_CONFIG_GLOBAL=os.devnull,
    GIT_CONFIG_NOSYSTEM="1",
    GIT_AUTHOR_NAME="t",
    GIT_AUTHOR_EMAIL="t@example.invalid",
    GIT_COMMITTER_NAME="t",
    GIT_COMMITTER_EMAIL="t@example.invalid",
)


def git(*args, cwd=None):
    return subprocess.run(["git", *args], cwd=cwd, env=ENV, check=True, capture_output=True,
                          text=True).stdout  # fmt: skip


def item(item_id, status=None):
    it = {"id": item_id, "date": "2026-12-01", "audio": f"{item_id}.m4a", "transcript": None,
          "transcriptKind": None}  # fmt: skip
    return it | ({"status": status} if status else {})


@pytest.fixture
def remote(tmp_path):
    """A bare repo standing in for the media gist, holding index.json and one recording."""
    bare = tmp_path / "gist.git"
    git("init", "--quiet", "--bare", "-b", "main", str(bare))
    git("config", "uploadpack.allowFilter", "true", cwd=bare)
    git("config", "uploadpack.allowAnySHA1InWant", "true", cwd=bare)
    seed = tmp_path / "seed"
    git("clone", "--quiet", f"file://{bare}", str(seed))
    lib.write_json(seed / lib.INDEX, {"version": 1, "items": [item("a"), item("b")]})
    (seed / "a.m4a").write_bytes(b"audio-a" * 1000)
    git("add", "-A", cwd=seed)
    git("commit", "--quiet", "-m", "seed", cwd=seed)
    git("push", "--quiet", "origin", "main", cwd=seed)
    return bare


def other_writer(bare, tmp_path, change):
    """Another writer (radio-capture, say) clones, changes index.json and pushes first."""
    other = tmp_path / "other"
    git("clone", "--quiet", f"file://{bare}", str(other))
    index = lib.load_index(other)
    change(index, other)
    lib.write_json(other / lib.INDEX, index)
    git("add", "-A", cwd=other)
    git("commit", "--quiet", "-m", "other", cwd=other)
    git("push", "--quiet", "origin", "main", cwd=other)


LINE = {"t0": 0, "t1": 1, "words": [{"t0": 0, "t1": 0.5, "w": "x"}]}


def our_result(clone, item_id, lines=(LINE,)):
    state = {"partial": {item_id: lib.new_partial() | {"lines": list(lines)}}}
    lib.finish(clone.path, state, item_id)


def remote_file(bare, name):
    return git("show", f"main:{name}", cwd=bare)


def test_the_clone_checks_out_only_the_small_files_and_fetches_audio_on_demand(remote, tmp_path):
    clone = Clone.clone(f"file://{remote}", tmp_path / "ours", ENV)
    assert (clone.path / lib.INDEX).exists()
    assert not (clone.path / "a.m4a").exists()
    audio = clone.fetch_audio(item("a"), tmp_path / "tmp")
    assert audio.read_bytes() == b"audio-a" * 1000


def test_a_rejected_push_is_replayed_onto_the_new_tip(remote, tmp_path):
    clone = Clone.clone(f"file://{remote}", tmp_path / "ours", ENV)
    other_writer(remote, tmp_path, lambda index, _: index["items"].insert(0, item("new")))
    our_result(clone, "a")
    our_result(clone, "b", lines=[])
    assert clone.publish("Filtered: a")
    index = json.loads(remote_file(remote, lib.INDEX))
    by_id = {it["id"]: it for it in index["items"]}
    assert list(by_id) == ["new", "a", "b"]  # the other writer's item survives
    assert by_id["a"]["status"] == "filtered" and by_id["a"]["draft"] == "a.draft.json"
    assert by_id["b"]["status"] == "rejected"
    assert "status" not in by_id["new"]
    assert json.loads(remote_file(remote, "a.draft.json"))["lines"][0]["words"][0]["w"] == "x"
    assert "partial" in json.loads(remote_file(remote, lib.STATE))
    assert remote_file(remote, "a.m4a")  # audio untouched


def test_an_item_moved_on_meanwhile_by_someone_else_wins(remote, tmp_path):
    clone = Clone.clone(f"file://{remote}", tmp_path / "ours", ENV)

    def review(index, folder):
        index["items"][0].update(status="reviewed", transcript="a.lines.json")
        (folder / "a.lines.json").write_text('{"version": 2, "lines": []}')

    other_writer(remote, tmp_path, review)
    our_result(clone, "a")
    clone.publish("Filtered: a")
    assert json.loads(remote_file(remote, lib.INDEX))["items"][0]["status"] == "reviewed"
    assert "a.draft.json" not in git("ls-tree", "--name-only", "main", cwd=remote).split()
    assert json.loads(remote_file(remote, "a.lines.json")) == {"version": 2, "lines": []}


def test_a_recording_removed_meanwhile_isnt_brought_back(remote, tmp_path):
    clone = Clone.clone(f"file://{remote}", tmp_path / "ours", ENV)

    def prune(index, folder):
        index["items"] = [it for it in index["items"] if it["id"] != "a"]
        (folder / "a.m4a").unlink()

    other_writer(remote, tmp_path, prune)
    our_result(clone, "a")
    clone.publish("Filtered: a")
    assert [it["id"] for it in json.loads(remote_file(remote, lib.INDEX))["items"]] == ["b"]
    assert "a.draft.json" not in git("ls-tree", "--name-only", "main", cwd=remote).split()


def test_nothing_to_publish_pushes_nothing(remote, tmp_path):
    clone = Clone.clone(f"file://{remote}", tmp_path / "ours", ENV)
    assert clone.publish("nothing") is False


def test_find_gist_matches_the_description():
    gists = [{"id": "1", "description": "Kreol trainer sync", "owner": {"login": "me"}},
             {"id": "2", "description": "Kreol trainer media", "owner": {"login": "me"}}]  # fmt: skip
    assert find_gist(gists) == Gist("2", "me")
    assert find_gist(gists[:1]) is None


def test_no_secret_exits_cleanly_with_the_command_to_add_it(tmp_path, capsys):
    def lister(token):
        raise AssertionError("no API call without a token")

    assert cli.preflight("", tmp_path / "media", lister) is False
    out = capsys.readouterr().out
    assert "gh secret set GIST_TOKEN --repo linusjohansson111/kreol-trainer" in out
    assert not (tmp_path / "media").exists()


def test_no_media_gist_does_nothing(tmp_path, capsys):
    lister = lambda token: [{"id": "1", "description": "Kreol trainer sync", "owner": {"login": "me"}}]  # noqa: E731
    assert cli.preflight("token", tmp_path / "media", lister) is False
    assert "nothing to filter" in capsys.readouterr().out
    assert not (tmp_path / "media").exists()


def test_a_refused_token_fails_with_a_message(tmp_path):
    def lister(token):
        raise urllib.error.HTTPError("u", 401, "Unauthorized", {}, None)

    with pytest.raises(SystemExit, match="HTTP 401"):
        cli.preflight("bad", tmp_path / "media", lister)


def test_preflight_clones_the_gist_and_reports_work(remote, tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(Gist, "url", property(lambda self: f"file://{remote}"))
    monkeypatch.setenv("GITHUB_ACTIONS", "true")
    for key, value in ENV.items():
        if key.startswith("GIT_"):
            monkeypatch.setenv(key, value)
    lister = lambda token: [{"id": "abc123", "description": "Kreol trainer media", "owner": {"login": "me"}}]  # noqa: E731
    assert cli.preflight("token", tmp_path / "media", lister) is True
    out = capsys.readouterr().out
    assert "::add-mask::abc123" in out
    assert "2 recordings to filter" in out
    assert (tmp_path / "media" / lib.INDEX).exists()
