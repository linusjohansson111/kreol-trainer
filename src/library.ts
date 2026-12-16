/**
 * The Listen Library: recordings in the user's second private gist, "Kreol trainer media".
 * The gist is found by listing gists with the sync token; its files are read from
 * gist.githubusercontent.com, never through `GET /gists/<id>` (which returns every file's content).
 * Downloads and their transcripts stay on the device (IndexedDB). Only the user's own line edits
 * sync, as a small patch in the `clips` collection.
 */
import { deleteMedia, getMedia, mediaIds, putMedia } from "./media";
import { loadLocal, type Store } from "./store";
import type { Line } from "./subs";
import { findGist, SyncError } from "./sync";

export const MEDIA_GIST = "Kreol trainer media";
const RAW = "https://gist.githubusercontent.com";
const INDEX = "index.json";
const CACHE = "kreol.library";

export type Source = "paradisec" | "soundcloud" | "allo-maurice";
export type TranscriptKind = "human" | "machine-draft";

/** One recording in the media gist's index.json. */
export interface LibItem {
  id: string;
  title: string;
  source: Source;
  date: string;
  durationSec: number;
  audio: string;
  bytes: number;
  transcript: string | null;
  transcriptKind: TranscriptKind | null;
  credit: string;
}

/** Source filter names, in display order. */
export const SOURCES: Record<Source, string> = {
  paradisec: "Corpus",
  soundcloud: "Enquête en Direct",
  "allo-maurice": "Allô Maurice",
};

export function kindLabel(kind: TranscriptKind | null): string {
  return kind === "machine-draft"
    ? "Machine draft, unverified"
    : kind === "human"
      ? "Human transcript"
      : "No transcript yet";
}

/** "31 MB", "820 KB". */
export function fmtBytes(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)} MB`;
  return `${Math.max(1, Math.round(n / 1e3))} KB`;
}

/** "2 h 58 min", "12 min", "45 s". */
export function fmtDur(sec: number): string {
  const m = Math.round(sec / 60);
  if (sec < 60) return `${Math.round(sec)} s`;
  if (m < 60) return `${m} min`;
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`;
}

/** "12 Dec 2026" from "2026-12-12". */
export function fmtDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

// ---------- index and transcripts ----------

/** A flat gist file name that can't climb out of the raw URL. */
const FILE = /^[\w-][\w.-]*$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
}

function file(v: unknown, ext: string): string | null {
  return typeof v === "string" && FILE.test(v) && v.endsWith(ext) ? v : null;
}

function toItem(x: unknown): LibItem | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  const id = typeof o.id === "string" && FILE.test(o.id) ? o.id : null;
  const title = str(o.title);
  const credit = str(o.credit);
  const source =
    typeof o.source === "string" && Object.hasOwn(SOURCES, o.source)
      ? (o.source as Source)
      : null;
  const date =
    typeof o.date === "string" &&
    DATE.test(o.date) &&
    !Number.isNaN(Date.parse(o.date))
      ? o.date
      : null;
  const durationSec = num(o.durationSec);
  const bytes = num(o.bytes);
  const audio = file(o.audio, ".m4a");
  const transcript = o.transcript == null ? null : file(o.transcript, ".json");
  const kind =
    o.transcriptKind === "human" || o.transcriptKind === "machine-draft"
      ? o.transcriptKind
      : null;
  if (
    !id ||
    !title ||
    !credit ||
    !source ||
    !date ||
    durationSec == null ||
    bytes == null ||
    !audio ||
    (o.transcript != null && (!transcript || !kind))
  )
    return null;
  return {
    id,
    title,
    source,
    date,
    durationSec,
    audio,
    bytes,
    transcript,
    transcriptKind: transcript ? kind : null,
    credit,
  };
}

/** The usable items of an index.json, newest first. Bad items are skipped, unknown fields dropped. */
export function parseIndex(data: unknown): LibItem[] {
  const raw = (data as { items?: unknown } | null)?.items;
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: LibItem[] = [];
  for (const x of raw) {
    const it = toItem(x);
    if (!it || seen.has(it.id)) continue;
    seen.add(it.id);
    out.push(it);
  }
  return out.sort(
    (a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title),
  );
}

