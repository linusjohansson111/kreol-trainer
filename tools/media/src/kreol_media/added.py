"""Recordings handed over by hand: a local audio or video file, or a link yt-dlp can read."""

import re
from pathlib import Path

from .soundcloud import _ydl, slugify

CREDIT_FILE = "Added by hand"


def item_id(date: str, title: str) -> str:
    """add-<YYYY-MM-DD>-<slug of the title>."""
    return f"add-{date}-{slugify(title) or 'recording'}"


def is_link(source: str) -> bool:
    return re.match(r"^https?://", source, re.IGNORECASE) is not None


def credit(info: dict, url: str) -> str:
    who = info.get("uploader") or info.get("channel") or info.get("extractor_key")
    return ", ".join(x for x in [who, info.get("webpage_url") or url] if x)


def download(url: str, dest: Path) -> tuple[Path, dict]:
    """Downloads the link's best audio into dest: an audio-only format when there is one,
    otherwise the whole video, whose audio alone is kept later. Refuses playlists, also behind a
    short link, before downloading anything."""
    opts = {"format": "bestaudio/best", "outtmpl": str(dest / "%(id)s.%(ext)s"), "noplaylist": True,
            "extract_flat": "in_playlist"}  # fmt: skip
    with _ydl(**opts) as ydl:
        found = ydl.extract_info(url, download=False)
        if found.get("_type") in ("playlist", "multi_video") or "entries" in found:
            raise SystemExit("that link is a playlist: give the link of one recording")
        info = ydl.extract_info(found.get("webpage_url") or url, download=True)
    downloads = info.get("requested_downloads") or []
    if not downloads:
        raise SystemExit("yt-dlp downloaded nothing from that link")
    return Path(downloads[0]["filepath"]), info
