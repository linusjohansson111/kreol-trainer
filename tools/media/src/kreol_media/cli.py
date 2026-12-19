"""kreol-media: fills the private media gist ("Kreol trainer media").

  fetch-soundcloud [--limit N] [--dry-run]   newest Enquête en Direct episodes from SoundCloud
  record-allo-maurice [--duration SECONDS]   record Allô Maurice live, upload, keep the 30 newest
      [--test [--keep]]                      or upload allo-test-<date>, check it, remove it
  add FILE-OR-LINK [--title T]               upload any audio or video's sound, for the filter
  install-cron                               run the recorder daily at 06:00 Mauritius time
  review-list                                filtered recordings waiting for a review
  review-show ID [--from N] [--count M]      a filtered recording's numbered draft lines
  publish ID                                 cut the audio to the reviewed lines and publish it

Working files, the gist clone, reviews and logs live in ~/.local/share/kreol-media/.
"""

import argparse
import json
import logging
import os
import shutil
import subprocess
import sys
import time
import urllib.request
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from . import added, cron, record, soundcloud
from . import index as ix
from . import review as rv
from .audio import check_library_file, cut, probe, transcode
from .gist import Gist, add_item, apply_review, remove_items

log = logging.getLogger("kreol_media")
MAURITIUS = ZoneInfo("Indian/Mauritius")
# The gist refuses every push once it's over its size quota (about 100 MB), even removals.
# Rotation keeps its audio under GIST_BUDGET, so a new hour (about 11 MB) still fits, and no upload
# may take it past GIST_LIMIT.
GIST_BUDGET = 80 * 1000 * 1000
GIST_LIMIT = 95 * 1000 * 1000
TEST_SECONDS = 10
SQUASH_MESSAGE = "Kreol trainer media"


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


def record_allo_maurice(duration: float, test: bool = False, keep: bool = False) -> None:
    """Records the show and uploads it. A test run is an end-to-end check: it uploads a test
    item, reads it back through the GitHub API and removes it again, unless `keep`."""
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
    if not test and item_id in ix.item_ids(gist.index()):  # in case the first read failed
        raise SystemExit(f"{item_id} is already in the gist: not replacing it; the recording "
                         f"is at {out}")  # fmt: skip
    make_room(gist, item["bytes"], out, rotate=not test)
    gist.publish(add_item(item, out), f"Add {item_id}")
    log.info("uploaded %s (%.0f s, %d bytes)", item_id, got, item["bytes"])
    if test:
        verify_on_github(gist, item)
        if keep:
            log.info("end-to-end check passed: %s uploaded and seen on GitHub, kept", item_id)
        else:
            gist.publish(remove_items({item_id}), f"Remove {item_id}")
            gist.squash(SQUASH_MESSAGE)
            log.info("end-to-end check passed: %s uploaded, seen on GitHub, removed", item_id)
    shutil.rmtree(work, ignore_errors=True)


def prune(gist: Gist, incoming: int) -> None:
    """Removes the oldest Allô Maurice recordings until all the gist's audio is under
    GIST_BUDGET, and under GIST_LIMIT with the incoming upload."""
    budget = min(GIST_BUDGET, GIST_LIMIT - incoming)
    old = set(ix.prune_selection(gist.index()["items"], budget))
    if not old:
        return
    gist.publish(remove_items(old), f"Keep the gist's audio under {GIST_BUDGET // 10**6} MB")
    gist.squash(SQUASH_MESSAGE)
    log.info("pruned %s", ", ".join(sorted(old)))


