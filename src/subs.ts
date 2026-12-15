/** One transcript line. Times are seconds; null until synced. */
export interface Line {
  t0: number | null;
  t1: number | null;
  text: string;
}

/** Parses "1:02.5", "62.5" or "0:01:02.5" into seconds. */
export function parseT(s: string): number | null {
  s = String(s).trim();
  if (!s) return null;
  const p = s.split(":").map(Number);
  if (p.some(Number.isNaN)) return null;
  return p.length === 1
    ? p[0]
    : p.length === 2
      ? p[0] * 60 + p[1]
      : p[0] * 3600 + p[1] * 60 + p[2];
}

/** Pasted text: one line per sentence; one or two long lines get split at sentence ends. */
export function splitText(s: string): Line[] {
  let ls = s
    .replace(/\r/g, "")
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);
  if (ls.length <= 2)
    ls = ls
      .flatMap((l) => l.split(/(?<=[.!?…])\s+/))
      .map((x) => x.trim())
      .filter(Boolean);
  return ls.map((text) => ({ t0: null, t1: null, text }));
}

/** Parses .srt or .vtt cues; falls back to plain text when there are none. */
export function parseSubs(s: string): Line[] {
  const out: Line[] = [];
  for (const b of s.replace(/\r/g, "").split(/\n\s*\n/)) {
    const ls = b.split("\n");
    const k = ls.findIndex((l) => l.includes("-->"));
    if (k < 0) continue;
    const m = ls[k].match(/([\d:.,]+)\s*-->\s*([\d:.,]+)/);
    if (!m) continue;
    const text = ls
      .slice(k + 1)
      .join(" ")
      .replace(/<[^>]+>/g, "")
      .replace(/\{[^}]+\}/g, "")
      .trim();
    if (text)
      out.push({
        t0: parseT(m[1].replace(",", ".")),
        t1: parseT(m[2].replace(",", ".")),
        text,
      });
  }
  return out.length
    ? out.sort((a, b) => (a.t0 as number) - (b.t0 as number))
    : splitText(s);
}

/** m:ss for the player clock. */
export function fmt(t: number | null | undefined): string {
  if (t == null || !Number.isFinite(t)) return "–";
  t = Math.max(0, t);
  return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
}

/** m:ss.s for editing line times. */
export function fmtP(t: number | null | undefined): string {
  return t == null
    ? ""
    : `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`;
}

/** Whether every line has a start time. */
export function isSynced(lines: Line[]): boolean {
  return lines.length > 0 && lines.every((l) => l.t0 != null);
}

/** The next set start time after line i. */
export function nextT0(lines: Line[], i: number): number | null {
  for (let j = i + 1; j < lines.length; j++) {
    const t = lines[j].t0;
    if (t != null) return t;
  }
  return null;
}

/** When line i ends: its own end, else the next line's start, else the media end or 6 s later. */
export function lineEnd(lines: Line[], i: number, duration: number): number {
  const L = lines[i];
  if (L.t1 != null) return L.t1;
  const n = nextT0(lines, i);
  if (n != null) return n;
  const t0 = L.t0 ?? 0;
  return Number.isFinite(duration) && duration > t0 ? duration : t0 + 6;
}

/** The line playing at time ct, or -1 in a gap. */
export function findLine(lines: Line[], ct: number, duration: number): number {
  for (let i = lines.length - 1; i >= 0; i--) {
    const t0 = lines[i].t0;
    if (t0 != null && t0 <= ct)
      return ct < lineEnd(lines, i, duration) ? i : -1;
  }
  return -1;
}

/** The last line starting at or before ct, ignoring gaps. */
export function findPrev(lines: Line[], ct: number): number {
  for (let i = lines.length - 1; i >= 0; i--) {
    const t0 = lines[i].t0;
    if (t0 != null && t0 <= ct) return i;
  }
  return -1;
}

/** The synced lines as SRT text ("" when nothing is synced). */
export function toSrt(lines: Line[], duration: number): string {
  const p = (t: number) => {
    t = Math.max(0, t || 0);
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    const s = Math.floor(t % 60);
    const ms = Math.round((t % 1) * 1000);
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
  };
  return lines
    .filter((l) => l.t0 != null)
    .map(
      (l, i) =>
        `${i + 1}\n${p(l.t0 as number)} --> ${p(lineEnd(lines, lines.indexOf(l), duration))}\n${l.text}\n`,
    )
    .join("\n");
}
