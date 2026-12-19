"""Captures Radio Plus's live stream for a fixed wall-clock time.

ffmpeg reconnects by itself when the stream drops; if it gives up, a new part starts and the
parts are joined afterwards, so a dropped stream resumes into the same recording. Every gap is
logged.
"""

import logging
import signal
import subprocess
import threading
import time
from datetime import datetime
from pathlib import Path

from .audio import probe

# Radio Plus's live stream, as published on its own site (live.radioplus.mu/webradio, "Listen
# live to Radio Plus"). Verified 2026-12-16: icy-name "Radio Plus Ltd", icy-url
# radioplus.defimedia.info, and a 60-second test recording.
STREAM_URL = "https://stream.radio.co/s8cc7a5da4/listen"
SHOW_SECONDS = 60 * 60  # 06:00-07:00 Mauritius time
CREDIT = "Radio Plus, Allô Maurice (live recording)"
RETRY_PAUSE = 10

RECONNECT = ["-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_at_eof", "1",
             "-reconnect_on_network_error", "1", "-reconnect_on_http_error", "4xx,5xx",
             "-reconnect_delay_max", "30", "-rw_timeout", "30000000"]  # fmt: skip

log = logging.getLogger(__name__)


def ffmpeg_cmd(url: str, seconds: float, out: Path) -> list[str]:
    """Copies the stream's audio as is (no re-encoding while live) into an MPEG-TS part, which
    keeps its audio and duration even if ffmpeg is killed (Matroska lost its last clusters)."""
    return ["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "warning", *RECONNECT,
            "-i", url, "-t", f"{seconds:.1f}", "-map", "0:a:0", "-c", "copy",
            "-f", "mpegts", "-y", str(out)]  # fmt: skip


def _pump(stream, prefix: str) -> None:
    for line in stream:
        if line.strip():
            log.warning("%s%s", prefix, line.rstrip())


def _duration(part: Path) -> float:
    """Seconds of audio in a part; 0 when it's missing or unreadable, so one bad part can't
    lose the rest of the morning."""
    try:
        return probe(part)["duration"] if part.exists() and part.stat().st_size else 0.0
    except (subprocess.CalledProcessError, ValueError):
        log.warning("unreadable part %s, skipped", part.name)
        return 0.0


def _clock() -> str:
    return datetime.now().astimezone().strftime("%H:%M:%S %Z")


def capture(seconds: float, workdir: Path, url: str = STREAM_URL) -> list[Path]:
    """Records `seconds` of wall-clock time into parts in workdir and returns the parts that
    hold audio. The deadline is wall-clock time, not monotonic, which stops while the computer
    sleeps: after a mid-show sleep the recording still ends when the show does."""
    workdir.mkdir(parents=True, exist_ok=True)
    deadline = time.time() + seconds
    parts: list[Path] = []
    lost_at: str | None = None
    n = 0
    while (left := deadline - time.time()) > 1:
        part = workdir / f"part-{n:03d}.ts"
        n += 1
        if lost_at:
            log.warning("gap: stream lost at %s, retrying at %s", lost_at, _clock())
        proc = subprocess.Popen(ffmpeg_cmd(url, left, part), stdout=subprocess.DEVNULL,
                                stderr=subprocess.PIPE, text=True)  # fmt: skip
        pump = threading.Thread(target=_pump, args=(proc.stderr, "ffmpeg: "), daemon=True)
        pump.start()
        while proc.poll() is None and time.time() < deadline + 5:
            time.sleep(1)
        if (rc := proc.poll()) is None:
            proc.send_signal(signal.SIGINT)  # ffmpeg closes the file cleanly on SIGINT
            try:
                rc = proc.wait(timeout=20)
            except subprocess.TimeoutExpired:
                proc.kill()
                rc = proc.wait()
        pump.join(timeout=5)
        got = _duration(part)
        if got > 0:
            parts.append(part)
        if rc == 0 and got >= left - 2:
            break  # the full time is recorded (live streams may start with a buffered burst)
        lost_at = _clock()
        log.warning("ffmpeg stopped (exit %s) after %.0f s of audio, %.0f s before the end",
                    rc, got, max(0.0, deadline - time.time()))  # fmt: skip
        time.sleep(max(0.0, min(RETRY_PAUSE, deadline - time.time() - 1)))
    total = sum(_duration(p) for p in parts)
    log.info("recorded %.0f s of %.0f s in %d part(s); %.0f s missing",
             total, seconds, len(parts), max(0.0, seconds - total))  # fmt: skip
    return parts
