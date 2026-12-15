"""Spells a card's Kreol in the MMS model's alphabet."""

import re
import unicodedata

# facebook/mms-tts-mfe's letters: a-z without c, j or q, plus space, apostrophe and hyphen.
# (Its vocab also has 0, 1, 2 and an en dash, which the deck doesn't need.)
ALPHABET = frozenset("abdefghiklmnoprstuvwxyz '-")

# Lortograf's "ch" (/tʃ/: cheri, fache, letchi) has no letter in the model's alphabet.
# "tsh" was chosen at the sample gate over "sh" and "ts", matching the deck's IPA /tʃ/.
CH = "tsh"

KEEP = frozenset("'-")


def normalize(kr: str, ch: str = CH) -> str:
    """Lowercase, map "ch", and drop punctuation such as ?!… Other characters are left as they
    are, so unsupported() can report them instead of them being silently mangled."""
    s = unicodedata.normalize("NFC", kr).lower().replace("’", "'").replace("‘", "'")
    s = s.replace("ch", ch)
    s = "".join(
        " " if unicodedata.category(c)[0] in "PS" and c not in KEEP else c for c in s
    )
    s = re.sub(r"\s+", " ", s)
    return s.strip(" -'")


def unsupported(text: str) -> str:
    """The characters of normalized text that the model can't say, or "" when it can say it all."""
    if not text:
        return "(nothing left to say)"
    return "".join(sorted(set(text) - ALPHABET))
