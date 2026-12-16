import pytest

from kreol_media import soundcloud as sc


@pytest.mark.parametrize(
    "title",
    [
        "Emission : Enquête en Direct du mardi 29 octobre 2024",
        "ENQUETE EN DIRECT - 3 mars",
        "enquête  en   direct",
        "Enquête en Direct",  # decomposed accent
    ],
)
def test_matches_ignoring_case_accents_and_spacing(title):
    assert sc.matches(title)


@pytest.mark.parametrize("title", ["Le Club du mardi", "Enquête du jour en direct", "Enquête"])
def test_other_titles_dont_match(title):
    assert not sc.matches(title)


def test_newest_picks_by_upload_time_newest_first():
    tracks = [{"id": str(i), "timestamp": t} for i, t in enumerate([30, 10, 50, 20, 40])]
    assert [t["timestamp"] for t in sc.newest(tracks, 3)] == [50, 40, 30]


def test_newest_takes_all_when_fewer():
    tracks = [{"id": "a", "timestamp": 1}, {"id": "b", "timestamp": 2}]
    assert [t["id"] for t in sc.newest(tracks, 50)] == ["b", "a"]


def test_newest_fifty_of_many():
    tracks = [{"id": str(i), "timestamp": i} for i in range(120)]
    chosen = sc.newest(tracks, 50)
    assert len(chosen) == 50
    assert chosen[0]["timestamp"] == 119 and chosen[-1]["timestamp"] == 70


def test_episode_id_from_upload_date_and_permalink():
    url = "https://soundcloud.com/r1_maurice/emission-enquete-en-direct-du-mardi-29-octobre-2024"
    assert sc.episode_id("20241029", url) == (
        "sc-2024-10-29-emission-enquete-en-direct-du-mardi-29-octobre-2024"
    )


def test_episode_id_slug_is_plain_and_bounded():
    slug = sc.episode_id("20250102", "https://soundcloud.com/x/Enquête_Été--" + "très-long-" * 20)
    assert slug.startswith("sc-2025-01-02-enquete-ete-tres-long-")
    assert len(slug) <= len("sc-2025-01-02-") + sc.SLUG_MAX
    assert not slug.endswith("-")
    assert all(c.isascii() and (c.isalnum() or c == "-") for c in slug)


def test_bad_upload_date_is_refused():
    with pytest.raises(ValueError):
        sc.episode_id("2024-10-29", "https://soundcloud.com/x/y")
