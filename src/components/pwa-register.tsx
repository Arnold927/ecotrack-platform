'use client';
import * as React from 'react';
import { usePathname } from 'next/navigation';
import { flushQueue } from '@/lib/offline/queue';

/** Asks the service worker to forget cached pages. Called on sign-out and whenever the sign-in page shows. */
export function forgetCachedPages() {
  try { localStorage.removeItem('et_warm'); } catch { /* private mode */ }
  try { navigator.serviceWorker?.controller?.postMessage({ type: 'signed-out' }); } catch { /* no service worker */ }
}

/** Pages anyone can open without signing in: nothing to save ahead of time there. */
const isPublicPath = (p: string) => p === '/' || /^\/(login|forgot|request-access|offline|verify|reset|invite|help|privacy|terms)(\/|$)/.test(p);

/** Save this person's field pages ahead of time (their menu, and their routes for today and tomorrow), at most twice a day per device. */
async function warmPages() {
  try {
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    // Not on data saver or a very slow connection: the person did not ask for the extra downloads.
    if (conn?.saveData || /(^|-)2g$/.test(conn?.effectiveType ?? '') || !navigator.onLine) return;
    const stamp = localStorage.getItem('et_warm');
    if (stamp && Date.now() - Number(stamp) < 12 * 3600 * 1000) return;
    const r = await fetch('/api/offline/pages', { cache: 'no-store', signal: AbortSignal.timeout(15000) });
    if (!r.ok) return; // signed out
    const { pages } = (await r.json()) as { pages: string[] };
    const reg = await navigator.serviceWorker.ready;
    reg.active?.postMessage({ type: 'warm', urls: pages });
    localStorage.setItem('et_warm', String(Date.now()));
  } catch { /* a convenience, never an error */ }
}

export function PwaRegister() {
  const path = usePathname();
  React.useEffect(() => { if (path === '/login') forgetCachedPages(); }, [path]);
  React.useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    if (process.env.NODE_ENV === 'production') navigator.serviceWorker.register('/sw.js').catch(() => {});
    const onMsg = (e: MessageEvent) => { if (e.data?.type === 'flush') void flushQueue(); };
    navigator.serviceWorker.addEventListener('message', onMsg);
    void flushQueue();
    return () => navigator.serviceWorker.removeEventListener('message', onMsg);
  }, []);
  // Runs after sign-in too, because the layout stays mounted when the sign-in page moves on to the app.
  React.useEffect(() => {
    if (!('serviceWorker' in navigator) || process.env.NODE_ENV !== 'production' || isPublicPath(path)) return;
    const idle = (window as Window & { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (n: number) => void }).requestIdleCallback;
    const t = idle ? idle(() => void warmPages(), { timeout: 8000 }) : window.setTimeout(() => void warmPages(), 4000);
    return () => { if (!idle) clearTimeout(t as number); };
  }, [path]);
  return null;
}
