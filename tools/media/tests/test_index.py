from kreol_media import index as ix
from kreol_media.gist import add_item, remove_items


def item(item_id, source="allo-maurice", date="2026-12-01", **extra):
    return {**ix.make_item(item_id, item_id, source, date, 10.04, 100, "credit"), **extra}


def test_make_item_follows_the_shared_interface():
    it = ix.make_item("allo-2026-12-16", "T", "allo-maurice", "2026-12-16", 10800.04, 3, "C")
    assert it == {
        "id": "allo-2026-12-16", "title": "T", "source": "allo-maurice", "date": "2026-12-16",
        "durationSec": 10800.0, "audio": "allo-2026-12-16.m4a", "bytes": 3,
        "transcript": None, "transcriptKind": None, "credit": "C", "status": "recorded",
    }  # fmt: skip


def test_a_missing_status_means_recorded():
    assert ix.status({"id": "a"}) == "recorded"
    assert ix.status(item("a", status="filtered")) == "filtered"


def test_reviewed_and_rejected_status_transitions():
    filtered = item("a", status="filtered", draft="a.draft.json", audio="a.m4a", note="kept")
    done = ix.reviewed(filtered, "a.lines.json", 42, 61.04)
    rest = {k: v for k, v in filtered.items() if k != "draft"}
    assert done == {**rest, "status": "reviewed", "transcript": "a.lines.json", "transcriptKind": None,
                    "bytes": 42, "durationSec": 61.0}  # fmt: skip
    gone = ix.rejected(filtered)
    assert (gone["status"], gone["audio"], gone["bytes"], gone["transcript"]) == ("rejected", None, 0, None)
    assert "draft" not in gone and gone["note"] == "kept"


def test_upsert_appends_new_items():
    doc = ix.empty()
    ix.upsert(doc, item("a"))
    ix.upsert(doc, item("b"))
    assert [it["id"] for it in doc["items"]] == ["a", "b"]


def test_upsert_replaces_in_place_keeping_nothing_of_the_old_item():
    old = item("b", status="reviewed", transcript="b.lines.json", draft="b.draft.json")
    doc = {"version": 1, "extra": True, "items": [item("a"), old, item("c")]}
    new = {**item("b"), "title": "New", "bytes": 5}
    assert ix.upsert(doc, new) == old
    assert [it["id"] for it in doc["items"]] == ["a", "b", "c"]
    assert doc["items"][1] == new and new["status"] == "recorded" and new["transcript"] is None
    assert doc["extra"] is True


def test_re_adding_an_item_deletes_its_old_draft_and_transcript(tmp_path):
    old = item("b", status="reviewed", transcript="b.lines.json", draft="b.draft.json", audio="b.m4a")
    for name in ("b.lines.json", "b.draft.json", "b.m4a"):
        (tmp_path / name).write_text("old")
    ix.save({"version": 1, "items": [old]}, tmp_path / ix.INDEX)
    (src := tmp_path / "new.m4a").write_bytes(b"new")
    add_item(item("b", audio="b.m4a"), src)(tmp_path)
    assert sorted(p.name for p in tmp_path.iterdir()) == ["b.m4a", ix.INDEX, "new.m4a"]
    assert (tmp_path / "b.m4a").read_bytes() == b"new"


def test_upsert_leaves_other_items_alone():
    other = item("x", source="paradisec", transcript="x.lines.json", transcriptKind="human")
    doc = {"version": 1, "items": [dict(other), "junk"]}
    ix.upsert(doc, item("a"))
    assert doc["items"][:2] == [other, "junk"]


def test_prune_removes_the_oldest_allo_recordings_until_all_audio_fits():
    items = [item(f"allo-2026-11-{d:02d}", date=f"2026-11-{d:02d}", bytes=10) for d in (3, 1, 2, 4)]
    items += [item("sc-old", source="soundcloud", date="2000-01-01", bytes=25),
              item("p-old", source="paradisec", date="1990-01-01", bytes=5)]  # fmt: skip
    assert ix.prune_selection(items, 50) == ["allo-2026-11-01", "allo-2026-11-02"]
    assert ix.prune_selection(items, 60) == ["allo-2026-11-01"]
    assert ix.prune_selection(items, 70) == []
    assert ix.prune_selection(items, 30) == [f"allo-2026-11-0{d}" for d in (1, 2, 3, 4)]


def test_prune_removes_nothing_when_even_all_of_them_wouldnt_fit():
    items = [item("allo-2026-11-01", bytes=10), item("sc", source="soundcloud", bytes=50)]
    assert ix.prune_selection(items, 49) == []


def test_prune_counts_items_whatever_their_status():
    items = [item("allo-2026-12-01", date="2026-12-01", status="reviewed", bytes=30),
             item("allo-2026-12-02", date="2026-12-02", status="rejected", audio=None, bytes=0),
             item("allo-2026-12-03", date="2026-12-03", status="filtered", draft="d.json", bytes=30)]  # fmt: skip
    assert ix.prune_selection(items, 30) == ["allo-2026-12-01"]
    assert ix.prune_selection(items, 0) == ["allo-2026-12-01", "allo-2026-12-02", "allo-2026-12-03"]


def test_safe_names_allow_capitals_like_the_other_tools():
    assert ix.files_of({"audio": "NT1-98007.m4a", "draft": "NT1-98007.draft.json"}) == [
        "NT1-98007.m4a", "NT1-98007.draft.json"]  # fmt: skip


def test_rotation_removes_drafts_too(tmp_path):
    old = item("allo-2026-11-01", status="filtered", draft="allo-2026-11-01.draft.json")
    for name in ("allo-2026-11-01.m4a", "allo-2026-11-01.draft.json"):
        (tmp_path / name).write_text("x")
    ix.save({"version": 1, "items": [old]}, tmp_path / ix.INDEX)
    remove_items({"allo-2026-11-01"})(tmp_path)
    assert sorted(p.name for p in tmp_path.iterdir()) == [ix.INDEX]


def test_prune_within_the_budget_removes_nothing():
    assert ix.prune_selection([item("allo-2026-12-01", bytes=80)], 80) == []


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
    assert ix.files_of({"audio": "../index.json", "transcript": ix.INDEX, "draft": "/x"}) == []
    assert ix.files_of({"audio": "a.m4a", "transcript": None}) == ["a.m4a"]
    assert ix.files_of({"audio": None, "draft": "a.draft.json"}) == ["a.draft.json"]
