"""Library audio: AAC-LC, mono, 16 kHz, 24 kbps in .m4a, under 100 MB."""

import json
import subprocess
import sys
from array import array
from pathlib import Path

MAX_BYTES = 100 * 1000 * 1000
RATE = 16000
FADE_SECONDS = 0.02
FFMPEG = ["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-y"]
ENCODE = ["-c:a", "aac", "-profile:a", "aac_low", "-b:a", "24k", "-ar", str(RATE), "-ac", "1",
          "-map_metadata", "-1", "-movflags", "+faststart"]  # fmt: skip


def transcode(inputs: list[Path], out: Path) -> None:
    """Joins the inputs, in order, into one library .m4a. Each input is resampled to mono 16 kHz
    first, so recording parts whose stream format changed still join."""
    if not inputs:
        raise ValueError("nothing to transcode")
    cmd = list(FFMPEG)
    for p in inputs:
        cmd += ["-i", str(p)]
    chains = [
        f"[{i}:a:0]aresample=16000,aformat=sample_rates=16000:channel_layouts=mono[a{i}]"
        for i in range(len(inputs))
    ]
    joined = "".join(f"[a{i}]" for i in range(len(inputs)))
    graph = ";".join([*chains, f"{joined}concat=n={len(inputs)}:v=0:a=1[out]"])
    cmd += ["-filter_complex", graph, "-map", "[out]", *ENCODE, str(out)]
    subprocess.run(cmd, check=True)


def _fade(samples: array) -> None:
    """A linear fade in and out at the ends, so cuts don't click."""
    n = min(round(FADE_SECONDS * RATE), len(samples) // 2)
    for i in range(n):
        samples[i] = int(samples[i] * i / n)
        samples[-1 - i] = int(samples[-1 - i] * i / n)


def cut(src: Path, stretches: list[tuple[int, int]], pause: int, out: Path) -> None:
    """Joins the sample ranges [start, end) of src (at 16 kHz), in order, with `pause` samples
    of silence between them, into a library .m4a. Each stretch fades in and out; nothing outside
    the ranges is kept. A range running past the end of src is filled with silence, so the
    result's length is exact."""
    if not stretches:
        raise ValueError("nothing to cut")
    raw, joined = out.with_suffix(".src.pcm"), out.with_suffix(".cut.pcm")
    pcm = ["-f", "s16le", "-ar", str(RATE), "-ac", "1"]
    try:
        subprocess.run([*FFMPEG, "-i", str(src), "-map", "0:a:0", *pcm, str(raw)], check=True)
        with open(raw, "rb") as f, open(joined, "wb") as o:
            for k, (start, end) in enumerate(stretches):
                if k:
                    o.write(bytes(2 * pause))
                f.seek(2 * start)
                samples = array("h")
                samples.frombytes(f.read(2 * (end - start)))
                if sys.byteorder == "big":
                    samples.byteswap()
                samples.extend([0] * (end - start - len(samples)))
                _fade(samples)
                if sys.byteorder == "big":
                    samples.byteswap()
                o.write(samples.tobytes())
        subprocess.run([*FFMPEG, *pcm, "-i", str(joined), *ENCODE, str(out)], check=True)
    finally:
        raw.unlink(missing_ok=True)
        joined.unlink(missing_ok=True)


def probe(path: Path) -> dict:
    """{duration, codec, profile, channels, rate} of the file's first audio stream."""
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "a:0",
         "-show_entries", "format=duration:stream=codec_name,profile,channels,sample_rate",
         "-of", "json", str(path)],
        check=True, capture_output=True, text=True,
    ).stdout  # fmt: skip
    doc = json.loads(out)
    stream = (doc.get("streams") or [{}])[0]
    return {
        "duration": float(doc.get("format", {}).get("duration") or 0),
        "codec": stream.get("codec_name"),
        "profile": stream.get("profile"),
        "channels": stream.get("channels"),
        "rate": int(stream.get("sample_rate") or 0),
    }


def check_library_file(path: Path) -> float:
    """The file's duration, after checking it's what the library expects."""
    info = probe(path)
    want = {"codec": "aac", "profile": "LC", "channels": 1, "rate": 16000}
    got = {k: info[k] for k in want}
    if got != want:
        raise ValueError(f"{path.name} is {got}, expected {want}")
    if path.stat().st_size >= MAX_BYTES:
        raise ValueError(f"{path.name} is {path.stat().st_size} bytes, over the 100 MB limit")
    return info["duration"]