function time(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
}

/** A `.lines.json` file's lines, as the Listen player plays them: timed lines in start order. */
export function parseTranscript(data: unknown): Line[] {
  const raw = (data as { lines?: unknown } | null)?.lines;
  if (!Array.isArray(raw)) return [];
  const out: Line[] = [];
  for (const x of raw) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const text =
      typeof o.text === "string" ? o.text.replace(/\s+/g, " ").trim() : "";
    if (!text) continue;
    const t0 = time(o.t0);
    const t1 = time(o.t1);
    out.push({ t0, t1: t0 != null && t1 != null && t1 > t0 ? t1 : null, text });
  }
  return out.sort((a, b) => (a.t0 ?? 1e9) - (b.t0 ?? 1e9));
}

// ---------- reading the media gist ----------

export class LibraryError extends Error {
  /** "setup": the token or the gist needs attention; "network": offline. */
  constructor(
    message: string,
    readonly kind: "setup" | "network" | "other" = "other",
  ) {
    super(message);
  }
}

/** Where the media gist's raw files live. */
export interface MediaGist {
  owner: string;
  id: string;
}

const OFFLINE = "Can't reach GitHub. Check the connection.";

/** Finds the media gist by its description, or null when the account has none. */
export async function findMediaGist(
  token: string,
  fetchFn: typeof fetch = fetch,
): Promise<MediaGist | null> {
  try {
    const g = await findGist(
      token,
      (g) => g.description?.trim() === MEDIA_GIST,
      fetchFn,
    );
    return g?.owner?.login ? { owner: g.owner.login, id: g.id } : null;
  } catch (e) {
    if (e instanceof SyncError)
      throw new LibraryError(e.message, e.status ? "setup" : "network");
    throw e;
  }
}

export function rawUrl(g: MediaGist, name: string): string {
  return `${RAW}/${encodeURIComponent(g.owner)}/${encodeURIComponent(g.id)}/raw/${encodeURIComponent(name)}`;
}

/** One file of the media gist. No token: the raw host serves secret gists by URL. */
async function raw(
  g: MediaGist,
  name: string,
  fetchFn: typeof fetch,
  signal?: AbortSignal,
): Promise<Response> {
  let r: Response;
  try {
    r = await fetchFn(rawUrl(g, name), { cache: "no-store", signal });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new LibraryError(OFFLINE, "network");
  }
  if (!r.ok)
    throw new LibraryError(
      r.status === 404
        ? `${name} isn't in the media gist.`
        : `GitHub answered ${r.status}.`,
    );
  return r;
}

async function rawJson(
  g: MediaGist,
  name: string,
  fetchFn: typeof fetch,
  signal?: AbortSignal,
): Promise<unknown> {
  const text = await (await raw(g, name, fetchFn, signal)).text();
  try {
    return JSON.parse(text);
  } catch {
    throw new LibraryError(`The media gist's ${name} isn't valid JSON.`);
  }
}

/** Every id the index names, usable item or not; null when it has no items list at all. */
function listedIds(data: unknown): Set<string> | null {
  const raw = (data as { items?: unknown } | null)?.items;
  if (!Array.isArray(raw)) return null;
  const ids = new Set<string>();
  for (const x of raw) {
    const id = (x as { id?: unknown } | null)?.id;
    if (typeof id === "string") ids.add(id);
  }
  return ids;
}

/**
 * The media gist and its items, or null when there is no media gist. `listed` holds every id
 * the index names, so a download is only dropped once its item is really gone.
 */
export async function loadIndex(
  token: string,
  fetchFn: typeof fetch = fetch,
): Promise<{
  gist: MediaGist;
  items: LibItem[];
  listed: Set<string> | null;
} | null> {
  const gist = await findMediaGist(token, fetchFn);
  if (!gist) return null;
  const data = await rawJson(gist, INDEX, fetchFn);
  return { gist, items: parseIndex(data), listed: listedIds(data) };
}

