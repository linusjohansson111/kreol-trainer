"""Turns a synthesized waveform into a trimmed AAC .m4a with ffmpeg."""

import hashlib
import json
import subprocess
from collections.abc import Sequence
from pathlib import Path

RATE = 16_000  # the model's sampling rate
BITRATE = "32k"


def trim_bounds(
    samples: Sequence[float], threshold: float = 0.02, pad: int = RATE // 25
) -> tuple[int, int]:
    """[start, end) of the samples without leading and trailing silence: everything quieter than
    `threshold` times the peak, keeping `pad` samples (40 ms) of lead-in and tail."""
    n = len(samples)
    peak = max((abs(x) for x in samples), default=0.0)
    if peak == 0:
        return 0, n
    floor = peak * threshold
    start = 0
    while start < n and abs(samples[start]) < floor:
        start += 1
    end = n
    while end > start and abs(samples[end - 1]) < floor:
        end -= 1
    return max(0, start - pad), min(n, end + pad)


def encode_m4a(pcm: bytes, out: Path, rate: int = RATE) -> None:
    """Encodes mono 16-bit little-endian PCM to AAC in .m4a, without timestamps or encoder tags,
    so the same audio gives the same bytes."""
    subprocess.run(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
         "-f", "s16le", "-ar", str(rate), "-ac", "1", "-i", "pipe:0",
         "-c:a", "aac", "-b:a", BITRATE, "-ac", "1",
         "-map_metadata", "-1", "-fflags", "+bitexact", "-flags:a", "+bitexact",
         "-movflags", "+faststart", str(out)],
        input=pcm,
        check=True,
    )  # fmt: skip


def decoded_pcm_hash(path: Path) -> str:
    """sha256 of the file decoded to PCM, to compare audio rather than container bytes."""
    pcm = subprocess.run(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-i", str(path),
         "-f", "s16le", "-ac", "1", "pipe:1"],
        check=True,
        capture_output=True,
    ).stdout  # fmt: skip
    return hashlib.sha256(pcm).hexdigest()


def probe(path: Path) -> tuple[str, int]:
    """(codec, channels) of the file's first audio stream."""
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "a:0",
         "-show_entries", "stream=codec_name,channels", "-of", "json", str(path)],
        check=True,
        capture_output=True,
        text=True,
    ).stdout  # fmt: skip
    streams = json.loads(out).get("streams", [])
    if not streams:
        return "", 0
    return streams[0].get("codec_name", ""), int(streams[0].get("channels", 0))
