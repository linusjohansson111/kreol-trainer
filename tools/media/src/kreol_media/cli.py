"""kreol-media: fills the private media gist ("Kreol trainer media").

  fetch-soundcloud [--limit N] [--dry-run]   newest Enquête en Direct episodes from SoundCloud
  record-allo-maurice [--duration SECONDS]   record Allô Maurice live, upload, keep the 30 newest
  install-cron                               run the recorder daily at 06:00 Mauritius time

Working files, the gist clone and logs live in ~/.local/share/kreol-media/.
"""

import argparse
import json
import logging
import os
import shutil
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from . import cron, record, soundcloud
from . import index as ix
from .audio import check_library_file, transcode
from .gist import Gist, add_item, remove_items

log = logging.getLogger("kreol_media")
MAURITIUS = ZoneInfo("Indian/Mauritius")
KEEP_ALLO = 30


def data_dir() -> Path:
    base = os.environ.get("XDG_DATA_HOME") or str(Path.home() / ".local" / "share")
    return Path(base) / "kreol-media"


def setup_logging(name: str) -> Path:
    logs = data_dir() / "logs"
    logs.mkdir(parents=True, exist_ok=True)
    path = logs / f"{name}.log"
    fmt = logging.Formatter("%(asctime)s %(levelname)s %(message)s", "%Y-%m-%d %H:%M:%S")
    for handler in (logging.StreamHandler(sys.stderr), logging.FileHandler(path, encoding="utf-8")):
        handler.setFormatter(fmt)
        log.addHandler(handler)
    log.setLevel(logging.INFO)
    return path


def fetch_soundcloud(limit: int, dry_run: bool) -> None:
    today = datetime.now(MAURITIUS).date().isoformat()
    setup_logging(f"soundcloud-{today}")
    gist = Gist(data_dir())
    have = ix.item_ids(gist.index())
    chosen = soundcloud.newest(soundcloud.list_matching(), limit)
    if len(chosen) < limit:
        log.warning("only %d matching episode(s) on SoundCloud, fewer than %d", len(chosen), limit)
    work = data_dir() / "work" / "soundcloud"
    added = 0
    for track in chosen:
        item_id = soundcloud.episode_id(track["upload_date"], track["webpage_url"])
        if item_id in have:
            log.info("have %s", item_id)
            continue
        if dry_run:
            log.info("would add %s (%s)", item_id, track["title"])
            continue
        shutil.rmtree(work, ignore_errors=True)
        work.mkdir(parents=True)
        out = work / f"{item_id}.m4a"
        try:
            transcode([soundcloud.download(track, work)], out)
            duration = check_library_file(out)
        except Exception as e:  # noqa: BLE001 - one bad episode shouldn't stop the rest
            log.error("skipped %s: %s", item_id, e)
            continue
        item = ix.make_item(item_id, track["title"], "soundcloud",
                            soundcloud.iso_date(track["upload_date"]), duration,
                            out.stat().st_size, soundcloud.CREDIT)  # fmt: skip
        gist.publish(add_item(item, out), f"Add {item_id}")
        added += 1
        log.info("added %s (%.0f s, %d bytes)", item_id, duration, item["bytes"])
    shutil.rmtree(work, ignore_errors=True)
    log.info("%d matching episode(s) chosen, %d added", len(chosen), added)


