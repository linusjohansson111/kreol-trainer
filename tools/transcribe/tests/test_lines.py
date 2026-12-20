from kreol_transcribe.lines import EDGE, plan_window, to_line
from kreol_transcribe.rules import Word


def test_a_kept_segment_becomes_a_draft_line_with_word_times():
    words = [Word(5, 20, "mo"), Word(25, 60, "pe"), Word(62, 100, "manze", fr=None)]
    assert to_line(1.234, 4.567, words, 60) == {
        "t0": 1.23,
        "t1": 4.56,
        "words": [
            {"t0": 1.33, "t1": 1.63, "w": "mo"},
            {"t0": 1.73, "t1": 2.43, "w": "pe"},
            {"t0": 2.47, "t1": 3.23, "w": "manze"},
        ],
    }


def test_a_french_word_carries_its_french_spelling():
    line = to_line(0, 2, [Word(0, 50, "bonzour", fr="bonjour")], 60)
    assert line["words"] == [{"t0": 0.0, "t1": 1.0, "w": "bonzour", "fr": "bonjour"}]


def test_no_words_no_line():
    assert to_line(1, 2, [], 60) is None


def test_words_stay_inside_the_line_and_the_audio():
    line = to_line(9.0, 10.4, [Word(0, 40, "a"), Word(45, 70, "b")], 9.995)
    assert line["t1"] == 9.99
    assert [(w["t0"], w["t1"]) for w in line["words"]] == [(9.0, 9.8), (9.9, 9.99)]
    assert to_line(10.0, 10.5, [Word(0, 5, "a")], 10.0) is None


def test_the_last_window_keeps_every_segment_and_ends_the_recording():
    segs = [(100.0, 110.0), (112.0, 119.5)]
    assert plan_window(segs, 100, 120, 120) == (segs, 120)


def test_a_segment_reaching_the_window_edge_is_left_for_the_next_window():
    segs = [(0.5, 10.0), (20.0, 28.5), (29.0, 30.0)]
    kept, following = plan_window(segs, 0, 30, 100)
    assert kept == [(0.5, 10.0)]
    assert following == 20.0  # the next window starts where the left-over segment does
    assert 30 - EDGE < 28.5


def test_a_window_without_speech_moves_on_to_its_edge():
    assert plan_window([], 0, 30, 100) == ([], 30 - EDGE)


def test_the_next_window_starts_after_the_last_kept_segment():
    kept, following = plan_window([(1.0, 5.0)], 0, 30, 100)
    assert kept == [(1.0, 5.0)] and following == 30 - EDGE
