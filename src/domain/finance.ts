/** Pure money and phone helpers. No database, so they can be tested directly. */

/** Kenyan mobile numbers to the 2547XXXXXXXX / 2541XXXXXXXX form that M-Pesa and SMS gateways expect. */
export function normalizePhone(raw: string): string | null {
  const s = raw.replace(/[\s\-()]/g, '');
  let n: string;
  if (/^\+254\d{9}$/.test(s)) n = s.slice(1);
  else if (/^254\d{9}$/.test(s)) n = s;
  else if (/^0\d{9}$/.test(s)) n = '254' + s.slice(1);
  else if (/^[17]\d{8}$/.test(s)) n = '254' + s;
  else return null;
  return /^254[17]\d{8}$/.test(n) ? n : null;
}

export const r2 = (n: number) => Math.round(n * 100) / 100;

export type AgeBucket = 'current' | 'd1_30' | 'd31_60' | 'd61_90' | 'd90_plus';
export const AGE_LABEL: Record<AgeBucket, string> = { current: 'Not yet due', d1_30: '1–30 days late', d31_60: '31–60 days late', d61_90: '61–90 days late', d90_plus: 'Over 90 days late' };

/** Ageing bucket for an unpaid invoice, by days past its due date. */
export function ageBucket(dueDate: string | Date, now = new Date()): AgeBucket {
  const days = Math.floor((now.getTime() - new Date(dueDate).getTime()) / 864e5);
  if (days <= 0) return 'current';
  if (days <= 30) return 'd1_30';
  if (days <= 60) return 'd31_60';
  if (days <= 90) return 'd61_90';
  return 'd90_plus';
}

/** First and last day of a YYYY-MM period, as ISO dates. */
export function periodBounds(period: string): { from: string; to: string } {
  const [y, m] = period.split('-').map(Number);
  const from = new Date(Date.UTC(y, m - 1, 1)), to = new Date(Date.UTC(y, m, 0));
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
}
export const currentPeriod = (d = new Date()) => d.toISOString().slice(0, 7);
