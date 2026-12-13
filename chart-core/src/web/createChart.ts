import { ChartModel } from '../core/ChartModel.js';
import type { LoadReport, MergeReport } from '../core/data/CandleStore.js';
import type { TimeScaleState } from '../core/scale/TimeScale.js';
import { findGaps, type ApplyOptions, type Gap, type LiveResult, type LiveStats, type ResyncReport } from '../core/live/LiveSync.js';
import type { Bar, Range } from '../core/types.js';
import type { ChartLayout } from '../core/frame.js';
import type { Overlay, OverlayHost } from '../render/overlay.js';
import { CanvasRenderer, type SeriesStyle } from '../render/CanvasRenderer.js';
import { darkTheme, lightTheme, type Theme } from '../render/theme.js';
import { InputHandler } from './input.js';
import { watchPixelRatio, watchSize } from './watch.js';

export interface ChartOptions {
  /** Bar length in ms (see INTERVALS). */
  intervalMs: number;
  style?: SeriesStyle;
  theme?: 'dark' | 'light' | Theme;
  /** Decimals for prices. Default: picked from the price-axis step (at least 2). */
  pricePrecision?: number;
  /** Offset from UTC in ms for time labels, or 'local' (default) / 'utc'. */
  timeZone?: 'local' | 'utc' | number;
  barSpacing?: number;
  minBarSpacing?: number;
  maxBarSpacing?: number;
  /** Empty bar slots to the right of the newest bar. Default 5. */
  rightOffsetBars?: number;
  /**
   * Most bars kept in memory (default 50,000; Infinity = no limit). The oldest are dropped as live
   * bars arrive, only while the user watches the live edge. Counted in getStats().trimmed.
   */
  maxBars?: number;
  /** Crosshair + hover legend. Default true. */
  crosshair?: boolean;
  /** OHLC legend in the top-left corner. Default true. */
  legend?: boolean;
  /**
   * Follow the container's size automatically (ResizeObserver). Default true.
   * Set false to size the chart yourself with resize(w, h), e.g. inside a host that reports sizes.
   */
  autoSize?: boolean;
  width?: number;
  height?: number;
  /** Accessible name for the chart. */
  ariaLabel?: string;
  /** Pan/zoom by mouse, touch and wheel. Turn off while the host handles input (drawing tools). Default true. */
  interactive?: boolean;
  /** Px at the bottom of the plot left for host-drawn panes (overlays get it as view.reserve). Default 0. */
  bottomReserve?: number;
  /** Empty space above the highest and below the lowest visible price, as fractions of the height. */
  priceMargins?: { top: number; bottom: number };
  /** 'linear' (default) or 'log': on a log axis equal percentage moves take equal height. Needs prices above 0. */
  priceScaleMode?: 'linear' | 'log';
}

export type UpdatableOptions = Pick<
  ChartOptions,
  'style' | 'theme' | 'pricePrecision' | 'timeZone' | 'rightOffsetBars' | 'crosshair' | 'legend' | 'interactive' | 'bottomReserve' | 'priceMargins' | 'priceScaleMode'
>;

export interface ClickEvent {
  x: number;
  y: number;
  /** Open time of the bar slot clicked. */
  time: number;
  /** Price at the click (NaN outside the price area). */
  price: number;
  /** A copy of the bar in that slot, or null. */
  bar: Bar | null;
}

export interface CrosshairEvent {
  /** Open time of the bar slot under the pointer. */
  time: number;
  /** Price at the pointer. */
  price: number;
  /** A copy of the bar in that slot, or null over a gap. */
  bar: Bar | null;
  /** Pointer position in css px from the chart's top-left. */
  x: number;
  y: number;
}

export interface ChartEvents {
  /** Crosshair moved to another bar or price, or left the chart (null). */
  crosshair: (e: CrosshairEvent | null) => void;
  /** The visible time range changed (pan, zoom, resize, new bars while following). */
  viewchange: (range: Range) => void;
  /** The newest bar came into view or left it. Use it to show a "go to live" button. */
  liveedge: (atLiveEdge: boolean) => void;
  /** A live bar arrived after missing intervals. Backfill them with merge(), or leave the gap. */
  gap: (gap: Gap) => void;
  /** A click or tap that did not drag. */
  click: (e: ClickEvent) => void;
}

export interface ChartStats extends LiveStats {
  /** Frames actually drawn. Compare with the update count: many updates share one frame. */
  frames: number;
}

