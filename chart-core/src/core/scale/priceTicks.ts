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

export function formatPrice(v: number, decimals: number): string {
  return v.toFixed(Math.max(0, Math.min(12, decimals)));
}
