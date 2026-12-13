import type { PriceExtent } from '../types.js';
import { logPriceTicks, priceTicks, type PriceTicks } from './priceTicks.js';

/** 'linear': equal price steps take equal space. 'log': equal percentage moves take equal space. */
export type PriceScaleMode = 'linear' | 'log';

/**
 * Maps price to y pixels inside the plot (y = 0 is the top of the plot).
 *
 *   usable = height * (1 - marginTop - marginBottom)
 *   y(p)   = height * marginTop + (max - p) / (max - min) * usable
 *
 * In log mode the same formula runs on log10(price), so a +10% move is the same height
 * anywhere on the chart. Log needs prices above zero: if the range reaches 0 or below, the
 * scale draws linearly until it doesn't (see `effectiveMode`).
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
  mode: PriceScaleMode;
}

export interface PriceScaleOptions {
  mode?: PriceScaleMode;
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
      mode: opts.mode ?? 'linear',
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

  get mode(): PriceScaleMode {
    return this.s.mode;
  }

  setMode(mode: PriceScaleMode): void {
    this.s.mode = mode === 'log' ? 'log' : 'linear';
  }

  /** The mode actually drawn: 'log' only when the whole range is above zero. */
  effectiveMode(): PriceScaleMode {
    return this.s.mode === 'log' && this.s.min > 0 ? 'log' : 'linear';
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

  private toUnit(p: number): number {
    return this.effectiveMode() === 'log' ? Math.log10(p) : p;
  }

  private fromUnit(u: number): number {
    return this.effectiveMode() === 'log' ? Math.pow(10, u) : u;
  }

  priceToY(p: number): number {
    const { height, marginTop, marginBottom } = this.s;
    if (this.effectiveMode() === 'log' && !(p > 0)) return NaN; // no y for a non-positive price on a log axis
    const min = this.toUnit(this.s.min);
    const max = this.toUnit(this.s.max);
    const usable = height * (1 - marginTop - marginBottom);
    return height * marginTop + ((max - this.toUnit(p)) / (max - min)) * usable;
  }

  yToPrice(y: number): number {
    const { height, marginTop, marginBottom } = this.s;
    const min = this.toUnit(this.s.min);
    const max = this.toUnit(this.s.max);
    const usable = height * (1 - marginTop - marginBottom);
    if (usable <= 0) return this.s.min;
    return this.fromUnit(max - ((y - height * marginTop) / usable) * (max - min));
  }

  /** Price levels for grid lines and axis labels, spaced at least `minGapPx` apart. */
  ticks(minGapPx = 30): PriceTicks {
    // The visible price range is wider than [min, max] because of the margins.
    const low = this.yToPrice(this.s.height);
    const high = this.yToPrice(0);
    if (this.effectiveMode() === 'log') return logPriceTicks(low, high, (p) => this.priceToY(p), minGapPx);
    return priceTicks(low, high, this.s.height, minGapPx);
  }
}