export interface ChartApi {
  /** Replace all bars. Pass intervalMs to switch timeframe in the same call. */
  setHistory(bars: readonly Bar[], opts?: { intervalMs?: number }): LoadReport;
  /**
   * One live bar. Same time replaces (unless it is an older snapshot: 'stale'), a new time adds.
   * Pass the server's `seq` if it has one: per bar, a seq that is not newer is ignored as stale.
   * Pass `authoritative: true` for the server's official bar (e.g. a "candle closed" message):
   * it skips the stale check, so a correction is always applied.
   * A bar whose time is not on the chart's bar grid is ignored as 'misaligned'.
   */
  update(bar: Bar, opts?: ApplyOptions): LiveResult;
  /** Authoritative bars (e.g. a backfill for a gap): written as-is. */
  merge(bars: readonly Bar[]): MergeReport;
  /** Call when the connection comes back: live updates are held until endResync. */
  beginResync(): void;
  /** Give the server's bars since the disconnect; held updates are then applied in order. */
  endResync(backfill: readonly Bar[]): ResyncReport;
  /** Open times of the oldest and newest loaded bars, or null when empty. */
  getDataRange(): Range | null;
  /** Missing intervals in the loaded data (default: the whole range). */
  getGaps(from?: number, to?: number): Gap[];
  /** Counts of how every live update was treated, plus frames drawn. */
  getStats(): ChartStats;
  /** Add a plug-in layer (replaces one with the same id). Returns a remove function. */
  addOverlay(overlay: Overlay): () => void;
  removeOverlay(id: string): void;
  /** css px from the chart's left edge for a time (works beyond the data, into the future). */
  timeToX(t: number): number;
  /** Open time of the bar slot under x. */
  xToTime(x: number): number;
  /** css px from the chart's top for a price, in the price area. */
  priceToY(price: number): number;
  yToPrice(y: number): number;
  /** Where the plot, price area, reserve and axes are (from the last frame). */
  getLayout(): ChartLayout | null;
  clear(): void;
  applyOptions(opts: UpdatableOptions): void;
  /** Set the size yourself (css px). With autoSize on, the next container resize overrides it. */
  resize(width: number, height: number): void;
  fitContent(): void;
  scrollToLive(): void;
  resetView(): void;
  isAtLiveEdge(): boolean;
  getVisibleRange(): Range | null;
  getViewState(): TimeScaleState;
  setViewState(state: TimeScaleState): void;
  on<K extends keyof ChartEvents>(event: K, cb: ChartEvents[K]): () => void;
  /** Remove the canvas and every listener, observer, timer and animation frame. Safe to call twice. */
  destroy(): void;
  isDestroyed(): boolean;
}

export const INTERVALS = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '30m': 1_800_000,
  '1h': 3_600_000,
  '4h': 14_400_000,
  '1d': 86_400_000,
  '1w': 604_800_000,
} as const;

/**
 * Create a chart inside `container`. The chart adds one <canvas> and nothing else to the page.
 *
 * Rendering is on demand: any change marks the chart dirty and asks for ONE animation frame,
 * so ten updates in the same frame cost one draw, and an idle chart costs nothing (no loop).
 *
 * The returned object is the only handle. The data lives in closures inside it: nothing is put
 * on window, on the container, or in DOM attributes.
 */
