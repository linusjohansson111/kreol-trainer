/**
 * Media in IndexedDB, so it survives a reload and plays offline: own recordings ("files", keyed by
 * clip id), and Library downloads ("library") and their transcripts ("transcripts"), keyed by
 * Library item id.
 */
const DB = "kreol-media";
export type MediaStore = "files" | "library" | "transcripts";
const STORES: MediaStore[] = ["files", "library", "transcripts"];

let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 2);
      req.onupgradeneeded = () => {
        for (const s of STORES)
          if (!req.result.objectStoreNames.contains(s))
            req.result.createObjectStore(s);
      };
      req.onsuccess = () => {
        const db = req.result;
        // A newer version of the app wants to upgrade the database: let it.
        db.onversionchange = () => {
          db.close();
          dbp = null;
        };
        resolve(db);
      };
      req.onerror = () => reject(req.error);
    });
    dbp.catch(() => {
      dbp = null;
    });
  }
  return dbp;
}

async function tx<T>(
  store: MediaStore,
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest,
): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => resolve(req.result as T);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export async function putMedia(
  id: string,
  value: unknown,
  store: MediaStore = "files",
): Promise<void> {
  // Ask the browser not to evict media under storage pressure (best effort).
  void navigator.storage?.persist?.().catch(() => false);
  await tx(store, "readwrite", (s) => s.put(value, id));
}

export async function getMedia<T = Blob>(
  id: string,
  store: MediaStore = "files",
): Promise<T | undefined> {
  try {
    return await tx<T | undefined>(store, "readonly", (s) => s.get(id));
  } catch {
    return undefined;
  }
}

export async function deleteMedia(
  id: string,
  store: MediaStore = "files",
): Promise<void> {
  try {
    await tx(store, "readwrite", (s) => s.delete(id));
  } catch {
    /* nothing stored */
  }
}

export async function mediaIds(store: MediaStore = "files"): Promise<string[]> {
  try {
    return (
      await tx<IDBValidKey[]>(store, "readonly", (s) => s.getAllKeys())
    ).map(String);
  } catch {
    return [];
  }
}
