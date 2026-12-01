'use client';
import * as React from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis, Area, AreaChart, ComposedChart, Line, LineChart } from 'recharts';
import { STREAM_LABEL, type StreamKey } from '@/lib/utils';

const STREAMS: StreamKey[] = ['recyclable', 'organic', 'general', 'hazardous', 'ewaste'];
const col = (s: StreamKey) => `hsl(var(--s-${s}))`;
const tick = { fontSize: 12, fill: 'hsl(var(--muted))' };

type Row = { label: string } & Partial<Record<StreamKey, number>>;

function Tip({ active, payload, label, unit }: { active?: boolean; payload?: { dataKey: string; value: number; color: string }[]; label?: string; unit: string }) {
  if (!active || !payload?.length) return null;
  const total = payload.reduce((a, p) => a + (p.value || 0), 0);
  return (
    <div className="rounded-md border border-line bg-surface px-3 py-2 text-sm shadow-pop">
      <p className="mb-1 font-semibold">{label}</p>
      {[...payload].reverse().filter((p) => p.value > 0).map((p) => (
        <p key={p.dataKey} className="flex items-center justify-between gap-6"><span className="flex items-center gap-2"><span className="size-2.5 rounded-[2px]" style={{ background: p.color }} />{STREAM_LABEL[p.dataKey as StreamKey]}</span><span className="num">{Math.round(p.value).toLocaleString('en-KE')} {unit}</span></p>
      ))}
      <p className="mt-1 flex justify-between gap-6 border-t border-line pt-1 font-semibold"><span>Total</span><span className="num">{Math.round(total).toLocaleString('en-KE')} {unit}</span></p>
    </div>
  );
}

