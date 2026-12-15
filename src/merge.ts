/** Synced collections, each a map of record key to timestamped record. */
export const COLLECTIONS = ["srs", "cards", "gloss", "clips", "meta"] as const;
export type CollectionName = (typeof COLLECTIONS)[number];

/** Every synced record carries `updatedAt` (ms epoch). A deletion is a tombstone. */
export type SyncRecord = { updatedAt: number; deleted?: true } & Record<
  string,
  unknown
>;
export type RecordSet = Record<CollectionName, Record<string, SyncRecord>>;

export function emptySet(): RecordSet {
  return { srs: {}, cards: {}, gloss: {}, clips: {}, meta: {} };
}

/** Last-write-wins between two versions of one record; ties resolve the same way on every device. */
export function newer(
  a: SyncRecord | undefined,
  b: SyncRecord | undefined,
): SyncRecord | undefined {
  if (!a) return b;
  if (!b) return a;
  const ta = a.updatedAt || 0;
  const tb = b.updatedAt || 0;
  if (ta !== tb) return tb > ta ? b : a;
  return JSON.stringify(b) > JSON.stringify(a) ? b : a;
}

export interface MergeResult {
  merged: RecordSet;
  /** The local set lacks something the merge kept. */
  localChanged: boolean;
  /** The remote set lacks something the merge kept. */
  remoteChanged: boolean;
}

/** Merges two record sets per record by `updatedAt`, keeping tombstones. */
export function mergeSets(
  local: Partial<RecordSet>,
  remote: Partial<RecordSet>,
): MergeResult {
  const merged = emptySet();
  let localChanged = false;
  let remoteChanged = false;
  for (const col of COLLECTIONS) {
    const l = local[col] ?? {};
    const r = remote[col] ?? {};
    for (const key of new Set([...Object.keys(l), ...Object.keys(r)])) {
      const win = newer(l[key], r[key]) as SyncRecord;
      merged[col][key] = win;
      if (win !== l[key] && !same(win, l[key])) localChanged = true;
      if (win !== r[key] && !same(win, r[key])) remoteChanged = true;
    }
  }
  return { merged, localChanged, remoteChanged };
}

function same(a: SyncRecord | undefined, b: SyncRecord | undefined): boolean {
  return !!a && !!b && JSON.stringify(a) === JSON.stringify(b);
}
