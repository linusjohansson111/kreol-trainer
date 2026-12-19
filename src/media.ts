/**
 * Library downloads in IndexedDB, so they survive a reload and play offline: the audio
 * ("library") and its transcript ("transcripts"), keyed by Library item id.
 */
const DB = "kreol-media";
export type MediaStore = "library" | "transcripts";
const STORES: MediaStore[] = ["library", "transcripts"];

let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 3);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const s of STORES)
          if (!db.objectStoreNames.contains(s)) db.createObjectStore(s);
        // Version 3: own recordings ("files") are gone, along with the audio they held.
        if (db.objectStoreNames.contains("files"))
          db.deleteObjectStore("files");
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
  store: MediaStore,
): Promise<void> {
  // Ask the browser not to evict media under storage pressure (best effort).
  void navigator.storage?.persist?.().catch(() => false);
  await tx(store, "readwrite", (s) => s.put(value, id));
}

/** The stored value, or undefined when there is none. Throws when the read fails. */
export function getMedia<T = Blob>(
  id: string,
  store: MediaStore,
): Promise<T | undefined> {
  return tx<T | undefined>(store, "readonly", (s) => s.get(id));
}

export async function deleteMedia(
  id: string,
  store: MediaStore,
): Promise<void> {
  try {
    await tx(store, "readwrite", (s) => s.delete(id));
  } catch {
    /* nothing stored */
  }
}

export async function mediaIds(store: MediaStore): Promise<string[]> {
  try {
    return (
      await tx<IDBValidKey[]>(store, "readonly", (s) => s.getAllKeys())
    ).map(String);
  } catch {
    return [];
  }
}
