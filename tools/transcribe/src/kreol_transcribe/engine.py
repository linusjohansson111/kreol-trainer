"""Meta's MMS speech recognizer with its Mauritian Creole adapter, and Silero's voice-activity
detector. Needs the model group (uv sync --group model) and ffmpeg."""

import json
import subprocess
from pathlib import Path

MODEL = "facebook/mms-1b-all"  # CC-BY-NC 4.0
REVISION = "3d33597edbdaaba14a8e858e2c8caa76e3cec0cd"
LANG = "mfe"
RATE = 16_000
MAX_SEGMENT_SEC = 20  # the VAD splits longer speech at its longest pause
MIN_SILENCE_MS = 300  # pauses shorter than this stay inside a segment


def probe_duration(path: Path) -> float:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "json", str(path)],
        check=True,
        capture_output=True,
        text=True,
    ).stdout
    return float(json.loads(out)["format"]["duration"])


def decode(path: Path, start: float = 0.0, length: float | None = None) -> bytes:
    """Mono 16 kHz float32 PCM of [start, start + length)."""
    cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-ss", f"{start:.3f}"]
    if length is not None:
        cmd += ["-t", f"{length:.3f}"]
    cmd += ["-i", str(path), "-f", "f32le", "-ac", "1", "-ar", str(RATE), "pipe:1"]
    return subprocess.run(cmd, check=True, capture_output=True).stdout


class Engine:
    def __init__(self) -> None:
        import numpy as np
        import torch
        from silero_vad import get_speech_timestamps, load_silero_vad
        from transformers import AutoProcessor, Wav2Vec2ForCTC

        self.np, self.torch, self.timestamps = np, torch, get_speech_timestamps
        self.processor = AutoProcessor.from_pretrained(MODEL, revision=REVISION)
        self.processor.tokenizer.set_target_lang(LANG)
        self.model = Wav2Vec2ForCTC.from_pretrained(
            MODEL, revision=REVISION, target_lang=LANG, ignore_mismatched_sizes=True
        ).eval()
        self.vad = load_silero_vad()

    def duration(self, audio: Path) -> float:
        return probe_duration(audio)

    def load(self, audio: Path, start: float, length: float):
        return self.np.frombuffer(decode(audio, start, length), dtype="<f4").copy()

    def speech(self, window) -> list[tuple[float, float]]:
        found = self.timestamps(
            self.torch.from_numpy(window),
            self.vad,
            sampling_rate=RATE,
            max_speech_duration_s=MAX_SEGMENT_SEC,
            min_silence_duration_ms=MIN_SILENCE_MS,
        )
        return [(s["start"] / RATE, s["end"] / RATE) for s in found]

    def recognize(self, window, t0: float, t1: float) -> str:
        torch = self.torch
        segment = window[int(t0 * RATE) : int(t1 * RATE)]
        inputs = self.processor(segment, sampling_rate=RATE, return_tensors="pt")
        with torch.inference_mode():
            logits = self.model(**inputs).logits
        return self.processor.decode(torch.argmax(logits, dim=-1)[0])
