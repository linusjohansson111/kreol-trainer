import json

import pytest

from kreol_transcribe import library as lib
from kreol_transcribe.lines import WINDOW
from kreol_transcribe.rules import Decoding, Sound
from kreol_transcribe.selftest import check_lines
from kreol_transcribe.transcribe import judge, run

MUSIC_AT, FRENCH_AT, CLOSE_AT = 50, 30, 70  # seconds where the fake's segments aren't Kreol


class Clock:
    def __init__(self):
        self.now = 0.0

    def __call__(self):
        return self.now


def spelled(text: str, frames: int = 20) -> list[str]:
    """CTC tokens spelling text, a blank after each letter, then blanks."""
    tokens = [""] + [x for c in text for x in (c, "")]
    return tokens + [""] * (frames - len(tokens))


class FakeEngine:
    """Speech every 10 s, 4 s long, decoding to "k<start>". The segment at 30 s is French, the one
    at 50 s has music, and at 70 s fra decodes better than mfe. Language ID takes 1 s of clock
    time. Recordings named in `french` are French throughout."""

    def __init__(self, clock, durations, french=()):
        self.clock, self.durations, self.french = clock, durations, set(french)
        self.loads, self.judged = [], []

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

    def at(self, window, t0):
        name, start, _ = window
        return name, round(start + t0)

    def music(self, window, t0, t1):
        return [Sound(0.9, 0.1, 0.0) if self.at(window, t0)[1] == MUSIC_AT else Sound(0.01, 0.9, 0.0)]

    def languages(self, window, t0, t1):
        self.clock.now += 1
        name, t = self.at(window, t0)
        self.judged.append((name, t))
        if name in self.french or t == FRENCH_AT:
            return {"fra": 0.9, "mfe": 0.05}
        return {"mfe": 0.99, "fra": 0.01}

    def decode(self, window, t0, t1, lang):
        t = self.at(window, t0)[1]
        logp = -0.1 if lang == "mfe" else -0.05 if (t == CLOSE_AT and lang == "fra") else -2.0
        tokens = spelled(f"k{t}")
        return Decoding(tokens, [logp] * len(tokens))


def library(tmp_path, items):
    lib.write_json(tmp_path / lib.INDEX, {"version": 1, "items": items})
    return tmp_path


def item(item_id, date, status=None):
    it = {"id": item_id, "date": date, "audio": f"{item_id}.m4a", "transcript": None,
          "transcriptKind": None}  # fmt: skip
    return it | ({"status": status} if status else {})


def draft(folder, item_id):
    return lib.read_json(folder / lib.draft_name(item_id), {})


def texts(folder, item_id):
    return [w["w"] for line in draft(folder, item_id)["lines"] for w in line["words"]]


def test_a_run_filters_newest_first_and_keeps_only_kreol_speech(tmp_path):
    folder = library(tmp_path, [item("old", "2026-01-01"), item("new", "2026-02-01")])
    clock = Clock()
    engine = FakeEngine(clock, {"old.m4a": 25, "new.m4a": 95})
    report = run(folder, engine, set(), deadline=100, clock=clock)
    assert report.completed == {"new": "filtered", "old": "filtered"}
    assert texts(folder, "new") == ["k0", "k10", "k20", "k40", "k60", "k80", "k90"]
    assert draft(folder, "new")["lines"][1] == {
        "t0": 10.0, "t1": 14.0, "words": [{"t0": 10.02, "t1": 10.12, "w": "k10"}]
    }  # fmt: skip
    items = {it["id"]: it for it in lib.load_index(folder)["items"]}
    assert items["old"]["status"] == "filtered" and items["old"]["draft"] == "old.draft.json"
    assert items["old"]["transcriptKind"] is None  # the transcript is library-review's
    assert lib.load_state(folder)["partial"] == {}
    assert round(report.kept_sec) == 4 * 7 + 4 * 3 and round(report.speech_sec) == 4 * 13


def test_the_draft_has_version_1_and_every_word_inside_its_line(tmp_path):
    folder = library(tmp_path, [item("ep", "2026-01-01")])
    run(folder, FakeEngine(Clock(), {"ep.m4a": 95}), set(), deadline=100, clock=Clock())
    saved = draft(folder, "ep")
    assert saved["version"] == 1 and len(saved["lines"]) == 7
    assert check_lines(saved["lines"], 95) == []


def test_a_recording_with_no_kreol_speech_is_rejected(tmp_path):
    folder = library(tmp_path, [item("fr", "2026-01-01")])
    clock = Clock()
    report = run(folder, FakeEngine(clock, {"fr.m4a": 45}, french={"fr.m4a"}), set(), 100, clock)
    assert report.completed == {"fr": "rejected"}
    saved = lib.load_index(folder)["items"][0]
    assert saved["status"] == "rejected" and "draft" not in saved
    assert not (folder / "fr.draft.json").exists()


def test_the_log_carries_counts_and_durations_but_no_words(tmp_path, capsys):
    folder = library(tmp_path, [item("ep", "2026-01-01")])
    clock = Clock()
    run(folder, FakeEngine(clock, {"ep.m4a": 95}), set(), deadline=100, clock=clock)
    out = capsys.readouterr().out
    assert "ep: filtered, 7 lines; kept 28 s, dropped 12 s of speech" in out
    assert "adapters 1, language 1, music 1" in out
    assert "k10" not in out


