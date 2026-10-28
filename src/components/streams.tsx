import { cn, kgText, STREAM_BG, STREAM_LABEL, type StreamKey } from '@/lib/utils';

/** Share of weight by waste stream as one stacked bar, labelled directly. */
export function StreamBar({ data, className }: { data: { stream: StreamKey; kg: number }[]; className?: string }) {
  const total = data.reduce((a, d) => a + d.kg, 0);
  if (!total) return <p className="text-sm text-muted">No weight recorded yet.</p>;
  const rows = data.filter((d) => d.kg > 0).sort((a, b) => b.kg - a.kg);
  return (
    <div className={className}>
      <div className="flex h-3 gap-0.5 overflow-hidden rounded-sm" role="img" aria-label={rows.map((r) => `${STREAM_LABEL[r.stream]} ${Math.round((r.kg / total) * 100)}%`).join(', ')}>
        {rows.map((r) => <div key={r.stream} className={cn(STREAM_BG[r.stream], 'first:rounded-l-sm last:rounded-r-sm')} style={{ width: `${(r.kg / total) * 100}%` }} />)}
      </div>
      <ul className="mt-3 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((r) => (
          <li key={r.stream} className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2"><span className={cn('size-2.5 rounded-[2px]', STREAM_BG[r.stream])} />{STREAM_LABEL[r.stream]}</span>
            <span className="num text-muted">{kgText(r.kg)} <span className="ml-1 text-faint">{Math.round((r.kg / total) * 100)}%</span></span>
          </li>
        ))}
      </ul>
    </div>
  );
}
