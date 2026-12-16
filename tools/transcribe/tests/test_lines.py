from kreol_transcribe.lines import EDGE, plan_window, to_line


def test_a_segment_becomes_a_line_in_seconds():
    assert to_line(1.234, 4.567, "  mo  pe\nmanze ", 60) == {"t0": 1.23, "t1": 4.56, "text": "mo pe manze"}


def test_empty_segments_are_dropped():
    assert to_line(1, 2, "", 60) is None
    assert to_line(1, 2, "   ", 60) is None


def test_line_times_stay_inside_the_audio():
    assert to_line(-0.2, 9.999, "bonzour", 9.995) == {"t0": 0.0, "t1": 9.99, "text": "bonzour"}
    assert to_line(10.0, 10.5, "bonzour", 10.0) is None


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
