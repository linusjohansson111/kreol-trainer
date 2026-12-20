"""What survives the filter, as pure functions of the models' scores: a segment's music, language
and adapter checks, its words from the mfe decoding's CTC path, and the French flag on a word.
The thresholds are tuned on the gate set, leaning toward dropping (see README)."""

from dataclasses import dataclass

LANG = "mfe"
# The French creoles MMS language ID knows. It hears Mauritian radio as Haitian far more often than
# as mfe, whose training speech is read, not spoken: either counts as Kreol for check 1.
CREOLES = (LANG, "hat")
ADAPTERS = (LANG, "fra", "eng")  # decoded for every segment that passes language ID
FRAME = 0.02  # seconds per CTC frame: wav2vec2's 320-sample stride at 16 kHz
MIN_SEGMENT_SEC = 1.0  # shorter speech is too little to judge its language: dropped
MUSIC_MAX = 0.2  # music this probable counts: dropped unless speech clearly dominates it
SPEECH_LEAD = 0.1  # D: speech must beat music by this, in every chunk, to keep a music bed
SINGING_MAX = 0.2  # any singing this probable drops a segment: no songs or jingles
LID_MIN = 0.8  # P: a creole must be the top language, the creoles together this probable
MARGIN = 0.005  # M: mfe's mean log-probability per frame must beat fra's and eng's by this
FR_MARGIN = 0.1  # fra must beat mfe on a word's span by this (per frame) to flag it French
PAD = 3  # frames around a word's span where the fra reading and the scores are taken


@dataclass
class Sound:
    """How the AudioSet classifier hears one 10 s chunk of a segment: the likeliest music class,
    speech, and the likeliest singing class."""

    music: float
    speech: float
    singing: float


@dataclass
class Decoding:
    """One adapter's greedy CTC decoding of a segment: per frame, the most likely token ("" for a
    blank or special token, " " between words) and its log-probability."""

    tokens: list[str]
    logp: list[float]


@dataclass
class Word:
    f0: int  # frames [f0, f1) of the segment
    f1: int
    text: str
    fra: str = ""  # the fra adapter's reading of the word's span
    margin: float = 0.0  # fra's mean log-probability minus mfe's on that span
    fr: str | None = None  # the French spelling, when the word is judged pure French


def score(d: Decoding, f0: int = 0, f1: int | None = None) -> float:
    """The decoding's mean log-probability per frame (of frames f0..f1)."""
    logp = d.logp[f0:f1]
    return sum(logp) / len(logp) if logp else float("-inf")


def words(d: Decoding) -> list[Word]:
    """The decoding's words and their frame spans: the CTC path collapsed (repeats merged, blanks
    dropped). The greedy path is also the forced alignment of its own text, since no other path
    that spells it is more likely. Words with no letter or digit are left out."""
    found: list[Word] = []
    text, f0, f1, prev = "", 0, 0, ""
    for f, tok in enumerate(d.tokens):
        if tok == " ":
            if text:
                found.append(Word(f0, f1, text))
            text = ""
        elif tok:
            if tok != prev:
                if not text:
                    f0 = f
                text += tok
            f1 = f + 1
        prev = tok
    if text:
        found.append(Word(f0, f1, text))
    return [w for w in found if any(c.isalnum() for c in w.text)]


def reading(d: Decoding, f0: int, f1: int) -> str:
    """What the decoding says over frames f0..f1, words separated by single spaces."""
    return " ".join(w.text for w in words(Decoding(d.tokens[f0:f1], d.logp[f0:f1])))


def music_ok(chunks: list[Sound], most: float = MUSIC_MAX, lead: float = SPEECH_LEAD,
             singing: float = SINGING_MAX) -> bool:  # fmt: skip
    """No songs, jingles or music, but talk over a music bed is fine: in every chunk, nobody
    sings, and either music stays under MUSIC_MAX or speech beats it by SPEECH_LEAD."""
    return all(
        c.singing < singing and (c.music < most or c.speech - c.music >= lead) for c in chunks
    )


def creole(languages: dict[str, float]) -> float:
    return sum(languages.get(lang, 0.0) for lang in CREOLES)


def lid_ok(languages: dict[str, float], least: float = LID_MIN) -> bool:
    """Check 1: a creole (mfe or hat) is the top language, and the creoles together have
    probability at least P. Check 2 then tells Kreol from French."""
    if not languages:
        return False
    top = max(languages, key=lambda lang: languages[lang])
    return top in CREOLES and creole(languages) >= least


def adapters_ok(scores: dict[str, float], margin: float = MARGIN) -> bool:
    """Check 2: the mfe decoding's mean log-probability beats every other adapter's by M."""
    mfe = scores[LANG]
    return all(mfe - s >= margin for lang, s in scores.items() if lang != LANG)


def french(
    kreol: str, fra: str, margin: float, vocabulary: set[str], least: float = FR_MARGIN
) -> str | None:
    """A word's French spelling, when fra clearly wins on its span and reads it as one word from
    the French word list that isn't spelled the Kreol way. None otherwise: a missed French word
    still shows a valid Kreol spelling, so this errs toward not flagging."""
    fra = fra.replace("’", "'").lower()
    if margin < least or not fra or " " in fra or fra == kreol.lower() or fra not in vocabulary:
        return None
    return fra


def draft_words(mfe: Decoding, fra: Decoding, vocabulary: set[str]) -> list[Word]:
    """The mfe decoding's words, each with fra's reading of its span and a French flag."""
    ws = words(mfe)
    for i, w in enumerate(ws):
        lo = max(w.f0 - PAD, ws[i - 1].f1 if i else 0)
        hi = min(w.f1 + PAD, ws[i + 1].f0 if i + 1 < len(ws) else len(mfe.tokens))
        w.fra = reading(fra, lo, hi)
        w.margin = score(fra, lo, hi) - score(mfe, lo, hi)
        w.fr = french(w.text, w.fra, w.margin, vocabulary)
    return ws
