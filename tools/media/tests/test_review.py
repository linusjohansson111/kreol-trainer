import pytest

from kreol_media import review as rv


def word(t0, t1, w, fr=None):
    return {"t0": t0, "t1": t1, "w": w, **({"fr": fr} if fr else {})}


LINES = [
    {"t0": 1.0, "t1": 3.0, "words": [word(1.0, 1.5, "mo"), word(1.6, 2.9, "kontan")]},
    {"t0": 5.0, "t1": 8.5, "words": [word(5.1, 5.6, "li"), word(5.7, 6.4, "dimanch", "dimanche"),
                                     word(6.5, 8.5, "lekol", "école")]},  # fmt: skip
    {"t0": 10.0, "t1": 12.0, "words": [word(10.0, 12.0, "blabla")]},
]
DRAFT = {"version": 1, "lines": LINES}


def en(*meanings, fr=()):
    return [{"fr": i in fr, "en": m} for i, m in enumerate(meanings)]


def test_check_returns_kept_lines_in_draft_order():
    review = {"lines": [{"i": 1, "words": en("he", "Sunday", "school", fr={1})},
                        {"i": 0, "words": en("I", "happy")}]}  # fmt: skip
    kept = rv.check(review, rv.check_draft(DRAFT))
    assert [i for i, _ in kept] == [0, 1]
    assert kept[1][1][1] == {"fr": True, "en": "Sunday"}


def test_an_empty_review_keeps_nothing():
    assert rv.check({"lines": []}, LINES) == []


@pytest.mark.parametrize(
    ("review", "message"),
    [
        ({"lines": [{"i": 3, "words": en("x")}]}, "unknown line index 3"),
        ({"lines": [{"i": -1, "words": en("x")}]}, "unknown line index -1"),
        ({"lines": [{"i": "0", "words": en("I", "happy")}]}, "unknown line index '0'"),
        ({"lines": [{"i": 0, "words": en("I")}]}, "line 0: 1 words, but the draft line has 2"),
        ({"lines": [{"i": 0, "words": en("I", "happy", "extra")}]}, "3 words"),
        ({"lines": [{"i": 0, "words": en("I", "happy", fr={0})}]}, "no French candidate"),
        ({"lines": [{"i": 0, "words": en("I", " ")}]}, "line 0 word 1: needs an English meaning"),
        ({"lines": [{"i": 0, "words": [{"fr": "yes", "en": "I"}, {"en": "happy"}]}]}, "true or false"),
        ({"lines": [{"i": 2, "words": en("x")}, {"i": 2, "words": en("x")}]}, "listed twice"),
        ({"kept": []}, '"lines" list'),
    ],
)
def test_check_refuses_a_review_that_doesnt_match_the_draft(review, message):
    with pytest.raises(rv.ReviewError, match=message):
        rv.check(review, LINES)


def test_check_refuses_overlapping_kept_lines():
    lines = [LINES[0], {**LINES[2], "t0": 2.5}]
    with pytest.raises(rv.ReviewError, match="overlap"):
        rv.check({"lines": [{"i": 0, "words": en("I", "happy")}, {"i": 1, "words": en("x")}]}, lines)


@pytest.mark.parametrize(
    "draft",
    [
        {"version": 2, "lines": []},
        {"version": 1},
        {"version": 1, "lines": [{"t0": 2, "t1": 1, "words": []}]},
        {"version": 1, "lines": [{"t0": 0, "t1": 1, "words": [{"t0": 0, "t1": 1}]}]},
        {"version": 1, "lines": [{"t0": 0, "t1": 1, "words": [word(0, 1, "a", 3)]}]},
    ],
)
def test_check_draft_refuses_malformed_drafts(draft):
    with pytest.raises(rv.ReviewError):
        rv.check_draft(draft)


def test_rebase_joins_kept_lines_with_pauses_and_shifts_their_words():
    kept = [(0, en("I", "happy")), (1, en("he", "Sunday", "school", fr={1}))]
    stretches, lines, length = rv.rebase(LINES, kept)
    assert stretches == [(16000, 48000), (80000, 136000)]
    assert length == pytest.approx(2.0 + rv.PAUSE + 3.5)
    assert [(ln["t0"], ln["t1"]) for ln in lines] == [(0.0, 2.0), (2.6, 6.1)]
    assert lines[0]["words"] == [
        {"t0": 0.0, "t1": 0.5, "w": "mo", "en": "I"},
        {"t0": 0.6, "t1": 1.9, "w": "kontan", "en": "happy"},
    ]
    assert lines[1]["words"] == [
        {"t0": 2.7, "t1": 3.2, "w": "li", "en": "he"},
        {"t0": 3.3, "t1": 4.0, "w": "dimanche", "fr": True, "en": "Sunday"},
        {"t0": 4.1, "t1": 6.1, "w": "lekol", "en": "school"},
    ]


def test_rebase_keeps_words_inside_their_line():
    lines = [{"t0": 1.0, "t1": 2.0, "words": [word(0.9, 1.4, "a"), word(1.8, 2.3, "b")]}]
    _, out, _ = rv.rebase(lines, [(0, en("x", "y"))])
    for w in out[0]["words"]:
        assert out[0]["t0"] <= w["t0"] <= w["t1"] <= out[0]["t1"]


def test_fit_clamps_times_to_the_real_end():
    _, lines, length = rv.rebase(LINES, [(0, en("I", "happy"))])
    rv.fit(lines, length - 0.15)
    assert lines[0]["t1"] == lines[0]["words"][1]["t1"] == pytest.approx(1.85)
    assert lines[0]["words"][0]["t1"] == 0.5


def test_show_numbers_lines_and_marks_french_candidates():
    text = rv.show(LINES, 1, 1)
    assert text == "#1 0:05.0-0:08.5 (3 words)\n  li dimanch[fr:dimanche] lekol[fr:école]"
    assert rv.show(LINES, 2, 100).startswith("#2 ")
