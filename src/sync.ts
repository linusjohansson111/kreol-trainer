import { emptySet, mergeSets, type RecordSet } from "./merge";
import { type LocalState, loadLocal, type Store, saveLocal } from "./store";

export const SYNC_FILE = "kreol-trainer-sync.json";
const API = "https://api.github.com";

interface SyncDoc {
  version: 1;
  collections: RecordSet;
}

export interface Gist {
  id: string;
  description?: string | null;
  owner?: { login: string } | null;
  files: Record<
    string,
    { content?: string; truncated?: boolean; raw_url?: string } | null
  >;
}

export class SyncError extends Error {
  constructor(
    message: string,
    readonly status = 0,
  ) {
    super(message);
  }
}

/** Calls the GitHub REST API with the user's token. */
export async function gh<T>(
  token: string,
  path: string,
  init: { method?: string; body?: unknown } = {},
  fetchFn: typeof fetch = fetch,
): Promise<T> {
  let r: Response;
  try {
    r = await fetchFn(API + path, {
      method: init.method ?? "GET",
      cache: "no-store",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new SyncError("Can't reach GitHub. Check the connection.");
  }
  if (r.status === 401)
    throw new SyncError(
      "GitHub rejected the token. Paste a new one with the gist scope.",
      401,
    );
  if (r.status === 403 || r.status === 404) {
    throw new SyncError(
      r.status === 404
        ? "Gist not found."
        : "The token can't use gists. Give it the gist scope.",
      r.status,
    );
  }
  if (!r.ok) throw new SyncError(`GitHub answered ${r.status}.`, r.status);
  return (await r.json()) as T;
}

/** Reads the sync document out of a gist, following raw_url when GitHub truncates it. */
async function readDoc(gist: Gist, fetchFn: typeof fetch): Promise<RecordSet> {
  const f = gist.files[SYNC_FILE];
  if (!f) return emptySet();
  let text = f.content ?? "";
  if (f.truncated && f.raw_url) {
    try {
      text = await (await fetchFn(f.raw_url, { cache: "no-store" })).text();
    } catch {
      throw new SyncError("Can't reach GitHub. Check the connection.");
    }
  }
  if (!text.trim()) return emptySet();
  let doc: Partial<SyncDoc>;
  try {
    doc = JSON.parse(text);
  } catch {
    throw new SyncError(`The gist's ${SYNC_FILE} isn't valid JSON.`);
  }
  return { ...emptySet(), ...(doc.collections ?? {}) };
}

function docText(set: RecordSet): string {
  const doc: SyncDoc = { version: 1, collections: set };
  return JSON.stringify(doc);
}

/**
 * Finds one of the user's gists by listing them. The list has file names but no contents, so it
 * stays small even when a gist holds large files.
 */
export async function findGist(
  token: string,
  match: (g: Gist) => boolean,
  fetchFn: typeof fetch = fetch,
): Promise<Gist | null> {
  for (let page = 1; page <= 30; page++) {
    const list = await gh<Gist[]>(
      token,
      `/gists?per_page=100&page=${page}`,
      {},
      fetchFn,
    );
    const hit = list.find(match);
    if (hit) return hit;
    if (list.length < 100) return null;
  }
  return null;
}

/**
 * One sync round: read the gist (finding or creating it), merge last-write-wins per record,
 * store what's new locally and push what's new remotely.
 */
export async function syncOnce(
  store: Store,
  local: LocalState,
  fetchFn: typeof fetch = fetch,
): Promise<{ gistId: string; changedLocal: boolean }> {
  const token = local.token;
  if (!token) throw new SyncError("No token.");
  let gist: Gist | null = null;
  if (local.gistId) {
    try {
      gist = await gh<Gist>(token, `/gists/${local.gistId}`, {}, fetchFn);
      if (!gist.files?.[SYNC_FILE]) gist = null;
    } catch (e) {
      if (!(e instanceof SyncError && e.status === 404)) throw e;
    }
  }
  if (!gist) {
    const hit = await findGist(
      token,
      (g) => !!g.files && SYNC_FILE in g.files,
      fetchFn,
    );
    if (hit) gist = await gh<Gist>(token, `/gists/${hit.id}`, {}, fetchFn);
  }
  const remote = gist ? await readDoc(gist, fetchFn) : null;
  // Merge against the store as it is now, with no await in between, so edits made while the
  // request was in flight are kept.
  const { merged, localChanged, remoteChanged } = mergeSets(
    store.snapshot(),
    remote ?? emptySet(),
  );
  if (localChanged) store.replace(merged);
  if (!gist) {
    const made = await gh<Gist>(
      token,
      "/gists",
      {
        method: "POST",
        body: {
          description: "Kreol Morisien trainer sync",
          public: false,
          files: { [SYNC_FILE]: { content: docText(merged) } },
        },
      },
      fetchFn,
    );
    return { gistId: made.id, changedLocal: localChanged };
  }
  if (remoteChanged) {
    await gh(
      token,
      `/gists/${gist.id}`,
      {
        method: "PATCH",
        body: { files: { [SYNC_FILE]: { content: docText(merged) } } },
      },
      fetchFn,
    );
  }
  return { gistId: gist.id, changedLocal: localChanged };
}

/**
 * Runs sync in the background: on launch, on return to the foreground, and a few seconds after
 * local changes. Failures are recorded for Settings and never block study.
 */
export class Syncer {
  private running = false;
  private again = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private listeners = new Set<() => void>();

  constructor(
    private store: Store,
    private delay = 3000,
  ) {
    store.onChange((origin) => {
      if (origin === "local") this.schedule();
    });
  }

  get state(): LocalState {
    return loadLocal();
  }

  get syncing(): boolean {
    return this.running;
  }

  setToken(token: string): void {
    const s = loadLocal();
    const t = token.trim();
    saveLocal(t ? { token: t } : {});
    if (s.token !== t) this.notify();
    if (t) void this.now();
  }

  onStatus(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  schedule(): void {
    if (!loadLocal().token) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.now(), this.delay);
  }

  async now(): Promise<void> {
    const local = loadLocal();
    if (!local.token) return;
    if (this.running) {
      this.again = true;
      return;
    }
    clearTimeout(this.timer);
    this.running = true;
    this.notify();
    try {
      const { gistId } = await syncOnce(this.store, local);
      saveLocal({
        ...loadLocal(),
        gistId,
        lastSync: { at: Date.now(), ok: true },
      });
    } catch (e) {
      const error =
        e instanceof SyncError ? e.message : "Sync failed unexpectedly.";
      saveLocal({
        ...loadLocal(),
        lastSync: { at: Date.now(), ok: false, error },
      });
    } finally {
      this.running = false;
      this.notify();
      if (this.again) {
        this.again = false;
        this.schedule();
      }
    }
  }

  private notify(): void {
    for (const fn of this.listeners) fn();
  }
}