/** Weight per week by stream. Segments are separated by a 2px surface gap so adjacent colours never touch. */
export function WeeklyStreams({ data, unit = 'kg', height = 260 }: { data: Row[]; unit?: string; height?: number }) {
  const present = STREAMS.filter((s) => data.some((d) => (d[s] ?? 0) > 0));
  if (!data.length || !present.length) return <p className="py-10 text-center text-sm text-muted">No collections in this period.</p>;
  return (
    <div style={{ height }} role="img" aria-label={`Weekly weight by waste stream, ${data.length} weeks`}>
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap="28%">
          <CartesianGrid vertical={false} stroke="hsl(var(--line))" />
          <XAxis dataKey="label" tick={tick} tickLine={false} axisLine={{ stroke: 'hsl(var(--line-strong))' }} interval="preserveStartEnd" />
          <YAxis tick={tick} tickLine={false} axisLine={false} width={48} tickFormatter={(v: number) => (v >= 1000 ? `${v / 1000}k` : String(v))} />
          <Tooltip content={<Tip unit={unit} />} cursor={{ fill: 'hsl(var(--sunken))' }} />
          <Legend iconType="square" iconSize={10} formatter={(v: string) => <span className="text-sm text-ink">{STREAM_LABEL[v as StreamKey]}</span>} />
          {present.map((s, i) => <Bar key={s} dataKey={s} stackId="w" fill={col(s)} stroke="hsl(var(--surface))" strokeWidth={2} radius={i === present.length - 1 ? [3, 3, 0, 0] : 0} />)}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function TrendArea({ data, name, unit, height = 220, color = 'hsl(var(--primary))' }: { data: { label: string; value: number }[]; name: string; unit: string; height?: number; color?: string }) {
  if (!data.length) return <p className="py-10 text-center text-sm text-muted">No data yet.</p>;
  return (
    <div style={{ height }} role="img" aria-label={`${name} by period`}>
      <ResponsiveContainer>
        <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="hsl(var(--line))" />
          <XAxis dataKey="label" tick={tick} tickLine={false} axisLine={{ stroke: 'hsl(var(--line-strong))' }} interval="preserveStartEnd" />
          <YAxis tick={tick} tickLine={false} axisLine={false} width={48} tickFormatter={(v) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(Number(v))} />
          <Tooltip formatter={(v) => [`${Math.round(Number(v)).toLocaleString('en-KE')} ${unit}`, name]} contentStyle={{ background: 'hsl(var(--surface))', border: '1px solid hsl(var(--line))', borderRadius: 6 }} />
          <Area type="monotone" dataKey="value" stroke={color} strokeWidth={2} fill={color} fillOpacity={0.12} dot={false} activeDot={{ r: 5, stroke: 'hsl(var(--surface))', strokeWidth: 2 }} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Actual weeks as a solid line, the outlook as a dashed one, with the likely range shaded. Dashing keeps the two readable without colour. */
export function OutlookChart({ history, outlook, unit = 'kg', height = 280 }: { history: { label: string; kg: number }[]; outlook: { label: string; value: number; low: number; high: number }[]; unit?: string; height?: number }) {
  const last = history[history.length - 1];
  const data = [
    ...history.map((h, i) => ({ label: h.label, actual: h.kg, forecast: i === history.length - 1 ? h.kg : undefined, band: undefined as [number, number] | undefined })),
    ...outlook.map((o) => ({ label: o.label, actual: undefined, forecast: Math.round(o.value), band: [Math.round(o.low), Math.round(o.high)] as [number, number] })),
  ];
  void last;
  return (
    <div style={{ height }} role="img" aria-label={`Weekly weight collected for ${history.length} weeks and a ${outlook.length}-week outlook`}>
      <ResponsiveContainer>
        <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="hsl(var(--line))" />
          <XAxis dataKey="label" tick={tick} tickLine={false} axisLine={{ stroke: 'hsl(var(--line-strong))' }} interval="preserveStartEnd" />
          <YAxis tick={tick} tickLine={false} axisLine={false} width={48} tickFormatter={(v: number) => (v >= 1000 ? `${v / 1000}k` : String(v))} />
          <Tooltip contentStyle={{ background: 'hsl(var(--surface))', border: '1px solid hsl(var(--line))', borderRadius: 6 }}
            formatter={(v, name) => (Array.isArray(v) ? [`${Number(v[0]).toLocaleString('en-KE')} to ${Number(v[1]).toLocaleString('en-KE')} ${unit}`, 'Likely range'] : [`${Math.round(Number(v)).toLocaleString('en-KE')} ${unit}`, name === 'actual' ? 'Collected' : 'Outlook'])} />
          <Legend iconType="plainline" formatter={(v: string) => <span className="text-sm text-ink">{v === 'actual' ? 'Collected' : v === 'forecast' ? 'Outlook' : 'Likely range'}</span>} />
          <Area type="monotone" dataKey="band" stroke="none" fill="hsl(var(--primary))" fillOpacity={0.14} isAnimationActive={false} />
          <Line type="monotone" dataKey="actual" stroke="hsl(var(--primary))" strokeWidth={2} dot={{ r: 3 }} connectNulls={false} isAnimationActive={false} />
          <Line type="monotone" dataKey="forecast" stroke="hsl(var(--primary))" strokeWidth={2} strokeDasharray="6 4" dot={{ r: 3, fill: 'hsl(var(--surface))' }} connectNulls={false} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}


export type ScorePoint = { label: string; eco: number | null; esg: number | null; rebuilt: boolean; version: number };

/**
 * Eco rating and ESG score over time, both on one 0 to 100 scale. The two lines differ by colour, dash and marker shape, so neither relies on colour alone.
 * A hollow marker means the point was rebuilt later from time-stamped records instead of being taken on the day.
 */
export function ScoreTrend({ data, height = 260 }: { data: ScorePoint[]; height?: number }) {
  const ECO = 'hsl(var(--s-recyclable))', ESG = 'hsl(var(--s-ewaste))';
  if (data.length < 2) return <p className="py-10 text-center text-sm text-muted">A trend needs at least two readings. A new one is taken each day.</p>;
  const dot = (key: 'eco' | 'esg', color: string, square: boolean) => (p: { cx?: number; cy?: number; payload?: ScorePoint; index?: number }) => {
    const { cx, cy, payload } = p;
    if (cx == null || cy == null || payload?.[key] == null) return <g key={p.index} />;
    const hollow = payload.rebuilt;
    const common = { fill: hollow ? 'hsl(var(--surface))' : color, stroke: color, strokeWidth: 2 };
    return square ? <rect key={p.index} x={cx - 4.5} y={cy - 4.5} width={9} height={9} rx={1.5} {...common} /> : <circle key={p.index} cx={cx} cy={cy} r={4.5} {...common} />;
  };
  const Tip = ({ active, payload, label }: { active?: boolean; payload?: { payload: ScorePoint }[]; label?: string }) => {
    if (!active || !payload?.length) return null;
    const d = payload[0].payload;
    return (
      <div className="rounded-md border border-line bg-surface px-3 py-2 text-sm shadow-pop">
        <p className="mb-1 font-semibold">{label}</p>
        <p className="flex justify-between gap-6"><span>Eco rating</span><span className="num">{d.eco == null ? 'Not rated' : Math.round(d.eco)}</span></p>
        <p className="flex justify-between gap-6"><span>ESG score</span><span className="num">{d.esg == null ? 'Not rated' : Math.round(d.esg)}</span></p>
        <p className="mt-1 border-t border-line pt-1 text-xs text-muted">Method v{d.version}. {d.rebuilt ? 'Rebuilt from records.' : 'Taken on the day.'}</p>
      </div>
    );
  };
  return (
    <div style={{ height }} role="img" aria-label={`Eco rating and ESG score over ${data.length} readings. A table of the same figures follows.`}>
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="hsl(var(--line))" />
          <XAxis dataKey="label" tick={tick} tickLine={false} axisLine={{ stroke: 'hsl(var(--line-strong))' }} interval="preserveStartEnd" />
          <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tick={tick} tickLine={false} axisLine={false} width={36} />
          <Tooltip content={<Tip />} cursor={{ stroke: 'hsl(var(--line-strong))' }} />
          <Legend verticalAlign="top" height={28} iconSize={14} formatter={(v: string) => <span className="text-sm text-ink">{v}</span>} />
          <Line name="Eco rating" type="monotone" dataKey="eco" stroke={ECO} strokeWidth={2} dot={dot('eco', ECO, false)} activeDot={{ r: 6, stroke: 'hsl(var(--surface))', strokeWidth: 2 }} connectNulls={false} isAnimationActive={false} />
          <Line name="ESG score (dashed)" type="monotone" dataKey="esg" stroke={ESG} strokeWidth={2} strokeDasharray="6 4" dot={dot('esg', ESG, true)} activeDot={{ r: 6, stroke: 'hsl(var(--surface))', strokeWidth: 2 }} connectNulls={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
