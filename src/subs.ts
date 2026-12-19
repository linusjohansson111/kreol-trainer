/** One word of a transcript line: when it's said, how it's shown, and its English meaning there. */
export interface Word {
  t0: number;
  t1: number;
  /** The Kreol spelling, or the French one when `fr`. */
  w: string;
  en: string;
  /** A pure French word. */
  fr: boolean;
}

/** One transcript line (a sentence), in seconds of the recording. */
export interface Line {
  t0: number;
  t1: number;
  words: Word[];
}

/** m:ss for the player clock. */
export function fmt(t: number | null | undefined): string {
  if (t == null || !Number.isFinite(t)) return "–";
  t = Math.max(0, t);
  return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
}

/** The last line starting at or before ct (lines in start order), ignoring gaps; -1 before the first. */
export function findPrev(lines: Line[], ct: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].t0 <= ct) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/** The line playing at time ct, or -1 in a gap. */
export function findLine(lines: Line[], ct: number): number {
  const i = findPrev(lines, ct);
  return i >= 0 && ct < lines[i].t1 ? i : -1;
}

/** The word being said at time ct (inside its t0..t1), or -1 between words. */
export function findWord(words: Word[], ct: number): number {
  return words.findIndex((w) => w.t0 <= ct && ct < w.t1);
}
