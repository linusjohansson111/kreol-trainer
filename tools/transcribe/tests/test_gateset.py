import io
import tarfile
import wave

import pytest

from kreol_transcribe import gateset
from kreol_transcribe import library as lib


def targz(files):
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tar:
        for name, data in files:
            info = tarfile.TarInfo(name)
            info.size = len(data)
            tar.addfile(info, io.BytesIO(data))
    buf.seek(0)
    return buf


def wav(seconds, rate=100):
    out = io.BytesIO()
    with wave.open(out, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(b"".join(n.to_bytes(2, "little") for n in range(int(seconds * rate))))
    return out.getvalue()


def frames(data):
    with wave.open(io.BytesIO(data)) as w:
        raw = w.readframes(w.getnframes())
    return [int.from_bytes(raw[i : i + 2], "little") for i in range(0, len(raw), 2)]


def test_only_the_first_n_wanted_files_are_read_from_the_stream():
    stream = targz([("musan/README", b"r"), ("musan/music/a.wav", b"1"), ("musan/music/b.wav", b"2"),
                    ("musan/music/c.wav", b"3")])  # fmt: skip
    saved = []
    found = gateset.take(stream, 2, lambda n: n.endswith(".wav"), lambda k, d: saved.append((k, d)))
    assert found == 2 and saved == [(0, b"1"), (1, b"2")]


def test_a_short_stream_reports_how_many_it_found():
    assert gateset.take(targz([("a.wav", b"1")]), 5, lambda n: True, lambda k, d: None) == 1


def test_a_music_excerpt_is_30_s_from_30_s_in():
    out = frames(gateset.excerpt(wav(100)))
    assert len(out) == 3000 and out[0] == 3000


def test_a_short_track_gives_its_last_30_s():
    out = frames(gateset.excerpt(wav(40)))
    assert len(out) == 3000 and out[0] == 1000
    assert len(frames(gateset.excerpt(wav(10)))) == 1000  # shorter still: all of it


def test_a_set_is_listed_as_recorded_items(tmp_path):
    gateset.build_index(tmp_path, "french", 2)
    items = lib.load_index(tmp_path)["items"]
    assert [(it["id"], it["audio"]) for it in items] == [("french-000", "french-000.wav"),
                                                         ("french-001", "french-001.wav")]  # fmt: skip
    assert lib.queue({"items": items}) != []


def test_the_word_list_is_one_word_and_count_per_line(tmp_path):
    (tmp_path / gateset.WORDS).write_text("de 8435682\nÉvidemment 12\n\nd'ailleurs 5\n")
    assert gateset.load_words(tmp_path) == {"de", "évidemment", "d'ailleurs"}


def test_a_word_list_that_isnt_the_pinned_one_is_refused(tmp_path, monkeypatch):
    monkeypatch.setattr(gateset, "open_url", lambda url: io.BytesIO(b"de 1\n"))
    with pytest.raises(SystemExit, match="pinned"):
        gateset.fetch_words(tmp_path)
    assert not (tmp_path / gateset.WORDS).exists()
