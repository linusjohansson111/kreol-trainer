from kreol_transcribe import rules
from kreol_transcribe.rules import Decoding, Sound, adapters_ok, french, lid_ok, music_ok, words


def path(spelled: str, logp: float = -0.1) -> Decoding:
    """A CTC path from a spelling: "_" is a blank, "|" a word break, letters repeat as written."""
    tokens = ["" if c == "_" else " " if c == "|" else c for c in spelled]
    return Decoding(tokens, [logp] * len(tokens))


def test_a_creole_must_be_the_top_language_with_probability_at_least_p():
    assert lid_ok({"mfe": 0.8, "fra": 0.15}, least=0.6)
    assert not lid_ok({"mfe": 0.55, "fra": 0.3}, least=0.6)  # top, but doubtful
    assert not lid_ok({"fra": 0.5, "mfe": 0.45}, least=0.4)  # probable enough, but not top
    assert not lid_ok({}, least=0.0)


def test_haitian_counts_as_kreol_for_language_id():
    """MMS language ID hears Mauritian radio as Haitian: either creole may top, and they add up."""
    assert lid_ok({"hat": 0.7, "fra": 0.2, "mfe": 0.05}, least=0.7)
    assert lid_ok({"hat": 0.45, "mfe": 0.3, "fra": 0.25}, least=0.7)
    assert not lid_ok({"fra": 0.5, "hat": 0.3, "mfe": 0.2}, least=0.4)  # French tops
    assert not lid_ok({"hat": 0.5, "fra": 0.3, "mfe": 0.1}, least=0.7)


def test_the_mfe_decoding_must_beat_both_other_adapters_by_m():
    assert adapters_ok({"mfe": -0.10, "fra": -0.30, "eng": -0.50}, margin=0.15)
    assert not adapters_ok({"mfe": -0.10, "fra": -0.20, "eng": -0.50}, margin=0.15)  # fra close
    assert not adapters_ok({"mfe": -0.10, "fra": -0.40, "eng": -0.05}, margin=0.15)  # eng wins
    assert adapters_ok({"mfe": -0.10, "fra": -0.25, "eng": -0.25}, margin=0.15)  # exactly M


def ok(*chunks):
    return music_ok([Sound(*c) for c in chunks], most=0.2, lead=0.1, singing=0.2)


def test_speech_without_music_is_kept():
    assert ok((0.05, 0.9, 0.0), (0.19, 0.1, 0.0))


def test_music_without_clearly_dominant_speech_drops_the_segment():
    assert not ok((0.6, 0.05, 0.0))  # music alone
    assert not ok((0.8, 0.85, 0.0))  # speech barely ahead of the music
    assert not ok((0.05, 0.9, 0.0), (0.7, 0.3, 0.0))  # one chunk is enough


def test_talk_over_a_music_bed_is_kept():
    assert ok((0.75, 0.9, 0.01), (0.8, 0.95, 0.0))
    assert ok((0.7, 0.85, 0.0))


def test_any_singing_drops_the_segment():
    assert not ok((0.05, 0.9, 0.3))  # even with speech ahead and no other music
    assert not ok((0.5, 0.9, 0.2))


def test_the_ctc_path_collapses_into_words_with_frame_spans():
    d = path("__bb_on_zzou_r__|_ll_l_a|")
    assert [(w.f0, w.f1, w.text) for w in words(d)] == [(2, 14, "bonzour"), (18, 24, "lla")]


def test_repeats_merge_unless_a_blank_separates_them():
    assert [w.text for w in words(path("aa_a|"))] == ["aa"]


def test_words_without_letters_are_dropped():
    assert [w.text for w in words(path("–|_mo_|-"))] == ["mo"]


def test_the_score_is_the_mean_log_probability_per_frame():
    d = Decoding(["", "a", "a", ""], [-0.1, -0.5, -0.3, -0.1])
    assert abs(rules.score(d) - (-0.25)) < 1e-9
    assert abs(rules.score(d, 1, 3) - (-0.4)) < 1e-9


FRENCH = {"bonjour", "évidemment", "table", "mais"}


def test_a_word_is_flagged_french_when_fra_clearly_wins_on_a_listed_word():
    assert french("evidaman", "évidemment", 0.8, FRENCH, least=0.5) == "évidemment"


def test_no_french_flag_when_fra_doesnt_clearly_win():
    assert french("evidaman", "évidemment", 0.3, FRENCH, least=0.5) is None


def test_no_french_flag_when_fra_reads_several_words_or_an_unlisted_one():
    assert french("mekontan", "mais content", 0.9, FRENCH, least=0.5) is None
    assert french("lakaz", "lacase", 0.9, FRENCH, least=0.5) is None
    assert french("mo", "", 0.9, FRENCH, least=0.5) is None


def test_no_french_flag_when_the_french_spelling_is_the_kreol_one():
    assert french("table", "table", 0.9, FRENCH, least=0.5) is None


def test_curly_apostrophes_match_the_word_list():
    assert french("dayer", "d’ailleurs", 0.9, {"d'ailleurs"}, least=0.5) == "d'ailleurs"


def test_draft_words_take_fras_reading_and_score_of_each_words_span():
    mfe = path("_mo_|_e_vi_da_man_|")
    mfe.logp[5:18] = [-1.0] * 13  # mfe is unsure of its second word
    fra = path("_mo_|_évidem_ment_|", logp=-0.05)
    ws = rules.draft_words(mfe, fra, FRENCH)
    assert [w.text for w in ws] == ["mo", "evidaman"]
    assert ws[0].fr is None  # fra reads "mo" too: not in the list, and the same spelling
    assert ws[1].fra == "évidemment" and ws[1].margin > 0.5
    assert ws[1].fr == "évidemment"