export function createChart(container: HTMLElement, options: ChartOptions): ChartApi {
  if (!container || typeof container.appendChild !== 'function') throw new TypeError('createChart: container must be a DOM element');

  const canvas = document.createElement('canvas');
  canvas.style.cssText =
    'display:block;width:100%;height:100%;touch-action:none;user-select:none;-webkit-user-select:none;' +
    'outline:none;-webkit-tap-highlight-color:transparent;';
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', options.ariaLabel ?? 'Price chart. Arrow keys pan, plus and minus zoom, End goes to the latest bar.');
  container.appendChild(canvas);

  const renderer = new CanvasRenderer(canvas, resolveTheme(options.theme));
  const model = new ChartModel({
    intervalMs: options.intervalMs,
    barSpacing: options.barSpacing,
    minBarSpacing: options.minBarSpacing,
    maxBarSpacing: options.maxBarSpacing,
    rightOffsetBars: options.rightOffsetBars,
    maxBars: options.maxBars,
    frame: { pricePrecision: options.pricePrecision },
  });

  let style: SeriesStyle = options.style ?? 'candles';
  let tzOffsetMs = resolveTz(options.timeZone);
  let crosshairOn = options.crosshair ?? true;
  let legendOn = options.legend ?? true;
  let width = 0;
  let height = 0;
  let raf = 0;
  let destroyed = false;
  let frames = 0;
  let baseRightOffset = options.rightOffsetBars ?? 5;
  let overlays: Overlay[] = [];
  let interactive = options.interactive ?? true;
  let lastLayout: ChartLayout | null = null;
  if (options.priceMargins) model.price.setMargins(options.priceMargins.top, options.priceMargins.bottom);
  if (options.priceScaleMode) model.price.setMode(options.priceScaleMode);
  if (options.bottomReserve) model.frameOptions = { ...model.frameOptions, bottomReserve: options.bottomReserve };

  const listeners: { [K in keyof ChartEvents]: Set<ChartEvents[K]> } = {
    crosshair: new Set(),
    viewchange: new Set(),
    liveedge: new Set(),
    gap: new Set(),
    click: new Set(),
  };
  let lastCrossKey = '';
  let lastViewKey = '';
  let lastLive: boolean | null = null;

  const autoSize = options.autoSize ?? true;
  let stopSize: (() => void) | null = null;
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
    setFixedSize(options.width ?? 600, options.height ?? 400);
  }
  // Redraw sharp at once when the window moves to another monitor or the page is zoomed.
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
      const main = lastLayout?.main;
      const inPrice = !!main && y >= main.y && y <= main.y + main.h;
      const time = model.time.barTimeAtX(x);
      const i = model.store.indexOf(time);
      const bar = i >= 0 ? model.store.at(i)! : null;
      emit('click', { x, y, time, price: inPrice ? model.price.yToPrice(y) : NaN, bar: bar ? { ...bar } : null });
    },
    interactive: () => interactive,
  });

  invalidate();

  // ---- drawing ------------------------------------------------------------

  function invalidate(): void {
    if (!destroyed && !raf) raf = requestAnimationFrame(draw);
  }

  function draw(): void {
    raf = 0;
    if (destroyed) return;
    // Read the pixel ratio every frame too (cheap), so any frame uses the current value.
    renderer.setSize(width, height, window.devicePixelRatio || 1);
    const frame = model.frame(Math.floor(width), Math.floor(height), renderer.measureText);
    lastLayout = frame.layout;
    const ch = crosshairOn ? model.crosshair() : null;
    renderer.render({ store: model.store, time: model.time, price: model.price, frame, style, tzOffsetMs, crosshair: ch, legend: legendOn, overlays });
    frames++;
    emitChanges(ch);
  }

  function emitChanges(ch: ReturnType<ChartModel['crosshair']>): void {
    const crossKey = ch ? `${ch.time}|${ch.price}|${ch.bar ? ch.bar.c : ''}` : '';
    if (crossKey !== lastCrossKey) {
      lastCrossKey = crossKey;
      emit('crosshair', ch ? { time: ch.time, price: ch.price, bar: ch.bar ? { ...ch.bar } : null, x: ch.x, y: ch.y } : null);
    }
    const t = model.time;
    const viewKey = `${t.rightSlot}|${t.barSpacing}|${t.intervalMs}|${t.width}`;
    if (viewKey !== lastViewKey) {
      lastViewKey = viewKey;
      emit('viewchange', t.visibleTimes());
    }
    const live = model.isAtLiveEdge();
    if (live !== lastLive) {
      lastLive = live;
      emit('liveedge', live);
    }
  }

  function emit<K extends keyof ChartEvents>(event: K, arg: Parameters<ChartEvents[K]>[0]): void {
    for (const cb of listeners[event]) {
      try {
        (cb as (a: typeof arg) => void)(arg);
      } catch (err) {
        // A bug in the host's handler must not stop the chart from drawing.
        console.error(`chart-core: error in "${event}" listener`, err);
      }
    }
  }

  /** Empty space on the right = the user's setting, or more if an overlay projects into the future. */
  function updateRightOffset(intervalMs = model.intervalMs): void {
    let need = 0;
    for (const o of overlays) need = Math.max(need, o.rightBarsNeeded?.(intervalMs) ?? 0);
    const next = Math.max(baseRightOffset, need > 0 ? need + 3 : 0);
    if (next === model.rightOffsetBars) return;
    const live = model.isAtLiveEdge();
    model.rightOffsetBars = next;
    if (live) model.scrollToLive();
  }

  const overlayHost: OverlayHost = {
    invalidate: () => invalidate(),
    relayout: () => {
      if (destroyed) return;
      updateRightOffset();
      invalidate();
    },
  };

  function setFixedSize(w: number, h: number): void {
    width = Math.max(0, w);
    height = Math.max(0, h);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
  }

  // ---- public API ---------------------------------------------------------

  const emptyMerge: MergeReport = { appended: 0, updated: 0, inserted: 0, duplicate: 0, rejected: 0 };

  const api: ChartApi = {
    setHistory(bars, opts) {
      if (destroyed) return { accepted: 0, rejected: 0, duplicates: 0 };
      updateRightOffset(opts?.intervalMs ?? model.intervalMs);
      const r = model.setHistory(bars, opts?.intervalMs);
      invalidate();
      return r;
    },
    update(bar, opts) {
      if (destroyed) return 'rejected';
      const out = model.update(bar, opts);
      const changed = out.result === 'appended' || out.result === 'updated' || out.result === 'inserted';
      if (changed) invalidate();
      if (out.gap) emit('gap', { ...out.gap });
      return out.result;
    },
    merge(bars) {
      if (destroyed) return { ...emptyMerge };
      const r = model.merge(bars);
      invalidate();
      return r;
    },
    beginResync() {
      if (!destroyed) model.beginResync();
    },
    endResync(backfill) {
      if (destroyed) return { merged: { ...emptyMerge }, replayed: 0, gaps: [] };
      const r = model.endResync(backfill);
      for (const g of r.gaps) emit('gap', { ...g });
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
      return findGaps(model.store, model.intervalMs, from ?? first.t, to ?? last.t);
    },
    getStats: () => ({ ...model.live.stats, frames }),
    addOverlay(o) {
      if (destroyed) return () => {};
      const old = overlays.find((x) => x.id === o.id);
      if (old) old.detached?.();
      overlays = [...overlays.filter((x) => x.id !== o.id), o];
      o.attached?.(overlayHost);
      updateRightOffset();
      invalidate();
      return () => api.removeOverlay(o.id);
    },
    removeOverlay(id) {
      if (destroyed) return;
      const o = overlays.find((x) => x.id === id);
      if (!o) return;
      overlays = overlays.filter((x) => x !== o);
      o.detached?.();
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
      if (o.timeZone !== undefined) tzOffsetMs = resolveTz(o.timeZone);
      if (o.rightOffsetBars !== undefined) {
        baseRightOffset = o.rightOffsetBars;
        updateRightOffset();
      }
      if (o.crosshair !== undefined) crosshairOn = o.crosshair;
      if (o.legend !== undefined) legendOn = o.legend;
      if (o.interactive !== undefined) interactive = o.interactive;
      if (o.priceMargins) model.price.setMargins(o.priceMargins.top, o.priceMargins.bottom);
      if (o.priceScaleMode) model.price.setMode(o.priceScaleMode);
      if (o.bottomReserve !== undefined) model.frameOptions = { ...model.frameOptions, bottomReserve: o.bottomReserve };
      if ('pricePrecision' in o) model.frameOptions = { ...model.frameOptions, pricePrecision: o.pricePrecision };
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
    getVisibleRange: () => (destroyed || model.store.length === 0 ? null : model.time.visibleTimes()),
    getViewState: () => model.viewState(),
    setViewState(s) {
      if (destroyed) return;
      model.setViewState(s);
      invalidate();
    },
    on(event, cb) {
      if (destroyed) return () => {};
      const set = listeners[event] as Set<typeof cb>;
      set.add(cb);
      return () => set.delete(cb);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      input.dispose();
      stopPixelRatio();
      stopSize?.();
      stopSize = null;
      renderer.destroy();
      canvas.remove();
      model.clear();
      for (const o of overlays) o.detached?.();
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
    getLayout: () => lastLayout,
  };
  return api;
}

function resolveTheme(t: ChartOptions['theme']): Theme {
  if (!t || t === 'dark') return darkTheme;
  if (t === 'light') return lightTheme;
  return t;
}

function resolveTz(tz: ChartOptions['timeZone']): number {
  if (typeof tz === 'number') return tz;
  if (tz === 'utc') return 0;
  return -new Date().getTimezoneOffset() * 60_000;
}
