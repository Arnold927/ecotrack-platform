'use client';
import * as React from 'react';
import { ArrowDownUp, SearchX, X } from 'lucide-react';
import { cn, fmtInt } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/form';
import { FilterSelect, Pager, SearchBox } from '@/components/data-table';

/**
 * Search, filter, sort and page for lists that are cards or rows rather than table columns.
 * The server renders each item (so buttons and forms keep working as server actions) and hands over, beside it,
 * the plain text to search and the values to filter and sort by.
 */
export type ListItem = {
  key: string;
  /** everything a person might type to find this item */
  text: string;
  facets?: Record<string, string>;
  sort?: Record<string, string | number>;
  /** which column of a board the item sits in, when `groups` is set */
  group?: string;
  node: React.ReactNode;
};
export type Facet = { key: string; label: string; labels?: Record<string, string>; order?: string[] };
export type SortOption = { key: string; label: string; dir: 'asc' | 'desc' };

export function FilteredList({
  items, facets = [], sorts = [], placeholder = 'Search', pageSize = 12, className = 'grid gap-3 md:grid-cols-2 xl:grid-cols-3', empty, groups, toggles = [], noun = 'result', list,
}: {
  items: ListItem[]; facets?: Facet[]; sorts?: SortOption[]; placeholder?: string; pageSize?: number; className?: string;
  empty?: React.ReactNode; groups?: { key: string; label: string }[];
  /** yes/no filters, e.g. "Overdue only": an item matches when its facet of that key is 'yes' */
  toggles?: { key: string; label: string }[]; noun?: string;
  /** the items are <li> rows: give the container list semantics */
  list?: boolean;
}) {
  const [q, setQ] = React.useState('');
  const [sel, setSel] = React.useState<Record<string, string>>({});
  const [on, setOn] = React.useState<Record<string, boolean>>({});
  const [sortKey, setSortKey] = React.useState(sorts[0]?.key ?? '');
  const [page, setPage] = React.useState(1);
  const [size, setSize] = React.useState(pageSize);
  // cards are tall on a phone, so start with a shorter page
  React.useEffect(() => { if (window.matchMedia('(max-width: 639px)').matches && pageSize > 8) setSize(8); }, [pageSize]);

  const options = React.useMemo(() => Object.fromEntries(facets.map((f) => {
    const vals = [...new Set(items.map((i) => i.facets?.[f.key]).filter((v): v is string => !!v))];
    vals.sort((a, b) => (f.order ? f.order.indexOf(a) - f.order.indexOf(b) : a.localeCompare(b)));
    return [f.key, vals.map((value) => ({ value, label: f.labels?.[value] }))];
  })), [facets, items]);

  const active = (q.trim() ? 1 : 0) + Object.values(sel).filter(Boolean).length + Object.values(on).filter(Boolean).length;
  const filtered = React.useMemo(() => {
    const needle = q.trim().toLowerCase();
    let out = items.filter((i) => facets.every((f) => !sel[f.key] || i.facets?.[f.key] === sel[f.key]) && toggles.every((t) => !on[t.key] || i.facets?.[t.key] === 'yes'));
    if (needle) out = out.filter((i) => i.text.toLowerCase().includes(needle));
    const s = sorts.find((x) => x.key === sortKey);
    if (s) {
      out = [...out].sort((a, b) => {
        const x = a.sort?.[s.key] ?? '', y = b.sort?.[s.key] ?? '';
        const r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en', { numeric: true });
        return s.dir === 'asc' ? r : -r;
      });
    }
    return out;
  }, [items, q, sel, on, sortKey, facets, sorts, toggles]);

  const clear = () => { setQ(''); setSel({}); setOn({}); setPage(1); };
  const pages = Math.max(1, Math.ceil(filtered.length / size));
  const cur = Math.min(page, pages);
  const view = groups ? filtered : filtered.slice((cur - 1) * size, cur * size);

  if (items.length === 0) return <>{empty ?? <p className="text-sm text-muted">Nothing here yet.</p>}</>;
  const showControls = items.length > 4 || facets.length > 0 || toggles.length > 0;

  return (
    <div>
      {showControls && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <SearchBox value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder={placeholder} />
          {facets.map((f) => <FilterSelect key={f.key} label={f.label} value={sel[f.key] ?? ''} options={options[f.key] ?? []} onChange={(v) => { setSel({ ...sel, [f.key]: v }); setPage(1); }} />)}
          {toggles.map((t) => (
            <Button key={t.key} variant={on[t.key] ? 'primary' : 'secondary'} size="sm" aria-pressed={!!on[t.key]} onClick={() => { setOn({ ...on, [t.key]: !on[t.key] }); setPage(1); }}>{t.label}</Button>
          ))}
          {sorts.length > 1 && (
            <label className="flex items-center gap-1.5 text-sm text-muted"><ArrowDownUp className="size-4" aria-hidden /><span className="sr-only">Sort by</span>
              <Select aria-label="Sort by" value={sortKey} onChange={(e) => { setSortKey(e.target.value); setPage(1); }} className="w-auto min-w-36">{sorts.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</Select>
            </label>
          )}
          {active > 0 && <Button variant="ghost" size="sm" onClick={clear}><X /> Clear{active > 1 ? ` (${active})` : ''}</Button>}
        </div>
      )}
      {active > 0 && <p className="mb-2 text-sm text-muted" aria-live="polite">{fmtInt(filtered.length)} of {fmtInt(items.length)} {noun}{items.length === 1 ? '' : 's'} match</p>}
      {filtered.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-md border border-dashed border-line px-4 py-10 text-center">
          <SearchX className="size-8 text-faint" aria-hidden />
          <p className="font-medium">Nothing matches</p>
          <p className="text-sm text-muted">Try a different search, or remove a filter.</p>
          <Button variant="secondary" size="sm" onClick={clear}>Clear search and filters</Button>
        </div>
      ) : groups ? (
        <div className="grid items-start gap-4 lg:grid-cols-3">
          {groups.map((g) => {
            const here = view.filter((i) => i.group === g.key);
            return (
              <section key={g.key} aria-label={g.label}>
                <h2 className="mb-2 flex items-baseline gap-2 text-xl">{g.label}<span className="num text-sm font-normal text-muted">{here.length}</span></h2>
                <div className="grid gap-2">
                  {here.map((i) => <React.Fragment key={i.key}>{i.node}</React.Fragment>)}
                  {here.length === 0 && <p className="rounded-md border border-dashed border-line p-4 text-sm text-muted">Nothing here.</p>}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <>
          <div role={list ? 'list' : undefined} className={cn(className)}>{view.map((i) => <React.Fragment key={i.key}>{i.node}</React.Fragment>)}</div>
          {filtered.length > Math.min(size, 10) && <Pager page={cur} pages={pages} size={size} total={filtered.length} defaultSize={pageSize} onPage={setPage} onSize={(s) => { setSize(s); setPage(1); }} />}
        </>
      )}
    </div>
  );
}
