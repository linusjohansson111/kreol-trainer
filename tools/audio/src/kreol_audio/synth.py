"""The MMS-TTS Mauritian Creole voice. Needs the model group: uv sync --group model."""

from pathlib import Path

from .audio import RATE, encode_m4a, trim_bounds
from .manifest import VOICE

# VITS samples noise, so every clip is generated from the same seed: the same text gives the
# same audio, whatever else is in the run.
SEED = 1234
PEAK = 0.71  # -3 dBFS: headroom for AAC overshoot


class Voice:
    def __init__(self) -> None:
        import numpy as np
        import torch
        from transformers import VitsModel, VitsTokenizer

        torch.use_deterministic_algorithms(True)
        self.np, self.torch = np, torch
        self.tokenizer = VitsTokenizer.from_pretrained(VOICE)
        self.model = VitsModel.from_pretrained(VOICE).eval()
        if self.model.config.sampling_rate != RATE:
            raise SystemExit(f"{VOICE} samples at {self.model.config.sampling_rate} Hz, not {RATE}")

    def render(self, text: str, out: Path) -> None:
        """Speaks normalized text into a trimmed, peak-normalized .m4a."""
        np, torch = self.np, self.torch
        inputs = self.tokenizer(text, return_tensors="pt")
        torch.manual_seed(SEED)
        with torch.inference_mode():
            wav = self.model(**inputs).waveform[0].numpy().astype(np.float64)
        start, end = trim_bounds(wav)
        wav = wav[start:end]
        peak = float(np.abs(wav).max()) if len(wav) else 0.0
        if peak > 0:
            wav = wav * (PEAK / peak)
        pcm = np.round(np.clip(wav, -1, 1) * 32767).astype("<i2").tobytes()
        encode_m4a(pcm, out)
