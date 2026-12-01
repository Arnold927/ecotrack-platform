'use client';
import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Download, Search, SearchX, X } from 'lucide-react';
import { cn, fmtDate, fmtDateTime, fmtDec, fmtInt, fmtKes, fmtPct, kgText, type StreamKey } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/form';
import { StatusBadge, StreamTag } from '@/components/ui/badge';
import { listQuery, PAGE_SIZES, type ListParams, type ServerState } from '@/lib/list-params';

export type Format = 'text' | 'int' | 'dec' | 'kg' | 'kes' | 'pct' | 'date' | 'datetime' | 'status' | 'stream' | 'code';

/** Columns are plain data so server components can pass them to this client component. */
export type Column = {
  key: string;
  header: string;
  format?: Format;
  align?: 'left' | 'right';
  /** secondary line under the value, read from another key */
  sub?: string;
  /** link template using row fields, e.g. /manifests/{id} */
  href?: string;
  hideBelow?: 'sm' | 'md' | 'lg' | 'xl' | '2xl';
  /** shown in column footer sum */
  total?: boolean;
};
export type Filter = { key: string; label: string };

type Row = Record<string, unknown>;
// Below `sm` every column is shown: the table turns into one card per row, each value labelled with its column.
const hide = { sm: 'hidden max-sm:flex sm:table-cell', md: 'hidden max-sm:flex md:table-cell', lg: 'hidden max-sm:flex lg:table-cell', xl: 'hidden max-sm:flex xl:table-cell', '2xl': 'hidden max-sm:flex 2xl:table-cell' };
/** Numbers, money, weights and dates stay on one line; text may wrap. */
const NOWRAP = new Set(['int', 'dec', 'kg', 'kes', 'pct', 'date', 'datetime']);
const STACK = 'max-sm:flex max-sm:items-baseline max-sm:justify-between max-sm:gap-4 max-sm:px-0 max-sm:py-1 max-sm:before:shrink-0 max-sm:before:text-xs max-sm:before:text-muted max-sm:before:content-[attr(data-label)] max-sm:first:justify-start max-sm:first:text-base max-sm:first:before:hidden max-sm:empty:hidden';
const tpl = (t: string, row: Row) => t.replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(String(row[k] ?? '')));
const pretty = (s: string) => s.replace(/_/g, ' ');
/** Rows turn into tall cards on a phone, so a phone starts with a shorter page unless the person chose a size. */
const isPhone = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches;
const PHONE_SIZE = 10;
const nairobiDay = (v: unknown) => {
  const s = String(v ?? '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-CA', { timeZone: 'Africa/Nairobi' });
};

function cell(format: Format | undefined, v: unknown): React.ReactNode {
  if (v == null || v === '') return <span className="text-faint">–</span>;
  switch (format) {
    case 'int': return fmtInt(Number(v));
    case 'dec': return fmtDec(Number(v));
    case 'kg': return kgText(Number(v));
    case 'kes': return fmtKes(Number(v));
    case 'pct': return fmtPct(Number(v), 0);
    case 'date': return fmtDate(v as string);
    case 'datetime': return fmtDateTime(v as string);
    case 'status': return <StatusBadge status={String(v)} />;
    case 'stream': return <StreamTag stream={v as StreamKey} />;
    case 'code': return <span className="whitespace-nowrap font-medium tracking-wide">{String(v)}</span>;
    default: return String(v);
  }
}

const plain = (format: Format | undefined, v: unknown): string | number => {
  if (v == null) return '';
  if (format === 'date' || format === 'datetime') return new Date(v as string).toISOString();
  return typeof v === 'number' ? v : String(v);
};

/* ───────────────────────── shared pieces ───────────────────────── */

type Sort = { key: string; dir: 'asc' | 'desc' } | null;

export function SearchBox({ value, onChange, placeholder, busy }: { value: string; onChange: (v: string) => void; placeholder: string; busy?: boolean }) {
  const ref = React.useRef<HTMLInputElement>(null);
  // "/" jumps to the first search box on the page, as in most modern tools.
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      if (document.querySelector('[data-table-search]') !== ref.current) return;
      e.preventDefault(); ref.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div className="relative min-w-52 flex-1 sm:min-w-64 sm:max-w-sm">
      <Search className={cn('pointer-events-none absolute left-2.5 top-2.5 size-4 text-faint', busy && 'animate-pulse text-primary dark:text-ink')} />
      <Input ref={ref} data-table-search type="search" inputMode="search" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder}
        onKeyDown={(e) => { if (e.key === 'Escape') { onChange(''); ref.current?.blur(); } }}
        className="pl-8 pr-14 [&::-webkit-search-cancel-button]:hidden" />
      {value
        ? <button type="button" aria-label="Clear search" onClick={() => { onChange(''); ref.current?.focus(); }} className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded text-muted hover:bg-sunken hover:text-ink"><X className="size-3.5" /></button>
        : <kbd aria-hidden className="pointer-events-none absolute right-2 top-2 hidden rounded border border-line-strong bg-sunken px-1.5 text-xs leading-5 text-muted sm:block">/</kbd>}
    </div>
  );
}

