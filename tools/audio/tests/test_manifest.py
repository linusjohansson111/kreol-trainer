import json

import pytest

from kreol_audio import manifest as mf
from kreol_audio.deck import parse_deck


def manifest(**clips):
    return {"voice": mf.VOICE, "clips": {i: {"file": f"{i}.m4a", "text": t} for i, t in clips.items()}}


def test_pending_is_missing_or_changed_text():
    m = manifest(**{"b-mo": "mo", "b-pa": "pa", "b-li": "Li"})
    cards = [("b-mo", "mo"), ("b-pa", "pa!"), ("b-li", "li"), ("b-to", "to")]
    assert mf.pending(cards, m) == [("b-pa", "pa!"), ("b-li", "li"), ("b-to", "to")]


def test_pending_with_no_manifest_is_everything():
    cards = [("b-mo", "mo"), ("b-pa", "pa")]
    assert mf.pending(cards, mf.empty()) == cards


def test_add_and_save_round_trip(tmp_path):
    m = manifest(**{"b-pa": "pa"})
    assert mf.add(m, "b-mo", "mo") == "b-mo.m4a"
    path = tmp_path / "manifest.json"
    mf.save(m, path)
    doc = json.loads(path.read_text())
    assert doc == {
        "voice": "facebook/mms-tts-mfe",
        "clips": {
            "b-mo": {"file": "b-mo.m4a", "text": "mo"},
            "b-pa": {"file": "b-pa.m4a", "text": "pa"},
        },
    }
    assert mf.load(path) == doc
    assert mf.load(tmp_path / "absent.json") == mf.empty()


def test_add_refuses_ids_that_are_not_plain_file_names():
    for bad in ["../x", "a/b", "", ".hidden", "a b"]:
        with pytest.raises(ValueError):
            mf.add(mf.empty(), bad, "mo")


def test_parse_deck_skips_groups_and_keeps_order():
    deck = parse_deck("#Top\nb-mo|mo|mo|I\n\n#More\nb-pa|pa|pa|not|note\n")
    assert [(c.id, c.kr) for c in deck] == [("b-mo", "mo"), ("b-pa", "pa")]


def test_parse_deck_rejects_duplicates():
    with pytest.raises(ValueError):
        parse_deck("b-mo|mo|mo|I\nb-mo|mo|mo|I\n")
