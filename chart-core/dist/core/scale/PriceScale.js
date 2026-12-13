import { priceTicks } from './priceTicks.js';
export class PriceScale {
    constructor(opts = {}) {
        this.s = {
            height: 0,
            min: 0,
            max: 1,
            marginTop: opts.marginTop ?? 0.1,
            marginBottom: opts.marginBottom ?? 0.1,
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
    priceToY(p) {
        const { height, min, max, marginTop, marginBottom } = this.s;
        const usable = height * (1 - marginTop - marginBottom);
        return height * marginTop + ((max - p) / (max - min)) * usable;
    }
    yToPrice(y) {
        const { height, min, max, marginTop, marginBottom } = this.s;
        const usable = height * (1 - marginTop - marginBottom);
        if (usable <= 0)
            return min;
        return max - ((y - height * marginTop) / usable) * (max - min);
    }
    /** Price levels for grid lines and axis labels, spaced at least `minGapPx` apart. */
    ticks(minGapPx = 30) {
        // The visible price range is wider than [min, max] because of the margins.
        return priceTicks(this.yToPrice(this.s.height), this.yToPrice(0), this.s.height, minGapPx);
    }
}
//# sourceMappingURL=PriceScale.js.map