export async function fetchTranscript(
  g: MediaGist,
  item: LibItem,
  fetchFn: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<Line[]> {
  return item.transcript
    ? parseTranscript(await rawJson(g, item.transcript, fetchFn, signal))
    : [];
}

/** The item's audio as an `audio/mp4` blob, reporting bytes as they arrive. */
export async function fetchAudio(
  g: MediaGist,
  item: LibItem,
  onProgress: (got: number, total: number) => void,
  fetchFn: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<Blob> {
  const r = await raw(g, item.audio, fetchFn, signal);
  const total = item.bytes || Number(r.headers.get("content-length")) || 0;
  const parts: Uint8Array<ArrayBuffer>[] = [];
  try {
    const reader = r.body?.getReader();
    if (!reader) parts.push(new Uint8Array(await r.arrayBuffer()));
    else {
      let got = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value as Uint8Array<ArrayBuffer>);
        got += value.byteLength;
        onProgress(got, Math.max(total, got));
      }
    }
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new LibraryError(OFFLINE, "network");
  }
  return new Blob(parts, { type: "audio/mp4" });
}

// ---------- the user's line edits ----------

/** At base line `at`, remove `n` lines and put these in their place. */
export type Hunk = [at: number, n: number, add: Line[]];

const lineKey = (l: Line) => `${l.t0 ?? ""}|${l.t1 ?? ""}|${l.text}`;

/** A short fingerprint of a transcript, to notice when the gist's copy changes. */
export function hashLines(lines: Line[]): string {
  let h = 0x811c9dc5;
  for (const l of lines) {
    const s = `${lineKey(l)}\n`;
    for (let i = 0; i < s.length; i++)
      h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  }
  return `${lines.length}:${(h >>> 0).toString(36)}`;
}

/**
 * The edits that turn `a` into `b`, as few hunks as Myers' diff finds. Past `maxD` edits it
 * gives up and replaces the whole differing middle in one hunk.
 */
export function diffLines(a: Line[], b: Line[], maxD = 400): Hunk[] {
  const A = a.map(lineKey);
  const B = b.map(lineKey);
  let s = 0;
  while (s < A.length && s < B.length && A[s] === B[s]) s++;
  let ea = A.length;
  let eb = B.length;
  while (ea > s && eb > s && A[ea - 1] === B[eb - 1]) {
    ea--;
    eb--;
  }
  const n = ea - s;
  const m = eb - s;
  if (!n && !m) return [];
  const copy = (from: number, to: number) => structuredClone(b.slice(from, to));
  const lim = Math.min(n + m, maxD);
  const off = lim + 1;
  const v = new Int32Array(2 * lim + 3);
  // trace[d]: v before step d, for diagonals -d-1..d+1.
  const trace: Int32Array[] = [];
  let found = false;
  search: for (let d = 0; d <= lim; d++) {
    trace.push(v.slice(off - d - 1, off + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && v[off + k - 1] < v[off + k + 1])
          ? v[off + k + 1]
          : v[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && A[s + x] === B[s + y]) {
        x++;
        y++;
      }
      v[off + k] = x;
      if (x >= n && y >= m) {
        found = true;
        break search;
      }
    }
  }
  if (!found) return [[s, n, copy(s, eb)]];
  // Walk back from the end: each step d > 0 is one deletion or insertion.
  const ops: { x: number; y: number | null }[] = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d > 0; d--) {
    const t = trace[d];
    const at = (k: number) => t[k + d + 1];
    const k = x - y;
    const pk = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
    const px = at(pk);
    const py = px - pk;
    // Insertion of B[py] before A[px], or deletion of A[px].
    ops.push({ x: px, y: pk === k + 1 ? py : null });
    x = px;
    y = py;
  }
  const hunks: Hunk[] = [];
  for (const op of ops.reverse()) {
    const ax = s + op.x;
    let h = hunks[hunks.length - 1];
    if (!h || h[0] + h[1] !== ax) {
      h = [ax, 0, []];
      hunks.push(h);
    }
    if (op.y == null) h[1]++;
    else h[2].push(structuredClone(b[s + op.y]));
  }
  return hunks;
}

