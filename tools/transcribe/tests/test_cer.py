from kreol_transcribe.cer import cer, distance, normalize


def test_normalize_ignores_case_and_punctuation():
    assert normalize("Ki manyer?  Mo byen-byen!") == "ki manyer mo byen byen"


def test_distance_counts_edits():
    assert distance("lakaz", "lakaz") == 0
    assert distance("lakaz", "lakas") == 1
    assert distance("lakaz", "laka") == 1
    assert distance("", "abc") == 3


def test_cer_is_edits_over_reference_characters():
    assert cer("bonzour", "bonzour") == 0
    assert cer("bonzour lakaz", "bonzour lakas") == 1 / 13
    assert cer("", "") == 0
