import math
import shutil
import struct

import pytest

from kreol_audio.audio import RATE, decoded_pcm_hash, encode_m4a, probe, trim_bounds


def test_trim_drops_silence_but_keeps_a_pad():
    samples = [0.0] * 1000 + [0.5, -0.4, 0.3] + [0.001] * 1000
    assert trim_bounds(samples, pad=10) == (990, 1013)


def test_trim_leaves_all_silence_and_edges_alone():
    assert trim_bounds([0.0] * 50) == (0, 50)
    assert trim_bounds([0.5, 0.5], pad=10) == (0, 2)


needs_ffmpeg = pytest.mark.skipif(
    not (shutil.which("ffmpeg") and shutil.which("ffprobe")), reason="ffmpeg not installed"
)


@needs_ffmpeg
def test_encodes_mono_aac_and_same_input_gives_same_audio(tmp_path):
    tone = [0.5 * math.sin(2 * math.pi * 220 * i / RATE) for i in range(RATE // 2)]
    pcm = struct.pack(f"<{len(tone)}h", *(round(x * 32767) for x in tone))
    a, b = tmp_path / "a.m4a", tmp_path / "b.m4a"
    encode_m4a(pcm, a)
    encode_m4a(pcm, b)
    assert probe(a) == ("aac", 1)
    assert decoded_pcm_hash(a) == decoded_pcm_hash(b)
    assert a.read_bytes() == b.read_bytes()
