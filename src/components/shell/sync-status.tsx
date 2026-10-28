'use client';
import * as React from 'react';
import { Cloud, CloudOff, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { subscribeQueue, pendingCount, flushQueue } from '@/lib/offline/queue';

/** Always visible: collectors work in places with no signal and need to know nothing is lost. */
export function SyncStatus() {
  const [online, setOnline] = React.useState(true);
  const [pending, setPending] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  const [slow, setSlow] = React.useState(false);

  React.useEffect(() => {
    setOnline(navigator.onLine);
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    // Chrome and Android tell us when the connection is poor. Elsewhere this stays quiet.
    const conn = (navigator as Navigator & { connection?: EventTarget & { effectiveType?: string; saveData?: boolean } }).connection;
    const judge = () => setSlow(!!conn && (/(^|-)2g$/.test(conn.effectiveType ?? '') || !!conn.saveData));
    judge(); conn?.addEventListener?.('change', judge);
    const refresh = () => pendingCount().then(setPending).catch(() => {});
    refresh();
    const unsub = subscribeQueue(refresh);
    return () => { conn?.removeEventListener?.('change', judge); window.removeEventListener('online', on); window.removeEventListener('offline', off); unsub(); };
  }, []);

  const label = !online ? (pending ? `Offline, ${pending} waiting to sync` : 'Offline') : pending ? `${pending} waiting to sync${slow ? ' (slow connection)' : ''}` : slow ? 'Slow connection' : 'All synced';
  const Icon = !online ? CloudOff : busy ? RefreshCw : Cloud;
  return (
    <button type="button" disabled={!online || !pending || busy}
      onClick={async () => { setBusy(true); try { await flushQueue(); } finally { setBusy(false); } }}
      className={cn('inline-flex h-8 shrink-0 items-center gap-2 whitespace-nowrap rounded border px-2.5 text-sm', !online || slow ? 'border-warn/50 bg-warn-soft text-warn' : pending ? 'border-info/40 bg-info-soft text-info' : 'border-line text-muted')}
      aria-label={label} title={pending && online ? 'Sync now' : undefined}>
      <Icon className={cn('size-4', busy && 'animate-spin')} aria-hidden />
      <span className="hidden lg:inline">{label}</span>
    </button>
  );
}
