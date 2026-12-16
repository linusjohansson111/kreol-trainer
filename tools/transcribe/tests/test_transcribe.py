import json

from kreol_transcribe import library as lib
from kreol_transcribe.lines import WINDOW
from kreol_transcribe.transcribe import run


class Clock:
    def __init__(self):
        self.now = 0.0

    def __call__(self):
        return self.now


class FakeEngine:
    """Speech every 10 s, 4 s long; each recognized segment takes 1 s of clock time and decodes
    to its start time as text ("t12"), except the one at 30 s, which is silence-like noise."""

    def __init__(self, clock, durations):
        self.clock, self.durations = clock, durations
        self.loads, self.recognized = [], []

    def duration(self, audio):
        return self.durations[audio.name]

    def load(self, audio, start, length):
        self.loads.append((audio.name, start))
        return (audio.name, start, length)

    def speech(self, window):
        _, start, length = window
        first = (int(start) // 10 + (start % 10 > 0)) * 10
        return [(t - start, t - start + 4) for t in range(first, int(start + length), 10)
                if t + 4 <= start + length]  # fmt: skip

    def recognize(self, window, t0, t1):
        name, start, _ = window
        self.clock.now += 1
        self.recognized.append((name, round(start + t0)))
        return "" if round(start + t0) == 30 else f"t{round(start + t0)}"


def library(tmp_path, items):
    lib.write_json(tmp_path / lib.INDEX, {"version": 1, "items": items})
    return tmp_path


def item(item_id, date, kind=None):
    return {"id": item_id, "date": date, "audio": f"{item_id}.m4a", "transcript": None,
            "transcriptKind": kind}  # fmt: skip


def test_a_run_transcribes_newest_first_and_drops_empty_segments(tmp_path):
    folder = library(tmp_path, [item("old", "2026-01-01"), item("new", "2026-02-01")])
    clock = Clock()
    engine = FakeEngine(clock, {"old.m4a": 25, "new.m4a": 45})
    report = run(folder, engine, deadline=100, clock=clock)
    assert report.completed == ["new", "old"]
    new = lib.read_json(folder / "new.lines.json", {})["lines"]
    assert [line["text"] for line in new] == ["t0", "t10", "t20", "t40"]  # 30 decoded to nothing
    assert new[1] == {"t0": 10.0, "t1": 14.0, "text": "t10"}
    items = {it["id"]: it for it in lib.load_index(folder)["items"]}
    assert items["old"]["transcript"] == "old.lines.json"
    assert items["old"]["transcriptKind"] == "machine-draft"
    assert lib.load_state(folder)["partial"] == {}


def test_a_run_that_runs_out_of_time_resumes_from_done_until_sec(tmp_path):
    folder = library(tmp_path, [item("ep", "2026-01-01")])
    clock = Clock()
    engine = FakeEngine(clock, {"ep.m4a": 95})

    first = run(folder, engine, deadline=3, clock=clock)
    assert first.out_of_time and first.completed == []
    state = lib.load_state(folder)
    assert state["partial"]["ep"]["doneUntilSec"] == 24  # segments at 0, 10, 20 done
    assert not (folder / "ep.lines.json").exists()  # only written once complete
    assert lib.load_index(folder)["items"][0]["transcriptKind"] is None

    engine.recognized.clear()
    second = run(folder, engine, deadline=100, clock=clock)
    assert second.started == {"ep": 24}
    assert engine.loads[-1] == ("ep.m4a", 24)  # decoding picks up where it stopped
    assert [t for _, t in engine.recognized] == [30, 40, 50, 60, 70, 80, 90]  # nothing redone
    lines = lib.read_json(folder / "ep.lines.json", {})["lines"]
    assert [line["text"] for line in lines] == ["t0", "t10", "t20"] + [
        f"t{t}" for t in range(40, 91, 10)
    ]


def test_long_recordings_are_walked_through_in_windows(tmp_path):
    folder = library(tmp_path, [item("long", "2026-01-01")])
    clock = Clock()
    engine = FakeEngine(clock, {"long.m4a": WINDOW * 2 + 50})
    run(folder, engine, deadline=10_000, clock=clock)
    starts = [s for _, s in engine.loads]
    assert len(starts) == 3 and starts[0] == 0
    texts = [line["text"] for line in lib.read_json(folder / "long.lines.json", {})["lines"]]
    expected = [f"t{t}" for t in range(0, int(WINDOW * 2 + 50) - 3, 10) if t != 30]
    assert texts == expected  # every segment once, none lost at window edges


def test_human_items_are_never_touched(tmp_path):
    human = dict(item("h", "2026-12-01", "human"), transcript="h.lines.json")
    folder = library(tmp_path, [human])
    (folder / "h.lines.json").write_text('{"lines": []}')
    clock = Clock()
    engine = FakeEngine(clock, {"h.m4a": 30})
    report = run(folder, engine, deadline=100, clock=clock)
    assert report.completed == [] and engine.loads == []
    assert json.loads((folder / "h.lines.json").read_text()) == {"lines": []}
    assert lib.load_index(folder)["items"][0]["transcriptKind"] == "human"


def test_a_failing_recording_is_skipped_and_the_rest_continue(tmp_path):
    folder = library(tmp_path, [item("bad", "2026-02-01"), item("ok", "2026-01-01")])
    clock = Clock()
    engine = FakeEngine(clock, {"ok.m4a": 15})  # bad has no duration: a KeyError
    report = run(folder, engine, deadline=100, clock=clock)
    assert report.failed == ["bad"] and report.completed == ["ok"]


def test_checkpoints_after_each_recording_and_at_the_end(tmp_path):
    folder = library(tmp_path, [item("a", "2026-02-01"), item("b", "2026-01-01")])
    clock = Clock()
    saved = []
    run(folder, FakeEngine(clock, {"a.m4a": 5, "b.m4a": 5}), 100, clock, checkpoint=saved.append)
    assert saved == ["Machine-draft transcript: a", "Machine-draft transcript: b",
                     "Transcription progress"]  # fmt: skip


def test_changes_brought_in_by_a_replayed_push_are_kept(tmp_path):
    """After the first recording's push is replayed, index.json on disk has another writer's
    changes: later recordings must merge into it, not write the run's old copy back."""
    folder = library(tmp_path, [item("a", "2026-04-01"), item("b", "2026-03-01"),
                                item("x", "2026-02-01"), item("c", "2026-01-01")])  # fmt: skip
    clock = Clock()
    engine = FakeEngine(clock, {f"{i}.m4a": 5 for i in "abxc"})

    def checkpoint(message):
        if message.endswith(": a"):  # the replay brought these in
            index = lib.load_index(folder)
            index["items"] = [it for it in index["items"] if it["id"] != "x"]
            index["items"][1].update(transcript="b.lines.json", transcriptKind="human")
            index["items"].append(item("y", "2025-01-01"))
            lib.write_json(folder / lib.INDEX, index)

    report = run(folder, engine, 100, clock, checkpoint=checkpoint)
    assert report.completed == ["a", "c"]
    by_id = {it["id"]: it for it in lib.load_index(folder)["items"]}
    assert sorted(by_id) == ["a", "b", "c", "y"]  # x stays removed, y stays added
    assert by_id["b"]["transcriptKind"] == "human"
    assert not (folder / "b.lines.json").exists()
    assert by_id["c"]["transcriptKind"] == "machine-draft"
