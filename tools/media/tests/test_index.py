from kreol_media import index as ix
from kreol_media.gist import add_item, remove_items


def item(item_id, source="allo-maurice", date="2026-12-01", **extra):
    return {**ix.make_item(item_id, item_id, source, date, 10.04, 100, "credit"), **extra}


def test_make_item_follows_the_shared_interface():
    it = ix.make_item("allo-2026-12-16", "T", "allo-maurice", "2026-12-16", 10800.04, 3, "C")
    assert it == {
        "id": "allo-2026-12-16", "title": "T", "source": "allo-maurice", "date": "2026-12-16",
        "durationSec": 10800.0, "audio": "allo-2026-12-16.m4a", "bytes": 3,
        "transcript": None, "transcriptKind": None, "credit": "C",
    }  # fmt: skip


def test_upsert_appends_new_items():
    doc = ix.empty()
    ix.upsert(doc, item("a"))
    ix.upsert(doc, item("b"))
    assert [it["id"] for it in doc["items"]] == ["a", "b"]


def test_upsert_replaces_in_place_keeping_transcript_and_unknown_fields():
    doc = {"version": 1, "extra": True, "items": [
        item("a"),
        item("b", transcript="b.lines.json", transcriptKind="machine-draft", note="kept"),
        item("c"),
    ]}  # fmt: skip
    ix.upsert(doc, {**item("b"), "title": "New", "bytes": 5})
    b = doc["items"][1]
    assert [it["id"] for it in doc["items"]] == ["a", "b", "c"]
    assert (b["title"], b["bytes"]) == ("New", 5)
    assert (b["transcript"], b["transcriptKind"], b["note"]) == ("b.lines.json", "machine-draft", "kept")
    assert doc["extra"] is True


def test_upsert_leaves_other_items_alone():
    other = item("x", source="paradisec", transcript="x.lines.json", transcriptKind="human")
    doc = {"version": 1, "items": [dict(other), "junk"]}
    ix.upsert(doc, item("a"))
    assert doc["items"][:2] == [other, "junk"]


def test_prune_keeps_the_newest_allo_recordings_only():
    items = [item(f"allo-2026-11-{d:02d}", date=f"2026-11-{d:02d}") for d in range(1, 31)]
    items += [item("allo-2026-12-01", date="2026-12-01"), item("allo-2026-12-02", date="2026-12-02")]
    items += [item("sc-old", source="soundcloud", date="2000-01-01"),
              item("p-old", source="paradisec", date="1990-01-01")]  # fmt: skip
    assert sorted(ix.prune_selection(items, "allo-maurice", 30)) == ["allo-2026-11-01", "allo-2026-11-02"]


def test_prune_with_few_recordings_removes_nothing():
    assert ix.prune_selection([item("allo-2026-12-01")], "allo-maurice", 30) == []


def test_add_and_remove_items_in_a_clone(tmp_path):
    clone, src = tmp_path / "clone", tmp_path / "a.m4a"
    clone.mkdir()
    src.write_bytes(b"audio")
    (clone / "x.lines.json").write_text("{}")
    ix.save({"version": 1, "items": [item("x", transcript="x.lines.json")]}, clone / ix.INDEX)
    add_item(item("allo-2026-12-16"), src)(clone)
    assert (clone / "allo-2026-12-16.m4a").read_bytes() == b"audio"
    assert ix.item_ids(ix.load(clone / ix.INDEX)) == {"x", "allo-2026-12-16"}
    remove_items({"x"})(clone)
    assert not (clone / "x.lines.json").exists()
    assert ix.item_ids(ix.load(clone / ix.INDEX)) == {"allo-2026-12-16"}


def test_files_of_never_names_the_index_or_paths():
    assert ix.files_of({"audio": "../index.json", "transcript": ix.INDEX}) == []
    assert ix.files_of({"audio": "a.m4a", "transcript": None}) == ["a.m4a"]
