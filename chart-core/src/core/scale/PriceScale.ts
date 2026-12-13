import type { PriceExtent } from '../types.js';
import { priceTicks, type PriceTicks } from './priceTicks.js';

/**
 * Maps price to y pixels inside the plot (y = 0 is the top of the plot).
 *
 *   usable = height * (1 - marginTop - marginBottom)
 *   y(p)   = height * marginTop + (max - p) / (max - min) * usable
 *
 * Margins keep the highest high and lowest low off the plot edges, so wicks and the
 * last-price tag are never clipped.
 */
export interface PriceScaleState {
  height: number;
  min: number;
  max: number;
  marginTop: number;
  marginBottom: number;
}

export interface PriceScaleOptions {
  marginTop?: number;
  marginBottom?: number;
}

export class PriceScale {
  private s: PriceScaleState;

  constructor(opts: PriceScaleOptions = {}) {
    this.s = {
      height: 0,
      min: 0,
      max: 1,
      marginTop: opts.marginTop ?? 0.1,
      marginBottom: opts.marginBottom ?? 0.1,
    };
  }

  get height(): number {
    return this.s.height;
  }
  get min(): number {
    return this.s.min;
  }
  get max(): number {
    return this.s.max;
  }

  state(): PriceScaleState {
    return { ...this.s };
  }

  setMargins(top: number, bottom: number): void {
    const t = Math.min(0.45, Math.max(0, top));
    const b = Math.min(0.45, Math.max(0, bottom));
    this.s.marginTop = t;
    this.s.marginBottom = b;
  }

  setHeight(height: number): void {
    this.s.height = Math.max(0, height);
  }

  /**
   * Set the price range. Swaps reversed bounds, ignores non-finite input, and widens a
   * flat range (all bars at one price) so we never divide by zero.
   */
  setRange(min: number, max: number): void {
    if (!Number.isFinite(min) || !Number.isFinite(max)) return;
    if (max < min) [min, max] = [max, min];
    if (max - min < 1e-12) {
      const pad = Math.abs(max) * 0.005 || 1;
      min -= pad;
      max += pad;
    }
    this.s.min = min;
    this.s.max = max;
  }

  /** Fit to an extent; a null extent (nothing visible) keeps the current range. */
  autoscale(extent: PriceExtent | null): void {
    if (extent) this.setRange(extent.min, extent.max);
  }

  priceToY(p: number): number {
    const { height, min, max, marginTop, marginBottom } = this.s;
    const usable = height * (1 - marginTop - marginBottom);
    return height * marginTop + ((max - p) / (max - min)) * usable;
  }

  yToPrice(y: number): number {
    const { height, min, max, marginTop, marginBottom } = this.s;
    const usable = height * (1 - marginTop - marginBottom);
    if (usable <= 0) return min;
    return max - ((y - height * marginTop) / usable) * (max - min);
  }

  /** Price levels for grid lines and axis labels, spaced at least `minGapPx` apart. */
  ticks(minGapPx = 30): PriceTicks {
    // The visible price range is wider than [min, max] because of the margins.
    return priceTicks(this.yToPrice(this.s.height), this.yToPrice(0), this.s.height, minGapPx);
  }
}
