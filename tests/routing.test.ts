import { describe, expect, it } from 'vitest';
import { binStatus, haversineKm, hoursToFull, optimise, tripKm, etas, type Stop } from '../src/domain/routing';
import { normalizePhone, ageBucket, periodBounds, r2 } from '../src/domain/finance';

const depot = { lat: -1.22, lon: 36.9 };
const mk = (n: number, lat: number, lon: number, kg = 100): Stop => ({ id: String(n), label: `S${n}`, lat, lon, estKg: kg });

describe('routing', () => {
  it('measures distance sensibly', () => {
    expect(haversineKm(depot, depot)).toBeCloseTo(0, 5);
    expect(haversineKm({ lat: 0, lon: 0 }, { lat: 0, lon: 1 })).toBeCloseTo(111.19, 0);
  });
  it('never returns a route longer than the order it was given, and visits every stop once', () => {
    const stops = [mk(1, -1.30, 36.95), mk(2, -1.21, 36.91), mk(3, -1.28, 36.88), mk(4, -1.23, 36.93), mk(5, -1.26, 36.9), mk(6, -1.2, 36.97)];
    const r = optimise(depot, stops);
    expect(r.km).toBeLessThanOrEqual(r.baselineKm + 1e-9);
    expect(r.order.map((s) => s.id).sort()).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(r.km).toBeCloseTo(tripKm(depot, r.order), 6);
  });
  it('finds the obvious best order on a straight line', () => {
    const stops = [mk(3, -1.22, 36.93), mk(1, -1.22, 36.91), mk(2, -1.22, 36.92)];
    expect(optimise(depot, stops).order.map((s) => s.id)).toEqual(['1', '2', '3']);
  });
  it('visits heavy stops first when asked', () => {
    const stops = [mk(1, -1.21, 36.91, 10), mk(2, -1.22, 36.92, 500), mk(3, -1.23, 36.93, 20), mk(4, -1.24, 36.94, 400)];
    const ids = optimise(depot, stops, 'fullest_first').order.map((s) => s.id);
    expect(new Set(ids.slice(0, 2))).toEqual(new Set(['2', '4']));
  });
  it('handles zero and one stop', () => {
    expect(optimise(depot, []).km).toBe(0);
    expect(optimise(depot, [mk(1, -1.3, 36.9)]).order).toHaveLength(1);
  });
  it('arrival times increase along the route', () => {
    const e = etas(depot, [mk(1, -1.21, 36.91), mk(2, -1.25, 36.95)], new Date('2026-01-01T06:00:00Z'));
    expect(e[1].getTime()).toBeGreaterThan(e[0].getTime());
  });
});

describe('bins', () => {
  const now = new Date('2026-06-01T12:00:00Z');
  it('classifies fill and silence', () => {
    expect(binStatus(40, now, now)).toBe('ok');
    expect(binStatus(75, now, now)).toBe('high');
    expect(binStatus(90, now, now)).toBe('full');
    expect(binStatus(40, new Date(now.getTime() - 48 * 3600e3), now)).toBe('offline');
    expect(binStatus(40, null, now)).toBe('offline');
  });
  it('predicts when a filling bin will be full', () => {
    const base = new Date('2026-06-01T00:00:00Z').getTime();
    const r = [0, 6, 12].map((h, i) => ({ at: new Date(base + h * 3600e3), fillPct: 20 + i * 12 })); // 2 points per hour
    expect(hoursToFull(r)).toBe(28);
    expect(hoursToFull(r.slice(0, 2))).toBeNull();
    expect(hoursToFull([0, 6, 12].map((h) => ({ at: new Date(base + h * 3600e3), fillPct: 50 })))).toBeNull();
  });
});

describe('finance helpers', () => {
  it('normalises Kenyan phone numbers', () => {
    expect(normalizePhone('0712 345 678')).toBe('254712345678');
    expect(normalizePhone('+254 112 345 678')).toBe('254112345678');
    expect(normalizePhone('712345678')).toBe('254712345678');
    expect(normalizePhone('0212345678')).toBeNull();
    expect(normalizePhone('12345')).toBeNull();
  });
  it('buckets late invoices', () => {
    const now = new Date('2026-06-30T00:00:00Z');
    expect(ageBucket('2026-07-05', now)).toBe('current');
    expect(ageBucket('2026-06-20', now)).toBe('d1_30');
    expect(ageBucket('2026-05-10', now)).toBe('d31_60');
    expect(ageBucket('2026-04-20', now)).toBe('d61_90');
    expect(ageBucket('2026-01-01', now)).toBe('d90_plus');
  });
  it('finds month bounds', () => { expect(periodBounds('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' }); expect(r2(1.005 * 100)).toBe(100.5); });
});
