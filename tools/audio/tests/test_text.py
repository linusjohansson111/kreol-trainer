from kreol_audio.deck import load_deck
from kreol_audio.text import ALPHABET, normalize, unsupported


def test_lowercases_and_strips_punctuation():
    assert normalize("Ki manyer?") == "ki manyer"
    assert normalize("sa mem!") == "sa mem"
    assert normalize("Mo apel…") == "mo apel"
    assert normalize("Wi, mersi.") == "wi mersi"


def test_keeps_apostrophes_and_hyphens_inside_words():
    assert normalize("to'nn manze?") == "to'nn manze"
    assert normalize("to’nn manze") == "to'nn manze"
    assert normalize("rande-vou") == "rande-vou"
    assert normalize("-la") == "la"


def test_maps_ch():
    assert normalize("cheri", ch="sh") == "sheri"
    assert normalize("pa fache", ch="ts") == "pa fatse"
    assert unsupported(normalize("letchi")) == ""


def test_reports_letters_the_voice_lacks():
    assert unsupported(normalize("café")) == "cé"
    assert unsupported(normalize("jazz")) == "j"
    assert unsupported(normalize("?!")) != ""
    assert unsupported(normalize("bonzour")) == ""


def test_every_deck_card_normalizes_to_the_alphabet():
    deck = load_deck()
    assert len(deck) == 1206
    bad = {c.id: c.kr for c in deck if unsupported(normalize(c.kr))}
    assert bad == {}
    assert all(set(normalize(c.kr)) <= ALPHABET for c in deck)
