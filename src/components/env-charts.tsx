'use client';
import * as React from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis, ReferenceLine } from 'recharts';

const tick = { fontSize: 12, fill: 'hsl(var(--muted))' };
export type Series = { key: string; label: string; color: string };

function Tip({ active, payload, label, unit }: { active?: boolean; payload?: { dataKey: string; value: number; color: string; name: string }[]; label?: string; unit: string }) {
  if (!active || !payload?.length) return null;
  const total = payload.reduce((a, p) => a + (p.value || 0), 0);
  return (
    <div className="rounded-md border border-line bg-surface px-3 py-2 text-sm shadow-pop">
      <p className="mb-1 font-semibold">{label}</p>
      {[...payload].reverse().filter((p) => p.value > 0).map((p) => <p key={p.dataKey} className="flex items-center justify-between gap-6"><span className="flex items-center gap-2"><span className="size-2.5 rounded-[2px]" style={{ background: p.color }} />{p.name}</span><span className="num">{Math.round(p.value).toLocaleString('en-KE')} {unit}</span></p>)}
      {payload.length > 1 && <p className="mt-1 flex justify-between gap-6 border-t border-line pt-1 font-semibold"><span>Total</span><span className="num">{Math.round(total).toLocaleString('en-KE')} {unit}</span></p>}
    </div>
  );
}

/** Monthly figures as bars, stacked when there is more than one series. A line marks a goal when one is given. */
export function MonthlyBars({ data, series, unit, height = 240, name, goal }: { data: Record<string, number | string>[]; series: Series[]; unit: string; height?: number; name: string; goal?: { value: number; label: string } }) {
  const any = data.some((d) => series.some((s) => Number(d[s.key] ?? 0) > 0));
  if (!data.length || !any) return <p className="py-10 text-center text-sm text-muted">Nothing recorded for this yet.</p>;
  return (
    <div style={{ height }} role="img" aria-label={`${name}, by month`}>
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="28%">
          <CartesianGrid vertical={false} stroke="hsl(var(--line))" />
          <XAxis dataKey="label" tick={tick} tickLine={false} axisLine={{ stroke: 'hsl(var(--line-strong))' }} interval="preserveStartEnd" />
          <YAxis tick={tick} tickLine={false} axisLine={false} width={52} tickFormatter={(v: number) => (v >= 10000 ? `${Math.round(v / 1000)}k` : String(v))} />
          <Tooltip content={<Tip unit={unit} />} cursor={{ fill: 'hsl(var(--sunken))' }} />
          {series.length > 1 && <Legend iconType="square" iconSize={10} formatter={(v: string) => <span className="text-sm text-ink">{v}</span>} />}
          {series.map((s, i) => <Bar key={s.key} dataKey={s.key} name={s.label} stackId="m" fill={s.color} stroke="hsl(var(--surface))" strokeWidth={2} radius={i === series.length - 1 ? [3, 3, 0, 0] : 0} />)}
          {goal && <ReferenceLine y={goal.value} stroke="hsl(var(--ink))" strokeDasharray="5 4" label={{ value: goal.label, position: 'insideTopRight', fontSize: 12, fill: 'hsl(var(--ink))' }} />}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