def record_allo_maurice(duration: float) -> None:
    """A full-length run records the show; a shorter one is an end-to-end check, uploaded as a
    test item and removed again."""
    test = duration < record.SHOW_SECONDS
    start = datetime.now(MAURITIUS)
    date = start.date().isoformat()
    item_id = f"allo-test-{date}" if test else f"allo-{date}"
    logfile = setup_logging(item_id)
    gist = Gist(data_dir())
    try:  # before recording, so a problem shows at 06:00, not after three hours
        have = ix.item_ids(gist.index())
    except Exception as e:  # noqa: BLE001 - offline now may be online by the end: record anyway
        log.warning("can't read the gist before recording (%s); recording anyway", e)
        have = set()
    if item_id in have and not test:
        raise SystemExit(f"{item_id} is already in the gist: not recording it again, as its "
                         "transcript would no longer match")  # fmt: skip
    log.info("recording %s for %.0f s from %s", item_id, duration, record.STREAM_URL)
    work = data_dir() / "work" / item_id
    shutil.rmtree(work, ignore_errors=True)
    parts = record.capture(duration, work)
    if not parts:
        raise SystemExit(f"nothing was recorded; see {logfile}")
    out = work / f"{item_id}.m4a"
    transcode(parts, out)
    got = check_library_file(out)
    title = f"Allô Maurice, {start:%-d %B %Y}" + (" (test recording)" if test else "")
    item = ix.make_item(item_id, title, "allo-maurice", date, got, out.stat().st_size,
                        record.CREDIT)  # fmt: skip
    gist.publish(add_item(item, out), f"Add {item_id}")
    log.info("uploaded %s (%.0f s, %d bytes)", item_id, got, item["bytes"])
    if test:
        verify_on_github(gist, item)
        gist.publish(remove_items({item_id}), f"Remove {item_id}")
        gist.squash("Kreol trainer media")
        log.info("end-to-end check passed: %s uploaded, seen on GitHub, removed", item_id)
    else:
        prune(gist)
    shutil.rmtree(work, ignore_errors=True)


def prune(gist: Gist) -> None:
    old = set(ix.prune_selection(gist.index()["items"], "allo-maurice", KEEP_ALLO))
    if not old:
        return
    gist.publish(remove_items(old), f"Keep the {KEEP_ALLO} newest Allô Maurice recordings")
    gist.squash("Kreol trainer media")
    log.info("pruned %s", ", ".join(sorted(old)))


def verify_on_github(gist: Gist, item: dict) -> None:
    """Reads the item back through the GitHub API, the way the app does."""
    for _ in range(10):
        out = subprocess.run(["gh", "api", f"gists/{gist.id}"], capture_output=True, text=True)
        if out.returncode == 0:
            files = json.loads(out.stdout)["files"]
            content = files.get(ix.INDEX, {}).get("content") or '{"items": []}'
            listed = ix.item_ids(json.loads(content))
            size = files.get(item["audio"], {}).get("size")
            if item["id"] in listed and size == item["bytes"]:
                return
        time.sleep(3)
    raise SystemExit(f"{item['id']} was pushed but GitHub doesn't show it")


def install_cron() -> None:
    exe = shutil.which("kreol-media")
    if not exe or "/.venv/" in exe:
        raise SystemExit("install the tool outside the checkout first: "
                         "uv tool install --force tools/media")  # fmt: skip
    logs = data_dir() / "logs"
    logs.mkdir(parents=True, exist_ok=True)
    block = cron.block(exe, str(logs / "cron.log"), cron.local_tz())
    cron.write_crontab(cron.merge(cron.read_crontab(), block))
    print(block, end="")
    print("Installed. The computer must be awake at 06:00 Mauritius time (03:00 in Swedish "
          "winter, 04:00 in summer): a sleeping laptop records nothing.")  # fmt: skip


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="kreol-media", description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)  # fmt: skip
    sub = parser.add_subparsers(dest="cmd", required=True)
    sc = sub.add_parser("fetch-soundcloud")
    sc.add_argument("--limit", type=int, default=50)
    sc.add_argument("--dry-run", action="store_true", help="list what would be added")
    rec = sub.add_parser("record-allo-maurice")
    rec.add_argument("--duration", type=float, default=record.SHOW_SECONDS,
                     help="seconds; shorter than 3 h is an end-to-end check")  # fmt: skip
    sub.add_parser("install-cron")
    args = parser.parse_args(argv)
    if args.cmd == "fetch-soundcloud":
        fetch_soundcloud(args.limit, args.dry_run)
    elif args.cmd == "record-allo-maurice":
        record_allo_maurice(args.duration)
    else:
        install_cron()
