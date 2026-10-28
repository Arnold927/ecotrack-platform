import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export const cn = (...i: ClassValue[]) => twMerge(clsx(i));

const nf = new Intl.NumberFormat('en-KE', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('en-KE', { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const fmtInt = (n: number | null | undefined) => (n == null ? '–' : nf.format(n));
export const fmtDec = (n: number | null | undefined, dp = 1) => (n == null ? '–' : dp === 2 ? nf2.format(n) : nf1.format(n));

/** Weight in kg, switching to tonnes from 10 t. */
export function fmtKg(kg: number | null | undefined): { value: string; unit: string } {
  if (kg == null) return { value: '–', unit: 'kg' };
  return Math.abs(kg) >= 10_000 ? { value: nf1.format(kg / 1000), unit: 't' } : { value: nf.format(kg), unit: 'kg' };
}
export const kgText = (kg: number | null | undefined) => { const f = fmtKg(kg); return `${f.value} ${f.unit}`; };
export const fmtKes = (n: number | null | undefined) => (n == null ? '–' : `KES ${nf.format(Math.round(n))}`);
export const fmtPct = (n: number | null | undefined, dp = 0) => (n == null ? '–' : `${(n * 100).toFixed(dp)}%`);

const dtf = new Intl.DateTimeFormat('en-KE', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Nairobi' });
const dtfShort = new Intl.DateTimeFormat('en-KE', { day: 'numeric', month: 'short', timeZone: 'Africa/Nairobi' });
const ttf = new Intl.DateTimeFormat('en-KE', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Nairobi' });
export const fmtDate = (d: Date | string | null | undefined) => (d ? dtf.format(new Date(d)) : '–');
export const fmtDateShort = (d: Date | string | null | undefined) => (d ? dtfShort.format(new Date(d)) : '–');
export const fmtDateTime = (d: Date | string | null | undefined) => (d ? `${dtfShort.format(new Date(d))}, ${ttf.format(new Date(d))}` : '–');

export function timeAgo(d: Date | string | null | undefined, now = Date.now()): string {
  if (!d) return '–';
  const s = Math.round((now - new Date(d).getTime()) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 86400 * 14) return `${Math.round(s / 86400)} d ago`;
  return fmtDate(d);
}

export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');

export const STREAM_LABEL = { recyclable: 'Recyclable', organic: 'Organic', general: 'General', hazardous: 'Hazardous', ewaste: 'E-waste' } as const;
export type StreamKey = keyof typeof STREAM_LABEL;
export const STREAM_BG: Record<StreamKey, string> = {
  recyclable: 'bg-stream-recyclable', organic: 'bg-stream-organic', general: 'bg-stream-general', hazardous: 'bg-stream-hazardous', ewaste: 'bg-stream-ewaste',
};
export const STREAM_TEXT: Record<StreamKey, string> = {
  recyclable: 'text-stream-recyclable', organic: 'text-stream-organic', general: 'text-stream-general', hazardous: 'text-stream-hazardous', ewaste: 'text-stream-ewaste',
};

/** First given name, skipping titles such as Dr. or Prof. */
export const firstName = (name: string) => name.split(/\s+/).find((p) => !/^(dr|prof|mr|mrs|ms|eng|hon)\.?$/i.test(p)) ?? name;
