"""Character error rate, for the synthetic self-test."""

import re

NOT_LETTER = re.compile(r"[^a-z']+")


def normalize(text: str) -> str:
    """Lowercase letters and apostrophes, single spaces: the recognizer's alphabet, so
    punctuation and casing don't count as errors."""
    return " ".join(NOT_LETTER.sub(" ", text.lower()).split())


def distance(a: str, b: str) -> int:
    """Levenshtein distance: insertions, deletions and substitutions."""
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def cer(reference: str, hypothesis: str) -> float:
    ref, hyp = normalize(reference), normalize(hypothesis)
    if not ref:
        return 0.0 if not hyp else 1.0
    return distance(ref, hyp) / len(ref)
