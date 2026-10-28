'use client';
import * as React from 'react';

const LABEL: Record<string, string> = { collect: 'Collect', collections: 'Collections', facilities: 'Facilities', routes: 'Routes', bins: 'Smart bins', community: 'Your neighbourhood', portal: 'Your account' };

/** What this phone has saved, read from the service worker's own store, so the person can pick something that will open. */
export function SavedPages() {
  const [paths, setPaths] = React.useState<string[] | null>(null);
  React.useEffect(() => {
    let off = false;
    (async () => {
      try {
        const keys = await caches.keys(); const found = new Set<string>();
        for (const k of keys.filter((x) => x.startsWith('ecotrack-pages-'))) { const c = await caches.open(k); for (const r of await c.keys()) found.add(new URL(r.url).pathname); }
        if (!off) setPaths([...found].sort());
      } catch { if (!off) setPaths([]); }
    })();
    return () => { off = true; };
  }, []);
  if (!paths) return null;
  if (!paths.length) return <p className="text-sm text-muted">Nothing else is saved on this phone yet. Open the pages you need while you have signal and they will be here next time.</p>;
  const top = paths.filter((p) => p.split('/').length === 2 && p !== '/help');
  const guide = paths.includes('/help/field');
  const detail = paths.length - top.length - (guide ? 1 : 0) - (paths.includes('/help') ? 1 : 0);
  return (
    <div className="grid gap-2 text-sm">
      <p className="text-muted">Saved on this phone:</p>
      <ul className="grid gap-1">{top.map((p) => <li key={p}><a href={p} className="font-medium text-primary underline underline-offset-4 dark:text-ink">{LABEL[p.slice(1)] ?? p}</a></li>)}{guide && <li><a href="/help/field" className="font-medium text-primary underline underline-offset-4 dark:text-ink">Field guide: working with no signal</a></li>}</ul>
      {detail > 0 && <p className="text-muted">and {detail} more page{detail === 1 ? '' : 's'} you opened recently, such as a route.</p>}
    </div>
  );
}