function DateRange({ label, from, to, onChange }: { label: string; from: string | null; to: string | null; onChange: (from: string | null, to: string | null) => void }) {
  // Keep both ends locally so changing one right after the other never loses the first while the page reloads.
  const [r, setR] = React.useState({ from, to });
  React.useEffect(() => { setR({ from, to }); }, [from, to]);
  const set = (next: { from: string | null; to: string | null }) => { setR(next); onChange(next.from, next.to); };
  return (
    <fieldset className="flex items-center gap-1.5">
      <legend className="sr-only">{label}</legend>
      <Input type="date" aria-label={`${label} from`} value={r.from ?? ''} max={r.to ?? undefined} onChange={(e) => set({ from: e.target.value || null, to: r.to })} className="w-auto" />
      <span className="text-sm text-muted" aria-hidden>to</span>
      <Input type="date" aria-label={`${label} to`} value={r.to ?? ''} min={r.from ?? undefined} onChange={(e) => set({ from: r.from, to: e.target.value || null })} className="w-auto" />
    </fieldset>
  );
}

export function Pager({ page, pages, size, total, onPage, onSize, defaultSize }: { page: number; pages: number; size: number; total: number; onPage: (p: number) => void; onSize: (s: number) => void; defaultSize: number }) {
  const sizes = [...new Set<number>([...PAGE_SIZES, defaultSize])].sort((a, b) => a - b);
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm text-muted">
      <span aria-live="polite">{total === 0 ? '0 rows' : `${fmtInt((page - 1) * size + 1)}–${fmtInt(Math.min(total, page * size))} of ${fmtInt(total)}`}</span>
      <div className="flex items-center gap-3">
        {total > sizes[0] && (
          <label className="flex items-center gap-1.5">
            <span className="hidden sm:inline">Rows</span>
            <Select aria-label="Rows per page" value={size} onChange={(e) => onSize(Number(e.target.value))} className="h-8 w-auto pr-7">
              {sizes.map((s) => <option key={s} value={s}>{s}</option>)}
            </Select>
          </label>
        )}
        {pages > 1 && (
          <nav aria-label="Pagination" className="flex items-center gap-0.5">
            <Button variant="ghost" size="icon-sm" aria-label="First page" disabled={page <= 1} onClick={() => onPage(1)}><ChevronsLeft /></Button>
            <Button variant="ghost" size="icon-sm" aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft /></Button>
            <span className="num px-2 text-ink">{page} <span className="text-muted">/ {fmtInt(pages)}</span></span>
            <Button variant="ghost" size="icon-sm" aria-label="Next page" disabled={page >= pages} onClick={() => onPage(page + 1)}><ChevronRight /></Button>
            <Button variant="ghost" size="icon-sm" aria-label="Last page" disabled={page >= pages} onClick={() => onPage(pages)}><ChevronsRight /></Button>
          </nav>
        )}
      </div>
    </div>
  );
}

export function Empty({ filtered, empty, onClear }: { filtered: boolean; empty: string; onClear: () => void }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
      {filtered && <SearchX className="size-8 text-faint" aria-hidden />}
      <p className="font-medium text-ink">{filtered ? 'Nothing matches' : empty}</p>
      {filtered && <p className="text-sm text-muted">Try a different search, or remove a filter.</p>}
      {filtered && <Button variant="secondary" size="sm" onClick={onClear}>Clear search and filters</Button>}
    </div>
  );
}

