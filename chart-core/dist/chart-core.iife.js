"use strict";
var ChartCore = (() => {
  var __defProp = Object.defineProperty;
  var __defProps = Object.defineProperties;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropDescs = Object.getOwnPropertyDescriptors;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __getOwnPropSymbols = Object.getOwnPropertySymbols;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __propIsEnum = Object.prototype.propertyIsEnumerable;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __spreadValues = (a, b) => {
    for (var prop in b || (b = {}))
      if (__hasOwnProp.call(b, prop))
        __defNormalProp(a, prop, b[prop]);
    if (__getOwnPropSymbols)
      for (var prop of __getOwnPropSymbols(b)) {
        if (__propIsEnum.call(b, prop))
          __defNormalProp(a, prop, b[prop]);
      }
    return a;
  };
  var __spreadProps = (a, b) => __defProps(a, __getOwnPropDescs(b));
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/index.ts
  var index_exports = {};
  __export(index_exports, {
    CandleStore: () => CandleStore,
    CanvasRenderer: () => CanvasRenderer,
    ChartModel: () => ChartModel,
    DEFAULT_MAX_BARS: () => DEFAULT_MAX_BARS,
    GapOverlay: () => GapOverlay,
    INTERVALS: () => INTERVALS,
    Inertia: () => Inertia,
    InputHandler: () => InputHandler,
    LevelsOverlay: () => LevelsOverlay,
    LiveSync: () => LiveSync,
    MovingAverageOverlay: () => MovingAverageOverlay,
    PriceScale: () => PriceScale,
    ScenarioOverlay: () => ScenarioOverlay,
    TimeScale: () => TimeScale,
    VelocityTracker: () => VelocityTracker,
    atr: () => atr,
    computeFrame: () => computeFrame,
    computeLayout: () => computeLayout,
    createChart: () => createChart,
    darkTheme: () => darkTheme,
    decimalsFor: () => decimalsFor,
    detectLevels: () => detectLevels,
    findGaps: () => findGaps,
    findPivots: () => findPivots,
    formatDateTime: () => formatDateTime,
    formatPrice: () => formatPrice,
    isOlderSnapshot: () => isOlderSnapshot,
    isValidBar: () => isValidBar,
    lightTheme: () => lightTheme,
    logPriceTicks: () => logPriceTicks,
    movingAverage: () => movingAverage,
    niceStep: () => niceStep,
    pinchStep: () => pinchStep,
    priceTicks: () => priceTicks,
    simulateScenario: () => simulateScenario,
    timeTicks: () => timeTicks,
    touchProbability: () => touchProbability,
    visibleIndexRange: () => visibleIndexRange,
    wheelToAction: () => wheelToAction
  });

  // src/core/data/validate.ts
  function isValidBar(b) {
    if (!b || typeof b !== "object") return false;
    const { t, o, h, l, c } = b;
    if (!Number.isFinite(t) || !Number.isFinite(o) || !Number.isFinite(h) || !Number.isFinite(l) || !Number.isFinite(c)) {
      return false;
    }
    if (t < 0) return false;
    if (h < l) return false;
    if (h < Math.max(o, c) || l > Math.min(o, c)) return false;
    if (b.v != null && (!Number.isFinite(b.v) || b.v < 0)) return false;
    return true;
  }
  function copyBar(b) {
    var _a;
    return { t: b.t, o: b.o, h: b.h, l: b.l, c: b.c, v: (_a = b.v) != null ? _a : null };
  }
  function sameBar(a, b) {
    var _a, _b;
    return a.t === b.t && a.o === b.o && a.h === b.h && a.l === b.l && a.c === b.c && ((_a = a.v) != null ? _a : null) === ((_b = b.v) != null ? _b : null);
  }

  // src/core/data/CandleStore.ts
  var CandleStore = class {
    constructor() {
      this.bars = [];
      this._version = 0;
    }
    get version() {
      return this._version;
    }
    get length() {
      return this.bars.length;
    }
    at(i) {
      return this.bars[i];
    }
    first() {
      return this.bars[0];
    }
    last() {
      return this.bars[this.bars.length - 1];
    }
    /** A copy of all bars, for export or debugging. Not used on the render path. */
    toArray() {
      return this.bars.slice();
    }
    clear() {
      if (this.bars.length === 0) return;
      this.bars = [];
      this._version++;
    }
    /**
     * Replace everything with a history snapshot. The input may be unsorted and contain
     * duplicates or bad rows; it is cleaned here once so every later step can trust the data.
     */
    setHistory(input) {
      let rejected = 0;
      const valid = [];
      for (const b of input) {
        if (isValidBar(b)) valid.push(copyBar(b));
        else rejected++;
      }
      valid.sort((a, b) => a.t - b.t);
      const out = [];
      let duplicates = 0;
      for (const b of valid) {
        const prev = out[out.length - 1];
        if (prev && prev.t === b.t) {
          out[out.length - 1] = b;
          duplicates++;
        } else {
          out.push(b);
        }
      }
      this.bars = out;
      this._version++;
      return { accepted: out.length, rejected, duplicates };
    }
    /** Write one bar. Same `t` replaces, new `t` is placed in time order. */
    upsert(input) {
      if (!isValidBar(input)) return "rejected";
      const bar = copyBar(input);
      const n = this.bars.length;
      const last = this.bars[n - 1];
      if (!last || bar.t > last.t) {
        this.bars.push(bar);
        this._version++;
        return "appended";
      }
      if (bar.t === last.t) {
        if (sameBar(last, bar)) return "duplicate";
        this.bars[n - 1] = bar;
        this._version++;
        return "updated";
      }
      const i = this.lowerBound(bar.t);
      const existing = this.bars[i];
      if (existing && existing.t === bar.t) {
        if (sameBar(existing, bar)) return "duplicate";
        this.bars[i] = bar;
        this._version++;
        return "updated";
      }
      this.bars.splice(i, 0, bar);
      this._version++;
      return "inserted";
    }
    /** Remove the `n` oldest bars (memory limit). Returns how many were removed. */
    trimFront(n) {
      const k = Math.min(this.bars.length, Math.max(0, Math.floor(n)));
      if (k === 0) return 0;
      this.bars.splice(0, k);
      this._version++;
      return k;
    }
    /** Upsert many bars (e.g. a backfill after a reconnect) and report what happened to each. */
    merge(input) {
      const r = { appended: 0, updated: 0, inserted: 0, duplicate: 0, rejected: 0 };
      for (const b of input) r[this.upsert(b)]++;
      return r;
    }
    /** Index of the bar with exactly this `t`, or -1. */
    indexOf(t) {
      var _a;
      const i = this.lowerBound(t);
      return ((_a = this.bars[i]) == null ? void 0 : _a.t) === t ? i : -1;
    }
    /** First index whose `t` is >= the given time (length if none). */
    lowerBound(t) {
      let lo = 0;
      let hi = this.bars.length;
      while (lo < hi) {
        const mid = lo + hi >>> 1;
        if (this.bars[mid].t < t) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    }
    /** First index whose `t` is > the given time (length if none). */
    upperBound(t) {
      let lo = 0;
      let hi = this.bars.length;
      while (lo < hi) {
        const mid = lo + hi >>> 1;
        if (this.bars[mid].t <= t) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    }
    /** Half-open index range [start, end) of bars with from <= t <= to. */
    range(from, to) {
      if (to < from) return { start: 0, end: 0 };
      return { start: this.lowerBound(from), end: this.upperBound(to) };
    }
    /** Lowest low and highest high over [start, end), or null when empty. */
    extent(start, end) {
      const s = Math.max(0, start);
      const e = Math.min(this.bars.length, end);
      if (e <= s) return null;
      let min = Infinity;
      let max = -Infinity;
      for (let i = s; i < e; i++) {
        const b = this.bars[i];
        if (b.l < min) min = b.l;
        if (b.h > max) max = b.h;
      }
      return { min, max };
    }
  };

  // src/core/scale/priceTicks.ts
  function niceStep(rough) {
    if (!(rough > 0) || !Number.isFinite(rough)) return 1;
    const pow = Math.pow(10, Math.floor(Math.log10(rough)));
    const m = rough / pow;
    const nice = m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10;
    return nice * pow;
  }
  function decimalsFor(step) {
    for (let d = 0; d <= 12; d++) {
      const scaled = step * Math.pow(10, d);
      if (Math.abs(Math.round(scaled) - scaled) < 1e-7 * Math.max(1, scaled)) return d;
    }
    return 12;
  }
  function priceTicks(low, high, heightPx, minGapPx = 30) {
    if (!(high > low) || !(heightPx > 0)) return { step: 1, decimals: 0, values: [] };
    const maxCount = Math.max(1, Math.floor(heightPx / minGapPx));
    const step = niceStep((high - low) / maxCount);
    const decimals = decimalsFor(step);
    const firstIndex = Math.ceil(low / step);
    const lastIndex = Math.floor(high / step);
    const values = [];
    for (let i = firstIndex; i <= lastIndex && values.length < 1e3; i++) {
      values.push(Number((i * step).toFixed(decimals)));
    }
    return { step, decimals, values };
  }
  function logPriceTicks(low, high, priceToY, minGapPx = 30) {
    if (!(low > 0) || !(high > low)) return { step: 1, decimals: 0, values: [] };
    const candidates = /* @__PURE__ */ new Set();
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
    const values = [];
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
  function formatPrice(v, decimals) {
    return v.toFixed(Math.max(0, Math.min(12, decimals)));
  }

  // src/core/frame.ts
  function computeLayout(width, height, priceAxisWidth, timeAxisHeight, bottomReserve = 0) {
    const w = Math.max(0, width);
    const h = Math.max(0, height);
    const axisW = Math.min(w, Math.max(0, priceAxisWidth));
    const axisH = Math.min(h, Math.max(0, timeAxisHeight));
    const plotW = w - axisW;
    const plotH = h - axisH;
    const reserve = Math.min(plotH * 0.8, Math.max(0, bottomReserve));
    return {
      width: w,
      height: h,
      plot: { x: 0, y: 0, w: plotW, h: plotH },
      main: { x: 0, y: 0, w: plotW, h: plotH - reserve },
      reserve: { x: 0, y: plotH - reserve, w: plotW, h: reserve },
      priceAxis: { x: plotW, y: 0, w: axisW, h: plotH },
      timeAxis: { x: 0, y: plotH, w: plotW, h: axisH }
    };
  }
  function visibleIndexRange(store, time) {
    const v = time.visibleSlots();
    return store.range(time.slotToTime(Math.floor(v.from) - 1), time.slotToTime(Math.ceil(v.to) + 1));
  }
  function computeFrame(width, height, store, time, price, measureText, opts = {}, prevAxisWidth) {
    var _a, _b, _c, _d, _e, _f, _g;
    const timeAxisHeight = (_a = opts.timeAxisHeight) != null ? _a : 26;
    const pad = (_b = opts.axisPadding) != null ? _b : 8;
    const minAxis = (_c = opts.minPriceAxisWidth) != null ? _c : 48;
    const hysteresis = (_d = opts.shrinkHysteresis) != null ? _d : 12;
    const plotH = Math.max(0, height - timeAxisHeight);
    const reserve = Math.min(plotH * 0.8, Math.max(0, (_e = opts.bottomReserve) != null ? _e : 0));
    price.setHeight(plotH - reserve);
    let axisW = Math.max(minAxis, prevAxisWidth != null ? prevAxisWidth : minAxis);
    let visible = { start: 0, end: 0 };
    let ticks = { step: 1, decimals: 0, values: [] };
    let decimals = 2;
    for (let pass = 0; pass < 3; pass++) {
      time.setWidth(Math.max(0, width - axisW));
      visible = visibleIndexRange(store, time);
      price.autoscale(store.extent(visible.start, visible.end));
      ticks = price.ticks((_f = opts.priceTickGap) != null ? _f : 30);
      decimals = (_g = opts.pricePrecision) != null ? _g : Math.max(2, ticks.decimals);
      const labels = ticks.values.map((v) => formatPrice(v, ticks.decimals));
      const last = store.last();
      if (last) labels.push(formatPrice(last.c, decimals));
      let widest = 0;
      for (const s of labels) widest = Math.max(widest, measureText(s));
      const need = Math.max(minAxis, Math.ceil(widest + pad * 2));
      let next = axisW;
      if (need > axisW) next = need;
      else if (need < axisW - hysteresis) next = need;
      if (next === axisW) break;
      axisW = next;
    }
    return { layout: computeLayout(width, height, axisW, timeAxisHeight, reserve), visible, priceTicks: ticks, priceDecimals: decimals };
  }

  // src/core/scale/PriceScale.ts
  var PriceScale = class {
    constructor(opts = {}) {
      var _a, _b, _c;
      this.s = {
        height: 0,
        min: 0,
        max: 1,
        marginTop: (_a = opts.marginTop) != null ? _a : 0.1,
        marginBottom: (_b = opts.marginBottom) != null ? _b : 0.1,
        mode: (_c = opts.mode) != null ? _c : "linear"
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
      this.s.mode = mode === "log" ? "log" : "linear";
    }
    /** The mode actually drawn: 'log' only when the whole range is above zero. */
    effectiveMode() {
      return this.s.mode === "log" && this.s.min > 0 ? "log" : "linear";
    }
    state() {
      return __spreadValues({}, this.s);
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
      if (!Number.isFinite(min) || !Number.isFinite(max)) return;
      if (max < min) [min, max] = [max, min];
      if (max - min < 1e-12) {
        const pad = Math.abs(max) * 5e-3 || 1;
        min -= pad;
        max += pad;
      }
      this.s.min = min;
      this.s.max = max;
    }
    /** Fit to an extent; a null extent (nothing visible) keeps the current range. */
    autoscale(extent) {
      if (extent) this.setRange(extent.min, extent.max);
    }
    toUnit(p) {
      return this.effectiveMode() === "log" ? Math.log10(p) : p;
    }
    fromUnit(u) {
      return this.effectiveMode() === "log" ? Math.pow(10, u) : u;
    }
    priceToY(p) {
      const { height, marginTop, marginBottom } = this.s;
      if (this.effectiveMode() === "log" && !(p > 0)) return NaN;
      const min = this.toUnit(this.s.min);
      const max = this.toUnit(this.s.max);
      const usable = height * (1 - marginTop - marginBottom);
      return height * marginTop + (max - this.toUnit(p)) / (max - min) * usable;
    }
    yToPrice(y) {
      const { height, marginTop, marginBottom } = this.s;
      const min = this.toUnit(this.s.min);
      const max = this.toUnit(this.s.max);
      const usable = height * (1 - marginTop - marginBottom);
      if (usable <= 0) return this.s.min;
      return this.fromUnit(max - (y - height * marginTop) / usable * (max - min));
    }
    /** Price levels for grid lines and axis labels, spaced at least `minGapPx` apart. */
    ticks(minGapPx = 30) {
      const low = this.yToPrice(this.s.height);
      const high = this.yToPrice(0);
      if (this.effectiveMode() === "log") return logPriceTicks(low, high, (p) => this.priceToY(p), minGapPx);
      return priceTicks(low, high, this.s.height, minGapPx);
    }
  };

  // src/core/scale/TimeScale.ts
  var DEFAULT_BAR_SPACING = 8;
  var DEFAULT_MIN_BAR_SPACING = 0.5;
  var DEFAULT_MAX_BAR_SPACING = 60;
  var TimeScale = class {
    constructor(intervalMs, opts = {}) {
      var _a, _b, _c;
      assertInterval(intervalMs);
      this.minBarSpacing = (_a = opts.minBarSpacing) != null ? _a : DEFAULT_MIN_BAR_SPACING;
      this.maxBarSpacing = (_b = opts.maxBarSpacing) != null ? _b : DEFAULT_MAX_BAR_SPACING;
      this.s = {
        intervalMs,
        width: 0,
        barSpacing: this.clampSpacing((_c = opts.barSpacing) != null ? _c : DEFAULT_BAR_SPACING),
        rightSlot: 0,
        originMs: 0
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
      var _a;
      return (_a = this.s.originMs) != null ? _a : 0;
    }
    /** A copy of the full state: enough to save, restore or port the view. */
    state() {
      return __spreadValues({}, this.s);
    }
    restore(state) {
      assertInterval(state.intervalMs);
      this.s = {
        intervalMs: state.intervalMs,
        width: Math.max(0, state.width),
        barSpacing: this.clampSpacing(state.barSpacing),
        rightSlot: state.rightSlot,
        originMs: state.originMs !== void 0 && Number.isFinite(state.originMs) ? normOrigin(state.originMs, state.intervalMs) : normOrigin(this.originMs, state.intervalMs)
      };
    }
    /**
     * Move the slot grid so that bar open time `t` sits exactly on a slot. The moment at the right
     * edge stays where it is, so the view does not jump.
     */
    alignTo(t) {
      if (!Number.isFinite(t)) return;
      const next = normOrigin(t, this.s.intervalMs);
      if (next === this.originMs) return;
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
      if (!(factor > 0) || !Number.isFinite(factor)) return;
      const anchorSlot = this.xToSlot(anchorX);
      this.s.barSpacing = this.clampSpacing(this.s.barSpacing * factor);
      this.s.rightSlot = anchorSlot + (this.s.width - anchorX) / this.s.barSpacing;
    }
    /** Fit bars [firstT .. lastT] into the plot, with `rightOffsetBars` empty slots at the right. */
    fit(firstT, lastT, rightOffsetBars = 0) {
      const bars = Math.max(1, (lastT - firstT) / this.s.intervalMs + 1 + rightOffsetBars);
      if (this.s.width > 0) this.s.barSpacing = this.clampSpacing(this.s.width / bars);
      this.s.rightSlot = this.timeToSlot(lastT) + rightOffsetBars + 0.5;
    }
    /**
     * Keep at least `minVisibleBars` of the data [firstT .. lastT] on screen, so the user can
     * never scroll into an empty chart and get lost. Call after pan/zoom.
     */
    constrain(firstT, lastT, minVisibleBars = 2) {
      if (!(this.s.width > 0)) return;
      const first = this.timeToSlot(firstT);
      const last = this.timeToSlot(lastT);
      const m = Math.min(minVisibleBars, last - first);
      const lo = first + m;
      const hi = last - m + this.visibleBarCount();
      if (lo > hi) return;
      if (this.s.rightSlot < lo) this.s.rightSlot = lo;
      else if (this.s.rightSlot > hi) this.s.rightSlot = hi;
    }
    clampSpacing(v) {
      return Math.min(this.maxBarSpacing, Math.max(this.minBarSpacing, v));
    }
  };
  function normOrigin(t, intervalMs) {
    const r = t % intervalMs;
    return r < 0 ? r + intervalMs : r;
  }
  function assertInterval(ms) {
    if (!(ms > 0) || !Number.isFinite(ms)) throw new RangeError(`intervalMs must be a positive number, got ${ms}`);
  }

  // src/core/live/LiveSync.ts
  function isOlderSnapshot(incoming, current) {
    if (incoming.h < current.h || incoming.l > current.l) return true;
    if (incoming.v != null && current.v != null && incoming.v < current.v) return true;
    return false;
  }
  var _LiveSync = class _LiveSync {
    /**
     * @param isAligned tells whether a bar open time sits on the chart's bar grid. Without it every
     *   time is accepted. It is skipped while the store is empty (the first bar sets the grid).
     */
    constructor(store, isAligned) {
      this.store = store;
      this.isAligned = isAligned;
      this.seqs = /* @__PURE__ */ new Map();
      this.buffer = [];
      this._resyncing = false;
      this.stats = emptyStats();
    }
    get resyncing() {
      return this._resyncing;
    }
    /**
     * Apply one live bar. `opts.seq` is optional: a per-message sequence number from the server.
     * When present, a message whose seq is not newer than the last one seen FOR THAT BAR is stale.
     * A number is accepted in place of `opts` for backward compatibility (it is the seq).
     */
    apply(bar, intervalMs, opts) {
      const o = typeof opts === "number" ? { seq: opts } : opts != null ? opts : {};
      if (this._resyncing) {
        if (!isValidBar(bar)) return this.count({ result: "rejected", gap: null });
        if (this.buffer.length >= _LiveSync.MAX_BUFFER) {
          this.buffer.shift();
          this.stats.dropped++;
        }
        this.buffer.push({ bar: copyBar(bar), seq: o.seq, authoritative: o.authoritative });
        return this.count({ result: "buffered", gap: null });
      }
      return this.count(this.applyNow(bar, intervalMs, o.seq, o.authoritative));
    }
    /** Start of a reconnect: hold live updates until the backfill is in. */
    beginResync() {
      this._resyncing = true;
    }
    /**
     * End of a reconnect. `backfill` is authoritative (it comes from the server's history), so it
     * overwrites what we have. Then the live updates held during the resync are applied in arrival
     * order, under the normal rules, so an update that is older than the backfill is dropped as stale.
     */
    endResync(backfill, intervalMs) {
      var _a, _b;
      this._resyncing = false;
      this.stats.resyncs++;
      for (const b of backfill) this.seqs.delete(b.t);
      const before = (_a = this.store.last()) == null ? void 0 : _a.t;
      const merged = this.store.merge(backfill);
      this.countMerge(merged);
      const gaps = [];
      const after = (_b = this.store.last()) == null ? void 0 : _b.t;
      if (before !== void 0 && after !== void 0 && after > before) {
        gaps.push(...findGaps(this.store, intervalMs, before, after));
      }
      const pending = this.buffer;
      this.buffer = [];
      for (const p of pending) {
        const out = this.count(this.applyNow(p.bar, intervalMs, p.seq, p.authoritative));
        if (out.gap) gaps.push(out.gap);
      }
      return { merged, replayed: pending.length, gaps };
    }
    /**
     * New history replaces everything. If it arrives during a resync on the same timeframe, the
     * held updates are newer than it and are kept; on a timeframe change they are dropped.
     */
    takeBuffer(sameInterval) {
      const pending = sameInterval ? this.buffer : [];
      this.buffer = [];
      this._resyncing = false;
      this.seqs.clear();
      return pending;
    }
    /** Apply bars that were held, after a setHistory. */
    replay(pending, intervalMs) {
      for (const p of pending) this.count(this.applyNow(p.bar, intervalMs, p.seq, p.authoritative));
    }
    /** Authoritative writes (backfills) are counted too, so the stats add up. */
    countMerge(r) {
      this.stats.appended += r.appended;
      this.stats.updated += r.updated;
      this.stats.inserted += r.inserted;
      this.stats.duplicate += r.duplicate;
      this.stats.rejected += r.rejected;
    }
    // ---- internals ----------------------------------------------------------
    applyNow(bar, intervalMs, seq, authoritative = false) {
      if (!isValidBar(bar)) return { result: "rejected", gap: null };
      if (this.isAligned && this.store.length > 0 && !this.isAligned(bar.t)) return { result: "misaligned", gap: null };
      const i = this.store.indexOf(bar.t);
      if (i >= 0) {
        const current = this.store.at(i);
        if (bar.v == null && current.v != null) bar = __spreadProps(__spreadValues({}, bar), { v: current.v });
        if (sameBar(current, bar)) return { result: "duplicate", gap: null };
        if (!authoritative) {
          if (seq !== void 0) {
            const seen = this.seqs.get(bar.t);
            if (seen !== void 0 && seq <= seen) return { result: "stale", gap: null };
          } else if (isOlderSnapshot(bar, current)) {
            return { result: "stale", gap: null };
          }
        }
      }
      const prevLast = this.store.last();
      const result = this.store.upsert(bar);
      if (seq !== void 0 && result !== "rejected" && result !== "duplicate") this.rememberSeq(bar.t, seq);
      let gap = null;
      if (result === "appended" && prevLast) {
        const missing = Math.round((bar.t - prevLast.t) / intervalMs) - 1;
        if (missing >= 1) gap = { from: prevLast.t + intervalMs, to: bar.t - intervalMs, bars: missing };
      }
      return { result, gap };
    }
    rememberSeq(t, seq) {
      this.seqs.set(t, seq);
      if (this.seqs.size > _LiveSync.SEQ_MEMORY) {
        const oldest = this.seqs.keys().next().value;
        this.seqs.delete(oldest);
      }
    }
    count(out) {
      this.stats[out.result]++;
      if (out.gap) this.stats.gaps++;
      return out;
    }
  };
  _LiveSync.MAX_BUFFER = 1e4;
  _LiveSync.SEQ_MEMORY = 500;
  var LiveSync = _LiveSync;
  function findGaps(store, intervalMs, from, to, limit = 1e3) {
    const out = [];
    const { start, end } = store.range(from, to);
    for (let i = Math.max(1, start); i < end && out.length < limit; i++) {
      const a = store.at(i - 1);
      const b = store.at(i);
      const missing = Math.round((b.t - a.t) / intervalMs) - 1;
      if (missing < 1) continue;
      const gap = { from: a.t + intervalMs, to: b.t - intervalMs, bars: missing };
      if (gap.to >= from && gap.from <= to) out.push(gap);
    }
    return out;
  }
  function emptyStats() {
    return { appended: 0, updated: 0, inserted: 0, duplicate: 0, stale: 0, rejected: 0, misaligned: 0, buffered: 0, dropped: 0, trimmed: 0, gaps: 0, resyncs: 0 };
  }

  // src/core/ChartModel.ts
  var DEFAULT_MAX_BARS = 5e4;
  var ChartModel = class {
    constructor(opts) {
      this.store = new CandleStore();
      this.price = new PriceScale();
      /** Rules for the live stream: duplicates, stale updates, misaligned bars, gaps, reconnect resync. */
      this.live = new LiveSync(this.store, (t) => this.time.isAligned(t));
      this.pointer = null;
      this.lastFrame = null;
      var _a, _b;
      this.time = new TimeScale(opts.intervalMs, {
        barSpacing: opts.barSpacing,
        minBarSpacing: opts.minBarSpacing,
        maxBarSpacing: opts.maxBarSpacing
      });
      this.defaultSpacing = this.time.barSpacing;
      this.rightOffsetBars = (_a = opts.rightOffsetBars) != null ? _a : 5;
      this.maxBars = opts.maxBars !== void 0 && opts.maxBars > 0 ? opts.maxBars : DEFAULT_MAX_BARS;
      this.frameOptions = (_b = opts.frame) != null ? _b : {};
    }
    get intervalMs() {
      return this.time.intervalMs;
    }
    // ---- data ---------------------------------------------------------------
    /**
     * Replace the data. Pass `intervalMs` when the timeframe changes together with the data.
     * First load and "was following live" both land on the live edge; otherwise the view keeps
     * showing the same moment.
     */
    setHistory(bars, intervalMs) {
      const hadData = this.store.length > 0;
      const wasLive = this.isAtLiveEdge();
      const sameInterval = intervalMs === void 0 || intervalMs === this.time.intervalMs;
      if (!sameInterval) this.time.setInterval(intervalMs);
      const pending = this.live.takeBuffer(sameInterval);
      const report = this.store.setHistory(bars);
      this.alignToData();
      this.live.replay(pending, this.time.intervalMs);
      if (!hadData || wasLive) this.scrollToLive();
      else this.constrain();
      this.trim();
      return report;
    }
    /**
     * One live bar, under the LiveSync rules. Options: `seq` (the server's sequence number) and
     * `authoritative` (the server's official bar: skips the stale check). A plain number is read as seq.
     */
    update(bar, opts) {
      var _a;
      const wasEmpty = this.store.length === 0;
      const wasLive = this.isAtLiveEdge();
      const prevLast = (_a = this.store.last()) == null ? void 0 : _a.t;
      const out = this.live.apply(bar, this.time.intervalMs, opts);
      if (wasEmpty && out.result === "appended") this.alignToData();
      if (out.result === "appended") {
        this.follow(prevLast, wasLive);
        this.trim();
      }
      return out;
    }
    /** Reconnect started: hold live updates until endResync. */
    beginResync() {
      this.live.beginResync();
    }
    /** Reconnect finished: merge the server's backfill, then apply the held updates. */
    endResync(backfill) {
      var _a, _b;
      const wasLive = this.isAtLiveEdge();
      const prevLast = (_a = this.store.last()) == null ? void 0 : _a.t;
      const wasEmpty = this.store.length === 0;
      const report = this.live.endResync(backfill, this.time.intervalMs);
      if (wasEmpty) this.alignToData();
      if (((_b = this.store.last()) == null ? void 0 : _b.t) !== prevLast) this.follow(prevLast, wasLive);
      else this.constrain();
      this.trim();
      return report;
    }
    /** Authoritative bars (e.g. a gap backfill): written as-is, no stale check. */
    merge(bars) {
      var _a;
      const wasLive = this.isAtLiveEdge();
      const prevLast = (_a = this.store.last()) == null ? void 0 : _a.t;
      const wasEmpty = this.store.length === 0;
      const report = this.store.merge(bars);
      this.live.countMerge(report);
      if (wasEmpty) this.alignToData();
      if (report.appended > 0) this.follow(prevLast, wasLive);
      else this.constrain();
      return report;
    }
    clear() {
      this.store.clear();
      this.live.takeBuffer(false);
      this.pointer = null;
    }
    // ---- view ---------------------------------------------------------------
    /** True when the newest bar is on screen (the user is "watching live"). */
    isAtLiveEdge() {
      const last = this.store.last();
      if (!last) return true;
      const slot = this.time.timeToSlot(last.t);
      const v = this.time.visibleSlots();
      return slot <= v.to + 0.5 && slot >= v.from - 0.5;
    }
    pan(dx) {
      this.time.pan(dx);
      this.constrain();
    }
    zoom(factor, anchorX) {
      const anchor = anchorX != null ? anchorX : this.liveAnchorX();
      this.time.zoom(factor, anchor);
      this.constrain();
    }
    scrollToLive() {
      const last = this.store.last();
      if (last) this.time.scrollToTime(last.t, this.rightOffsetBars);
    }
    /** Back to the default zoom, following live. */
    resetView() {
      this.time.restore(__spreadProps(__spreadValues({}, this.time.state()), { barSpacing: this.defaultSpacing }));
      this.scrollToLive();
    }
    fitContent() {
      const first = this.store.first();
      const last = this.store.last();
      if (first && last) this.time.fit(first.t, last.t, this.rightOffsetBars);
    }
    viewState() {
      return this.time.state();
    }
    setViewState(s) {
      this.time.restore(__spreadProps(__spreadValues({}, s), { width: this.time.width }));
      this.constrain();
    }
    // ---- pointer / crosshair -----------------------------------------------
    /** Pointer position relative to the chart's top-left corner, in css px. */
    setPointer(x, y) {
      this.pointer = { x, y };
    }
    clearPointer() {
      this.pointer = null;
    }
    /** Where the crosshair is, given the last computed frame. Null when the pointer is off the plot. */
    crosshair() {
      const p = this.pointer;
      const f = this.lastFrame;
      if (!p || !f) return null;
      const plot = f.layout.plot;
      if (p.x < plot.x || p.x > plot.x + plot.w || p.y < plot.y || p.y > plot.y + plot.h) return null;
      const time = this.time.barTimeAtX(p.x - plot.x);
      const i = this.store.indexOf(time);
      return {
        x: plot.x + this.time.timeToX(time),
        y: p.y,
        time,
        // Below the price area (host panes) there is no price: NaN, and no price label is drawn.
        price: p.y - plot.y <= this.price.height ? this.price.yToPrice(p.y - plot.y) : NaN,
        bar: i >= 0 ? this.store.at(i) : void 0
      };
    }
    // ---- frame --------------------------------------------------------------
    /** Lay out and autoscale for a canvas of this css size. Remembers the axis width between frames. */
    frame(width, height, measureText) {
      const f = computeFrame(width, height, this.store, this.time, this.price, measureText, this.frameOptions, this.axisWidth);
      this.axisWidth = f.layout.priceAxis.w;
      this.lastFrame = f;
      return f;
    }
    // ---- internals ----------------------------------------------------------
    follow(prevLastT, wasLive) {
      const last = this.store.last();
      if (prevLastT === void 0) {
        this.scrollToLive();
        return;
      }
      if (!wasLive) return;
      const shiftBars = this.time.timeToSlot(last.t) - this.time.timeToSlot(prevLastT);
      this.time.pan(-shiftBars * this.time.barSpacing);
    }
    /** Move the slot grid onto the newest bar's open time (weekly bars on Mondays, 09:30 sessions...). */
    alignToData() {
      const last = this.store.last();
      if (last) this.time.alignTo(last.t);
    }
    /**
     * Keep memory bounded: drop the oldest bars beyond `maxBars`. Only while watching the live edge
     * (someone reading old history keeps it), and never a bar that is on screen.
     */
    trim() {
      const excess = this.store.length - this.maxBars;
      if (excess <= 0 || !this.isAtLiveEdge()) return;
      const firstVisible = this.time.width > 0 ? this.store.lowerBound(this.time.slotToTime(Math.floor(this.time.visibleSlots().from) - 1)) : excess;
      const n = this.store.trimFront(Math.min(excess, firstVisible));
      this.live.stats.trimmed += n;
    }
    liveAnchorX() {
      const last = this.store.last();
      if (last && this.isAtLiveEdge()) return this.time.timeToX(last.t);
      return this.time.width / 2;
    }
    /**
     * At least 20% of the plot must show data (min 3 bars). With a fixed 3-bar minimum, a hard
     * fling left a nearly empty chart autoscaled to 3 bars, which looked broken.
     */
    constrain() {
      const first = this.store.first();
      const last = this.store.last();
      if (!first || !last) return;
      const minBars = Math.max(3, Math.floor(this.time.visibleBarCount() * 0.2));
      this.time.constrain(first.t, last.t, minBars);
    }
  };

  // src/core/scale/timeTicks.ts
  var MIN = 6e4;
  var HOUR = 60 * MIN;
  var DAY = 24 * HOUR;
  var AVG_MONTH = 30.44 * DAY;
  var FIXED_STEPS = [
    1 * MIN,
    2 * MIN,
    5 * MIN,
    10 * MIN,
    15 * MIN,
    30 * MIN,
    1 * HOUR,
    2 * HOUR,
    3 * HOUR,
    4 * HOUR,
    6 * HOUR,
    12 * HOUR,
    1 * DAY,
    2 * DAY,
    7 * DAY,
    14 * DAY
  ];
  var MONTH_STEPS = [1, 2, 3, 6, 12, 24, 60, 120];
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function timeTicks(from, to, pxPerMs, opts = {}) {
    var _a, _b, _c, _d;
    if (!(to > from) || !(pxPerMs > 0)) return [];
    const tz = (_a = opts.tzOffsetMs) != null ? _a : 0;
    const minStep = Math.max(((_b = opts.minLabelPx) != null ? _b : 80) / pxPerMs, (_c = opts.intervalMs) != null ? _c : 0);
    const fixed = FIXED_STEPS.find((s) => s >= minStep);
    if (fixed !== void 0) {
      const out2 = [];
      let local = Math.ceil((from + tz) / fixed) * fixed;
      for (; local - tz <= to && out2.length < 1e3; local += fixed) out2.push(makeTick(local - tz, tz));
      return out2;
    }
    const months = (_d = MONTH_STEPS.find((m) => m * AVG_MONTH >= minStep)) != null ? _d : MONTH_STEPS[MONTH_STEPS.length - 1];
    const start = new Date(from + tz);
    let index = start.getUTCFullYear() * 12 + start.getUTCMonth();
    index = Math.ceil(index / months) * months;
    const out = [];
    for (; out.length < 1e3; index += months) {
      const t = Date.UTC(Math.floor(index / 12), index % 12, 1) - tz;
      if (t > to) break;
      if (t >= from) out.push(makeTick(t, tz));
    }
    return out;
  }
  function makeTick(t, tz) {
    const d = new Date(t + tz);
    const h = d.getUTCHours();
    const m = d.getUTCMinutes();
    if (h === 0 && m === 0) {
      if (d.getUTCDate() === 1) {
        if (d.getUTCMonth() === 0) return { t, kind: "year", label: String(d.getUTCFullYear()) };
        return { t, kind: "month", label: MONTHS[d.getUTCMonth()] };
      }
      return { t, kind: "day", label: `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` };
    }
    return { t, kind: "time", label: `${pad2(h)}:${pad2(m)}` };
  }
  function pad2(n) {
    return n < 10 ? `0${n}` : String(n);
  }
  function formatDateTime(t, tzOffsetMs = 0, withTime = true) {
    const d = new Date(t + tzOffsetMs);
    const date = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
    return withTime ? `${date} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}` : date;
  }

  // src/render/theme.ts
  var darkTheme = {
    background: "#0f1117",
    grid: "rgba(255,255,255,0.06)",
    axisLine: "rgba(255,255,255,0.14)",
    text: "rgba(230,233,240,0.62)",
    textStrong: "rgba(230,233,240,0.92)",
    up: "#26a69a",
    down: "#ef5350",
    line: "#4c8dff",
    areaTop: "rgba(76,141,255,0.32)",
    areaBottom: "rgba(76,141,255,0.02)",
    tagText: "#ffffff",
    crosshair: "rgba(230,233,240,0.45)",
    crosshairLabelBg: "#363c4e",
    crosshairLabelText: "#ffffff",
    fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    fontSize: 11
  };
  var lightTheme = {
    background: "#ffffff",
    grid: "rgba(15,17,23,0.06)",
    axisLine: "rgba(15,17,23,0.16)",
    text: "rgba(15,17,23,0.55)",
    textStrong: "rgba(15,17,23,0.9)",
    up: "#089981",
    down: "#e0383e",
    line: "#2962ff",
    areaTop: "rgba(41,98,255,0.24)",
    areaBottom: "rgba(41,98,255,0.01)",
    tagText: "#ffffff",
    crosshair: "rgba(15,17,23,0.4)",
    crosshairLabelBg: "#131722",
    crosshairLabelText: "#ffffff",
    fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    fontSize: 11
  };

  // src/render/CanvasRenderer.ts
  var CanvasRenderer = class {
    constructor(canvas, theme = darkTheme) {
      this.canvas = canvas;
      this.theme = theme;
      this.dpr = 1;
      this.cssW = 0;
      this.cssH = 0;
      /** Width of a label in css px, in the axis font. Passed to computeFrame as `measureText`. */
      this.measureText = (text) => {
        this.ctx.font = this.font(1);
        return this.ctx.measureText(text).width;
      };
      // ---- overlays -----------------------------------------------------------
      this.failedOverlays = /* @__PURE__ */ new WeakSet();
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("2D canvas context is not available");
      this.ctx = ctx;
    }
    /** Match the backing store to the element's css size. Only reallocates when something changed. */
    setSize(cssWidth, cssHeight, dpr) {
      const w = Math.max(0, Math.floor(cssWidth));
      const h = Math.max(0, Math.floor(cssHeight));
      const d = dpr > 0 ? dpr : 1;
      if (w === this.cssW && h === this.cssH && d === this.dpr) return;
      this.cssW = w;
      this.cssH = h;
      this.dpr = d;
      this.canvas.width = Math.round(w * d);
      this.canvas.height = Math.round(h * d);
    }
    render(scene) {
      const { ctx, theme } = this;
      const { layout } = scene.frame;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      ctx.fillStyle = theme.background;
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      if (layout.plot.w <= 0 || layout.plot.h <= 0) return;
      const vt = scene.time.visibleTimes();
      const ticks = timeTicks(vt.from, vt.to, scene.time.pxPerMs(), {
        tzOffsetMs: scene.tzOffsetMs,
        intervalMs: scene.time.intervalMs,
        minLabelPx: 90
      });
      this.drawGrid(scene, ticks.map((t) => t.t));
      const p = layout.plot;
      ctx.save();
      ctx.beginPath();
      ctx.rect(this.d(p.x), this.d(p.y), this.d(p.w), this.d(p.h));
      ctx.clip();
      this.drawOverlays(scene, "below");
      if (scene.style === "candles") this.drawCandles(scene);
      else this.drawLine(scene, scene.style === "area");
      this.drawOverlays(scene, "above");
      this.drawOverlays(scene, "labels");
      this.drawLastPriceLine(scene);
      if (scene.crosshair) this.drawCrosshairLines(scene, scene.crosshair);
      ctx.restore();
      if (scene.legend !== false) this.drawLegend(scene);
      this.drawPriceAxis(scene);
      this.drawTimeAxis(scene, ticks);
      if (scene.crosshair) this.drawCrosshairLabels(scene, scene.crosshair);
    }
    drawOverlays(scene, layer) {
      var _a;
      const list = scene.overlays;
      if (!list || list.length === 0) return;
      const { ctx, dpr } = this;
      const { time, price, frame } = scene;
      const plot = frame.layout.plot;
      const view = {
        ctx,
        dpr,
        plot,
        main: frame.layout.main,
        reserve: frame.layout.reserve,
        theme: this.theme,
        tzOffsetMs: scene.tzOffsetMs,
        intervalMs: time.intervalMs,
        barSpacing: time.barSpacing,
        priceDecimals: frame.priceDecimals,
        bars: scene.store,
        visible: frame.visible,
        visibleTimes: time.visibleTimes(),
        timeToX: (t) => plot.x + time.timeToX(t),
        priceToY: (p) => plot.y + price.priceToY(p),
        yToPrice: (y) => price.yToPrice(y - plot.y)
      };
      for (const o of list) {
        if (layer === "labels" ? !o.drawLabels : ((_a = o.layer) != null ? _a : "above") !== layer) continue;
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        try {
          if (layer === "labels") o.drawLabels(view);
          else o.draw(view);
        } catch (err) {
          if (!this.failedOverlays.has(o)) {
            this.failedOverlays.add(o);
            console.error(`chart-core: overlay "${o.id}" failed to draw`, err);
          }
        }
        ctx.restore();
      }
    }
    // ---- crosshair & legend -------------------------------------------------
    drawCrosshairLines(scene, ch) {
      const { ctx, dpr, theme } = this;
      const p = scene.frame.layout.plot;
      ctx.strokeStyle = theme.crosshair;
      ctx.lineWidth = this.hair();
      ctx.setLineDash([Math.round(4 * dpr), Math.round(4 * dpr)]);
      ctx.beginPath();
      const x = this.crisp(ch.x);
      const y = this.crisp(ch.y);
      ctx.moveTo(x, this.d(p.y));
      ctx.lineTo(x, this.d(p.y + p.h));
      ctx.moveTo(this.d(p.x), y);
      ctx.lineTo(this.d(p.x + p.w), y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    drawCrosshairLabels(scene, ch) {
      const { ctx, dpr, theme } = this;
      const { priceAxis: pa, timeAxis: ta } = scene.frame.layout;
      const fs = theme.fontSize;
      const tagH = fs + 8;
      ctx.font = this.font(dpr);
      ctx.textBaseline = "middle";
      if (Number.isFinite(ch.price)) {
        const yMid = Math.min(scene.frame.layout.main.h - tagH / 2, Math.max(tagH / 2, ch.y));
        ctx.fillStyle = theme.crosshairLabelBg;
        ctx.fillRect(this.d(pa.x), Math.round((yMid - tagH / 2) * dpr), this.d(pa.w), Math.round(tagH * dpr));
        ctx.fillStyle = theme.crosshairLabelText;
        ctx.textAlign = "left";
        ctx.fillText(formatPrice(ch.price, scene.frame.priceDecimals), this.d(pa.x + 8), Math.round(yMid * dpr));
      }
      const label = this.crosshairTimeLabel(scene, ch);
      const w = ctx.measureText(label).width / dpr + 16;
      const xMid = Math.min(ta.x + ta.w - w / 2, Math.max(ta.x + w / 2, ch.x));
      ctx.fillStyle = theme.crosshairLabelBg;
      ctx.fillRect(Math.round((xMid - w / 2) * dpr), this.d(ta.y), Math.round(w * dpr), this.d(ta.h));
      ctx.fillStyle = theme.crosshairLabelText;
      ctx.textAlign = "center";
      ctx.fillText(label, Math.round(xMid * dpr), Math.round((ta.y + ta.h / 2) * dpr));
    }
    crosshairTimeLabel(scene, ch) {
      return formatDateTime(ch.time, scene.tzOffsetMs, scene.time.intervalMs < 864e5);
    }
    /** "O 1.0810 H 1.0815 L 1.0805 C 1.0812 +0.02%": the hovered bar, or the latest one. */
    drawLegend(scene) {
      const bar = scene.crosshair ? scene.crosshair.bar : scene.store.last();
      if (!bar) return;
      const { ctx, dpr, theme } = this;
      const dec = scene.frame.priceDecimals;
      const p = scene.frame.layout.plot;
      const prevIdx = scene.store.indexOf(bar.t) - 1;
      const prev = prevIdx >= 0 ? scene.store.at(prevIdx) : void 0;
      const base = prev ? prev.c : bar.o;
      const change = base !== 0 ? (bar.c - base) / base * 100 : 0;
      const valueColor = bar.c >= bar.o ? theme.up : theme.down;
      const parts = [
        ["O ", theme.text],
        [formatPrice(bar.o, dec) + "  ", valueColor],
        ["H ", theme.text],
        [formatPrice(bar.h, dec) + "  ", valueColor],
        ["L ", theme.text],
        [formatPrice(bar.l, dec) + "  ", valueColor],
        ["C ", theme.text],
        [formatPrice(bar.c, dec) + "  ", valueColor],
        [`${change >= 0 ? "+" : ""}${change.toFixed(2)}%`, change >= 0 ? theme.up : theme.down]
      ];
      ctx.font = this.font(dpr);
      ctx.textBaseline = "top";
      ctx.textAlign = "left";
      let x = this.d(p.x + 8);
      const y = this.d(p.y + 8);
      for (const [text, color] of parts) {
        ctx.fillStyle = color;
        ctx.fillText(text, x, y);
        x += ctx.measureText(text).width;
      }
    }
    /** Nothing is retained between frames, so there is nothing to free beyond the canvas pixels. */
    destroy() {
      this.canvas.width = 0;
      this.canvas.height = 0;
    }
    // ---- layers -------------------------------------------------------------
    drawGrid(scene, tickTimes) {
      const { ctx, theme } = this;
      const p = scene.frame.layout.plot;
      ctx.strokeStyle = theme.grid;
      ctx.lineWidth = this.hair();
      ctx.beginPath();
      for (const v of scene.frame.priceTicks.values) {
        const y = this.crisp(p.y + scene.price.priceToY(v));
        ctx.moveTo(this.d(p.x), y);
        ctx.lineTo(this.d(p.x + p.w), y);
      }
      for (const t of tickTimes) {
        const x = this.crisp(p.x + scene.time.timeToX(t));
        ctx.moveTo(x, this.d(p.y));
        ctx.lineTo(x, this.d(p.y + p.h));
      }
      ctx.stroke();
    }
    drawCandles(scene) {
      const { ctx, theme, dpr } = this;
      const { store, time, price } = scene;
      const { start, end } = scene.frame.visible;
      const p = scene.frame.layout.plot;
      const wickW = Math.max(1, Math.floor(dpr));
      let bodyW = Math.max(wickW, Math.floor(time.barSpacing * dpr * 0.72));
      if ((bodyW - wickW) % 2 !== 0) bodyW -= 1;
      const half = Math.floor(bodyW / 2);
      const wickHalf = Math.floor(wickW / 2);
      const y = (v) => Math.round((p.y + price.priceToY(v)) * dpr);
      for (const up of [true, false]) {
        ctx.beginPath();
        for (let i = start; i < end; i++) {
          const b = store.at(i);
          if (b.c >= b.o !== up) continue;
          const xc = Math.round((p.x + time.timeToX(b.t)) * dpr);
          const yo = y(b.o);
          const yc = y(b.c);
          const yh = y(b.h);
          const yl = y(b.l);
          ctx.rect(xc - wickHalf, yh, wickW, Math.max(1, yl - yh));
          if (bodyW > wickW) {
            const top = Math.min(yo, yc);
            ctx.rect(xc - half, top, bodyW, Math.max(1, Math.abs(yo - yc)));
          }
        }
        ctx.fillStyle = up ? theme.up : theme.down;
        ctx.fill();
      }
    }
    /**
     * Close-price line (and optional filled area). The line breaks where bars are missing:
     * a straight line across a gap would invent prices that never traded.
     */
    drawLine(scene, area) {
      const { ctx, theme, dpr } = this;
      const { store, time, price } = scene;
      const { start, end } = scene.frame.visible;
      const p = scene.frame.layout.plot;
      const interval = time.intervalMs;
      const segments = [];
      let seg = [];
      let prevT = -Infinity;
      for (let i = start; i < end; i++) {
        const b = store.at(i);
        if (b.t - prevT > interval && seg.length) {
          segments.push(seg);
          seg = [];
        }
        seg.push([(p.x + time.timeToX(b.t)) * dpr, (p.y + price.priceToY(b.c)) * dpr]);
        prevT = b.t;
      }
      if (seg.length) segments.push(seg);
      if (area) {
        const bottom = this.d(p.y + p.h);
        const grad = ctx.createLinearGradient(0, this.d(p.y), 0, bottom);
        grad.addColorStop(0, theme.areaTop);
        grad.addColorStop(1, theme.areaBottom);
        ctx.fillStyle = grad;
        for (const s of segments) {
          if (s.length < 2) continue;
          ctx.beginPath();
          ctx.moveTo(s[0][0], bottom);
          for (const [x, yy] of s) ctx.lineTo(x, yy);
          ctx.lineTo(s[s.length - 1][0], bottom);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.strokeStyle = theme.line;
      ctx.lineWidth = Math.max(1, 1.75 * dpr);
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.beginPath();
      for (const s of segments) {
        ctx.moveTo(s[0][0], s[0][1]);
        if (s.length === 1) ctx.lineTo(s[0][0] + 0.01, s[0][1]);
        for (let k = 1; k < s.length; k++) ctx.lineTo(s[k][0], s[k][1]);
      }
      ctx.stroke();
    }
    drawLastPriceLine(scene) {
      const last = scene.store.last();
      if (!last) return;
      const { ctx, dpr } = this;
      const p = scene.frame.layout.plot;
      const y = this.crisp(p.y + scene.price.priceToY(last.c));
      ctx.strokeStyle = this.lastColor(scene);
      ctx.lineWidth = this.hair();
      ctx.setLineDash([Math.round(3 * dpr), Math.round(3 * dpr)]);
      ctx.beginPath();
      ctx.moveTo(this.d(p.x), y);
      ctx.lineTo(this.d(p.x + p.w), y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    drawPriceAxis(scene) {
      const { ctx, theme, dpr } = this;
      const a = scene.frame.layout.priceAxis;
      const pad = 8;
      ctx.clearRect(this.d(a.x), this.d(a.y), this.d(a.w), this.d(a.h) + this.d(scene.frame.layout.timeAxis.h));
      ctx.fillStyle = theme.background;
      ctx.fillRect(this.d(a.x), this.d(a.y), this.d(a.w), this.d(a.h) + this.d(scene.frame.layout.timeAxis.h));
      const mainH = scene.frame.layout.main.h;
      ctx.strokeStyle = theme.axisLine;
      ctx.lineWidth = this.hair();
      ctx.beginPath();
      const xLine = this.crisp(a.x);
      ctx.moveTo(xLine, this.d(a.y));
      ctx.lineTo(xLine, this.d(a.y + a.h));
      ctx.stroke();
      const fs = theme.fontSize;
      ctx.font = this.font(dpr);
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      ctx.fillStyle = theme.text;
      const last = scene.store.last();
      const tagH = fs + 8;
      const yMid = last ? Math.min(mainH - tagH / 2, Math.max(tagH / 2, a.y + scene.price.priceToY(last.c))) : -Infinity;
      const { values, decimals } = scene.frame.priceTicks;
      for (const v of values) {
        const y = a.y + scene.price.priceToY(v);
        if (y < fs / 2 || y > mainH - fs / 2) continue;
        if (Math.abs(y - yMid) < tagH) continue;
        if (scene.crosshair && Math.abs(y - scene.crosshair.y) < tagH) continue;
        ctx.fillText(formatPrice(v, decimals), this.d(a.x + pad), Math.round(y * dpr));
      }
      if (!last) return;
      ctx.fillStyle = this.lastColor(scene);
      ctx.fillRect(this.d(a.x), Math.round((yMid - tagH / 2) * dpr), this.d(a.w), Math.round(tagH * dpr));
      ctx.fillStyle = theme.tagText;
      ctx.fillText(formatPrice(last.c, scene.frame.priceDecimals), this.d(a.x + pad), Math.round(yMid * dpr));
    }
    drawTimeAxis(scene, ticks) {
      const { ctx, theme, dpr } = this;
      const a = scene.frame.layout.timeAxis;
      ctx.clearRect(this.d(a.x), this.d(a.y), this.d(a.w), this.d(a.h));
      ctx.fillStyle = theme.background;
      ctx.fillRect(this.d(a.x), this.d(a.y), this.d(a.w), this.d(a.h));
      ctx.strokeStyle = theme.axisLine;
      ctx.lineWidth = this.hair();
      ctx.beginPath();
      const yLine = this.crisp(a.y);
      ctx.moveTo(this.d(a.x), yLine);
      ctx.lineTo(this.d(a.x + a.w + scene.frame.layout.priceAxis.w), yLine);
      ctx.stroke();
      ctx.textBaseline = "middle";
      ctx.textAlign = "center";
      const yText = Math.round((a.y + a.h / 2) * dpr);
      let chLeft = Infinity;
      let chRight = -Infinity;
      if (scene.crosshair) {
        ctx.font = this.font(dpr);
        const cw = ctx.measureText(this.crosshairTimeLabel(scene, scene.crosshair)).width / dpr + 16;
        chLeft = scene.crosshair.x - cw / 2;
        chRight = scene.crosshair.x + cw / 2;
      }
      for (const tick of ticks) {
        const x = a.x + scene.time.timeToX(tick.t);
        const strong = tick.kind !== "time";
        ctx.font = this.font(dpr, strong);
        const w = ctx.measureText(tick.label).width / dpr;
        if (x - w / 2 < a.x || x + w / 2 > a.x + a.w) continue;
        if (x + w / 2 > chLeft && x - w / 2 < chRight) continue;
        ctx.fillStyle = strong ? theme.textStrong : theme.text;
        ctx.fillText(tick.label, Math.round(x * dpr), yText);
      }
    }
    // ---- helpers ------------------------------------------------------------
    lastColor(scene) {
      const last = scene.store.last();
      if (scene.style !== "candles") return this.theme.line;
      return last.c >= last.o ? this.theme.up : this.theme.down;
    }
    font(scale, bold = false) {
      return `${bold ? "600 " : ""}${Math.round(this.theme.fontSize * scale)}px ${this.theme.fontFamily}`;
    }
    /** css px -> device px (rounded) */
    d(v) {
      return Math.round(v * this.dpr);
    }
    /** Device-px coordinate for a sharp 1-hairline stroke at css position v. */
    crisp(v) {
      const lw = this.hair();
      const base = Math.round(v * this.dpr);
      return lw % 2 === 1 ? base + 0.5 : base;
    }
    hair() {
      return Math.max(1, Math.floor(this.dpr));
    }
  };

  // src/core/gestures.ts
  function wheelToAction(deltaX, deltaY, deltaMode, ctrlKey, shiftKey, pageHeight = 800) {
    const unit = deltaMode === 1 ? 16 : deltaMode === 2 ? pageHeight : 1;
    let x = deltaX * unit;
    let y = deltaY * unit;
    if (shiftKey && x === 0) {
      x = y;
      y = 0;
    }
    if (Math.abs(x) > Math.abs(y)) return { kind: "pan", dx: -x };
    if (y === 0) return null;
    const k = ctrlKey ? 0.01 : 2e-3;
    const factor = Math.exp(Math.max(-1, Math.min(1, -y * k)));
    return { kind: "zoom", factor };
  }
  function pinchStep(a0, b0, a1, b1) {
    const d0 = Math.max(40, Math.abs(a0.x - b0.x));
    const d1 = Math.max(40, Math.abs(a1.x - b1.x));
    const mid0 = (a0.x + b0.x) / 2;
    const mid1 = (a1.x + b1.x) / 2;
    return { factor: d1 / d0, anchorX: mid1, dx: mid1 - mid0 };
  }
  var VelocityTracker = class {
    constructor() {
      this.samples = [];
    }
    reset() {
      this.samples = [];
    }
    add(t, x) {
      this.samples.push({ t, x });
      if (this.samples.length > 20) this.samples.shift();
    }
    velocity(now) {
      const recent = this.samples.filter((s) => now - s.t <= 100);
      if (recent.length < 2) return 0;
      const a = recent[0];
      const b = recent[recent.length - 1];
      const dt = b.t - a.t;
      return dt > 0 ? (b.x - a.x) / dt : 0;
    }
  };
  var _Inertia = class _Inertia {
    constructor() {
      this.v = 0;
    }
    // ms
    get active() {
      return this.v !== 0;
    }
    start(velocity) {
      const v = Math.max(-_Inertia.MAX_SPEED, Math.min(_Inertia.MAX_SPEED, velocity));
      this.v = Math.abs(v) < _Inertia.MIN_START ? 0 : v;
    }
    stop() {
      this.v = 0;
    }
    /** Distance to move this frame. */
    step(dtMs) {
      if (this.v === 0 || !(dtMs > 0)) return 0;
      const dx = this.v * dtMs;
      this.v *= Math.exp(-dtMs / _Inertia.TIME_CONSTANT);
      if (Math.abs(this.v) < _Inertia.STOP) this.v = 0;
      return dx;
    }
  };
  _Inertia.MAX_SPEED = 4;
  // px/ms
  _Inertia.MIN_START = 0.15;
  // slower releases do not fling at all
  _Inertia.STOP = 0.02;
  _Inertia.TIME_CONSTANT = 325;
  var Inertia = _Inertia;

  // src/web/input.ts
  var LONG_PRESS_MS = 400;
  var MOVE_SLOP_PX = 6;
  var TAP_MS = 250;
  var KEY_PAN_PX = 60;
  var KEY_ZOOM = 1.25;
  var InputHandler = class {
    constructor(el, target) {
      this.el = el;
      this.target = target;
      this.pointers = /* @__PURE__ */ new Map();
      this.mode = "idle";
      this.last = { x: 0, y: 0 };
      this.start = { x: 0, y: 0, t: 0 };
      this.mouseDown = { x: 0, y: 0, t: 0 };
      this.longPress = null;
      this.touchCrosshair = false;
      this.velocity = new VelocityTracker();
      this.inertia = new Inertia();
      this.raf = 0;
      this.lastTs = 0;
      this.disposed = false;
      // ---- pointer ------------------------------------------------------------
      this.onDown = (e) => {
        this.stopInertia();
        const p = this.pos(e);
        this.pointers.set(e.pointerId, p);
        try {
          this.el.setPointerCapture(e.pointerId);
        } catch (e2) {
        }
        if (e.pointerType === "mouse") {
          if (e.button !== 0) return;
          this.mouseDown = __spreadProps(__spreadValues({}, p), { t: e.timeStamp });
          if (!this.target.interactive()) return;
          this.mode = "mouse-drag";
          this.last = p;
          this.velocity.reset();
          this.velocity.add(e.timeStamp, p.x);
          this.el.focus({ preventScroll: true });
          return;
        }
        if (this.pointers.size === 1) {
          this.mode = "touch-pending";
          this.last = p;
          this.start = __spreadProps(__spreadValues({}, p), { t: e.timeStamp });
          this.velocity.reset();
          this.velocity.add(e.timeStamp, p.x);
          this.clearLongPress();
          this.longPress = setTimeout(() => {
            this.longPress = null;
            if (this.mode !== "touch-pending") return;
            this.mode = "touch-crosshair";
            this.touchCrosshair = true;
            this.target.pointer(this.last.x, this.last.y);
          }, LONG_PRESS_MS);
        } else if (this.pointers.size === 2) {
          this.clearLongPress();
          this.mode = "pinch";
        }
      };
      this.onMove = (e) => {
        const p = this.pos(e);
        if (e.pointerType === "pen" && !this.pointers.has(e.pointerId)) {
          this.target.pointer(p.x, p.y);
          return;
        }
        if (e.pointerType === "mouse") {
          if (this.mode === "mouse-drag" && this.pointers.has(e.pointerId)) {
            this.target.pan(p.x - this.last.x);
            this.velocity.add(e.timeStamp, p.x);
            this.last = p;
          }
          this.target.pointer(p.x, p.y);
          return;
        }
        const prev = this.pointers.get(e.pointerId);
        if (!prev) return;
        this.pointers.set(e.pointerId, p);
        switch (this.mode) {
          case "touch-pending":
            if (!this.target.interactive()) break;
            if (Math.hypot(p.x - this.start.x, p.y - this.start.y) > MOVE_SLOP_PX) {
              this.clearLongPress();
              this.mode = "touch-pan";
              if (this.touchCrosshair) {
                this.touchCrosshair = false;
                this.target.pointerLeave();
              }
              this.target.pan(p.x - this.last.x);
              this.velocity.add(e.timeStamp, p.x);
            }
            this.last = p;
            break;
          case "touch-pan":
            this.target.pan(p.x - this.last.x);
            this.velocity.add(e.timeStamp, p.x);
            this.last = p;
            break;
          case "touch-crosshair":
            this.target.pointer(p.x, p.y);
            this.last = p;
            break;
          case "pinch": {
            let other;
            for (const [id, q] of this.pointers) if (id !== e.pointerId) other = q;
            if (!other) break;
            const step = pinchStep(prev, other, p, other);
            this.target.pan(step.dx);
            this.target.zoom(step.factor, step.anchorX);
            break;
          }
          default:
            break;
        }
      };
      this.onUp = (e) => {
        const had = this.pointers.delete(e.pointerId);
        const cancelled = e.type === "pointercancel";
        if (e.pointerType === "mouse") {
          const p = this.pos(e);
          if (!cancelled && had && Math.hypot(p.x - this.mouseDown.x, p.y - this.mouseDown.y) <= 4) this.target.click(p.x, p.y);
          if (this.mode === "mouse-drag") {
            this.mode = "idle";
            if (!cancelled) this.fling(e.timeStamp);
          }
          return;
        }
        if (!had) return;
        switch (this.mode) {
          case "touch-pending":
            this.clearLongPress();
            if (!cancelled && e.timeStamp - this.start.t < TAP_MS) {
              if (this.touchCrosshair) {
                this.touchCrosshair = false;
                this.target.pointerLeave();
              } else {
                this.touchCrosshair = true;
                this.target.pointer(this.start.x, this.start.y);
              }
              this.target.click(this.start.x, this.start.y);
            }
            this.mode = "idle";
            break;
          case "touch-pan":
            this.mode = "idle";
            if (!cancelled) this.fling(e.timeStamp);
            break;
          case "touch-crosshair":
            this.mode = "idle";
            break;
          case "pinch":
            if (this.pointers.size === 1) {
              this.last = this.pointers.values().next().value;
              this.velocity.reset();
              this.mode = "touch-pan";
            } else if (this.pointers.size === 0) {
              this.mode = "idle";
            }
            break;
          default:
            break;
        }
      };
      this.onLeave = (e) => {
        if (e.pointerType === "mouse" && this.mode !== "mouse-drag") this.target.pointerLeave();
        else if (e.pointerType === "pen" && !this.pointers.has(e.pointerId) && !this.touchCrosshair) this.target.pointerLeave();
      };
      // ---- wheel / keys -------------------------------------------------------
      this.onWheel = (e) => {
        if (!this.target.interactive()) return;
        const action = wheelToAction(e.deltaX, e.deltaY, e.deltaMode, e.ctrlKey, e.shiftKey, this.el.clientHeight);
        if (!action) return;
        e.preventDefault();
        this.stopInertia();
        if (action.kind === "zoom") this.target.zoom(action.factor, this.pos(e).x);
        else this.target.pan(action.dx);
      };
      this.onDblClick = () => {
        this.target.resetView();
      };
      this.onKey = (e) => {
        if (!this.target.interactive() && e.key !== "Escape") return;
        let handled = true;
        switch (e.key) {
          case "ArrowLeft":
            this.target.pan(KEY_PAN_PX);
            break;
          case "ArrowRight":
            this.target.pan(-KEY_PAN_PX);
            break;
          case "+":
          case "=":
          case "ArrowUp":
            this.target.zoom(KEY_ZOOM);
            break;
          case "-":
          case "_":
          case "ArrowDown":
            this.target.zoom(1 / KEY_ZOOM);
            break;
          case "Home":
            this.target.fitContent();
            break;
          case "End":
            this.target.scrollToLive();
            break;
          case "Escape":
            this.touchCrosshair = false;
            this.target.pointerLeave();
            break;
          default:
            handled = false;
        }
        if (handled) e.preventDefault();
      };
      /** A long-press would otherwise open the browser's context menu on mobile. */
      this.onContextMenu = (e) => {
        if (this.mode === "touch-crosshair" || this.mode === "touch-pending" || this.touchCrosshair) e.preventDefault();
      };
      this.tick = (now) => {
        this.raf = 0;
        if (this.disposed) return;
        const dt = Math.min(50, Math.max(0, now - this.lastTs));
        this.lastTs = now;
        const dx = this.inertia.step(dt || 16);
        if (dx) this.target.pan(dx);
        if (this.inertia.active) this.raf = requestAnimationFrame(this.tick);
      };
      el.addEventListener("pointerdown", this.onDown);
      el.addEventListener("pointermove", this.onMove);
      el.addEventListener("pointerup", this.onUp);
      el.addEventListener("pointercancel", this.onUp);
      el.addEventListener("pointerleave", this.onLeave);
      el.addEventListener("wheel", this.onWheel, { passive: false });
      el.addEventListener("dblclick", this.onDblClick);
      el.addEventListener("keydown", this.onKey);
      el.addEventListener("contextmenu", this.onContextMenu);
    }
    dispose() {
      if (this.disposed) return;
      this.disposed = true;
      this.el.removeEventListener("pointerdown", this.onDown);
      this.el.removeEventListener("pointermove", this.onMove);
      this.el.removeEventListener("pointerup", this.onUp);
      this.el.removeEventListener("pointercancel", this.onUp);
      this.el.removeEventListener("pointerleave", this.onLeave);
      this.el.removeEventListener("wheel", this.onWheel);
      this.el.removeEventListener("dblclick", this.onDblClick);
      this.el.removeEventListener("keydown", this.onKey);
      this.el.removeEventListener("contextmenu", this.onContextMenu);
      this.clearLongPress();
      this.stopInertia();
      for (const id of this.pointers.keys()) {
        try {
          this.el.releasePointerCapture(id);
        } catch (e) {
        }
      }
      this.pointers.clear();
    }
    // ---- momentum -----------------------------------------------------------
    fling(now) {
      this.inertia.start(this.velocity.velocity(now));
      if (!this.inertia.active || this.disposed) return;
      this.lastTs = performance.now();
      this.raf = requestAnimationFrame(this.tick);
    }
    stopInertia() {
      this.inertia.stop();
      if (this.raf) cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
    clearLongPress() {
      if (this.longPress) clearTimeout(this.longPress);
      this.longPress = null;
    }
    /**
     * Pointer position in css px from the element's top-left. Real browser events carry it already
     * (offsetX/Y, relative to the element even under pointer capture), so no layout is read per move.
     * Synthetic events (tests, hosts that forward events) fall back to the bounding rect.
     */
    pos(e) {
      if (e.isTrusted && e.target === this.el && Number.isFinite(e.offsetX) && Number.isFinite(e.offsetY)) {
        return { x: e.offsetX, y: e.offsetY };
      }
      const r = this.el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
  };

  // src/web/watch.ts
  function watchSize(el, onResize) {
    const ro = new ResizeObserver((entries) => {
      const box = entries[entries.length - 1].contentRect;
      onResize(box.width, box.height);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }
  function watchPixelRatio(onChange) {
    let query = null;
    let stopped = false;
    const handler = () => {
      arm();
      onChange();
    };
    function arm() {
      var _a;
      query == null ? void 0 : query.removeEventListener("change", handler);
      query = null;
      if (stopped || typeof window.matchMedia !== "function") return;
      query = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
      (_a = query.addEventListener) == null ? void 0 : _a.call(query, "change", handler);
    }
    arm();
    return () => {
      stopped = true;
      query == null ? void 0 : query.removeEventListener("change", handler);
      query = null;
    };
  }

  // src/web/createChart.ts
  var INTERVALS = {
    "1m": 6e4,
    "5m": 3e5,
    "15m": 9e5,
    "30m": 18e5,
    "1h": 36e5,
    "4h": 144e5,
    "1d": 864e5,
    "1w": 6048e5
  };
  function createChart(container, options) {
    var _a, _b, _c, _d, _e, _f, _g, _h, _i;
    if (!container || typeof container.appendChild !== "function") throw new TypeError("createChart: container must be a DOM element");
    const canvas = document.createElement("canvas");
    canvas.style.cssText = "display:block;width:100%;height:100%;touch-action:none;user-select:none;-webkit-user-select:none;outline:none;-webkit-tap-highlight-color:transparent;";
    canvas.tabIndex = 0;
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", (_a = options.ariaLabel) != null ? _a : "Price chart. Arrow keys pan, plus and minus zoom, End goes to the latest bar.");
    container.appendChild(canvas);
    const renderer = new CanvasRenderer(canvas, resolveTheme(options.theme));
    const model = new ChartModel({
      intervalMs: options.intervalMs,
      barSpacing: options.barSpacing,
      minBarSpacing: options.minBarSpacing,
      maxBarSpacing: options.maxBarSpacing,
      rightOffsetBars: options.rightOffsetBars,
      maxBars: options.maxBars,
      frame: { pricePrecision: options.pricePrecision }
    });
    let style = (_b = options.style) != null ? _b : "candles";
    let tzOffsetMs = resolveTz(options.timeZone);
    let crosshairOn = (_c = options.crosshair) != null ? _c : true;
    let legendOn = (_d = options.legend) != null ? _d : true;
    let width = 0;
    let height = 0;
    let raf = 0;
    let destroyed = false;
    let frames = 0;
    let baseRightOffset = (_e = options.rightOffsetBars) != null ? _e : 5;
    let overlays = [];
    let interactive = (_f = options.interactive) != null ? _f : true;
    let lastLayout = null;
    if (options.priceMargins) model.price.setMargins(options.priceMargins.top, options.priceMargins.bottom);
    if (options.priceScaleMode) model.price.setMode(options.priceScaleMode);
    if (options.bottomReserve) model.frameOptions = __spreadProps(__spreadValues({}, model.frameOptions), { bottomReserve: options.bottomReserve });
    const listeners = {
      crosshair: /* @__PURE__ */ new Set(),
      viewchange: /* @__PURE__ */ new Set(),
      liveedge: /* @__PURE__ */ new Set(),
      gap: /* @__PURE__ */ new Set(),
      click: /* @__PURE__ */ new Set()
    };
    let lastCrossKey = "";
    let lastViewKey = "";
    let lastLive = null;
    const autoSize = (_g = options.autoSize) != null ? _g : true;
    let stopSize = null;
    if (autoSize) {
      const r = container.getBoundingClientRect();
      width = r.width;
      height = r.height;
      stopSize = watchSize(container, (w, h) => {
        if (w === width && h === height) return;
        width = w;
        height = h;
        invalidate();
      });
    } else {
      setFixedSize((_h = options.width) != null ? _h : 600, (_i = options.height) != null ? _i : 400);
    }
    const stopPixelRatio = watchPixelRatio(invalidate);
    const input = new InputHandler(canvas, {
      pan: (dx) => {
        model.pan(dx);
        invalidate();
      },
      zoom: (factor, anchorX) => {
        model.zoom(factor, anchorX);
        invalidate();
      },
      pointer: (x, y) => {
        model.setPointer(x, y);
        if (crosshairOn) invalidate();
      },
      pointerLeave: () => {
        model.clearPointer();
        invalidate();
      },
      resetView: () => {
        model.resetView();
        invalidate();
      },
      scrollToLive: () => {
        model.scrollToLive();
        invalidate();
      },
      fitContent: () => {
        model.fitContent();
        invalidate();
      },
      click: (x, y) => {
        const main = lastLayout == null ? void 0 : lastLayout.main;
        const inPrice = !!main && y >= main.y && y <= main.y + main.h;
        const time = model.time.barTimeAtX(x);
        const i = model.store.indexOf(time);
        const bar = i >= 0 ? model.store.at(i) : null;
        emit("click", { x, y, time, price: inPrice ? model.price.yToPrice(y) : NaN, bar: bar ? __spreadValues({}, bar) : null });
      },
      interactive: () => interactive
    });
    invalidate();
    function invalidate() {
      if (!destroyed && !raf) raf = requestAnimationFrame(draw);
    }
    function draw() {
      raf = 0;
      if (destroyed) return;
      renderer.setSize(width, height, window.devicePixelRatio || 1);
      const frame = model.frame(Math.floor(width), Math.floor(height), renderer.measureText);
      lastLayout = frame.layout;
      const ch = crosshairOn ? model.crosshair() : null;
      renderer.render({ store: model.store, time: model.time, price: model.price, frame, style, tzOffsetMs, crosshair: ch, legend: legendOn, overlays });
      frames++;
      emitChanges(ch);
    }
    function emitChanges(ch) {
      const crossKey = ch ? `${ch.time}|${ch.price}|${ch.bar ? ch.bar.c : ""}` : "";
      if (crossKey !== lastCrossKey) {
        lastCrossKey = crossKey;
        emit("crosshair", ch ? { time: ch.time, price: ch.price, bar: ch.bar ? __spreadValues({}, ch.bar) : null, x: ch.x, y: ch.y } : null);
      }
      const t = model.time;
      const viewKey = `${t.rightSlot}|${t.barSpacing}|${t.intervalMs}|${t.width}`;
      if (viewKey !== lastViewKey) {
        lastViewKey = viewKey;
        emit("viewchange", t.visibleTimes());
      }
      const live = model.isAtLiveEdge();
      if (live !== lastLive) {
        lastLive = live;
        emit("liveedge", live);
      }
    }
    function emit(event, arg) {
      for (const cb of listeners[event]) {
        try {
          cb(arg);
        } catch (err) {
          console.error(`chart-core: error in "${event}" listener`, err);
        }
      }
    }
    function updateRightOffset(intervalMs = model.intervalMs) {
      var _a2, _b2;
      let need = 0;
      for (const o of overlays) need = Math.max(need, (_b2 = (_a2 = o.rightBarsNeeded) == null ? void 0 : _a2.call(o, intervalMs)) != null ? _b2 : 0);
      const next = Math.max(baseRightOffset, need > 0 ? need + 3 : 0);
      if (next === model.rightOffsetBars) return;
      const live = model.isAtLiveEdge();
      model.rightOffsetBars = next;
      if (live) model.scrollToLive();
    }
    const overlayHost = {
      invalidate: () => invalidate(),
      relayout: () => {
        if (destroyed) return;
        updateRightOffset();
        invalidate();
      }
    };
    function setFixedSize(w, h) {
      width = Math.max(0, w);
      height = Math.max(0, h);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
    const emptyMerge = { appended: 0, updated: 0, inserted: 0, duplicate: 0, rejected: 0 };
    const api = {
      setHistory(bars, opts) {
        var _a2;
        if (destroyed) return { accepted: 0, rejected: 0, duplicates: 0 };
        updateRightOffset((_a2 = opts == null ? void 0 : opts.intervalMs) != null ? _a2 : model.intervalMs);
        const r = model.setHistory(bars, opts == null ? void 0 : opts.intervalMs);
        invalidate();
        return r;
      },
      update(bar, opts) {
        if (destroyed) return "rejected";
        const out = model.update(bar, opts);
        const changed = out.result === "appended" || out.result === "updated" || out.result === "inserted";
        if (changed) invalidate();
        if (out.gap) emit("gap", __spreadValues({}, out.gap));
        return out.result;
      },
      merge(bars) {
        if (destroyed) return __spreadValues({}, emptyMerge);
        const r = model.merge(bars);
        invalidate();
        return r;
      },
      beginResync() {
        if (!destroyed) model.beginResync();
      },
      endResync(backfill) {
        if (destroyed) return { merged: __spreadValues({}, emptyMerge), replayed: 0, gaps: [] };
        const r = model.endResync(backfill);
        for (const g of r.gaps) emit("gap", __spreadValues({}, g));
        invalidate();
        return r;
      },
      getDataRange() {
        const first = model.store.first();
        const last = model.store.last();
        return destroyed || !first || !last ? null : { from: first.t, to: last.t };
      },
      getGaps(from, to) {
        const first = model.store.first();
        const last = model.store.last();
        if (destroyed || !first || !last) return [];
        return findGaps(model.store, model.intervalMs, from != null ? from : first.t, to != null ? to : last.t);
      },
      getStats: () => __spreadProps(__spreadValues({}, model.live.stats), { frames }),
      addOverlay(o) {
        var _a2, _b2;
        if (destroyed) return () => {
        };
        const old = overlays.find((x) => x.id === o.id);
        if (old) (_a2 = old.detached) == null ? void 0 : _a2.call(old);
        overlays = [...overlays.filter((x) => x.id !== o.id), o];
        (_b2 = o.attached) == null ? void 0 : _b2.call(o, overlayHost);
        updateRightOffset();
        invalidate();
        return () => api.removeOverlay(o.id);
      },
      removeOverlay(id) {
        var _a2;
        if (destroyed) return;
        const o = overlays.find((x) => x.id === id);
        if (!o) return;
        overlays = overlays.filter((x) => x !== o);
        (_a2 = o.detached) == null ? void 0 : _a2.call(o);
        updateRightOffset();
        invalidate();
      },
      clear() {
        if (destroyed) return;
        model.clear();
        invalidate();
      },
      applyOptions(o) {
        if (destroyed) return;
        if (o.style) style = o.style;
        if (o.theme) renderer.theme = resolveTheme(o.theme);
        if (o.timeZone !== void 0) tzOffsetMs = resolveTz(o.timeZone);
        if (o.rightOffsetBars !== void 0) {
          baseRightOffset = o.rightOffsetBars;
          updateRightOffset();
        }
        if (o.crosshair !== void 0) crosshairOn = o.crosshair;
        if (o.legend !== void 0) legendOn = o.legend;
        if (o.interactive !== void 0) interactive = o.interactive;
        if (o.priceMargins) model.price.setMargins(o.priceMargins.top, o.priceMargins.bottom);
        if (o.priceScaleMode) model.price.setMode(o.priceScaleMode);
        if (o.bottomReserve !== void 0) model.frameOptions = __spreadProps(__spreadValues({}, model.frameOptions), { bottomReserve: o.bottomReserve });
        if ("pricePrecision" in o) model.frameOptions = __spreadProps(__spreadValues({}, model.frameOptions), { pricePrecision: o.pricePrecision });
        invalidate();
      },
      resize(w, h) {
        if (destroyed) return;
        if (autoSize) {
          width = Math.max(0, w);
          height = Math.max(0, h);
        } else {
          setFixedSize(w, h);
        }
        invalidate();
      },
      fitContent() {
        if (destroyed) return;
        model.fitContent();
        invalidate();
      },
      scrollToLive() {
        if (destroyed) return;
        model.scrollToLive();
        invalidate();
      },
      resetView() {
        if (destroyed) return;
        model.resetView();
        invalidate();
      },
      isAtLiveEdge: () => !destroyed && model.isAtLiveEdge(),
      getVisibleRange: () => destroyed || model.store.length === 0 ? null : model.time.visibleTimes(),
      getViewState: () => model.viewState(),
      setViewState(s) {
        if (destroyed) return;
        model.setViewState(s);
        invalidate();
      },
      on(event, cb) {
        if (destroyed) return () => {
        };
        const set = listeners[event];
        set.add(cb);
        return () => set.delete(cb);
      },
      destroy() {
        var _a2;
        if (destroyed) return;
        destroyed = true;
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        input.dispose();
        stopPixelRatio();
        stopSize == null ? void 0 : stopSize();
        stopSize = null;
        renderer.destroy();
        canvas.remove();
        model.clear();
        for (const o of overlays) (_a2 = o.detached) == null ? void 0 : _a2.call(o);
        overlays = [];
        listeners.gap.clear();
        listeners.click.clear();
        listeners.crosshair.clear();
        listeners.viewchange.clear();
        listeners.liveedge.clear();
      },
      isDestroyed: () => destroyed,
      timeToX: (t) => model.time.timeToX(t),
      xToTime: (x) => model.time.barTimeAtX(x),
      priceToY: (p) => model.price.priceToY(p),
      yToPrice: (y) => model.price.yToPrice(y),
      getLayout: () => lastLayout
    };
    return api;
  }
  function resolveTheme(t) {
    if (!t || t === "dark") return darkTheme;
    if (t === "light") return lightTheme;
    return t;
  }
  function resolveTz(tz) {
    if (typeof tz === "number") return tz;
    if (tz === "utc") return 0;
    return -(/* @__PURE__ */ new Date()).getTimezoneOffset() * 6e4;
  }

  // src/core/analysis/levels.ts
  function findPivots(bars, window2 = 3) {
    const highs = [];
    const lows = [];
    for (let i = window2; i < bars.length - window2; i++) {
      const c = bars[i];
      if (c.h <= c.l) continue;
      let isHigh = true;
      let isLow = true;
      for (let j = i - window2; j <= i + window2 && (isHigh || isLow); j++) {
        if (j === i) continue;
        const o = bars[j];
        if (j < i ? o.h >= c.h : o.h > c.h) isHigh = false;
        if (j < i ? o.l <= c.l : o.l < c.l) isLow = false;
      }
      if (isHigh) highs.push({ i, t: c.t, price: c.h });
      if (isLow) lows.push({ i, t: c.t, price: c.l });
    }
    return { highs, lows };
  }
  function atr(bars, period = 14) {
    if (bars.length <= period) return null;
    let sum = 0;
    for (let i = 1; i <= period; i++) sum += trueRange(bars[i], bars[i - 1]);
    let value = sum / period;
    for (let i = period + 1; i < bars.length; i++) value = (value * (period - 1) + trueRange(bars[i], bars[i - 1])) / period;
    return value;
  }
  function trueRange(b, prev) {
    return Math.max(b.h - b.l, Math.abs(b.h - prev.c), Math.abs(b.l - prev.c));
  }
  function detectLevels(bars, opts = {}) {
    var _a, _b, _c, _d;
    const n = bars.length;
    const empty = (tolerance = 0) => ({ support: [], resistance: [], tolerance });
    if (n < 10) return empty();
    const window2 = (_a = opts.window) != null ? _a : n >= 200 ? 5 : 3;
    const maxPerSide = (_b = opts.maxPerSide) != null ? _b : 3;
    const price = (_c = opts.price) != null ? _c : bars[n - 1].c;
    const vol = (_d = atr(bars)) != null ? _d : price * 3e-3;
    const tol = Math.max(0.3 * vol, price * 5e-4);
    const { highs, lows } = findPivots(bars, window2);
    const pivots = [...highs, ...lows].sort((a, b) => a.price - b.price);
    if (!pivots.length) return empty(tol);
    const clusters = [];
    let cur = [];
    let mean = 0;
    for (const p of pivots) {
      if (cur.length && Math.abs(p.price - mean) <= tol) {
        cur.push(p);
        mean += (p.price - mean) / cur.length;
      } else {
        if (cur.length) clusters.push(cur);
        cur = [p];
        mean = p.price;
      }
    }
    if (cur.length) clusters.push(cur);
    const maxTouches = Math.max(...clusters.map((c) => c.length));
    const scored = clusters.map((cl) => {
      const avg = cl.reduce((s, p) => s + p.price, 0) / cl.length;
      const lastIdx = Math.max(...cl.map((p) => p.i));
      const strength = 0.6 * (cl.length / maxTouches) + 0.4 * (lastIdx / (n - 1));
      return { price: avg, touches: cl.length, strength: Math.round(strength * 100) / 100, lastTouchedAt: Math.max(...cl.map((p) => p.t)) };
    });
    const pick = (side, kind) => side.sort((a, b) => b.strength - a.strength).slice(0, maxPerSide).sort((a, b) => kind === "support" ? b.price - a.price : a.price - b.price).map((s) => __spreadProps(__spreadValues({}, s), { kind }));
    return {
      support: pick(scored.filter((s) => s.price < price - tol * 0.5), "support"),
      resistance: pick(scored.filter((s) => s.price > price + tol * 0.5), "resistance"),
      tolerance: tol
    };
  }

  // src/overlays/draw.ts
  function pill(ctx, text, x, y, opts) {
    var _a;
    ctx.font = opts.font;
    const w = Math.ceil(ctx.measureText(text).width) + 10;
    const h = 16;
    const left = opts.align === "right" ? x - w : opts.align === "center" ? x - w / 2 : x;
    ctx.globalAlpha = (_a = opts.alpha) != null ? _a : 0.92;
    ctx.fillStyle = opts.bg;
    roundRect(ctx, left, y - h / 2, w, h, 3);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = opts.fg;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(text, left + 5, y + 0.5);
    return { x: left, w };
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function fontOf(size, family, weight = "") {
    return `${weight ? weight + " " : ""}${size}px ${family}`;
  }
  function money(v, decimals) {
    return v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  }

  // src/overlays/LevelsOverlay.ts
  var LevelsOverlay = class {
    constructor(opts = {}, id = "levels") {
      this.opts = opts;
      this.id = id;
      this.layer = "below";
      this.version = -1;
      this.source = null;
      this.levels = null;
    }
    /** Latest detected levels (null before the first draw or with too little data). */
    current() {
      return this.levels;
    }
    /** Recompute if the data changed. Public so other overlays can depend on the same result. */
    compute(bars) {
      var _a, _b;
      if (bars === this.source && bars.version === this.version) return this.levels;
      this.source = bars;
      this.version = bars.version;
      const n = bars.length;
      const from = Math.max(0, n - ((_a = this.opts.lookbackBars) != null ? _a : 600));
      const recent = [];
      for (let i = from; i < n; i++) recent.push(bars.at(i));
      const lv = detectLevels(recent, { maxPerSide: (_b = this.opts.maxPerSide) != null ? _b : 3 });
      this.levels = lv.support.length || lv.resistance.length ? lv : null;
      return this.levels;
    }
    draw(v) {
      const lv = this.compute(v.bars);
      if (!lv) return;
      const { ctx, plot, theme } = v;
      const half = lv.tolerance / 2;
      for (const level of [...lv.resistance, ...lv.support]) {
        const color = level.kind === "support" ? theme.up : theme.down;
        const yTop = v.priceToY(level.price + half);
        const yBot = v.priceToY(level.price - half);
        const y = v.priceToY(level.price);
        if (yBot < plot.y || yTop > plot.y + plot.h) continue;
        ctx.globalAlpha = 0.04 + 0.1 * level.strength;
        ctx.fillStyle = color;
        ctx.fillRect(plot.x, yTop, plot.w, Math.max(1, yBot - yTop));
        ctx.globalAlpha = 0.5;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(plot.x, Math.round(y) + 0.5);
        ctx.lineTo(plot.x + plot.w, Math.round(y) + 0.5);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }
    }
    /** Labels go on the top layer so candles never cover them. */
    drawLabels(v) {
      const lv = this.compute(v.bars);
      if (!lv) return;
      const { ctx, plot, theme } = v;
      const font = fontOf(theme.fontSize - 1, theme.fontFamily, "600");
      for (const level of [...lv.resistance, ...lv.support]) {
        const y = v.priceToY(level.price);
        if (y < plot.y + 8 || y > plot.y + plot.h - 8) continue;
        const name = level.kind === "support" ? "Floor" : "Ceiling";
        const touches = `${level.touches} touch${level.touches === 1 ? "" : "es"}`;
        pill(ctx, `${name} ${money(level.price, v.priceDecimals)} \xB7 ${touches}`, plot.x + 8, y, {
          bg: level.kind === "support" ? theme.up : theme.down,
          fg: theme.tagText,
          font,
          alpha: 0.55 + 0.4 * level.strength
        });
      }
    }
  };

  // src/core/analysis/scenario.ts
  var MIN_RETURNS = 30;
  function simulateScenario(closes, opts) {
    var _a, _b, _c, _d;
    const horizon = Math.max(1, Math.floor(opts.horizonBars));
    const paths = Math.max(100, Math.floor((_a = opts.paths) != null ? _a : 1e3));
    const lookback = (_b = opts.lookback) != null ? _b : 300;
    const volMult = (_c = opts.volMultiplier) != null ? _c : 1;
    const startIdx = Math.max(1, closes.length - lookback);
    const rets = [];
    for (let i = startIdx; i < closes.length; i++) {
      const a = closes[i - 1];
      const b = closes[i];
      if (a > 0 && b > 0) rets.push(Math.log(b / a));
    }
    if (rets.length < MIN_RETURNS) return null;
    const mean = rets.reduce((s, r) => s + r, 0) / rets.length;
    const centred = Float64Array.from(rets, (r) => (r - mean) * volMult);
    const rand = mulberry32((_d = opts.seed) != null ? _d : 24301);
    const logs = new Float64Array(paths);
    const maxLog = new Float64Array(paths);
    const minLog = new Float64Array(paths);
    const sorted = new Float64Array(paths);
    const steps = [{ step: 0, p5: 1, p25: 1, p50: 1, p75: 1, p95: 1 }];
    for (let k = 1; k <= horizon; k++) {
      for (let p = 0; p < paths; p++) {
        const v = logs[p] + centred[rand() * centred.length | 0];
        logs[p] = v;
        if (v > maxLog[p]) maxLog[p] = v;
        if (v < minLog[p]) minLog[p] = v;
      }
      sorted.set(logs);
      sorted.sort();
      steps.push({
        step: k,
        p5: Math.exp(quantile(sorted, 0.05)),
        p25: Math.exp(quantile(sorted, 0.25)),
        p50: Math.exp(quantile(sorted, 0.5)),
        p75: Math.exp(quantile(sorted, 0.75)),
        p95: Math.exp(quantile(sorted, 0.95))
      });
    }
    return {
      horizonBars: horizon,
      paths,
      steps,
      maxMult: maxLog.map(Math.exp),
      minMult: minLog.map(Math.exp),
      sampleSize: centred.length
    };
  }
  function touchProbability(s, price, level) {
    if (!(price > 0) || !(level > 0)) return 0;
    const target = level / price;
    let hits = 0;
    if (target >= 1) {
      for (let i = 0; i < s.paths; i++) if (s.maxMult[i] >= target) hits++;
    } else {
      for (let i = 0; i < s.paths; i++) if (s.minMult[i] <= target) hits++;
    }
    return hits / s.paths;
  }
  function quantile(sorted, q) {
    const pos = (sorted.length - 1) * q;
    const lo = Math.floor(pos);
    const hi = Math.min(sorted.length - 1, lo + 1);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
  }
  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a = a + 1831565813 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  // src/overlays/ScenarioOverlay.ts
  var ScenarioOverlay = class {
    constructor(opts = {}, id = "scenario") {
      this.opts = opts;
      this.id = id;
      this.layer = "above";
      this.sim = null;
      this.key = "";
      this.host = null;
    }
    get horizonBars() {
      var _a;
      return Math.max(1, Math.min(240, Math.floor((_a = this.opts.horizonBars) != null ? _a : 30)));
    }
    setHorizon(bars) {
      var _a;
      this.opts.horizonBars = bars;
      this.key = "";
      (_a = this.host) == null ? void 0 : _a.relayout();
    }
    setVolatility(multiplier) {
      var _a;
      this.opts.volMultiplier = multiplier;
      this.key = "";
      (_a = this.host) == null ? void 0 : _a.invalidate();
    }
    /** The current simulation, for hosts that want the numbers (e.g. to show them in their own UI). */
    current() {
      return this.sim;
    }
    attached(host) {
      this.host = host;
      this.key = "";
    }
    detached() {
      this.host = null;
    }
    rightBarsNeeded() {
      return this.horizonBars;
    }
    draw(v) {
      var _a;
      const n = v.bars.length;
      const last = v.bars.last();
      if (!last || n < 2) return;
      this.ensureSimulation(v);
      const sim = this.sim;
      const { ctx, theme } = v;
      const font = fontOf(theme.fontSize - 1, theme.fontFamily);
      const bold = fontOf(theme.fontSize - 1, theme.fontFamily, "600");
      if (!sim) {
        pill(ctx, "Not enough history for a projection", v.timeToX(last.t) + 10, v.priceToY(last.c), { bg: theme.crosshairLabelBg, fg: theme.crosshairLabelText, font });
        return;
      }
      const p0 = last.c;
      const iv = v.intervalMs;
      const xs = sim.steps.map((s) => v.timeToX(last.t + s.step * iv));
      const y = (mult) => v.priceToY(p0 * mult);
      const band = (lo, hi, alpha) => {
        ctx.beginPath();
        sim.steps.forEach((s, i) => i === 0 ? ctx.moveTo(xs[i], y(s[hi])) : ctx.lineTo(xs[i], y(s[hi])));
        for (let i = sim.steps.length - 1; i >= 0; i--) ctx.lineTo(xs[i], y(sim.steps[i][lo]));
        ctx.closePath();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = theme.line;
        ctx.fill();
        ctx.globalAlpha = 1;
      };
      band("p5", "p95", 0.13);
      band("p25", "p75", 0.2);
      ctx.strokeStyle = theme.line;
      ctx.lineWidth = 1.25;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      sim.steps.forEach((s, i) => i === 0 ? ctx.moveTo(xs[i], y(s.p50)) : ctx.lineTo(xs[i], y(s.p50)));
      ctx.stroke();
      ctx.setLineDash([]);
      const end = sim.steps[sim.steps.length - 1];
      const xEnd = xs[xs.length - 1];
      const d = v.priceDecimals;
      const clampY = (yy) => Math.min(v.plot.y + v.plot.h - 10, Math.max(v.plot.y + 10, yy));
      pill(ctx, `In ${sim.horizonBars} bars, 90% of ${sim.paths} paths: ${money(p0 * end.p5, d)} \u2013 ${money(p0 * end.p95, d)}`, xEnd, clampY(y(end.p95) - 12), { bg: theme.line, fg: theme.tagText, font: bold, align: "right", alpha: 0.85 });
      const lv = (_a = this.opts.levels) == null ? void 0 : _a.compute(v.bars);
      if (!lv) return;
      const xMid = (xs[0] + xEnd) / 2;
      for (const level of [...lv.resistance, ...lv.support]) {
        const prob = touchProbability(sim, p0, level.price);
        const yl = v.priceToY(level.price);
        if (yl < v.plot.y + 8 || yl > v.plot.y + v.plot.h - 8) continue;
        const pct = prob >= 0.995 ? ">99%" : prob < 5e-3 ? "<1%" : `${Math.round(prob * 100)}%`;
        pill(ctx, `${pct} touch`, xMid, yl, {
          bg: level.kind === "support" ? theme.up : theme.down,
          fg: theme.tagText,
          font: bold,
          align: "center",
          alpha: 0.9
        });
      }
    }
    ensureSimulation(v) {
      var _a, _b, _c, _d, _e;
      const n = v.bars.length;
      const last = v.bars.last();
      const key = `${n}|${last.t}|${v.intervalMs}|${this.horizonBars}|${(_a = this.opts.volMultiplier) != null ? _a : 1}|${(_b = this.opts.paths) != null ? _b : 1e3}`;
      if (key === this.key) return;
      this.key = key;
      const lookback = (_c = this.opts.lookback) != null ? _c : 300;
      const closes = [];
      for (let i = Math.max(0, n - 1 - lookback - 1); i < n - 1; i++) closes.push(v.bars.at(i).c);
      this.sim = simulateScenario(closes, {
        horizonBars: this.horizonBars,
        paths: (_d = this.opts.paths) != null ? _d : 1e3,
        lookback,
        volMultiplier: (_e = this.opts.volMultiplier) != null ? _e : 1,
        seed: Math.floor(last.t / v.intervalMs)
        // same bar -> same cone
      });
    }
  };

  // src/overlays/GapOverlay.ts
  var GapOverlay = class {
    constructor(id = "gaps") {
      this.id = id;
      this.layer = "below";
    }
    draw(v) {
      const { ctx, plot, theme, bars } = v;
      const iv = v.intervalMs;
      const half = v.barSpacing / 2;
      const font = fontOf(theme.fontSize - 1, theme.fontFamily);
      const last = Math.min(bars.length - 1, v.visible.end);
      for (let i = Math.max(1, v.visible.start); i <= last; i++) {
        const a = bars.at(i - 1);
        const b = bars.at(i);
        const missing = Math.round((b.t - a.t) / iv) - 1;
        if (missing < 1) continue;
        const x1 = Math.max(plot.x, v.timeToX(a.t) + half);
        const x2 = Math.min(plot.x + plot.w, v.timeToX(b.t) - half);
        if (x2 - x1 < 2) continue;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x1, plot.y, x2 - x1, plot.h);
        ctx.clip();
        ctx.globalAlpha = 0.05;
        ctx.fillStyle = theme.textStrong;
        ctx.fillRect(x1, plot.y, x2 - x1, plot.h);
        ctx.globalAlpha = 0.14;
        ctx.strokeStyle = theme.textStrong;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = x1 - plot.h; x < x2; x += 8) {
          ctx.moveTo(x, plot.y + plot.h);
          ctx.lineTo(x + plot.h, plot.y);
        }
        ctx.stroke();
        ctx.restore();
        const label = x2 - x1 > 110 ? `no data \xB7 ${missing} bar${missing === 1 ? "" : "s"}` : x2 - x1 > 54 ? "no data" : "";
        if (label) pill(ctx, label, (x1 + x2) / 2, plot.y + 34, { bg: theme.crosshairLabelBg, fg: theme.crosshairLabelText, font, align: "center", alpha: 0.85 });
      }
    }
  };

  // src/core/analysis/movingAverage.ts
  function movingAverage(closes, period, kind) {
    const n = closes.length;
    const out = new Float64Array(n).fill(NaN);
    const p = Math.max(1, Math.floor(period));
    if (n < p) return out;
    let sum = 0;
    for (let i = 0; i < p; i++) sum += closes[i];
    out[p - 1] = sum / p;
    if (kind === "sma") {
      for (let i = p; i < n; i++) {
        sum += closes[i] - closes[i - p];
        out[i] = sum / p;
      }
    } else {
      const k = 2 / (p + 1);
      for (let i = p; i < n; i++) out[i] = closes[i] * k + out[i - 1] * (1 - k);
    }
    return out;
  }

  // src/overlays/MovingAverageOverlay.ts
  var MovingAverageOverlay = class {
    constructor(opts) {
      this.opts = opts;
      this.layer = "above";
      this.version = -1;
      this.source = null;
      this.values = new Float64Array(0);
      var _a, _b;
      this.id = (_b = opts.id) != null ? _b : `${(_a = opts.kind) != null ? _a : "sma"}${opts.period}`;
    }
    draw(v) {
      var _a, _b;
      const { ctx, bars } = v;
      if (bars !== this.source || bars.version !== this.version) {
        this.source = bars;
        this.version = bars.version;
        const closes = new Float64Array(bars.length);
        for (let i = 0; i < bars.length; i++) closes[i] = bars.at(i).c;
        this.values = movingAverage(closes, this.opts.period, (_a = this.opts.kind) != null ? _a : "sma");
      }
      const iv = v.intervalMs;
      ctx.strokeStyle = (_b = this.opts.color) != null ? _b : "#f5a524";
      ctx.lineWidth = 1.5;
      ctx.lineJoin = "round";
      ctx.beginPath();
      let pen = false;
      let prevT = -Infinity;
      const end = Math.min(bars.length, v.visible.end);
      for (let i = v.visible.start; i < end; i++) {
        const val = this.values[i];
        const t = bars.at(i).t;
        if (Number.isNaN(val) || t - prevT > iv) pen = false;
        prevT = t;
        if (Number.isNaN(val)) continue;
        const x = v.timeToX(t);
        const y = v.priceToY(val);
        if (pen) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
        pen = true;
      }
      ctx.stroke();
    }
  };
  return __toCommonJS(index_exports);
})();
