import {
  COLLECTIONS,
  type CollectionName,
  emptySet,
  newer,
  type RecordSet,
  type SyncRecord,
} from "./merge";

const PREFIX = "kreol.";

type Listener = (origin: "local" | "remote") => void;

/**
 * Timestamped records in localStorage, the source of truth on the device. Every write stamps
 * `updatedAt`; deletes leave tombstones so they sync.
 */
export class Store {
  private data: RecordSet = emptySet();
  private listeners = new Set<Listener>();

  constructor(private storage: Storage | null = safeStorage()) {
    for (const col of COLLECTIONS) {
      try {
        const v = this.storage?.getItem(PREFIX + col);
        if (v) this.data[col] = JSON.parse(v);
      } catch {
        /* corrupt or unavailable: start empty */
      }
    }
  }

  /**
   * Another tab of the app wrote a collection (a `storage` event): merge its records in, newest
   * wins, and write back if this tab had newer ones so neither tab's edits are lost.
   */
  absorb(key: string | null, value: string | null): void {
    const col = key?.startsWith(PREFIX)
      ? (key.slice(PREFIX.length) as CollectionName)
      : null;
    if (!col || !COLLECTIONS.includes(col) || !value) return;
    let theirs: Record<string, SyncRecord>;
    try {
      theirs = JSON.parse(value);
    } catch {
      return;
    }
    const mine = this.data[col];
    let changed = false;
    for (const [k, r] of Object.entries(theirs))
      if (newer(mine[k], r) !== mine[k]) {
        mine[k] = r;
        changed = true;
      }
    const ahead = Object.keys(mine).some((k) => {
      const t = theirs[k];
      return (
        !t ||
        (newer(t, mine[k]) === mine[k] &&
          JSON.stringify(t) !== JSON.stringify(mine[k]))
      );
    });
    if (ahead) this.save(col);
    if (changed) this.emit("remote");
  }

  /** A live (not deleted) record, without its sync fields. */
  get<T>(col: CollectionName, key: string): T | undefined {
    const r = this.data[col][key];
    return r && !r.deleted ? (r as unknown as T) : undefined;
  }

  /** All live records of a collection. */
  all<T>(col: CollectionName): Record<string, T> {
    const out: Record<string, T> = {};
    for (const [k, r] of Object.entries(this.data[col]))
      if (!r.deleted) out[k] = r as unknown as T;
    return out;
  }

  put(col: CollectionName, key: string, val: object): void {
    const rest = { ...val } as Record<string, unknown>;
    delete rest.updatedAt;
    delete rest.deleted;
    this.data[col][key] = { ...rest, updatedAt: this.stamp(col, key) };
    this.save(col);
    this.emit("local");
  }

  del(col: CollectionName, key: string): void {
    this.delMany(col, [key]);
  }

  delMany(col: CollectionName, keys: string[]): void {
    let any = false;
    for (const key of keys) {
      const r = this.data[col][key];
      if (!r || r.deleted) continue;
      this.data[col][key] = { deleted: true, updatedAt: this.stamp(col, key) };
      any = true;
    }
    if (!any) return;
    this.save(col);
    this.emit("local");
  }

  /** Every record, tombstones included, for syncing. */
  snapshot(): RecordSet {
    return structuredClone(this.data);
  }

  /** Replaces the records with a merged set from sync. */
  replace(set: RecordSet): void {
    this.data = structuredClone(set);
    for (const col of COLLECTIONS) this.save(col);
    this.emit("remote");
  }

  onChange(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Now, but always later than the record's last write, so a local edit wins over itself. */
  private stamp(col: CollectionName, key: string): number {
    const prev = this.data[col][key]?.updatedAt ?? 0;
    return Math.max(Date.now(), prev + 1);
  }

  private save(col: CollectionName): void {
    try {
      this.storage?.setItem(PREFIX + col, JSON.stringify(this.data[col]));
    } catch {
      /* quota or private mode: keep working in memory */
    }
  }

  private emit(origin: "local" | "remote"): void {
    for (const fn of this.listeners) fn(origin);
  }
}

/** Device-only settings that never sync: the GitHub token, the gist id, the last sync result. */
export interface LocalState {
  token?: string;
  gistId?: string;
  lastSync?: { at: number; ok: boolean; error?: string };
}

export function loadLocal(storage = safeStorage()): LocalState {
  try {
    return JSON.parse(storage?.getItem(`${PREFIX}device`) || "{}");
  } catch {
    return {};
  }
}

export function saveLocal(s: LocalState, storage = safeStorage()): void {
  try {
    storage?.setItem(`${PREFIX}device`, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

function safeStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export type { SyncRecord };
