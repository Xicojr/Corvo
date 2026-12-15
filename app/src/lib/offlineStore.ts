/**
 * Local IndexedDB storage for offline-first reading and queued write synchronization.
 * Stores API GET snapshots in `cache` and pending offline mutations in `queue`.
 */

const DB_NAME = "corvo_offline_db";
const DB_VERSION = 1;
const CACHE_STORE = "cache";
const QUEUE_STORE = "queue";

export interface QueuedMutation {
  id?: number;
  path: string;
  method: string;
  body: string | null;
  createdAt: string;
}

interface CacheEntry<T = unknown> {
  key: string;
  data: T;
  updatedAt: string;
}

function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== "undefined";
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isIndexedDbAvailable()) {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(CACHE_STORE)) {
        db.createObjectStore(CACHE_STORE, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(QUEUE_STORE)) {
        db.createObjectStore(QUEUE_STORE, {
          keyPath: "id",
          autoIncrement: true,
        });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function cacheSet<T>(key: string, data: T): Promise<void> {
  if (!isIndexedDbAvailable()) {
    return;
  }
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CACHE_STORE, "readwrite");
      const entry: CacheEntry<T> = {
        key,
        data,
        updatedAt: new Date().toISOString(),
      };
      tx.objectStore(CACHE_STORE).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore storage quota or private-mode errors gracefully
  }
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  if (!isIndexedDbAvailable()) {
    return null;
  }
  try {
    const db = await openDb();
    const entry = await new Promise<CacheEntry<T> | undefined>(
      (resolve, reject) => {
        const tx = db.transaction(CACHE_STORE, "readonly");
        const req = tx.objectStore(CACHE_STORE).get(key);
        req.onsuccess = () => resolve(req.result as CacheEntry<T> | undefined);
        req.onerror = () => reject(req.error);
      },
    );
    db.close();
    return entry ? entry.data : null;
  } catch {
    return null;
  }
}

export async function enqueueMutation(
  mutation: Omit<QueuedMutation, "id" | "createdAt">,
): Promise<number> {
  const db = await openDb();
  const id = await new Promise<number>((resolve, reject) => {
    const tx = db.transaction(QUEUE_STORE, "readwrite");
    const req = tx.objectStore(QUEUE_STORE).add({
      ...mutation,
      createdAt: new Date().toISOString(),
    });
    req.onsuccess = () => resolve(Number(req.result));
    req.onerror = () => reject(req.error);
  });
  db.close();
  window.dispatchEvent(new Event("corvo:queue-changed"));
  return id;
}

export async function listQueuedMutations(): Promise<QueuedMutation[]> {
  if (!isIndexedDbAvailable()) {
    return [];
  }
  try {
    const db = await openDb();
    const items = await new Promise<QueuedMutation[]>((resolve, reject) => {
      const tx = db.transaction(QUEUE_STORE, "readonly");
      const req = tx.objectStore(QUEUE_STORE).getAll();
      req.onsuccess = () => resolve((req.result as QueuedMutation[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return items.sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
  } catch {
    return [];
  }
}

export async function removeQueuedMutation(id: number): Promise<void> {
  if (!isIndexedDbAvailable()) {
    return;
  }
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(QUEUE_STORE, "readwrite");
    tx.objectStore(QUEUE_STORE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  window.dispatchEvent(new Event("corvo:queue-changed"));
}

export async function getQueuedMutationsCount(): Promise<number> {
  const items = await listQueuedMutations();
  return items.length;
}
