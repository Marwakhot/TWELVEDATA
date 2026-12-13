// "Nice" price levels: steps of 1, 2, 2.5 or 5 times a power of ten, like a human would pick.

export interface PriceTicks {
  step: number;
  /** Decimals needed to print `step` exactly (2.5 -> 1, 0.05 -> 2, 100 -> 0). */
  decimals: number;
  values: number[];
}

export function niceStep(rough: number): number {
  if (!(rough > 0) || !Number.isFinite(rough)) return 1;
  const pow = Math.pow(10, Math.floor(Math.log10(rough)));
  const m = rough / pow;
  const nice = m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10;
  return nice * pow;
}

/** Smallest number of decimals that prints `step` without rounding it. */
export function decimalsFor(step: number): number {
  for (let d = 0; d <= 12; d++) {
    const scaled = step * Math.pow(10, d);
    if (Math.abs(Math.round(scaled) - scaled) < 1e-7 * Math.max(1, scaled)) return d;
  }
  return 12;
}

/** Ticks covering [low, high] across `heightPx` pixels, at least `minGapPx` apart. */
export function priceTicks(low: number, high: number, heightPx: number, minGapPx = 30): PriceTicks {
  if (!(high > low) || !(heightPx > 0)) return { step: 1, decimals: 0, values: [] };
  const maxCount = Math.max(1, Math.floor(heightPx / minGapPx));
  const step = niceStep((high - low) / maxCount);
  const decimals = decimalsFor(step);
  const firstIndex = Math.ceil(low / step);
  const lastIndex = Math.floor(high / step);
  const values: number[] = [];
  // Multiply an integer index instead of adding `step` in a loop, so float error never builds up.
  for (let i = firstIndex; i <= lastIndex && values.length < 1000; i++) {
    values.push(Number((i * step).toFixed(decimals)));
  }
  return { step, decimals, values };
}

/**
 * Ticks for a log axis. Candidates are 1, 2 and 5 times each power of ten in range; when the
 * range is under one decade, a finer linear "nice" step is added so a short range still has labels.
 * Then, from the top down, a candidate is kept only if it is at least `minGapPx` from the last
 * kept one (on a log axis equal price steps are not equal pixel steps, so we measure in pixels).
 */
export function logPriceTicks(low: number, high: number, priceToY: (p: number) => number, minGapPx = 30): PriceTicks {
  if (!(low > 0) || !(high > low)) return { step: 1, decimals: 0, values: [] };
  const candidates = new Set<number>();
  for (let k = Math.floor(Math.log10(low)); k <= Math.ceil(Math.log10(high)); k++) {
    const pow = Math.pow(10, k);
    for (const m of [1, 2, 5]) candidates.add(Number((m * pow).toPrecision(12)));
  }
  if (high / low < 10) {
    const span = Math.abs(priceToY(low) - priceToY(high));
    const fine = priceTicks(low, high, span, minGapPx);
    for (const v of fine.values) candidates.add(v);
  }
  const sorted = [...candidates].filter((v) => v >= low && v <= high).sort((a, b) => b - a);
  const values: number[] = [];
  let lastY = -Infinity;
  for (const v of sorted) {
    const y = priceToY(v);
    if (y - lastY >= minGapPx) {
      values.push(v);
      lastY = y;
    }
  }
  values.reverse();
  let decimals = 0;
  for (const v of values) decimals = Math.max(decimals, decimalsFor(v));
  const step = values.length > 1 ? values[1] - values[0] : 1;
  return { step, decimals, values };
}

export function formatPrice(v: number, decimals: number): string {
  return v.toFixed(Math.max(0, Math.min(12, decimals)));
}