def make_room(gist: Gist, incoming: int, upload: Path, rotate: bool = True) -> None:
    """Before an upload: rotates (unless not `rotate`), then refuses the upload if it would take
    the gist past GIST_LIMIT, where GitHub's quota would block every later push. A failed
    rotation is logged, and the upload still goes ahead if it fits."""
    if rotate:
        try:
            prune(gist, incoming)
        except Exception as e:  # noqa: BLE001 - the upload may still fit; don't lose it
            log.error("rotation failed (%s); uploading if it still fits", e)
    total = sum(ix.audio_bytes(it) for it in gist.index()["items"])
    if total + incoming > GIST_LIMIT:
        raise SystemExit(f"no room in the gist: {total / 1e6:.1f} MB + {incoming / 1e6:.1f} MB would "
                         f"pass {GIST_LIMIT / 1e6:.0f} MB, near GitHub's quota. Not uploaded: "
                         f"{upload}")  # fmt: skip


def add(source: str, title: str | None) -> None:
    """Uploads a local file's or a link's audio as an "added" recording, for the nightly filter."""
    today = datetime.now().astimezone().date().isoformat()
    setup_logging(f"add-{today}")
    gist = Gist(data_dir())
    work = data_dir() / "work" / "add"
    shutil.rmtree(work, ignore_errors=True)
    work.mkdir(parents=True)
    path = Path(source).expanduser()
    if path.is_file():
        got, name, credit = path, title or path.stem, added.CREDIT_FILE
    elif added.is_link(source):
        got, info = added.download(source, work)
        name, credit = title or info.get("title") or "Recording", added.credit(info, source)
    else:
        raise SystemExit(f"{source} is neither a file nor an http(s) link")
    item_id = added.item_id(today, name)
    if item_id in ix.item_ids(gist.index()):
        raise SystemExit(f"{item_id} is already in the gist: give another --title")
    out = work / f"{item_id}.m4a"
    transcode([got], out)
    duration = check_library_file(out)
    item = ix.make_item(item_id, name, "added", today, duration, out.stat().st_size, credit)
    make_room(gist, item["bytes"], out)
    gist.publish(add_item(item, out), f"Add {item_id}")
    shutil.rmtree(work, ignore_errors=True)
    log.info("added %s (%.0f s, %d bytes); the nightly filter drafts it", item_id, duration,
             item["bytes"])  # fmt: skip


def review_file(item_id: str) -> Path:
    return data_dir() / "review" / f"{item_id}.json"


def newest_first(items: list[dict]) -> list[dict]:
    return sorted(items, key=lambda it: (str(it.get("date", "")), it["id"]), reverse=True)


def _draft_name(item: dict) -> str:
    draft = item.get("draft")
    if not isinstance(draft, str) or not ix.SAFE_NAME.match(draft):
        raise SystemExit(f"{item['id']} has no draft")
    return draft


def _filtered(doc: dict, item_id: str) -> dict:
    item = ix.find(doc, item_id)
    if not item:
        raise SystemExit(f"{item_id} isn't in the gist")
    if ix.status(item) != "filtered":
        raise SystemExit(f"{item_id} is {ix.status(item)}, not filtered: nothing to review")
    return item


def _load_draft(path: Path) -> tuple[str, list[dict]]:
    if not path.is_file():
        raise SystemExit(f"the gist has no {path.name}")
    text = path.read_text(encoding="utf-8")
    try:
        return text, rv.check_draft(json.loads(text))
    except (ValueError, rv.ReviewError) as e:
        raise SystemExit(f"{path.name}: {e}") from None


def review_list() -> None:
    gist = Gist(data_dir())
    work = data_dir() / "work" / "review-list"
    shutil.rmtree(work, ignore_errors=True)
    wanted = [it for it in gist.index()["items"] if isinstance(it, dict) and isinstance(it.get("id"), str)
              and ix.status(it) == "filtered"]  # fmt: skip
    doc = gist.checkout([d for it in wanted if isinstance(d := it.get("draft"), str)], work)
    items = newest_first([it for it in doc["items"] if isinstance(it, dict)
                          and isinstance(it.get("id"), str) and ix.status(it) == "filtered"])  # fmt: skip
    if not items:
        print("No filtered recordings to review.")
    for it in items:
        try:
            _, lines = _load_draft(work / _draft_name(it))
            count = f"{len(lines)} lines, {rv.speech_seconds(lines) / 60:.1f} min of speech"
        except SystemExit as e:
            count = str(e)
        minutes = float(it.get("durationSec") or 0) / 60
        print(f"{it['id']}  {it.get('date', '?')}  {minutes:.1f} min  {count}")
    shutil.rmtree(work, ignore_errors=True)


