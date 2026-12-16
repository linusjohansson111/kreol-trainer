"""Radio One's "Enquête en Direct" episodes on SoundCloud, listed and downloaded with yt-dlp."""

import logging
import re
import unicodedata
from pathlib import Path
from typing import Any

USER_URL = "https://soundcloud.com/r1_maurice"
SHOW = "Enquête en Direct"
CREDIT = "Radio One Maurice, Enquête en Direct (SoundCloud)"
SLUG_MAX = 80

log = logging.getLogger(__name__)


def fold(text: str) -> str:
    """Lowercase, without accents, with single spaces."""
    bare = "".join(c for c in unicodedata.normalize("NFKD", text) if not unicodedata.combining(c))
    return " ".join(bare.casefold().split())


def matches(title: str) -> bool:
    return fold(SHOW) in fold(title)


def slugify(text: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", fold(text)).strip("-")
    if len(slug) > SLUG_MAX:
        slug = slug[:SLUG_MAX].rsplit("-", 1)[0]
    return slug


def iso_date(upload_date: str) -> str:
    """yt-dlp's YYYYMMDD as YYYY-MM-DD."""
    if not re.fullmatch(r"\d{8}", upload_date or ""):
        raise ValueError(f"not a YYYYMMDD date: {upload_date!r}")
    return f"{upload_date[:4]}-{upload_date[4:6]}-{upload_date[6:]}"


def episode_id(upload_date: str, permalink: str) -> str:
    """sc-<YYYY-MM-DD>-<slug>, the slug from the track's SoundCloud permalink."""
    return f"sc-{iso_date(upload_date)}-{slugify(permalink.rstrip('/').rsplit('/', 1)[-1])}"


def newest(tracks: list[dict], n: int = 50) -> list[dict]:
    """The n newest tracks by upload time, newest first."""
    return sorted(tracks, key=lambda t: t["timestamp"], reverse=True)[:n]


class _Logger:
    """Sends yt-dlp's messages to logging, without its debug chatter."""

    def debug(self, msg: str) -> None:
        if not msg.startswith("[debug] "):
            log.debug(msg)

    def info(self, msg: str) -> None:
        log.debug(msg)

    def warning(self, msg: str) -> None:
        log.warning(msg)

    def error(self, msg: str) -> None:
        log.error(msg)


def _ydl(**opts: Any) -> Any:
    from yt_dlp import YoutubeDL

    return YoutubeDL({"logger": _Logger(), "noprogress": True, **opts})


def list_matching(user_url: str = USER_URL) -> list[dict]:
    """Full info of every track on the account (its own and in its playlists) whose title
    matches the show, without downloading. Tracks that can't be read are logged and skipped."""
    from yt_dlp.utils import DownloadError

    with _ydl(extract_flat="in_playlist") as ydl:
        entries = list(ydl.extract_info(user_url, download=False).get("entries") or [])
        tracks = []
        for e in entries:
            if "/sets/" in (e.get("url") or ""):
                try:
                    tracks += ydl.extract_info(e["url"], download=False).get("entries") or []
                except DownloadError as err:
                    log.warning("skipped playlist %s: %s", e["url"], err)
            else:
                tracks.append(e)
    seen, wanted = set(), []
    for t in tracks:
        if t.get("id") not in seen and matches(t.get("title") or ""):
            seen.add(t.get("id"))
            wanted.append(t["url"])
    log.info("%d tracks listed, %d match %r", len(tracks), len(wanted), SHOW)
    found = []
    with _ydl() as ydl:
        for url in wanted:
            try:
                info = ydl.extract_info(url, download=False)
            except DownloadError as e:
                log.warning("skipped %s: %s", url, e)
                continue
            if not info.get("timestamp") or not info.get("upload_date"):
                log.warning("skipped %s: SoundCloud gives no upload date", url)
                continue
            found.append(info)
    return found


def download(track: dict, dest: Path) -> Path:
    """Downloads the track's best audio into dest and returns the file."""
    opts = {"format": "bestaudio/best", "outtmpl": str(dest / "%(id)s.%(ext)s")}
    with _ydl(**opts) as ydl:
        info = ydl.extract_info(track["webpage_url"], download=True)
    return Path(info["requested_downloads"][0]["filepath"])