/** The base transcript with the hunks applied (fresh line objects). */
export function applyHunks(base: Line[], hunks: Hunk[]): Line[] {
  const out: Line[] = [];
  let i = 0;
  for (const [at, n, add] of hunks) {
    if (at < i || at + n > base.length) return structuredClone(base);
    out.push(...base.slice(i, at), ...add);
    i = at + n;
  }
  out.push(...base.slice(i));
  return structuredClone(out);
}

/** The `clips` key of a Library item's line edits. Own recordings never start with it. */
export const libKey = (id: string) => `lib:${id}`;
export const isLibKey = (key: string) => key.startsWith("lib:");

/**
 * A Library item's line edits. `title` and the empty `lines` let builds from before the Library,
 * which list every `clips` record as a recording, show it instead of crashing.
 */
interface LibEdits {
  lib: string;
  title: string;
  lines: [];
  base: string;
  hunks: Hunk[];
}

/**
 * The lines to play for a Library item: the gist's transcript plus the user's edits. `stale`
 * when the edits were made to a transcript the gist has since replaced, so they're left out.
 */
export function libLines(
  store: Store,
  id: string,
  base: Line[],
): { lines: Line[]; stale: boolean } {
  const e = store.get<LibEdits>("clips", libKey(id));
  if (!e || !Array.isArray(e.hunks))
    return { lines: structuredClone(base), stale: false };
  if (e.base !== hashLines(base))
    return { lines: structuredClone(base), stale: true };
  return { lines: applyHunks(base, e.hunks), stale: false };
}

/** Keeps the user's version of a Library item's lines: only what differs from the gist's. */
export function saveLibLines(
  store: Store,
  id: string,
  base: Line[],
  lines: Line[],
  title: string,
): void {
  const hunks = diffLines(base, lines);
  if (!hunks.length) store.del("clips", libKey(id));
  else
    store.put("clips", libKey(id), {
      lib: id,
      title,
      lines: [],
      base: hashLines(base),
      hunks,
    } satisfies LibEdits);
}

// ---------- the Library on this device ----------

/** A downloaded item's transcript, as fetched with its audio. */
interface Cached {
  file: string | null;
  kind: TranscriptKind | null;
  lines: Line[];
}

interface CacheDoc {
  gist: MediaGist | null;
  items: LibItem[];
}

function loadCache(): CacheDoc {
  try {
    const d = JSON.parse(globalThis.localStorage?.getItem(CACHE) || "null");
    if (d && typeof d === "object")
      return { gist: d.gist ?? null, items: parseIndex(d) };
  } catch {
    /* corrupt or unavailable */
  }
  return { gist: null, items: [] };
}

function saveCache(d: CacheDoc): void {
  try {
    globalThis.localStorage?.setItem(CACHE, JSON.stringify(d));
  } catch {
    /* quota or private mode */
  }
}

const NO_TOKEN =
  "Add your GitHub token in Settings to see the recordings in your media gist.";

/**
 * The index (cached on the device, refreshed when Listen opens), downloads in progress and the
 * downloaded items. Listeners get an item id when only that item's download progressed.
 */
export class Library {
  items: LibItem[];
  gist: MediaGist | null;
  /** What went wrong on the last refresh, if anything. */
  error: LibraryError | null = null;
  /** The last refresh found no media gist. */
  missing = false;
  downloaded = new Set<string>();
  progress = new Map<string, { got: number; total: number }>();
  private aborts = new Map<string, AbortController>();
  private refreshing: Promise<void> | null = null;
  private listeners = new Set<(id?: string) => void>();
  /** Settles once `downloaded` holds what IndexedDB has. */
  readonly ready: Promise<void>;

