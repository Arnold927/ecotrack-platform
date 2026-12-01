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

/** The month that is billed on and after the 1st: the one that has just ended. Per-pickup plans can only be counted once the month is over. */
export function billingPeriod(d = new Date()): string {
  const y = d.getUTCFullYear(), m = d.getUTCMonth();
  return new Date(Date.UTC(y, m - 1, 1)).toISOString().slice(0, 7);
}

/** Whole days an invoice is past its due date (0 when it is not yet due, or due today). Both are ISO dates. */
export function daysOverdue(dueDate: string, today: string): number {
  return Math.max(0, Math.floor((Date.parse(today.slice(0, 10)) - Date.parse(dueDate.slice(0, 10))) / 864e5));
}

/** Days past due at which a reminder goes out. Each one is sent once. */
export const REMINDER_STAGES = [7, 14, 30] as const;

/** The latest reminder stage an invoice has reached, or null if it is not yet 7 days late. */
export function reminderStage(days: number): (typeof REMINDER_STAGES)[number] | null {
  let s: (typeof REMINDER_STAGES)[number] | null = null;
  for (const x of REMINDER_STAGES) if (days >= x) s = x;
  return s;
}
