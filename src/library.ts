/**
 * The Listen Library: recordings in the user's second private gist, "Kreol trainer media".
 * The gist is found by listing gists with the sync token; its files are read from
 * gist.githubusercontent.com, never through `GET /gists/<id>` (which returns every file's content).
 * Only recordings Claude has reviewed are listed, and only a version 2 transcript plays
 * (`specs/listen-play-only.md`). Downloads and their transcripts stay on the device (IndexedDB);
 * nothing about the Library syncs.
 */
import { deleteMedia, getMedia, mediaIds, putMedia } from "./media";
import { loadLocal } from "./store";
import type { Line, Word } from "./subs";
import { findGist, SyncError } from "./sync";

export const MEDIA_GIST = "Kreol trainer media";
const RAW = "https://gist.githubusercontent.com";
const INDEX = "index.json";
const CACHE = "kreol.library";

export type Source = "paradisec" | "soundcloud" | "allo-maurice" | "added";

/** One reviewed recording in the media gist's index.json. */
export interface LibItem {
  id: string;
  title: string;
  source: Source;
  date: string;
  durationSec: number;
  audio: string;
  bytes: number;
  transcript: string;
  /** "" when the index gives none. */
  credit: string;
}

/** Source filter names, in display order. */
export const SOURCES: Record<Source, string> = {
  paradisec: "Corpus",
  soundcloud: "Enquête en Direct",
  "allo-maurice": "Allô Maurice",
  added: "Added",
};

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

/** A reviewed item, or null for anything else (any other status, or a bad field). */
function toItem(x: unknown): LibItem | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  if (o.status !== "reviewed") return null;
  const id = typeof o.id === "string" && FILE.test(o.id) ? o.id : null;
  const title = str(o.title);
  const credit =
    o.credit == null
      ? ""
      : typeof o.credit === "string"
        ? o.credit.trim()
        : null;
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
  const transcript = file(o.transcript, ".json");
  if (
    !id ||
    !title ||
    credit == null ||
    !source ||
    !date ||
    durationSec == null ||
    bytes == null ||
    !audio ||
    !transcript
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
    credit,
  };
}

/**
 * The reviewed items of an index.json, newest first. Items of any other status (or none) and bad
 * items are skipped, unknown fields dropped.
 */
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

/** A timed span: both times set, ending after it starts (or, with `empty`, at it). */
function span(
  o: Record<string, unknown>,
  empty = false,
): { t0: number; t1: number } | null {
  const t0 = time(o.t0);
  const t1 = time(o.t1);
  return t0 != null && t1 != null && (t1 > t0 || (empty && t1 === t0))
    ? { t0, t1 }
    : null;
}

/**
 * A word to show. One the aligner gave no length still shows (it's just never the word being
 * said), and one with no meaning shows "?" when tapped, so a sentence never loses a word.
 */
function toWord(x: unknown): Word | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  const t = span(o, true);
  const w = str(o.w)?.replace(/\s+/g, " ");
  const en = str(o.en)?.replace(/\s+/g, " ") ?? "?";
  return t && w ? { ...t, w, en, fr: o.fr === true } : null;
}

function toLine(x: unknown): Line | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  const t = span(o);
  if (!t || !Array.isArray(o.words)) return null;
  const words: Word[] = [];
  for (const w of o.words) {
    const word = toWord(w);
    if (word) words.push(word);
  }
  return words.length
    ? { ...t, words: words.sort((a, b) => a.t0 - b.t0) }
    : null;
}

/**
 * A version 2 `<id>.lines.json`'s lines in start order, or null for any other version: nothing
 * else may play. Bad lines and words are skipped.
 */
