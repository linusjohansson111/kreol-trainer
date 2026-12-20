"""The models: Silero's voice-activity detector, an AudioSet classifier for music, Meta's MMS
language ID, and the MMS speech recognizer with its mfe, fra and eng adapters. Needs the model
group (uv sync --group model) and ffmpeg."""

import json
import math
import subprocess
from pathlib import Path

from .rules import ADAPTERS, CREOLES, LANG, Decoding, Sound

MODEL = "facebook/mms-1b-all"  # CC-BY-NC 4.0
REVISION = "3d33597edbdaaba14a8e858e2c8caa76e3cec0cd"
LID_MODEL = "facebook/mms-lid-512"  # CC-BY-NC 4.0: the smallest MMS language ID that knows mfe
LID_REVISION = "e537f7f8d3d7f1058a14d4f73dbffc69ec52fc8e"
MUSIC_MODEL = "MIT/ast-finetuned-audioset-10-10-0.4593"  # BSD-3-Clause, AudioSet's 527 classes
MUSIC_REVISION = "f826b80d28226b62986cc218e5cec390b1096902"
RATE = 16_000
MAX_SEGMENT_SEC = 20  # the VAD splits longer speech at its longest pause
MIN_SILENCE_MS = 300  # pauses shorter than this stay inside a segment
MUSIC_CHUNK_SEC = 10.0  # the music classifier hears 10.24 s at a time
TOP_LANGUAGES = 3
SPECIAL = {"<pad>", "<s>", "</s>", "<unk>"}  # <pad> is the CTC blank


SINGING = {"A capella", "Chant", "Child singing", "Choir", "Female singing", "Humming",
           "Male singing", "Rapping", "Singing", "Song", "Synthetic singing", "Vocal music",
           "Yodeling"}  # fmt: skip


def is_music(label: str) -> bool:
    """AudioSet classes that mean music: Music itself, its instruments and genres, singing,
    songs and jingles."""
    low = label.lower()
    return "music" in low or "singing" in low or low in {"song", "choir", "rapping"}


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


def token_text(token: str) -> str:
    """A CTC token as Decoding spells it: "" for the blank and special tokens, " " for |."""
    return "" if token in SPECIAL else " " if token == "|" else token


class Engine:
    def __init__(self) -> None:
        import numpy as np
        import torch
        from silero_vad import get_speech_timestamps, load_silero_vad
        from transformers import (
            ASTForAudioClassification,
            AutoFeatureExtractor,
            Wav2Vec2ForCTC,
            Wav2Vec2ForSequenceClassification,
        )
        from transformers.utils import cached_file

        self.np, self.torch, self.timestamps = np, torch, get_speech_timestamps
        self.vad = load_silero_vad()

        self.music_features = AutoFeatureExtractor.from_pretrained(MUSIC_MODEL, revision=MUSIC_REVISION)
        self.music_model = ASTForAudioClassification.from_pretrained(
            MUSIC_MODEL, revision=MUSIC_REVISION
        ).eval()
        labels = {int(i): label for i, label in self.music_model.config.id2label.items()}
        self.music_classes = sorted(i for i, label in labels.items() if is_music(label))
        self.singing_classes = sorted(i for i, label in labels.items() if label in SINGING)
        self.speech_class = next(i for i, label in labels.items() if label == "Speech")

        self.lid_features = AutoFeatureExtractor.from_pretrained(LID_MODEL, revision=LID_REVISION)
        self.lid = Wav2Vec2ForSequenceClassification.from_pretrained(
            LID_MODEL, revision=LID_REVISION
        ).eval()
        self.lid_labels = {int(i): lang for i, lang in self.lid.config.id2label.items()}
        self.lid_creoles = [i for i, lang in self.lid_labels.items() if lang in CREOLES]

        self.asr_features = AutoFeatureExtractor.from_pretrained(MODEL, revision=REVISION)
        self.asr = Wav2Vec2ForCTC.from_pretrained(
            MODEL, revision=REVISION, target_lang=LANG, ignore_mismatched_sizes=True
        ).eval()
        self.adapter = LANG
        with open(cached_file(MODEL, "vocab.json", revision=REVISION), encoding="utf-8") as f:
            vocab = json.load(f)
        self.tokens = {
            lang: {i: token_text(tok) for tok, i in vocab[lang].items()} for lang in ADAPTERS
        }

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

    def music(self, window, t0: float, t1: float) -> list[Sound]:
        segment = window[int(t0 * RATE) : int(t1 * RATE)]
        n = max(1, math.ceil(len(segment) / (MUSIC_CHUNK_SEC * RATE)))
        size = math.ceil(len(segment) / n)
        chunks = [segment[i : i + size] for i in range(0, len(segment), size)]
        inputs = self.music_features(chunks, sampling_rate=RATE, return_tensors="pt")
        with self.torch.inference_mode():
            probs = self.torch.sigmoid(self.music_model(**inputs).logits)
        music = probs[:, self.music_classes].max(dim=1).values.tolist()
        singing = probs[:, self.singing_classes].max(dim=1).values.tolist()
        speech = probs[:, self.speech_class].tolist()
        return [Sound(m, sp, si) for m, sp, si in zip(music, speech, singing, strict=True)]

    def languages(self, window, t0: float, t1: float) -> dict[str, float]:
        """The likeliest few languages, and the creoles'."""
        torch = self.torch
        segment = window[int(t0 * RATE) : int(t1 * RATE)]
        inputs = self.lid_features(segment, sampling_rate=RATE, return_tensors="pt")
        with torch.inference_mode():
            probs = torch.softmax(self.lid(**inputs).logits[0], dim=-1)
        top = probs.topk(TOP_LANGUAGES).indices.tolist()
        return {self.lid_labels[i]: float(probs[i]) for i in [*top, *self.lid_creoles]}

    def decode(self, window, t0: float, t1: float, lang: str) -> Decoding:
        torch = self.torch
        if self.adapter != lang:
            self.asr.load_adapter(lang, revision=REVISION)
            self.adapter = lang
        segment = window[int(t0 * RATE) : int(t1 * RATE)]
        inputs = self.asr_features(segment, sampling_rate=RATE, return_tensors="pt")
        with torch.inference_mode():
            logp = torch.log_softmax(self.asr(**inputs).logits[0], dim=-1)
        best, ids = logp.max(dim=-1)
        tokens = self.tokens[lang]
        return Decoding([tokens.get(i, "") for i in ids.tolist()], best.tolist())
