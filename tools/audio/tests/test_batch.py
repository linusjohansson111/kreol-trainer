import json

from kreol_audio.batch import cards_from_doc, select_batch
from kreol_audio.cli import parse_cards

MANIFEST = {
    "voice": "facebook/mms-tts-mfe",
    "clips": {
        "b-mo": {"file": "b-mo.m4a", "text": "mo"},
        "b-pa": {"file": "b-pa.m4a", "text": "pa"},
        "c-dodo-m1": {"file": "c-dodo-m1.m4a", "text": "dodo"},
    },
}

CARDS = {
    "c-lapli-m2": {"kr": "lapli", "en": "rain", "custom": True, "updatedAt": 1},  # new custom
    "c-dodo-m1": {"kr": "dodo", "en": "dodo", "custom": True, "updatedAt": 1},  # has its clip
    "c-gone-m3": {"deleted": True, "updatedAt": 2},  # deleted custom
    "c-hid-m4": {"kr": "kasav", "custom": True, "hidden": True, "updatedAt": 1},
    "b-mo": {"kr": "mo", "en": "me", "updatedAt": 1},  # built-in, only en edited
    "b-pa": {"kr": "pa ditou", "en": "not at all", "updatedAt": 1},  # built-in, kr edited
    "b-li": {"hidden": True, "updatedAt": 1},  # hidden built-in
    "b-to": {"deleted": True, "updatedAt": 1},
    "c-empty-m5": {"kr": "  ", "custom": True, "updatedAt": 1},
}


def test_selects_live_pending_custom_and_edited_cards():
    assert select_batch(CARDS, MANIFEST) == {"c-lapli-m2": "lapli", "b-pa": "pa ditou"}


def test_reads_cards_from_the_sync_document():
    doc = {"version": 1, "collections": {"srs": {}, "cards": CARDS}}
    assert cards_from_doc(json.dumps(doc)) == CARDS
    assert cards_from_doc("") == {}
    assert cards_from_doc('{"version": 1, "collections": {}}') == {}


def test_batch_output_is_the_workflow_cards_input():
    payload = json.dumps(select_batch(CARDS, MANIFEST))
    assert parse_cards(payload) == [("c-lapli-m2", "lapli"), ("b-pa", "pa ditou")]


def test_cards_input_drops_unsafe_ids():
    assert parse_cards('{"../evil": "mo", "c-ok-1": "ok", "c-x-2": 3}') == [("c-ok-1", "ok")]
    assert parse_cards("") == []
