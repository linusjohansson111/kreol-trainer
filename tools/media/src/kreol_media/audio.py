"""Library audio: AAC-LC, mono, 16 kHz, 24 kbps in .m4a, under 100 MB."""

import json
import subprocess
from pathlib import Path

MAX_BYTES = 100 * 1000 * 1000


def transcode(inputs: list[Path], out: Path) -> None:
    """Joins the inputs, in order, into one library .m4a. Each input is resampled to mono 16 kHz
    first, so recording parts whose stream format changed still join."""
    if not inputs:
        raise ValueError("nothing to transcode")
    cmd = ["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-y"]
    for p in inputs:
        cmd += ["-i", str(p)]
    chains = [
        f"[{i}:a:0]aresample=16000,aformat=sample_rates=16000:channel_layouts=mono[a{i}]"
        for i in range(len(inputs))
    ]
    joined = "".join(f"[a{i}]" for i in range(len(inputs)))
    graph = ";".join([*chains, f"{joined}concat=n={len(inputs)}:v=0:a=1[out]"])
    cmd += ["-filter_complex", graph, "-map", "[out]",
            "-c:a", "aac", "-profile:a", "aac_low", "-b:a", "24k", "-ar", "16000", "-ac", "1",
            "-map_metadata", "-1", "-movflags", "+faststart", str(out)]  # fmt: skip
    subprocess.run(cmd, check=True)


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
