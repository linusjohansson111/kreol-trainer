from kreol_transcribe.selftest import (
    Sentence,
    Span,
    check_lines,
    kept_sentences,
    kept_text,
    pick_clips,
    reference,
    sentences,
)


def manifest(texts):
    return {"clips": {f"b-{n:03d}": {"file": f"b-{n:03d}.m4a", "text": t} for n, t in enumerate(texts)}}


def test_clips_are_spread_evenly_and_only_spellable_ones_are_used():
    m = manifest(["Bonzour!", "cheri", "lakaz", "Ki manyer?", "zanfan", "mo"])
    assert pick_clips(m, 2) == [("b-000.m4a", "bonzour"), ("b-003.m4a", "ki manyer")]
    assert [t for _, t in pick_clips(m, 10)] == ["bonzour", "lakaz", "ki manyer", "zanfan", "mo"]


def test_sentences_group_clips_and_the_reference_joins_them():
    assert sentences(["a", "b", "c"], per=2) == [["a", "b"], ["c"]]
    assert reference(["bonzour", "ki manyer"]) == "bonzour ki manyer"


def line(t0, t1, *words):
    return {"t0": t0, "t1": t1, "words": [{"t0": a, "t1": b, "w": w} for a, b, w in words]}


def test_line_and_word_times_must_fit_the_audio_in_order():
    good = [line(0.5, 2.0, (0.5, 1.0, "a"), (1.0, 2.0, "b")), line(2.5, 9.9, (3, 4, "c"))]
    assert check_lines(good, 10.0) == []
    assert len(check_lines([line(0.5, 10.5, (1, 2, "a"))], 10.0)) == 1
    assert len(check_lines([line(3, 4, (3, 4, "a")), line(1, 2, (1, 2, "b"))], 10.0)) == 1


def test_words_must_fall_inside_their_line_in_order():
    assert len(check_lines([line(1, 2, (0.9, 1.5, "a"))], 10.0)) == 1
    assert len(check_lines([line(1, 2, (1.5, 2.1, "a"))], 10.0)) == 1
    assert len(check_lines([line(1, 3, (2, 2.5, "a"), (1.2, 1.8, "b"))], 10.0)) == 1
    assert len(check_lines([line(1, 3)], 10.0)) == 1


SPOKEN = [
    Sentence(0.5, 4.0, "mo kontan", [Span(0.5, 1.5, "mo"), Span(1.8, 4.0, "kontan")]),
    Sentence(5.2, 9.0, "ki manyer", [Span(5.2, 6.4, "ki"), Span(6.7, 9.0, "manyer")]),
    Sentence(10, 12, "wi", [Span(10, 12, "wi")]),
]


def test_a_sentence_is_kept_when_kept_lines_cover_half_of_it():
    lines = [line(0.5, 2.0, (0.6, 1.0, "mo")), line(2.1, 3.9, (2.2, 3.0, "kontan")),
             line(5.3, 6.5, (5.4, 6.0, "ki"))]  # fmt: skip
    assert kept_sentences(SPOKEN, lines) == [True, False, False]


def test_the_cer_compares_the_lines_with_the_clips_inside_them():
    lines = [line(0.5, 3.9, (0.6, 1.0, "mo"), (1.1, 3.0, "kontan")), line(10, 12, (10, 11, "wii")),
             line(5.3, 6.5, (5.4, 6.0, "ki"))]  # fmt: skip
    assert kept_text(SPOKEN, lines) == ("mo kontan ki wi", "mo kontan wii ki")
