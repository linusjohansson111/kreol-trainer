from kreol_transcribe.selftest import check_lines, pick_clips, reference, sentences


def manifest(texts):
    return {"clips": {f"b-{n:03d}": {"file": f"b-{n:03d}.m4a", "text": t} for n, t in enumerate(texts)}}


def test_clips_are_spread_evenly_and_only_spellable_ones_are_used():
    m = manifest(["Bonzour!", "cheri", "lakaz", "Ki manyer?", "zanfan", "mo"])
    assert pick_clips(m, 2) == [("b-000.m4a", "bonzour"), ("b-003.m4a", "ki manyer")]
    assert [t for _, t in pick_clips(m, 10)] == ["bonzour", "lakaz", "ki manyer", "zanfan", "mo"]


def test_sentences_group_clips_and_the_reference_joins_them():
    assert sentences(["a", "b", "c"], per=2) == [["a", "b"], ["c"]]
    assert reference(["bonzour", "ki manyer"]) == "bonzour ki manyer"


def test_line_times_must_fit_the_audio_in_order():
    good = [{"t0": 0.5, "t1": 2.0}, {"t0": 2.5, "t1": 9.9}]
    assert check_lines(good, 10.0) == []
    assert len(check_lines([{"t0": 0.5, "t1": 10.5}], 10.0)) == 1
    assert len(check_lines([{"t0": 3, "t1": 4}, {"t0": 1, "t1": 2}], 10.0)) == 1
