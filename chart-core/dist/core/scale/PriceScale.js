import { logPriceTicks, priceTicks } from './priceTicks.js';
export class PriceScale {
    constructor(opts = {}) {
        this.s = {
            height: 0,
            min: 0,
            max: 1,
            marginTop: opts.marginTop ?? 0.1,
            marginBottom: opts.marginBottom ?? 0.1,
            mode: opts.mode ?? 'linear',
        };
    }
    get height() {
        return this.s.height;
    }
    get min() {
        return this.s.min;
    }
    get max() {
        return this.s.max;
    }
    get mode() {
        return this.s.mode;
    }
    setMode(mode) {
        this.s.mode = mode === 'log' ? 'log' : 'linear';
    }
    /** The mode actually drawn: 'log' only when the whole range is above zero. */
    effectiveMode() {
        return this.s.mode === 'log' && this.s.min > 0 ? 'log' : 'linear';
    }
    state() {
        return { ...this.s };
    }
    setMargins(top, bottom) {
        const t = Math.min(0.45, Math.max(0, top));
        const b = Math.min(0.45, Math.max(0, bottom));
        this.s.marginTop = t;
        this.s.marginBottom = b;
    }
    setHeight(height) {
        this.s.height = Math.max(0, height);
    }
    /**
     * Set the price range. Swaps reversed bounds, ignores non-finite input, and widens a
     * flat range (all bars at one price) so we never divide by zero.
     */
    setRange(min, max) {
        if (!Number.isFinite(min) || !Number.isFinite(max))
            return;
        if (max < min)
            [min, max] = [max, min];
        if (max - min < 1e-12) {
            const pad = Math.abs(max) * 0.005 || 1;
            min -= pad;
            max += pad;
        }
        this.s.min = min;
        this.s.max = max;
    }
    /** Fit to an extent; a null extent (nothing visible) keeps the current range. */
    autoscale(extent) {
        if (extent)
            this.setRange(extent.min, extent.max);
    }
    toUnit(p) {
        return this.effectiveMode() === 'log' ? Math.log10(p) : p;
    }
    fromUnit(u) {
        return this.effectiveMode() === 'log' ? Math.pow(10, u) : u;
    }
    priceToY(p) {
        const { height, marginTop, marginBottom } = this.s;
        if (this.effectiveMode() === 'log' && !(p > 0))
            return NaN; // no y for a non-positive price on a log axis
        const min = this.toUnit(this.s.min);
        const max = this.toUnit(this.s.max);
        const usable = height * (1 - marginTop - marginBottom);
        return height * marginTop + ((max - this.toUnit(p)) / (max - min)) * usable;
    }
    yToPrice(y) {
        const { height, marginTop, marginBottom } = this.s;
        const min = this.toUnit(this.s.min);
        const max = this.toUnit(this.s.max);
        const usable = height * (1 - marginTop - marginBottom);
        if (usable <= 0)
            return this.s.min;
        return this.fromUnit(max - ((y - height * marginTop) / usable) * (max - min));
    }
    /** Price levels for grid lines and axis labels, spaced at least `minGapPx` apart. */
    ticks(minGapPx = 30) {
        // The visible price range is wider than [min, max] because of the margins.
        const low = this.yToPrice(this.s.height);
        const high = this.yToPrice(0);
        if (this.effectiveMode() === 'log')
            return logPriceTicks(low, high, (p) => this.priceToY(p), minGapPx);
        return priceTicks(low, high, this.s.height, minGapPx);
    }
}
//# sourceMappingURL=PriceScale.js.map