function Grid({ columns, rows, sort, sortable, onSort, rowHref, dense, totals, busy, emptyNode }: {
  columns: Column[]; rows: Row[]; sort: Sort; sortable: (key: string) => boolean; onSort: (key: string) => void; rowHref?: string; dense?: boolean;
  totals: (number | null)[] | null; busy?: boolean; emptyNode: React.ReactNode;
}) {
  const router = useRouter();
  return (
    <div aria-busy={busy} className={cn('sm:overflow-x-auto rounded-md border border-line bg-surface scroll-thin transition-opacity', busy && 'opacity-60')}>
      <table role="table" className="w-full border-collapse text-sm max-sm:block">
        <thead role="rowgroup" className="max-sm:hidden">
          <tr role="row" className="border-b border-line-strong bg-sunken/60 text-left">
            {columns.map((c) => {
              const on = sort?.key === c.key;
              return (
                <th key={c.key} role="columnheader" scope="col" aria-sort={on ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                  className={cn('whitespace-nowrap px-3 py-2 font-semibold text-muted', c.align === 'right' && 'text-right', c.hideBelow && hide[c.hideBelow])}>
                  {sortable(c.key)
                    ? <button type="button" className={cn('group inline-flex items-center gap-1 rounded hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40', on && 'text-ink', c.align === 'right' && 'flex-row-reverse')} onClick={() => onSort(c.key)}>
                      {c.header}
                      {on ? (sort!.dir === 'asc' ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />) : <ArrowUpDown className="size-3 opacity-0 group-hover:opacity-60 group-focus-visible:opacity-60" />}
                    </button>
                    : c.header}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody role="rowgroup" className="max-sm:block">
          {rows.length === 0 && <tr role="row" className="max-sm:block"><td role="cell" colSpan={columns.length} className="max-sm:block">{emptyNode}</td></tr>}
          {rows.map((r, i) => {
            const href = rowHref ? tpl(rowHref, r) : null;
            return (
              <tr key={String(r.id ?? i)} onClick={href ? (e) => { if (!(e.target as HTMLElement).closest('a,button,input,select')) router.push(href); } : undefined}
                role="row" className={cn('border-b border-line last:border-0 hover:bg-primary-soft/50 max-sm:block max-sm:px-3 max-sm:py-2.5', href && 'cursor-pointer')}>
                {columns.map((c, ci) => {
                  const content = cell(c.format, r[c.key]);
                  const link = c.href ? tpl(c.href, r) : ci === 0 ? href : null;
                  const dead = !!link && link.endsWith('/');
                  return (
                    <td key={c.key} role="cell" data-label={c.header} className={cn(dense ? 'px-3 py-1.5' : 'px-3 py-2.5', 'align-top', STACK, c.align === 'right' && 'num text-right', c.format && NOWRAP.has(c.format) && 'sm:whitespace-nowrap', c.hideBelow && hide[c.hideBelow])}>
                      <div className={cn('min-w-0 [overflow-wrap:anywhere] max-sm:text-right', ci === 0 && 'max-sm:text-left')}>
                        {link && !dead ? <Link href={link} className="font-medium text-primary underline-offset-2 hover:underline dark:text-ink">{content}</Link> : content}
                        {c.sub && r[c.sub] != null && <div className="text-xs text-muted">{pretty(String(r[c.sub]))}</div>}
                      </div>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
        {totals && rows.length > 0 && (
          <tfoot role="rowgroup" className="max-sm:block">
            <tr role="row" className="border-t-2 border-ink/70 bg-sunken/60 font-semibold max-sm:block max-sm:px-3 max-sm:py-2.5">
              {columns.map((c, i) => (
                <td key={c.key} role="cell" data-label={c.header} className={cn('px-3 py-2', STACK, c.align === 'right' && 'num text-right', c.hideBelow && hide[c.hideBelow])}>
                  {i === 0 && totals[i] == null ? 'Total' : totals[i] != null ? cell(c.format, totals[i]) : ''}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

export function FilterSelect({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label?: string }[]; onChange: (v: string) => void }) {
  return (
    <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={cn('w-auto min-w-36', value && 'border-primary bg-primary-soft/60 font-medium')}>
      <option value="">{label}: all</option>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label ?? pretty(o.value)}</option>)}
    </Select>
  );
}

type Common = {
  columns: Column[]; filters?: Filter[]; rowHref?: string; pageSize?: number; searchPlaceholder?: string; exportName?: string;
  defaultSort?: { key: string; dir: 'asc' | 'desc' }; empty?: string; toolbar?: React.ReactNode; dense?: boolean;
};

/* ───────────────────────── in-memory mode ───────────────────────── */

function ClientTable({ columns, rows, filters = [], rowHref, pageSize = 25, searchPlaceholder = 'Search', exportName, defaultSort, empty = 'Nothing here yet.', toolbar, dense, dateKey, dateLabel = 'Date' }: Common & { rows: Row[]; dateKey?: string; dateLabel?: string }) {
  const [q, setQ] = React.useState('');
  const [sel, setSel] = React.useState<Record<string, string>>({});
  const [range, setRange] = React.useState<{ from: string | null; to: string | null }>({ from: null, to: null });
  const [sort, setSort] = React.useState<Sort>(defaultSort ?? null);
  const [page, setPage] = React.useState(1);
  const [size, setSize] = React.useState(pageSize);
  React.useEffect(() => { if (isPhone() && pageSize > PHONE_SIZE) setSize(PHONE_SIZE); }, [pageSize]);

  const options = React.useMemo(() => Object.fromEntries(filters.map((f) => [f.key, [...new Set(rows.map((r) => String(r[f.key] ?? '')).filter(Boolean))].sort().map((value) => ({ value }))])), [filters, rows]);
  const active = (q.trim() ? 1 : 0) + Object.values(sel).filter(Boolean).length + (range.from || range.to ? 1 : 0);

  const filtered = React.useMemo(() => {
    const needle = q.trim().toLowerCase();
    let out = rows.filter((r) => filters.every((f) => !sel[f.key] || String(r[f.key]) === sel[f.key]));
    if (dateKey && (range.from || range.to)) out = out.filter((r) => { const d = nairobiDay(r[dateKey]); return !!d && (!range.from || d >= range.from) && (!range.to || d <= range.to); });
    if (needle) out = out.filter((r) => columns.some((c) => String(r[c.key] ?? '').toLowerCase().includes(needle)) || Object.values(r).some((v) => typeof v === 'string' && v.toLowerCase().includes(needle)));
    if (sort) {
      const col = columns.find((c) => c.key === sort.key);
      out = [...out].sort((a, b) => {
        const x = plain(col?.format, a[sort.key]), y = plain(col?.format, b[sort.key]);
        const r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en', { numeric: true });
        return sort.dir === 'asc' ? r : -r;
      });
    }
    return out;
  }, [rows, q, sel, range, sort, columns, filters, dateKey]);

  const pages = Math.max(1, Math.ceil(filtered.length / size));
  const cur = Math.min(page, pages);
  const view = filtered.slice((cur - 1) * size, cur * size);
  const clear = () => { setQ(''); setSel({}); setRange({ from: null, to: null }); setPage(1); };

  const exportCsv = () => {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = ['﻿' + columns.map((c) => esc(c.header)).join(','), ...filtered.map((r) => columns.map((c) => esc(r[c.key])).join(','))].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `${exportName ?? 'export'}.csv`; a.click(); URL.revokeObjectURL(a.href);
  };

  const sums = columns.some((c) => c.total) ? columns.map((c) => (c.total ? filtered.reduce((a, r) => a + (Number(r[c.key]) || 0), 0) : null)) : null;
  const searchable = rows.length > 8 || filters.length > 0 || !!dateKey;

  return (
    <div>
      {(searchable || toolbar || exportName) && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {searchable && <SearchBox value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder={searchPlaceholder} />}
          {filters.map((f) => <FilterSelect key={f.key} label={f.label} value={sel[f.key] ?? ''} options={options[f.key] ?? []} onChange={(v) => { setSel({ ...sel, [f.key]: v }); setPage(1); }} />)}
          {dateKey && <DateRange label={dateLabel} from={range.from} to={range.to} onChange={(from, to) => { setRange({ from, to }); setPage(1); }} />}
          {active > 0 && <Button variant="ghost" size="sm" onClick={clear}><X /> Clear{active > 1 ? ` (${active})` : ''}</Button>}
          <div className="ml-auto flex items-center gap-2">
            {toolbar}
            {exportName && rows.length > 0 && <Button variant="secondary" size="sm" onClick={exportCsv}><Download /> Export CSV</Button>}
          </div>
        </div>
      )}
      {active > 0 && <p className="mb-2 text-sm text-muted" aria-live="polite">{fmtInt(filtered.length)} of {fmtInt(rows.length)} match</p>}
      <Grid columns={columns} rows={view} sort={sort} sortable={() => true} dense={dense} rowHref={rowHref} totals={sums && filtered.length ? sums : null}
        onSort={(k) => { setSort((s) => (s?.key === k ? (s.dir === 'asc' ? { key: k, dir: 'desc' } : null) : { key: k, dir: 'asc' })); setPage(1); }}
        emptyNode={<Empty filtered={rows.length > 0} empty={empty} onClear={clear} />} />
      {(filtered.length > Math.min(size, 10) || pages > 1) && <Pager page={cur} pages={pages} size={size} total={filtered.length} defaultSize={pageSize} onPage={setPage} onSize={(s) => { setSize(s); setPage(1); }} />}
      {filtered.length > 0 && filtered.length <= Math.min(size, 10) && pages === 1 && <p className="mt-3 text-sm text-muted">{fmtInt(filtered.length)} {filtered.length === 1 ? 'row' : 'rows'}</p>}
    </div>
  );
}

/* ───────────────────────── URL-driven mode ───────────────────────── */

function ServerTable({ columns, rows, server, filters = [], rowHref, searchPlaceholder = 'Search', empty = 'Nothing here yet.', toolbar, dense }: Common & { rows: Row[]; server: ServerState }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = React.useTransition();
  const [text, setText] = React.useState(server.q);
  const timer = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  const defaultSize = server.defaultSize ?? 25;

  // The URL is the source of truth: when it changes under us (back button, Clear all), the box follows.
  React.useEffect(() => { setText(server.q); }, [server.q]);
  React.useEffect(() => () => clearTimeout(timer.current), []);

  const current: ListParams = { q: server.q, page: server.page, size: server.size, sort: server.sort, dir: server.dir, from: server.from, to: server.to, f: server.f };
  const go = (patch: Partial<ListParams>, keepPage = false) => {
    const next = { ...current, ...(keepPage ? {} : { page: 1 }), ...patch };
    const qs = listQuery(next, { size: defaultSize, sort: server.defaultSort.key, dir: server.defaultSort.dir });
    start(() => router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false }));
  };
  // On a phone, start with a shorter page (once) unless the URL already says how many rows.
  const phoneAdjusted = React.useRef(false);
  React.useEffect(() => {
    if (phoneAdjusted.current) return; phoneAdjusted.current = true;
    if (isPhone() && server.size === defaultSize && defaultSize > PHONE_SIZE && !new URLSearchParams(window.location.search).has('size')) go({ size: PHONE_SIZE }, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const onSearch = (v: string) => { setText(v); clearTimeout(timer.current); timer.current = setTimeout(() => go({ q: v.trim() }), 300); };

  const active = (server.q ? 1 : 0) + Object.values(server.f).filter(Boolean).length + (server.from || server.to ? 1 : 0);
  const pages = Math.max(1, Math.ceil(server.total / server.size));
  const page = Math.min(server.page, pages);
  const exportQs = listQuery({ ...current, page: 1 }, { size: defaultSize, sort: server.defaultSort.key, dir: server.defaultSort.dir });
  const sums = columns.some((c) => c.total) && server.totals ? columns.map((c) => (c.total ? server.totals![c.key] ?? 0 : null)) : null;
  const clear = () => { setText(''); go({ q: '', f: {}, from: null, to: null }); };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SearchBox value={text} onChange={onSearch} placeholder={searchPlaceholder} busy={pending} />
        {filters.map((f) => <FilterSelect key={f.key} label={f.label} value={server.f[f.key] ?? ''} options={server.options[f.key] ?? []} onChange={(v) => go({ f: { ...server.f, [f.key]: v } })} />)}
        {server.dateLabel && <DateRange label={server.dateLabel} from={server.from} to={server.to} onChange={(from, to) => go({ from, to })} />}
        {active > 0 && <Button variant="ghost" size="sm" onClick={clear}><X /> Clear{active > 1 ? ` (${active})` : ''}</Button>}
        <div className="ml-auto flex items-center gap-2">
          {toolbar}
          {server.exportHref && server.total > 0 && <Button asChild variant="secondary" size="sm"><a href={`${server.exportHref}${exportQs ? `?${exportQs}` : ''}`} download><Download /> Export CSV</a></Button>}
        </div>
      </div>
      {active > 0 && <p className="mb-2 text-sm text-muted" aria-live="polite">{fmtInt(server.total)} of {fmtInt(server.unfiltered)} match</p>}
      <Grid columns={columns} rows={rows} dense={dense} rowHref={rowHref} busy={pending} totals={sums && server.total ? sums : null}
        sort={{ key: server.sort, dir: server.dir }} sortable={(k) => server.sorts.includes(k)}
        onSort={(k) => go(server.sort === k ? (server.dir === 'asc' ? { sort: k, dir: 'desc' } : { sort: server.defaultSort.key, dir: server.defaultSort.dir }) : { sort: k, dir: 'asc' })}
        emptyNode={<Empty filtered={server.unfiltered > 0} empty={empty} onClear={clear} />} />
      <Pager page={page} pages={pages} size={server.size} total={server.total} defaultSize={defaultSize} onPage={(p) => go({ page: p }, true)} onSize={(s) => go({ size: s })} />
    </div>
  );
}

export function DataTable(props: Common & { rows: Row[]; server?: ServerState; dateKey?: string; dateLabel?: string }) {
  const { server, ...rest } = props;
  return server ? <ServerTable {...rest} server={server} /> : <ClientTable {...rest} />;
}
