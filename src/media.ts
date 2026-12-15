/** Listen media files in IndexedDB, keyed by clip id, so recordings survive a reload. */
const DB = "kreol-media";
const STORE = "files";

let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    dbp.catch(() => {
      dbp = null;
    });
  }
  return dbp;
}

async function tx<T>(
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest,
): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(req.result as T);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export async function putMedia(id: string, file: Blob): Promise<void> {
  // Ask the browser not to evict media under storage pressure (best effort).
  void navigator.storage?.persist?.().catch(() => false);
  await tx("readwrite", (s) => s.put(file, id));
}

export async function getMedia(id: string): Promise<Blob | undefined> {
  try {
    return await tx<Blob | undefined>("readonly", (s) => s.get(id));
  } catch {
    return undefined;
  }
}

export async function deleteMedia(id: string): Promise<void> {
  try {
    await tx("readwrite", (s) => s.delete(id));
  } catch {
    /* nothing stored */
  }
}

export async function mediaIds(): Promise<string[]> {
  try {
    return (await tx<IDBValidKey[]>("readonly", (s) => s.getAllKeys())).map(
      String,
    );
  } catch {
    return [];
  }
}
