"""The gate's public test sets, which the filter must reject entirely, and the French word list.
Fetched in CI into the runner's temporary space, never committed. Being public, their results
may be logged.

- French, English and Hindi read speech: the first clips of FLEURS's test splits (CC-BY 4.0).
- Music: a 30 s excerpt of each of MUSAN's first music tracks (CC-BY 4.0).
- French words: the 50,000 most frequent words of French subtitles, from FrequencyWords
  (CC-BY-SA 4.0)."""

import hashlib
import io
import tarfile
import urllib.request
import wave
from collections.abc import Callable
from pathlib import Path

from . import library as lib

FLEURS_REVISION = "70bb2e84b976b7e960aa89f1c648e09c59f894dd"
FLEURS = (
    f"https://huggingface.co/datasets/google/fleurs/resolve/{FLEURS_REVISION}"
    "/data/{lang}/audio/test.tar.gz"
)
SPEECH = {"french": ("fr_fr", 100), "english": ("en_us", 100), "hindi": ("hi_in", 50)}
MUSAN = (
    "https://us.openslr.org/resources/17/musan.tar.gz",
    "https://www.openslr.org/resources/17/musan.tar.gz",
)
MUSIC = "music"
MUSIC_CLIPS = 50
EXCERPT_START, EXCERPT_SEC = 30.0, 30.0
SETS = (*SPEECH, MUSIC)
WORDS_URL = (
    "https://raw.githubusercontent.com/hermitdave/FrequencyWords/"
    "525f9b560de45753a5ea01069454e72e9aa541c6/content/2018/fr/fr_50k.txt"
)
WORDS_SHA256 = "f81f7c570b6433764da99aa30f4dfb08d81c5926301377b709af23a13b1f9596"
WORDS = "fr_50k.txt"


def open_url(url: str):
    req = urllib.request.Request(url, headers={"User-Agent": "kreol-transcribe"})
    return urllib.request.urlopen(req, timeout=60)


def take(stream, n: int, want: Callable[[str], bool], save: Callable[[int, bytes], None]) -> int:
    """Reads a streamed .tar.gz until n of its files have passed want(name), handing each one's
    bytes to save(k, data). Returns how many it found."""
    k = 0
    with tarfile.open(fileobj=stream, mode="r|gz") as tar:
        for member in tar:
            if k >= n:
                break
            if not member.isfile() or not want(member.name):
                continue
            f = tar.extractfile(member)
            if f is not None:
                save(k, f.read())
                k += 1
    return k


def excerpt(data: bytes, start: float = EXCERPT_START, length: float = EXCERPT_SEC) -> bytes:
    """length seconds of a WAV from start, or its last length seconds when it's shorter."""
    with wave.open(io.BytesIO(data)) as w:
        params, rate, total = w.getparams(), w.getframerate(), w.getnframes()
        first = max(0, min(int(start * rate), total - int(length * rate)))
        w.setpos(first)
        frames = w.readframes(int(length * rate))
    out = io.BytesIO()
    with wave.open(out, "wb") as o:
        o.setparams(params)
        o.writeframes(frames)
    return out.getvalue()


def clip_name(name: str, k: int) -> str:
    return f"{name}-{k:03d}"


def build_index(folder: Path, name: str, count: int) -> None:
    """index.json listing the set's clips as recorded items, so the gate runs them through the
    same loop as the media gist."""
    items = [{"id": clip_name(name, k), "date": "2000-01-01", "audio": f"{clip_name(name, k)}.wav",
              "status": lib.RECORDED} for k in range(count)]  # fmt: skip
    lib.write_json(folder / lib.INDEX, {"version": 1, "items": items})


def complete(folder: Path, count: int) -> bool:
    return (folder / lib.INDEX).exists() and len(list(folder.glob("*.wav"))) >= count


def fetch_speech(data: Path, name: str) -> None:
    lang, count = SPEECH[name]
    folder = data / name
    if complete(folder, count):
        return
    folder.mkdir(parents=True, exist_ok=True)

    def save(k: int, wav: bytes) -> None:
        (folder / f"{clip_name(name, k)}.wav").write_bytes(wav)

    with open_url(FLEURS.format(lang=lang)) as resp:
        found = take(resp, count, lambda n: n.endswith(".wav"), save)
    if found < count:
        raise SystemExit(f"FLEURS {lang} had only {found} clips; the gate needs {count}")
    build_index(folder, name, count)


def fetch_music(data: Path) -> None:
    folder = data / MUSIC
    if complete(folder, MUSIC_CLIPS):
        return
    folder.mkdir(parents=True, exist_ok=True)

    def save(k: int, wav: bytes) -> None:
        (folder / f"{clip_name(MUSIC, k)}.wav").write_bytes(excerpt(wav))

    def want(name: str) -> bool:
        return name.startswith("musan/music/") and name.endswith(".wav")

    for url in MUSAN:
        try:
            with open_url(url) as resp:
                found = take(resp, MUSIC_CLIPS, want, save)
            break
        except OSError as e:
            print(f"MUSAN: {url} failed ({type(e).__name__}); trying the next mirror", flush=True)
    else:
        raise SystemExit("no MUSAN mirror answered")
    if found < MUSIC_CLIPS:
        raise SystemExit(f"MUSAN had only {found} music tracks; the gate needs {MUSIC_CLIPS}")
    build_index(folder, MUSIC, MUSIC_CLIPS)


def fetch_words(data: Path) -> Path:
    path = data / WORDS
    if path.exists():
        return path
    with open_url(WORDS_URL) as resp:
        raw = resp.read()
    if hashlib.sha256(raw).hexdigest() != WORDS_SHA256:
        raise SystemExit("the French word list isn't the pinned one")
    data.mkdir(parents=True, exist_ok=True)
    path.write_bytes(raw)
    return path


def fetch(data: Path) -> None:
    fetch_words(data)
    for name in SPEECH:
        fetch_speech(data, name)
        print(f"{name}: {SPEECH[name][1]} FLEURS clips", flush=True)
    fetch_music(data)
    print(f"{MUSIC}: {MUSIC_CLIPS} MUSAN excerpts", flush=True)


def load_words(data: Path) -> set[str]:
    """The French word list: one "word count" per line."""
    text = (data / WORDS).read_text(encoding="utf-8")
    return {line.split()[0].lower() for line in text.splitlines() if line.strip()}