export function parseTranscript(data: unknown): Line[] | null {
  const d = data as { version?: unknown; lines?: unknown } | null;
  if (d?.version !== 2 || !Array.isArray(d.lines)) return null;
  const out: Line[] = [];
  for (const x of d.lines) {
    const l = toLine(x);
    if (l) out.push(l);
  }
  return out.sort((a, b) => a.t0 - b.t0);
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

/** The media gist and its reviewed items, or null when there is no media gist. */
export async function loadIndex(
  token: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ gist: MediaGist; items: LibItem[] } | null> {
  const gist = await findMediaGist(token, fetchFn);
  if (!gist) return null;
  return { gist, items: parseIndex(await rawJson(gist, INDEX, fetchFn)) };
}

/** The item's transcript lines, or null when it isn't a version 2 transcript. */
export async function fetchTranscript(
  g: MediaGist,
  item: LibItem,
  fetchFn: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<Line[] | null> {
  return parseTranscript(await rawJson(g, item.transcript, fetchFn, signal));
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

// ---------- the Library on this device ----------

/** A downloaded item's transcript, saved with its audio. `file` and `bytes` say which version. */
interface Cached {
  file: string;
  bytes: number;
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
    // Saved as the index it came from, so the cache is parsed by the same rules.
    globalThis.localStorage?.setItem(
      CACHE,
      JSON.stringify({
        gist: d.gist,
        items: d.items.map((i) => ({ ...i, status: "reviewed" })),
      }),
    );
  } catch {
    /* quota or private mode */
  }
}

const NO_TOKEN =
  "Add your GitHub token in Settings to see the recordings in your media gist.";
const NEWER =
  "This recording needs a newer version of the app. It's hidden until the app updates.";

/** Which version of an item a download or a failed transcript belongs to. */
const version = (i: LibItem) => `${i.id}|${i.transcript}|${i.bytes}`;

/**
 * The index (cached on the device, refreshed when Listen opens), downloads in progress and the
 * downloaded items. Listeners get an item id when only that item's download progressed.
 * Constructing it clears the device of downloads the Library no longer lists.
 */
export class Library {
  private all: LibItem[];
  gist: MediaGist | null;
  /** What went wrong on the last refresh, if anything. */
  error: LibraryError | null = null;
  /** The last refresh found no media gist. */
  missing = false;
  downloaded = new Set<string>();
  progress = new Map<string, { got: number; total: number }>();
  /** Item versions whose transcript this app can't play (an unknown version): hidden. */
  private unplayable = new Set<string>();
  private aborts = new Map<string, AbortController>();
  private refreshing: Promise<void> | null = null;
  private listeners = new Set<(id?: string) => void>();
  /** Settles once `downloaded` holds what IndexedDB has. */
  readonly ready: Promise<void>;
  /** Settles once the launch's clean-up of stale downloads is done. */
  readonly pruned: Promise<void>;

  constructor(
    private token: () => string | undefined = () => loadLocal().token,
    private fetchFn: typeof fetch = (i, init) => fetch(i, init),
  ) {
    const c = loadCache();
    this.all = c.items;
    this.gist = c.gist;
    this.ready = mediaIds("library").then((ids) => {
      for (const id of ids) this.downloaded.add(id);
      this.emit();
    });
    this.pruned = this.prune();
  }

  /** The listed items: reviewed, and not known to be unplayable here. */
  get items(): LibItem[] {
    return this.unplayable.size
      ? this.all.filter((i) => !this.unplayable.has(version(i)))
      : this.all;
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
      this.all = got?.items ?? [];
      // No media gist (say, a token from another account): show nothing, but keep the saved
      // list and the downloads, so an index that was really read is what clears the device.
      if (got) {
        saveCache({ gist: this.gist, items: this.all });
        await this.prune();
      }
    } catch (e) {
      this.error =
        e instanceof LibraryError
          ? e
          : new LibraryError("The Library couldn't load.");
    }
    this.emit();
  }

  /**
   * Deletes the downloads (audio and transcript) of items that aren't listed, or whose listed
   * version differs from the one on the device (the gist's audio was replaced).
   */
  private async prune(): Promise<void> {
    await this.ready;
    const ids = new Set([
      ...(await mediaIds("library")),
      ...(await mediaIds("transcripts")),
    ]);
    try {
      for (const id of ids) {
        if (this.progress.has(id)) continue;
        const it = this.item(id);
        const t = await getMedia<Cached>(id, "transcripts");
        if (!it || !t || t.file !== it.transcript || t.bytes !== it.bytes)
          await this.remove(id);
      }
    } catch {
      /* the device's storage couldn't be read: keep everything until the next launch */
    }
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
      if (!lines) {
        this.unplayable.add(version(item));
        throw new LibraryError(NEWER);
      }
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
      const t: Cached = { file: item.transcript, bytes: item.bytes, lines };
      await putMedia(item.id, t, "transcripts");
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
   * A downloaded item's audio and transcript, or null (and the download is dropped) when the
   * device doesn't hold this version of it. Throws when the device's storage can't be read.
   */
  async open(item: LibItem): Promise<{ blob: Blob; lines: Line[] } | null> {
    const blob = await getMedia<Blob>(item.id, "library");
    const t = await getMedia<Cached>(item.id, "transcripts");
    if (
      !blob ||
      !t ||
      t.file !== item.transcript ||
      t.bytes !== item.bytes ||
      !Array.isArray(t.lines)
    ) {
      await this.remove(item.id);
      return null;
    }
    return { blob, lines: t.lines };
  }

  private emit(id?: string): void {
    for (const fn of this.listeners) fn(id);
  }
}
