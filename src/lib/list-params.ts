/**
 * The URL is the state of a server-driven list: ?q=&page=&size=&sort=&dir=&from=&to=&f_status=…
 * Shared by pages (to parse), the table (to write) and the CSV export (to repeat the same query).
 * Everything coming from the URL is untrusted, so each value is checked against what the list allows.
 */
export const PAGE_SIZES = [10, 25, 50, 100] as const;

export type SearchParams = Record<string, string | string[] | undefined>;
export type ListParams = {
  q: string; page: number; size: number; sort: string; dir: 'asc' | 'desc';
  from: string | null; to: string | null; f: Record<string, string>;
};
export type ListSpec = { filters?: string[]; sorts: string[]; sort: string; dir?: 'asc' | 'desc'; size?: number };
export type Option = { value: string; label?: string };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const isDay = (v: string | undefined): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

export function parseListParams(sp: SearchParams, spec: ListSpec): ListParams {
  const size = Number(first(sp.size));
  const page = Math.floor(Number(first(sp.page)));
  const sort = first(sp.sort);
  const dir = first(sp.dir);
  const f: Record<string, string> = {};
  for (const k of spec.filters ?? []) {
    const v = first(sp[`f_${k}`]);
    if (v) f[k] = v.slice(0, 60);
  }
  const from = first(sp.from), to = first(sp.to);
  return {
    q: (first(sp.q) ?? '').trim().slice(0, 80),
    page: Number.isFinite(page) && page >= 1 && page < 100000 ? page : 1,
    size: (PAGE_SIZES as readonly number[]).includes(size) ? size : spec.size ?? 25,
    sort: sort && spec.sorts.includes(sort) ? sort : spec.sort,
    dir: dir === 'asc' || dir === 'desc' ? dir : sort && spec.sorts.includes(sort) ? 'asc' : spec.dir ?? 'desc',
    from: isDay(from) ? from : null,
    to: isDay(to) ? to : null,
    f,
  };
}

/** The query string for a list state, leaving out anything that is just the default. */
export function listQuery(p: Partial<ListParams>, defaults?: { size?: number; sort?: string; dir?: 'asc' | 'desc' }): string {
  const u = new URLSearchParams();
  if (p.q) u.set('q', p.q);
  if (p.page && p.page > 1) u.set('page', String(p.page));
  if (p.size && p.size !== (defaults?.size ?? 25)) u.set('size', String(p.size));
  if (p.sort && (p.sort !== defaults?.sort || (p.dir ?? 'asc') !== (defaults?.dir ?? 'desc'))) { u.set('sort', p.sort); u.set('dir', p.dir ?? 'asc'); }
  if (p.from) u.set('from', p.from);
  if (p.to) u.set('to', p.to);
  for (const [k, v] of Object.entries(p.f ?? {})) if (v) u.set(`f_${k}`, v);
  return u.toString();
}

/** What a server-driven list hands to the table. Plain data so it can cross to the client component. */
export type ServerState = {
  total: number;
  /** rows in the whole result, ignoring filters; lets the table tell "nothing yet" from "no matches" */
  unfiltered: number;
  page: number; size: number; q: string;
  sort: string; dir: 'asc' | 'desc';
  from: string | null; to: string | null;
  f: Record<string, string>;
  options: Record<string, Option[]>;
  /** sums over every row that matches, keyed by column key */
  totals?: Record<string, number>;
  /** enables the date-range control */
  dateLabel?: string;
  /** CSV export of the same query */
  exportHref?: string;
  defaultSize?: number;
  /** keys the server will sort by; other headers are not clickable */
  sorts: string[];
  defaultSort: { key: string; dir: 'asc' | 'desc' };
};
