/**
 * Offline queue for field capture. Records are written to IndexedDB first, then sent to /api/sync.
 * Each record carries a clientRef so the server can accept the same record twice without duplicating it.
 */
export type QueuedCollection = {
  clientRef: string;
  kind: 'collection';
  payload: Record<string, unknown>;
  queuedAt: string;
  attempts: number;
  error?: string;
};

const DB = 'ecotrack-offline';
const STORE = 'queue';
const listeners = new Set<() => void>();
export const subscribeQueue = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const notify = () => listeners.forEach((l) => l());

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'clientRef' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
const tx = async <T,>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, mode); const rq = fn(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); res(rq.result); };
    t.onerror = () => { db.close(); rej(t.error); };
  });
};

export async function enqueue(item: Omit<QueuedCollection, 'queuedAt' | 'attempts'>) {
  await tx('readwrite', (s) => s.put({ ...item, queuedAt: new Date().toISOString(), attempts: 0 }));
  notify();
  if (navigator.onLine) void flushQueue(); else void requestBackgroundSync();
}
export const listQueue = () => tx<QueuedCollection[]>('readonly', (s) => s.getAll());
export const pendingCount = () => tx<number>('readonly', (s) => s.count());
const remove = (ref: string) => tx('readwrite', (s) => s.delete(ref));

let flushing = false;
export const discard = async (ref: string) => { await remove(ref); notify(); };

export async function flushQueue(): Promise<{ sent: number; failed: number }> {
  if (flushing || typeof indexedDB === 'undefined') return { sent: 0, failed: 0 };
  flushing = true;
  let sent = 0, failed = 0;
  try {
    const items = await listQueue();
    for (const it of items) {
      try {
        const r = await fetch('/api/sync/collections', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clientRef: it.clientRef, ...it.payload }) });
        if (r.ok) {
          const body = await r.json().catch(() => ({}));
          await remove(it.clientRef); sent++;
          window.dispatchEvent(new CustomEvent('et:synced', { detail: { clientRef: it.clientRef, ...body } }));
        }
        else if (r.status >= 400 && r.status < 500 && r.status !== 401) {
          // Rejected for a reason retrying will not fix: keep it visible with the reason.
          const body = await r.json().catch(() => ({}));
          await tx('readwrite', (s) => s.put({ ...it, attempts: it.attempts + 1, error: body?.error ?? `Rejected (${r.status})` }));
          failed++;
        } else failed++;
      } catch { failed++; break; }
    }
  } finally { flushing = false; notify(); }
  return { sent, failed };
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => void flushQueue());
}

/** Tell the service worker to wake us when the connection returns, even if the tab is closed. */
export async function requestBackgroundSync() {
  try {
    const reg = await navigator.serviceWorker?.ready;
    // @ts-expect-error Background Sync is not in the DOM lib yet
    await reg?.sync?.register('ecotrack-flush');
  } catch { /* not supported: the online event and page load still flush */ }
}
