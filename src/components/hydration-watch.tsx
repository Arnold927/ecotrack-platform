'use client';
import * as React from 'react';

const texts = (root: ParentNode) => {
  const out: string[] = [];
  const w = document.createTreeWalker(root as Node, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement && /^(SCRIPT|STYLE|NOSCRIPT)$/.test(n.parentElement.tagName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
  for (let n = w.nextNode(); n; n = w.nextNode()) { const t = (n.nodeValue ?? '').trim(); if (t) out.push(t); }
  return out;
};

/** The page's elements in order, as tag.class, leaving out what lives inside SVG drawings and scripts. */
const skeleton = (root: ParentNode) =>
  [...root.querySelectorAll('*')].filter((e) => !/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(e.tagName) && !e.closest('svg')).map((e) => `${e.tagName.toLowerCase()}${typeof e.className === 'string' && e.className ? '.' + e.className.split(/\s+/)[0].slice(0, 28) : ''}`);

/** Where two element lists first differ, with a little around it, so the report names the element rather than only the text. */
function firstDifference(a: string[], b: string[]) {
  let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (i === a.length && i === b.length) return null;
  return { at: i, live: a.slice(Math.max(0, i - 2), i + 4).join(' '), fresh: b.slice(Math.max(0, i - 2), i + 4).join(' '), liveCount: a.length, freshCount: b.length };
}

/**
 * If React ever reports that the page the server sent does not match what the browser drew (error 418), say so in the server log with
 * the page, the connection and the pieces of text that differ. The page still works (React redraws it), so this is only for finding the cause.
 * It sends nothing about the person and nothing unless that error happens.
 */
export function HydrationWatch() {
  React.useEffect(() => {
    let sent = false;
    const report = async (msg: string) => {
      if (sent) return;
      sent = true;
      try {
        const conn = (navigator as Navigator & { connection?: { effectiveType?: string } }).connection;
        let onlyLive: string[] = [], onlyFresh: string[] = [], shape: ReturnType<typeof firstDifference> = null;
        try {
          const res = await fetch(location.href, { headers: { accept: 'text/html' }, credentials: 'same-origin', cache: 'no-store' });
          const fresh = new DOMParser().parseFromString(await res.text(), 'text/html');
          const a = texts(document.body), b = texts(fresh.body), sa = new Set(a), sb = new Set(b);
          onlyLive = a.filter((x) => !sb.has(x)).slice(0, 6).map((x) => x.slice(0, 80));
          onlyFresh = b.filter((x) => !sa.has(x)).slice(0, 6).map((x) => x.slice(0, 80));
          shape = firstDifference(skeleton(document.body), skeleton(fresh.body));
        } catch { /* offline: send what we have */ }
        navigator.sendBeacon('/api/diag/hydration', JSON.stringify({ msg: msg.slice(0, 160), path: location.pathname, net: conn?.effectiveType ?? null, visible: document.visibilityState, theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light', w: window.innerWidth, onlyLive, onlyFresh, shape, nav: (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type ?? null, controlled: !!navigator.serviceWorker?.controller, ms: Math.round(performance.now()) }));
      } catch { /* diagnostics never get in the way */ }
    };
    // errors raised while the page was starting were collected by a small script in <head>; later ones arrive as events
    const early = (window as Window & { __etHyd?: string[] }).__etHyd;
    if (early?.length) void report(early[0]);
    const onError = (e: ErrorEvent) => {
      const msg = String(e.message || e.error?.message || '');
      if (/#418|#423|#425|hydrat/i.test(msg)) void report(msg);
    };
    window.addEventListener('error', onError);
    return () => window.removeEventListener('error', onError);
  }, []);
  return null;
}
