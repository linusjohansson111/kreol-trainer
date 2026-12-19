"""The crontab block that records Allô Maurice every day at 06:00 Mauritius time."""

import os
import shlex
import subprocess

MARK = "# kreol-media"
END = f"{MARK} end"
SHOW_TZ = "Indian/Mauritius"  # no daylight saving time: 03:00 in Swedish winter, 04:00 in summer


def block(exe: str, log: str, local_tz: str | None) -> str:
    """The lines to install. cronie applies CRON_TZ to the lines after it, so the local zone is
    set back afterwards for any job added below."""
    command = f"{shlex.quote(exe)} record-allo-maurice >> {shlex.quote(log)} 2>&1"
    if "%" in command:
        raise ValueError("cron treats % as a newline: use paths without %")
    lines = [
        f"{MARK}: record Radio Plus's Allô Maurice, 06:00-07:00 Mauritius time."
        " The computer must be awake then.",
        f"CRON_TZ={SHOW_TZ}",
        f"0 6 * * * {command}",
    ]
    if local_tz:
        lines.append(f"CRON_TZ={local_tz}")
    lines.append(END)
    return "\n".join(lines) + "\n"


def merge(existing: str, new_block: str) -> str:
    """The crontab with any earlier kreol-media block replaced by `new_block`, at the end."""
    kept, inside = [], False
    for line in existing.splitlines():
        if line.startswith(MARK + ":"):
            inside = True
        elif inside and line == END:
            inside = False
        elif not inside:
            kept.append(line)
    while kept and not kept[-1].strip():
        kept.pop()
    head = "\n".join(kept) + "\n\n" if kept else ""
    return head + new_block


def local_tz() -> str | None:
    target = os.path.realpath("/etc/localtime")
    _, sep, name = target.partition("/zoneinfo/")
    return name if sep and "/" in name else None


def read_crontab() -> str:
    p = subprocess.run(["crontab", "-l"], capture_output=True, text=True)
    if p.returncode != 0:
        if "no crontab" in p.stderr:
            return ""
        raise SystemExit(f"crontab -l failed: {p.stderr.strip()}")
    return p.stdout


def write_crontab(text: str) -> None:
    subprocess.run(["crontab", "-"], input=text, text=True, check=True)
