import * as React from 'react';
import Link from 'next/link';
import { cn } from '@/lib/utils';

export function PageHeader({ title, description, actions, back }: { title: string; description?: React.ReactNode; actions?: React.ReactNode; back?: { href: string; label: string } }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        {back && <Link href={back.href} className="mb-1 inline-block text-sm text-muted hover:text-ink">{back.label}</Link>}
        <h1 className="text-3xl leading-tight">{keepDatesWhole(title)}</h1>
        {description && <p className="mt-1 max-w-[68ch] text-base text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** Stops a date such as 2026-08-31 breaking across two lines at its hyphens. */
function keepDatesWhole(text: string) {
  const parts = text.split(/(\d{4}-\d{2}-\d{2})/);
  return parts.length === 1 ? text : parts.map((p, i) => (i % 2 ? <span key={i} className="whitespace-nowrap">{p}</span> : p));
}

export function Section({ title, description, actions, children, className }: { title?: string; description?: string; actions?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('mt-8 first:mt-0', className)}>
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            {title && <h2 className="text-xl">{title}</h2>}
            {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

/** A bordered surface for tables, forms and charts. Used sparingly: most content sits directly on the page. */
export function Panel({ className, children, padded = true }: { className?: string; children: React.ReactNode; padded?: boolean }) {
  return <div className={cn('rounded-md border border-line bg-surface', padded && 'p-5', className)}>{children}</div>;
}

export type LedgerItem = { label: string; value: string; unit?: string; note?: string; tone?: 'ok' | 'warn' | 'danger' | 'primary'; href?: string };

/** The page's headline figures as one ruled band, like the totals row on a weighbridge ticket. */
export function Ledger({ items, className }: { items: LedgerItem[]; className?: string }) {
  // One size for the whole row, so a long amount does not make its neighbours look different.
  const longest = Math.max(...items.map((it) => it.value.length));
  const tone = { ok: 'text-ok', warn: 'text-warn', danger: 'text-danger', primary: 'text-primary dark:text-ink' };
  /** A warning colour on a zero would cry wolf, so it only shows when there is something to see. */
  const toneFor = (it: LedgerItem) => (it.tone && (it.tone === 'warn' || it.tone === 'danger') && /^(0|–|KES 0)$/.test(it.value) ? undefined : it.tone);
  return (
    <dl className={cn('grid grid-cols-2 border-y-2 border-ink/80 xl:grid-flow-col xl:auto-cols-fr', className)}>
      {items.map((it, i) => {
        const inner = (
          <>
            <dt className="text-sm text-muted">{it.href ? <a href={it.href} className="after:absolute after:inset-0 hover:underline">{it.label}</a> : it.label}</dt>
            <dd className={cn('num mt-1 flex items-baseline gap-1.5 font-bold display', longest > 10 ? 'text-lg min-[360px]:text-xl min-[520px]:text-2xl 2xl:text-3xl' : 'text-2xl min-[400px]:text-3xl', toneFor(it) && tone[toneFor(it)!])}>
              {it.value.replace(/^KES /, "KES\u00a0")}{it.unit && <span className="text-base font-medium text-muted">{it.unit}</span>}
            </dd>
            {it.note && <dd className="mt-0.5 text-xs text-muted">{it.note}</dd>}
          </>
        );
        return (
          <div key={i} className={cn('relative border-line px-4 py-3.5 max-xl:odd:pl-0 xl:first:pl-0', i > 0 && 'xl:border-l', i % 2 === 1 && 'border-l xl:border-l', i >= 2 && 'border-t xl:border-t-0')}>
            {inner}
          </div>
        );
      })}
    </dl>
  );
}

export function EmptyState({ icon: Icon, title, description, action }: { icon?: React.ComponentType<{ className?: string }>; title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-md border border-dashed border-line-strong px-6 py-12 text-center">
      {Icon && <Icon className="size-8 text-faint" />}
      <h2 className="text-lg">{title}</h2>
      {description && <p className="max-w-[48ch] text-sm text-muted">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function KeyValue({ items, cols = 2, className }: { items: { label: string; value: React.ReactNode }[]; cols?: 1 | 2 | 3; className?: string }) {
  return (
    <dl className={cn('grid gap-x-8 gap-y-3 text-sm', cols === 1 && 'grid-cols-1', cols === 2 && 'sm:grid-cols-2', cols === 3 && 'sm:grid-cols-2 lg:grid-cols-3', className)}>
      {items.map((it) => (
        <div key={it.label}>
          <dt className="text-muted">{it.label}</dt>
          <dd className="mt-0.5 font-medium">{it.value ?? '–'}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A wide table on a narrow screen scrolls inside its own box, which the keyboard can reach, instead of widening the page. */
export function ScrollX({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return <div role="region" aria-label={label} tabIndex={0} className={cn('overflow-x-auto focus-visible:outline-2 focus-visible:outline-ring', className)}>{children}</div>;
}
