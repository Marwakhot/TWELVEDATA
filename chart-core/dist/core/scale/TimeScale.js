export const DEFAULT_BAR_SPACING = 8;
export const DEFAULT_MIN_BAR_SPACING = 0.5;
export const DEFAULT_MAX_BAR_SPACING = 60;
export class TimeScale {
    constructor(intervalMs, opts = {}) {
        assertInterval(intervalMs);
        this.minBarSpacing = opts.minBarSpacing ?? DEFAULT_MIN_BAR_SPACING;
        this.maxBarSpacing = opts.maxBarSpacing ?? DEFAULT_MAX_BAR_SPACING;
        this.s = {
            intervalMs,
            width: 0,
            barSpacing: this.clampSpacing(opts.barSpacing ?? DEFAULT_BAR_SPACING),
            rightSlot: 0,
            originMs: 0,
        };
    }
    get intervalMs() {
        return this.s.intervalMs;
    }
    get width() {
        return this.s.width;
    }
    get barSpacing() {
        return this.s.barSpacing;
    }
    get rightSlot() {
        return this.s.rightSlot;
    }
    get originMs() {
        return this.s.originMs ?? 0;
    }
    /** A copy of the full state: enough to save, restore or port the view. */
    state() {
        return { ...this.s };
    }
    restore(state) {
        assertInterval(state.intervalMs);
        this.s = {
            intervalMs: state.intervalMs,
            width: Math.max(0, state.width),
            barSpacing: this.clampSpacing(state.barSpacing),
            rightSlot: state.rightSlot,
            originMs: state.originMs !== undefined && Number.isFinite(state.originMs) ? normOrigin(state.originMs, state.intervalMs) : normOrigin(this.originMs, state.intervalMs),
        };
    }
    /**
     * Move the slot grid so that bar open time `t` sits exactly on a slot. The moment at the right
     * edge stays where it is, so the view does not jump.
     */
    alignTo(t) {
        if (!Number.isFinite(t))
            return;
        const next = normOrigin(t, this.s.intervalMs);
        if (next === this.originMs)
            return;
        const rightTime = this.slotToTime(this.s.rightSlot);
        this.s.originMs = next;
        this.s.rightSlot = this.timeToSlot(rightTime);
    }
    /** True when bar open time `t` sits exactly on a slot of the current grid. */
    isAligned(t) {
        return normOrigin(t, this.s.intervalMs) === this.originMs;
    }
    /** Resize keeps the right edge where it is, so the live edge stays in view. */
    setWidth(width) {
        this.s.width = Math.max(0, width);
    }
    /**
     * Timeframe switch: keeps the same moment at the right edge; zoom (px per bar) is unchanged.
     * The grid restarts at the epoch; the next history load aligns it to the new bars.
     */
    setInterval(intervalMs) {
        assertInterval(intervalMs);
        const rightTime = this.slotToTime(this.s.rightSlot);
        this.s.intervalMs = intervalMs;
        this.s.originMs = normOrigin(this.originMs, intervalMs);
        this.s.rightSlot = this.timeToSlot(rightTime);
    }
    // ---- conversions --------------------------------------------------------
    timeToSlot(t) {
        return (t - this.originMs) / this.s.intervalMs;
    }
    slotToTime(slot) {
        return slot * this.s.intervalMs + this.originMs;
    }
    slotToX(slot) {
        return this.s.width - (this.s.rightSlot - slot) * this.s.barSpacing;
    }
    xToSlot(x) {
        return this.s.rightSlot - (this.s.width - x) / this.s.barSpacing;
    }
    timeToX(t) {
        return this.slotToX(this.timeToSlot(t));
    }
    xToTime(x) {
        return this.slotToTime(this.xToSlot(x));
    }
    /** Open time of the bar slot under x (what a crosshair should snap to). */
    barTimeAtX(x) {
        return this.slotToTime(Math.round(this.xToSlot(x)));
    }
    // ---- what is visible ----------------------------------------------------
    /** Number of bar slots that fit in the plot (may be fractional). */
    visibleBarCount() {
        return this.s.width / this.s.barSpacing;
    }
    visibleSlots() {
        return { from: this.s.rightSlot - this.visibleBarCount(), to: this.s.rightSlot };
    }
    visibleTimes() {
        const v = this.visibleSlots();
        return { from: this.slotToTime(v.from), to: this.slotToTime(v.to) };
    }
    /** Pixels per millisecond: used by the time-tick generator. */
    pxPerMs() {
        return this.s.barSpacing / this.s.intervalMs;
    }
    // ---- moving the view ----------------------------------------------------
    /** Put bar time `t` at the right edge, leaving `rightOffsetBars` empty slots after it. */
    scrollToTime(t, rightOffsetBars = 0) {
        this.s.rightSlot = this.timeToSlot(t) + rightOffsetBars;
    }
    /** Drag by dx pixels. Positive dx (drag right) reveals older bars. */
    pan(dx) {
        this.s.rightSlot -= dx / this.s.barSpacing;
    }
    /**
     * Zoom by `factor` (>1 zooms in) keeping the slot under `anchorX` fixed on screen.
     * Default anchor is the right edge, so zooming keeps the latest bars in view.
     */
    zoom(factor, anchorX = this.s.width) {
        if (!(factor > 0) || !Number.isFinite(factor))
            return;
        const anchorSlot = this.xToSlot(anchorX);
        this.s.barSpacing = this.clampSpacing(this.s.barSpacing * factor);
        this.s.rightSlot = anchorSlot + (this.s.width - anchorX) / this.s.barSpacing;
    }
    /** Fit bars [firstT .. lastT] into the plot, with `rightOffsetBars` empty slots at the right. */
    fit(firstT, lastT, rightOffsetBars = 0) {
        const bars = Math.max(1, (lastT - firstT) / this.s.intervalMs + 1 + rightOffsetBars);
        if (this.s.width > 0)
            this.s.barSpacing = this.clampSpacing(this.s.width / bars);
        this.s.rightSlot = this.timeToSlot(lastT) + rightOffsetBars + 0.5;
    }
    /**
     * Keep at least `minVisibleBars` of the data [firstT .. lastT] on screen, so the user can
     * never scroll into an empty chart and get lost. Call after pan/zoom.
     */
    constrain(firstT, lastT, minVisibleBars = 2) {
        // No width yet (chart not laid out): there is no view to keep data in. Clamping now would
        // shift a view the caller set up on purpose (for example "show the latest bars" before first layout).
        if (!(this.s.width > 0))
            return;
        const first = this.timeToSlot(firstT);
        const last = this.timeToSlot(lastT);
        const m = Math.min(minVisibleBars, last - first);
        const lo = first + m; // right edge may not go further left than this
        const hi = last - m + this.visibleBarCount(); // ...nor further right than this
        if (lo > hi)
            return;
        if (this.s.rightSlot < lo)
            this.s.rightSlot = lo;
        else if (this.s.rightSlot > hi)
            this.s.rightSlot = hi;
    }
    clampSpacing(v) {
        return Math.min(this.maxBarSpacing, Math.max(this.minBarSpacing, v));
    }
}
/** `t` modulo `intervalMs`, always in [0, intervalMs). */
function normOrigin(t, intervalMs) {
    const r = t % intervalMs;
    return r < 0 ? r + intervalMs : r;
}
function assertInterval(ms) {
    if (!(ms > 0) || !Number.isFinite(ms))
        throw new RangeError(`intervalMs must be a positive number, got ${ms}`);
}
//# sourceMappingURL=TimeScale.js.map