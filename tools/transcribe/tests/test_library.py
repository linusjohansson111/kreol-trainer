from kreol_transcribe import library as lib


def item(item_id, date, kind=None, transcript=None):
    return {
        "id": item_id,
        "title": "t",
        "source": "soundcloud",
        "date": date,
        "durationSec": 60,
        "audio": f"{item_id}.m4a",
        "bytes": 1,
        "transcript": transcript,
        "transcriptKind": kind,
        "credit": "c",
    }


def test_newest_recordings_come_first():
    index = {"items": [item("a", "2026-12-01"), item("c", "2026-12-14"), item("b", "2026-12-09")]}
    assert [it["id"] for it in lib.queue(index)] == ["c", "b", "a"]


def test_same_day_recordings_are_ordered_by_id():
    index = {"items": [item("allo-x", "2026-12-14"), item("sc-x", "2026-12-14")]}
    assert [it["id"] for it in lib.queue(index)] == ["sc-x", "allo-x"]


def test_human_and_machine_transcripts_are_skipped():
    index = {
        "items": [
            item("human", "2026-12-15", "human", "human.lines.json"),
            item("done", "2026-12-14", "machine-draft", "done.lines.json"),
            item("todo", "2026-12-01"),
        ]
    }
    assert [it["id"] for it in lib.queue(index)] == ["todo"]


def test_items_with_unsafe_file_names_are_skipped():
    bad = item("../x", "2026-12-15")
    worse = dict(item("ok", "2026-12-15"), audio="/etc/passwd")
    assert lib.queue({"items": [bad, worse]}) == []


def test_partial_progress_is_forgotten_once_an_item_needs_no_transcript():
    index = {"items": [item("todo", "2026-12-01"), item("h", "2026-12-02", "human", "h.lines.json")]}
    state = {"partial": {"todo": {}, "h": {}, "gone": {}}}
    assert sorted(lib.drop_stale(state, index)) == ["gone", "h"]
    assert list(state["partial"]) == ["todo"]


def test_finishing_writes_the_lines_file_and_marks_the_item(tmp_path):
    index = {"version": 1, "items": [item("a", "2026-12-01"), item("b", "2026-12-02")]}
    lines = [{"t0": 0.5, "t1": 2.0, "text": "bonzour"}]
    state = {"partial": {"a": {"doneUntilSec": 60, "lines": lines}}}
    lib.write_json(tmp_path / lib.INDEX, index)
    assert lib.finish(tmp_path, state, "a")
    assert lib.read_json(tmp_path / "a.lines.json", {}) == {"lines": lines}
    saved = lib.load_index(tmp_path)["items"]
    assert saved[0]["transcript"] == "a.lines.json" and saved[0]["transcriptKind"] == "machine-draft"
    assert saved[1]["transcript"] is None
    assert lib.load_state(tmp_path)["partial"] == {}


def test_our_transcripts_never_replace_another_writers():
    remote = {"items": [item("a", "1"), item("b", "2", "human", "b.lines.json")]}
    applied = lib.apply_transcripts(remote, {"a": "a.lines.json", "b": "b.lines.json", "gone": "x"})
    assert applied == ["a"]
    assert remote["items"][1]["transcriptKind"] == "human"


def test_finishing_merges_into_the_index_on_disk_and_never_replaces_a_transcript(tmp_path):
    lib.write_json(tmp_path / lib.INDEX, {"items": [item("a", "1", "human", "a.lines.json"), item("b", "2")]})
    state = {"partial": {"a": {"lines": []}, "gone": {"lines": []}}}
    assert lib.finish(tmp_path, state, "a") is False
    assert lib.finish(tmp_path, state, "gone") is False
    assert not (tmp_path / "a.lines.json").exists()
    assert [it["transcriptKind"] for it in lib.load_index(tmp_path)["items"]] == ["human", None]
    assert state["partial"] == {}