def review_show(item_id: str, start: int, count: int) -> None:
    gist = Gist(data_dir())
    work = data_dir() / "work" / "review-show"
    shutil.rmtree(work, ignore_errors=True)
    draft = _draft_name(_filtered(gist.index(), item_id))
    _filtered(gist.checkout([draft], work), item_id)
    _, lines = _load_draft(work / draft)
    shutil.rmtree(work, ignore_errors=True)
    end = min(len(lines), start + count)
    print(f"{item_id}: {len(lines)} lines, {rv.speech_seconds(lines) / 60:.1f} min of speech. "
          f"Review file: {review_file(item_id)}")  # fmt: skip
    print(rv.show(lines, start, count))
    if end < len(lines):
        print(f"Lines {start}-{end - 1} of {len(lines)}. Next: review-show {item_id} --from {end}")


def publish(item_id: str) -> None:
    """Cuts the recording to the reviewed lines, publishes it with its transcript, and squashes
    the gist's history so the uncut audio is gone. A review that keeps nothing rejects it."""
    if not ix.SAFE_NAME.match(item_id):
        raise SystemExit(f"{item_id!r} isn't an item id")
    setup_logging(f"publish-{item_id}")
    review_path = review_file(item_id)
    if not review_path.is_file():
        raise SystemExit(f"no review at {review_path}")
    gist = Gist(data_dir())
    work = data_dir() / "work" / f"publish-{item_id}"
    shutil.rmtree(work, ignore_errors=True)
    doc = gist.index()
    if (done := ix.find(doc, item_id)) and ix.status(done) in ("reviewed", "rejected"):
        _squash_after(gist, item_id)  # a rerun after a failed squash
        log.info("%s was already %s: squashed the gist's history", item_id, ix.status(done))
        return
    item = _filtered(doc, item_id)
    draft, audio = _draft_name(item), item.get("audio")
    if not isinstance(audio, str) or not ix.SAFE_NAME.match(audio):
        raise SystemExit(f"{item_id} has no audio")
    item = _filtered(gist.checkout([draft, audio], work), item_id)
    if (item.get("draft"), item.get("audio")) != (draft, audio):
        raise SystemExit(f"{item_id} changed on GitHub meanwhile: run publish again")
    draft_text, lines = _load_draft(work / draft)
    try:
        kept = rv.check(json.loads(review_path.read_text(encoding="utf-8")), lines)
    except (ValueError, rv.ReviewError) as e:
        raise SystemExit(f"{review_path}: {e}") from None
    total = rv.speech_seconds(lines)
    if not kept:
        gist.publish(apply_review(item_id, draft_text, None, None), f"Reject {item_id}")
        _squash_after(gist, item_id)
        shutil.rmtree(work, ignore_errors=True)
        log.info("%s rejected: 0 of %d lines kept, audio removed", item_id, len(lines))
        return
    source_end = probe(work / audio)["duration"]
    if (late := max(lines[i]["t1"] for i, _ in kept)) > source_end + 0.5:
        raise SystemExit(f"the draft runs to {late:.1f} s, past the audio's {source_end:.1f} s")
    stretches, new_lines, expected = rv.rebase(lines, kept)
    out = work / f"{item_id}.cut.m4a"
    cut(work / audio, stretches, rv.PAUSE_SAMPLES, out)
    duration = check_library_file(out)
    if abs(duration - expected) > 0.2:
        raise SystemExit(f"the cut is {duration:.2f} s, expected {expected:.2f} s")
    rv.fit(new_lines, duration)
    gist.publish(apply_review(item_id, draft_text, out, rv.transcript(new_lines), duration),
                 f"Review {item_id}")  # fmt: skip
    _squash_after(gist, item_id)
    shutil.rmtree(work, ignore_errors=True)
    kept_speech = sum(lines[i]["t1"] - lines[i]["t0"] for i, _ in kept)
    log.info("%s reviewed: kept %d of %d lines (%.1f of %.1f min of speech), published %.1f min",
             item_id, len(kept), len(lines), kept_speech / 60, total / 60, duration / 60)  # fmt: skip


