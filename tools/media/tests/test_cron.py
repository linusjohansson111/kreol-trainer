import pytest

from kreol_media import cron

EXE = "/home/u/.local/bin/kreol-media"
LOG = "/home/u/.local/share/kreol-media/logs/cron.log"


def test_block_runs_the_recorder_at_six_mauritius_time():
    lines = cron.block(EXE, LOG, "Europe/Stockholm").splitlines()
    assert lines[1:4] == [
        "CRON_TZ=Indian/Mauritius",
        f"0 6 * * * {EXE} record-allo-maurice >> {LOG} 2>&1",
        "CRON_TZ=Europe/Stockholm",
    ]
    assert lines[0].startswith(cron.MARK + ":") and "awake" in lines[0]
    assert lines[-1] == cron.END


def test_block_without_a_known_local_zone():
    assert "CRON_TZ=Indian/Mauritius" in cron.block(EXE, LOG, None)
    assert cron.block(EXE, LOG, None).count("CRON_TZ=") == 1


def test_block_quotes_paths_and_refuses_percent():
    assert "'/home/a b/kreol-media' record-allo-maurice" in cron.block("/home/a b/kreol-media", LOG, None)
    with pytest.raises(ValueError):
        cron.block("/home/100%/kreol-media", LOG, None)


def test_merge_appends_to_an_existing_crontab():
    block = cron.block(EXE, LOG, None)
    assert cron.merge("MAILTO=x\n5 * * * * other\n\n", block) == "MAILTO=x\n5 * * * * other\n\n" + block
    assert cron.merge("", block) == block


def test_merge_replaces_an_earlier_block():
    old = cron.block("/old/kreol-media", LOG, None)
    new = cron.block(EXE, LOG, "Europe/Stockholm")
    merged = cron.merge(f"5 * * * * a\n\n{old}1 * * * * b\n", new)
    assert merged == f"5 * * * * a\n\n1 * * * * b\n\n{new}"
    assert cron.merge(merged, new) == merged
