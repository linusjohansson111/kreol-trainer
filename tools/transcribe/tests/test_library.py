import pytest

from kreol_transcribe import library as lib


def item(item_id, date, status=None, **extra):
    it = {
        "id": item_id,
        "title": "t",
        "source": "soundcloud",
        "date": date,
        "durationSec": 60,
        "audio": f"{item_id}.m4a",
        "bytes": 1,
        "transcript": None,
        "transcriptKind": None,
        "credit": "c",
    }
    if status:
        it["status"] = status
    return it | extra


def test_newest_recordings_come_first():
    index = {"items": [item("a", "2026-12-01"), item("c", "2026-12-14"), item("b", "2026-12-09")]}
    assert [it["id"] for it in lib.queue(index)] == ["c", "b", "a"]


def test_same_day_recordings_are_ordered_by_id():
    index = {"items": [item("allo-x", "2026-12-14"), item("sc-x", "2026-12-14")]}
    assert [it["id"] for it in lib.queue(index)] == ["sc-x", "allo-x"]


def test_missing_status_means_recorded_whatever_the_transcript_kind():
    index = {
        "items": [
            item("old", "2026-12-15", transcript="old.lines.json", transcriptKind="machine-draft"),
            item("human", "2026-12-14", transcript="h.lines.json", transcriptKind="human"),
            item("rec", "2026-12-13", "recorded"),
        ]
    }
    assert [it["id"] for it in lib.queue(index)] == ["old", "human", "rec"]


@pytest.mark.parametrize("status", ["filtered", "rejected", "reviewed"])
def test_items_past_recorded_are_never_redone(status):
    assert lib.queue({"items": [item("x", "2026-12-15", status)]}) == []


def test_items_with_unsafe_file_names_are_skipped():
    bad = item("../x", "2026-12-15")
    worse = dict(item("ok", "2026-12-15"), audio="/etc/passwd")
    assert lib.queue({"items": [bad, worse]}) == []


def test_partial_progress_is_forgotten_once_an_item_is_no_longer_recorded():
    index = {"items": [item("todo", "2026-12-01"), item("r", "2026-12-02", "reviewed")]}
    state = {"partial": {"todo": lib.new_partial(), "r": lib.new_partial(), "gone": lib.new_partial()}}
    assert sorted(lib.drop_stale(state, index)) == ["gone", "r"]
    assert list(state["partial"]) == ["todo"]


LINE = {"t0": 0.5, "t1": 2.0, "words": [{"t0": 0.5, "t1": 1.2, "w": "bonzour"}]}


def partial(lines):
    return lib.new_partial() | {"doneUntilSec": 60, "lines": lines}


def test_a_recording_with_kept_lines_becomes_filtered_with_its_draft(tmp_path):
    lib.write_json(tmp_path / lib.INDEX, {"version": 1, "items": [item("a", "1"), item("b", "2")]})
    state = {"partial": {"a": partial([LINE])}}
    assert lib.finish(tmp_path, state, "a") == "filtered"
    assert lib.read_json(tmp_path / "a.draft.json", {}) == {"version": 1, "lines": [LINE]}
    saved = lib.load_index(tmp_path)["items"]
    assert saved[0]["status"] == "filtered" and saved[0]["draft"] == "a.draft.json"
    assert "status" not in saved[1]
    assert lib.load_state(tmp_path)["partial"] == {}


def test_a_recording_with_no_kept_lines_becomes_rejected_without_a_draft(tmp_path):
    lib.write_json(tmp_path / lib.INDEX, {"version": 1, "items": [item("a", "1")]})
    state = {"partial": {"a": partial([])}}
    assert lib.finish(tmp_path, state, "a") == "rejected"
    assert not (tmp_path / "a.draft.json").exists()
    saved = lib.load_index(tmp_path)["items"][0]
    assert saved["status"] == "rejected" and "draft" not in saved


def test_our_results_never_replace_another_writers():
    remote = {"items": [item("a", "1"), item("b", "2", "reviewed"), item("c", "3", "recorded")]}
    applied = lib.apply_results(remote, {"a": "a.draft.json", "b": None, "c": None, "gone": None})
    assert applied == ["a", "c"]
    assert [it["status"] for it in remote["items"]] == ["filtered", "reviewed", "rejected"]


def test_finishing_merges_into_the_index_on_disk_and_never_redoes_an_item(tmp_path):
    lib.write_json(tmp_path / lib.INDEX, {"items": [item("a", "1", "reviewed"), item("b", "2")]})
    state = {"partial": {"a": partial([LINE]), "gone": partial([LINE])}}
    assert lib.finish(tmp_path, state, "a") is None
    assert lib.finish(tmp_path, state, "gone") is None
    assert not (tmp_path / "a.draft.json").exists()
    assert [lib.status(it) for it in lib.load_index(tmp_path)["items"]] == ["reviewed", "recorded"]
    assert state["partial"] == {}


def test_results_are_the_items_that_moved_on_from_recorded():
    before = {"items": [item("a", "1"), item("b", "2"), item("c", "3", "filtered"), item("d", "4")]}
    after = {"items": [item("a", "1", "filtered", draft="a.draft.json"), item("b", "2", "rejected"),
                       item("c", "3", "filtered", draft="c.draft.json"), item("d", "4")]}  # fmt: skip
    assert lib.results(before, after) == {"a": "a.draft.json", "b": None}


def test_the_old_transcribers_partial_progress_is_forgotten():
    index = {"items": [{"id": "a"}, {"id": "b"}, {"id": "c"}]}
    ours = {**lib.new_partial(), "doneUntilSec": 600.0,
            "lines": [{"t0": 1.0, "t1": 2.0, "words": [{"t0": 1.0, "t1": 2.0, "w": "bonzour"}]}]}  # fmt: skip
    state = {"partial": {
        "a": ours,
        "b": {"doneUntilSec": 5400.0, "lines": [{"t0": 1.0, "t1": 2.0, "text": "bonzour"}]},
        "c": {**lib.new_partial(), "lines": [{"t0": 1.0, "t1": 2.0, "text": "bonzour"}]},
    }}  # fmt: skip
    assert sorted(lib.drop_stale(state, index)) == ["b", "c"]
    assert state["partial"] == {"a": ours}