def github_files(gist_id: str) -> dict:
    """The gist's files ({name: {size, raw_url, ...}}) as GitHub lists them, without content.
    `GET /gists/<id>` isn't used: past about 1 MB it returns files with empty content."""
    jq = f'.[] | select(.id == "{gist_id}") | .files'
    out = subprocess.run(["gh", "api", "--paginate", "gists", "--jq", jq], capture_output=True, text=True)
    return json.loads(out.stdout) if out.returncode == 0 and out.stdout.strip() else {}


def read_raw(url: str) -> bytes:
    """A gist file from its raw URL, which serves secret gists without a token, as the app does."""
    with urllib.request.urlopen(url, timeout=60) as r:
        return r.read()


def _squash_after(gist: Gist, item_id: str) -> None:
    try:
        gist.squash(SQUASH_MESSAGE)
    except RuntimeError as e:
        raise SystemExit(f"{item_id} is published, but squashing the gist's history failed ({e}), "
                         f"so its uncut audio is still in it: run `kreol-media publish {item_id}` "
                         "again") from None  # fmt: skip


def verify_on_github(gist: Gist, item: dict) -> None:
    """Reads the item back through the GitHub API, the way the app does."""
    for _ in range(10):
        files = github_files(gist.id)
        raw = files.get(ix.INDEX, {}).get("raw_url")
        sized = files.get(item["audio"], {}).get("size") == item["bytes"]
        try:
            if raw and sized and item["id"] in ix.item_ids(json.loads(read_raw(raw))):
                return
        except (OSError, ValueError) as e:  # not there yet, or the network hiccuped: try again
            log.warning("reading the gist back: %s", e)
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
    rec.add_argument("--duration", type=float,
                     help="seconds (default: the show's 1 h, or 10 s with --test)")  # fmt: skip
    rec.add_argument("--test", action="store_true",
                     help="end-to-end check: upload allo-test-<date>, read it back, remove it")  # fmt: skip
    rec.add_argument("--keep", action="store_true", help="with --test, leave the test item in the gist")
    ad = sub.add_parser("add")
    ad.add_argument("source", help="an audio or video file, or a link yt-dlp can read")
    ad.add_argument("--title", help="the Library title (default: the file name or the link's title)")
    sub.add_parser("install-cron")
    sub.add_parser("review-list")
    show = sub.add_parser("review-show")
    show.add_argument("id")
    show.add_argument("--from", dest="start", type=int, default=0, help="first line (default 0)")
    show.add_argument("--count", type=int, default=100, help="lines to show (default 100)")
    pub = sub.add_parser("publish")
    pub.add_argument("id")
    args = parser.parse_args(argv)
    if args.cmd == "fetch-soundcloud":
        fetch_soundcloud(args.limit, args.dry_run)
    elif args.cmd == "record-allo-maurice":
        if args.keep and not args.test:
            parser.error("--keep only goes with --test")
        duration = args.duration or (TEST_SECONDS if args.test else record.SHOW_SECONDS)
        record_allo_maurice(duration, args.test, args.keep)
    elif args.cmd == "add":
        add(args.source, args.title)
    elif args.cmd == "review-list":
        review_list()
    elif args.cmd == "review-show":
        review_show(args.id, max(0, args.start), max(1, args.count))
    elif args.cmd == "publish":
        publish(args.id)
    else:
        install_cron()