def test_a_run_that_runs_out_of_time_resumes_from_done_until_sec(tmp_path):
    folder = library(tmp_path, [item("ep", "2026-01-01")])
    clock = Clock()
    engine = FakeEngine(clock, {"ep.m4a": 95})

    first = run(folder, engine, set(), deadline=3, clock=clock)
    assert first.out_of_time and first.completed == {}
    state = lib.load_state(folder)
    assert state["partial"]["ep"]["doneUntilSec"] == 24  # segments at 0, 10, 20 done
    assert state["partial"]["ep"]["keptSec"] == 12
    assert not (folder / "ep.draft.json").exists()  # only written once complete
    assert "status" not in lib.load_index(folder)["items"][0]

    engine.judged.clear()
    second = run(folder, engine, set(), deadline=100, clock=clock)
    assert second.started == {"ep": 24}
    assert engine.loads[-1] == ("ep.m4a", 24)  # decoding picks up where it stopped
    assert [t for _, t in engine.judged] == [30, 40, 60, 70, 80, 90]  # nothing redone; 50 is music
    assert texts(folder, "ep") == ["k0", "k10", "k20", "k40", "k60", "k80", "k90"]


def test_long_recordings_are_walked_through_in_windows(tmp_path):
    folder = library(tmp_path, [item("long", "2026-01-01")])
    clock = Clock()
    engine = FakeEngine(clock, {"long.m4a": WINDOW * 2 + 50})
    run(folder, engine, set(), deadline=10_000, clock=clock)
    starts = [s for _, s in engine.loads]
    assert len(starts) == 3 and starts[0] == 0
    expected = [f"k{t}" for t in range(0, int(WINDOW * 2 + 50) - 3, 10)
                if t not in (MUSIC_AT, FRENCH_AT, CLOSE_AT)]  # fmt: skip
    assert texts(folder, "long") == expected  # every segment once, none lost at window edges


@pytest.mark.parametrize("status", ["filtered", "rejected", "reviewed"])
def test_items_past_recorded_are_never_touched(tmp_path, status):
    folder = library(tmp_path, [item("h", "2026-12-01", status)])
    clock = Clock()
    engine = FakeEngine(clock, {"h.m4a": 30})
    report = run(folder, engine, set(), deadline=100, clock=clock)
    assert report.completed == {} and engine.loads == []
    assert lib.load_index(folder)["items"][0]["status"] == status


def test_a_failing_recording_is_skipped_and_the_rest_continue(tmp_path):
    folder = library(tmp_path, [item("bad", "2026-02-01"), item("ok", "2026-01-01")])
    clock = Clock()
    engine = FakeEngine(clock, {"ok.m4a": 15})  # bad has no duration: a KeyError
    report = run(folder, engine, set(), deadline=100, clock=clock)
    assert report.failed == ["bad"] and report.completed == {"ok": "filtered"}


def test_checkpoints_after_each_recording_and_at_the_end(tmp_path):
    folder = library(tmp_path, [item("a", "2026-02-01"), item("b", "2026-01-01")])
    clock = Clock()
    saved = []
    engine = FakeEngine(clock, {"a.m4a": 5, "b.m4a": 5}, french={"b.m4a"})
    run(folder, engine, set(), 100, clock, checkpoint=saved.append)
    assert saved == ["Filtered: a", "Rejected: b", "Filter progress"]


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
            index["items"][1].update(status="reviewed")
            index["items"].append(item("y", "2025-01-01"))
            lib.write_json(folder / lib.INDEX, index)

    report = run(folder, engine, set(), 100, clock, checkpoint=checkpoint)
    assert list(report.completed) == ["a", "c"]
    by_id = {it["id"]: it for it in lib.load_index(folder)["items"]}
    assert sorted(by_id) == ["a", "b", "c", "y"]  # x stays removed, y stays added
    assert by_id["b"]["status"] == "reviewed"
    assert not (folder / "b.draft.json").exists()
    assert by_id["c"]["status"] == "filtered"


def test_segments_too_short_to_judge_are_dropped_unheard():
    engine = FakeEngine(Clock(), {})
    v = judge(engine, ("x.m4a", 0, 10), 2.0, 2.6, set())
    assert v.dropped == "short" and engine.judged == []


def test_french_words_are_flagged_in_the_draft(tmp_path):
    class Mixed(FakeEngine):
        """mfe hears "me" and is unsure of it; fra hears "mais" there, sure of it."""

        def decode(self, window, t0, t1, lang):
            if lang == "fra":
                return Decoding(["", "m", "a", "i", "s"] + [""] * 15, [-0.01] * 7 + [-3.0] * 13)
            if lang == "mfe":
                return Decoding(spelled("me"), [-0.1, -2.0, -2.0, -2.0] + [-0.1] * 16)
            return super().decode(window, t0, t1, lang)

    folder = library(tmp_path, [item("ep", "2026-01-01")])
    clock = Clock()
    run(folder, Mixed(clock, {"ep.m4a": 5}), {"mais"}, 100, clock)
    words = draft(folder, "ep")["lines"][0]["words"]
    assert words == [{"t0": 0.02, "t1": 0.08, "w": "me", "fr": "mais"}]
    assert json.loads((folder / "ep.draft.json").read_text())["version"] == 1
