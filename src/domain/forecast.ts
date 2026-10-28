/** Least-squares trend with a prediction band. Deliberately simple: with a few weeks of data, anything fancier would be false precision. */
export type Forecast = { slope: number; intercept: number; r2: number; se: number; values: { value: number; low: number; high: number }[]; confidence: 'low' | 'fair' | 'good'; weeksUsed: number };

export function linearFit(ys: number[]) {
  const n = ys.length;
  if (n < 2) return { slope: 0, intercept: ys[0] ?? 0, r2: 0, se: 0 };
  const xs = ys.map((_, i) => i);
  const mx = (n - 1) / 2, my = ys.reduce((a, b) => a + b, 0) / n;
  const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  const sxy = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0);
  const slope = sxx ? sxy / sxx : 0, intercept = my - slope * mx;
  const ssRes = ys.reduce((a, y, i) => a + (y - (intercept + slope * i)) ** 2, 0), ssTot = ys.reduce((a, y) => a + (y - my) ** 2, 0);
  return { slope, intercept, r2: ssTot ? Math.max(0, 1 - ssRes / ssTot) : 0, se: n > 2 ? Math.sqrt(ssRes / (n - 2)) : 0 };
}

/** Projects the next `ahead` periods. The band is about 80% (1.28 standard errors) and never goes below zero. */
export function forecast(ys: number[], ahead = 4): Forecast {
  const f = linearFit(ys);
  const n = ys.length;
  const values = Array.from({ length: ahead }, (_, k) => {
    const v = Math.max(0, f.intercept + f.slope * (n + k));
    const w = 1.28 * f.se * Math.sqrt(1 + (k + 1) / Math.max(n, 1));
    return { value: v, low: Math.max(0, v - w), high: v + w };
  });
  const confidence: Forecast['confidence'] = n < 6 ? 'low' : f.r2 > 0.6 ? 'good' : f.r2 > 0.25 ? 'fair' : 'low';
  return { ...f, values, confidence, weeksUsed: n };
}