  constructor(
    private token: () => string | undefined = () => loadLocal().token,
    private fetchFn: typeof fetch = (i, init) => fetch(i, init),
  ) {
    const c = loadCache();
    this.items = c.items;
    this.gist = c.gist;
    this.ready = mediaIds("library").then((ids) => {
      for (const id of ids) this.downloaded.add(id);
      this.emit();
    });
  }

  onChange(fn: (id?: string) => void): void {
    this.listeners.add(fn);
  }

  item(id: string): LibItem | undefined {
    return this.items.find((i) => i.id === id);
  }

  /** Reloads the index; on failure the cached one stays. */
  refresh(): Promise<void> {
    this.refreshing ??= this.load().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  private async load(): Promise<void> {
    const token = this.token();
    if (!token) {
      this.error = new LibraryError(NO_TOKEN, "setup");
      this.emit();
      return;
    }
    try {
      const got = await loadIndex(token, this.fetchFn);
      this.error = null;
      this.missing = !got;
      this.gist = got?.gist ?? null;
      this.items = got?.items ?? [];
      saveCache({ gist: this.gist, items: this.items });
      // Downloads the index no longer names would take space with no way to reach them.
      const listed = got?.listed;
      if (listed) {
        await this.ready;
        for (const id of this.downloaded)
          if (!listed.has(id)) void this.remove(id);
      }
    } catch (e) {
      this.error =
        e instanceof LibraryError
          ? e
          : new LibraryError("The Library couldn't load.");
    }
    this.emit();
  }

  /** Downloads an item's transcript and audio. False when cancelled; throws on failure. */
  async download(item: LibItem): Promise<boolean> {
    const g = this.gist;
    if (!g) throw new LibraryError(this.error?.message ?? OFFLINE);
    const ctl = new AbortController();
    this.aborts.set(item.id, ctl);
    this.progress.set(item.id, { got: 0, total: item.bytes });
    this.emit();
    try {
      const lines = await fetchTranscript(g, item, this.fetchFn, ctl.signal);
      const blob = await fetchAudio(
        g,
        item,
        (got, total) => {
          this.progress.set(item.id, { got, total });
          this.emit(item.id);
        },
        this.fetchFn,
        ctl.signal,
      );
      await putMedia(item.id, this.cached(item, lines), "transcripts");
      await putMedia(item.id, blob, "library");
      this.downloaded.add(item.id);
      return true;
    } catch (e) {
      if (ctl.signal.aborted) return false;
      throw e;
    } finally {
      this.aborts.delete(item.id);
      this.progress.delete(item.id);
      this.emit();
    }
  }

  cancel(id: string): void {
    this.aborts.get(id)?.abort();
  }

  async remove(id: string): Promise<void> {
    await deleteMedia(id, "library");
    await deleteMedia(id, "transcripts");
    this.downloaded.delete(id);
    this.emit();
  }

  /**
   * A downloaded item's audio and transcript. The transcript is fetched again when the index
   * lists a different one (a draft finished, or a human transcript replaced it) and the
   * network allows; otherwise the device's copy plays.
   */
  async open(item: LibItem): Promise<{
    blob: Blob;
    lines: Line[];
    kind: TranscriptKind | null;
  } | null> {
    const blob = await getMedia<Blob>(item.id, "library");
    if (!blob) {
      this.downloaded.delete(item.id);
      this.emit();
      return null;
    }
    let t = await getMedia<Cached>(item.id, "transcripts");
    if (
      this.gist &&
      item.transcript &&
      (t?.file !== item.transcript || t.kind !== item.transcriptKind)
    ) {
      try {
        t = this.cached(
          item,
          await fetchTranscript(
            this.gist,
            item,
            this.fetchFn,
            AbortSignal.timeout(8000),
          ),
        );
        await putMedia(item.id, t, "transcripts");
      } catch {
        /* offline or slow: keep the device's copy */
      }
    }
    return { blob, lines: t?.lines ?? [], kind: t?.kind ?? null };
  }

  private cached(item: LibItem, lines: Line[]): Cached {
    return { file: item.transcript, kind: item.transcriptKind, lines };
  }

  private emit(id?: string): void {
    for (const fn of this.listeners) fn(id);
  }
}
