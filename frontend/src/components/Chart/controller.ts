// ChartController: the app's chart, built on our own engine (chart-core) instead of a third-party
// library. Its public methods are unchanged, so the stores and components did not have to change.
//
// What lives where:
// - chart-core: data store, live-update rules, scales, pan/zoom/touch, crosshair, rendering
// - this file: app glue (symbol/timeframe, Simple/Pro modes, history paging, drawing tools, intro)
// - layers.ts + primitives/: app features drawn as chart-core overlays
// Live bars go straight to the engine (it coalesces them into one frame); React only hears
// about things that render as UI (crosshair, live edge, panes, clicks).
import { createChart, type ChartApi, type ChartStats, type Theme } from 'chart-core';
import type { Levels, MarketEvent, ScenarioResult } from '../../api/types';
import { notePainted } from '../../lib/perf';
import { snapPoint } from '../../shared/analysis/drawings';
import { decimalsFor } from '../../shared/analysis/format';
import { TF_MS, indexAtOrBefore } from '../../shared/analysis/time';
import type { Candle, Drawing, DrawingKind, DrawingPoint, Timeframe } from '../../shared/types';
import type { IndicatorValue } from '../../shared/analysis/indicators';
import { IndicatorLayer, LevelLinesLayer, type IndicatorDef, type PaneInfo } from './layers';
import { ConePrimitive } from './primitives/ConePrimitive';
import { DrawingsPrimitive } from './primitives/DrawingsPrimitive';
import { GlowPrimitive } from './primitives/GlowPrimitive';
import { MarkersPrimitive } from './primitives/MarkersPrimitive';
import { easeOutCubic, type Mapper } from './primitives/base';

export { indicatorTitle, isOverlay, type IndicatorDef, type PaneInfo } from './layers';

export type ChartMode = 'simple' | 'pro';

export interface CrosshairInfo {
  candle: Candle;
  x: number;
  y: number;
}

export type ChartClick =
  | { kind: 'drawing'; drawing: Drawing; x: number; y: number }
  | { kind: 'event'; event: MarketEvent; x: number; y: number }
  | { kind: 'empty' };

export interface ControllerEvents {
  crosshair?: (info: CrosshairInfo | null) => void;
  liveEdge?: (atLiveEdge: boolean) => void;
  needHistory?: () => void;
  click?: (c: ChartClick) => void;
  createDrawing?: (kind: DrawingKind, points: DrawingPoint[], at: { x: number; y: number }) => void;
  panes?: (panes: PaneInfo[]) => void;
  userInteract?: () => void;
}

const C = {
  up: '#2f8f5b',
  down: '#cf5536',
  grid: 'rgba(18,18,18,0.045)',
  axis: '#9a958f',
  border: 'rgba(18,18,18,0.06)',
  cross: 'rgba(18,18,18,0.28)',
  text2: '#121212',
  accent: '#7b61e8',
};

const FONT_FAMILY = "Adventor, 'Century Gothic', system-ui, sans-serif";
const TWO_POINT: ReadonlySet<DrawingKind> = new Set<DrawingKind>(['trendline', 'zone', 'measure', 'arrow']);
const RIGHT_OFFSET = 8;

function appTheme(areaUp: boolean): Theme {
  const tone = areaUp ? C.up : C.down;
  return {
    background: 'rgba(0,0,0,0)', // the card behind the chart shows through
    grid: C.grid,
    axisLine: C.border,
    text: C.axis,
    textStrong: C.text2,
    up: C.up,
    down: C.down,
    line: tone,
    areaTop: areaUp ? 'rgba(47,143,91,0.26)' : 'rgba(207,85,54,0.22)',
    areaBottom: 'rgba(255,255,255,0)',
    tagText: '#ffffff',
    crosshair: C.cross,
    crosshairLabelBg: C.text2,
    crosshairLabelText: '#ffffff',
    fontFamily: FONT_FAMILY,
    fontSize: 12,
  };
}

export class ChartController {
  readonly chart: ChartApi;
  private mode: ChartMode = 'simple';
  /** The app's own copy of the bars (with tick counts and closed flags the engine does not keep). */
  private candles: Candle[] = [];
  private version = 0;
  private symbol = '';
  private tf: Timeframe = '1m';
  private defs: IndicatorDef[] = [];
  private areaUp = true;
  private tool: DrawingKind | null = null;
  private draft: { kind: DrawingKind; points: DrawingPoint[] } | null = null;
  private dragging = false;
  private downAt: { x: number; y: number } | null = null;
  private introCancel: (() => void) | null = null;
  private coneBars = 0;
  private paintRaf = 0;
  private disposed = false;
  private cb: ControllerEvents = {};
  private readonly ro: ResizeObserver;
  private readonly unsubs: Array<() => void> = [];

  readonly mapper: Mapper;
  readonly glow: GlowPrimitive;
  readonly cone: ConePrimitive;
  readonly markers: MarkersPrimitive;
  readonly drawings: DrawingsPrimitive;
  private readonly indicators: IndicatorLayer;
  private readonly levelLines: LevelLinesLayer;

  constructor(private readonly container: HTMLElement) {
    this.chart = createChart(container, {
      intervalMs: TF_MS[this.tf],
      style: 'area',
      theme: appTheme(true),
      legend: false, // the app shows its own crosshair tooltip
      rightOffsetBars: RIGHT_OFFSET,
      minBarSpacing: 0.4,
      priceMargins: { top: 0.12, bottom: 0.08 },
    });

    this.mapper = {
      timeToX: (t) => this.chart.timeToX(t),
      priceToY: (p) => this.chart.priceToY(p),
      lastBar: () => this.candles[this.candles.length - 1] ?? null,
      barSpacing: () => this.chart.getViewState().barSpacing,
      barMs: () => TF_MS[this.tf],
      symbol: () => this.symbol,
    };
    this.glow = new GlowPrimitive(this.mapper);
    this.cone = new ConePrimitive(this.mapper);
    this.markers = new MarkersPrimitive(this.mapper);
    this.drawings = new DrawingsPrimitive(this.mapper);
    this.levelLines = new LevelLinesLayer(() => this.symbol);
    this.indicators = new IndicatorLayer(
      { candles: () => this.candles, version: () => this.version },
      (panes) => this.cb.panes?.(panes),
    );
    // Order = paint order within a layer.
    for (const o of [this.glow, this.cone, this.levelLines, this.indicators, this.drawings, this.markers]) this.chart.addOverlay(o);
    this.glow.mode = 'area';

    this.unsubs.push(
      this.chart.on('crosshair', (e) => {
        if (!this.cb.crosshair) return;
        const c = e?.bar ? this.candleAt(e.bar.t) : null;
        this.cb.crosshair(c && e ? { candle: c, x: e.x, y: e.y } : null);
      }),
      this.chart.on('click', (e) => this.onClick(e.x, e.y)),
      this.chart.on('liveedge', (live) => this.cb.liveEdge?.(live)),
      this.chart.on('viewchange', (r) => {
        // Load older history when within 50 bars of the oldest one (not while the intro sweeps).
        const first = this.candles[0];
        if (first && !this.introCancel && r.from < first.t + 50 * TF_MS[this.tf]) this.cb.needHistory?.();
      }),
    );

    container.addEventListener('pointerdown', this.onPointerDown, true);
    container.addEventListener('pointermove', this.onPointerMove, true);
    container.addEventListener('pointerup', this.onPointerUp, true);
    container.addEventListener('wheel', this.onUserInput, { passive: true, capture: true });
    container.addEventListener('touchstart', this.onUserInput, { passive: true, capture: true });

    // Pane space depends on the chart's height.
    this.ro = new ResizeObserver(() => this.layoutPanes());
    this.ro.observe(container);
  }

  on(events: ControllerEvents) {
    this.cb = { ...this.cb, ...events };
  }

  // ---------------------------------------------------------------- lifecycle

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.introCancel?.();
    if (this.paintRaf) cancelAnimationFrame(this.paintRaf);
    this.ro.disconnect();
    for (const u of this.unsubs) u();
    this.container.removeEventListener('pointerdown', this.onPointerDown, true);
    this.container.removeEventListener('pointermove', this.onPointerMove, true);
    this.container.removeEventListener('pointerup', this.onPointerUp, true);
    this.container.removeEventListener('wheel', this.onUserInput, true);
    this.container.removeEventListener('touchstart', this.onUserInput, true);
    this.container.style.cursor = '';
    this.chart.destroy();
    this.cb = {};
  }

  // ---------------------------------------------------------------- mapping

  timeToX(t: number): number | null {
    return this.candles.length ? this.chart.timeToX(t) : null;
  }

  xToTime(x: number): number | null {
    return this.candles.length ? this.chart.xToTime(x) : null;
  }

  getCandles(): readonly Candle[] {
    return this.candles;
  }

  lastBar(): Candle | null {
    return this.candles[this.candles.length - 1] ?? null;
  }

  /** Newest bar. (Live bars are applied immediately now; the engine batches the drawing.) */
  liveBar(): Candle | null {
    return this.lastBar();
  }

  private candleAt(t: number): Candle | null {
    const i = indexAtOrBefore(this.candles, t);
    return i >= 0 && this.candles[i]?.t === t ? this.candles[i] : null;
  }

  // ---------------------------------------------------------------- modes

  setMode(mode: ChartMode) {
    if (mode === this.mode) return;
    this.mode = mode;
    this.chart.applyOptions({ style: mode === 'pro' ? 'candles' : 'area' });
    this.glow.mode = mode === 'pro' ? 'candle' : 'area';
    this.applyIndicators();
  }

  /** Log price axis (equal % moves, equal height). The engine falls back to linear for prices at or below 0. */
  setLogScale(on: boolean) {
    this.chart.applyOptions({ priceScaleMode: on ? 'log' : 'linear' });
  }

  /** Simple mode colours the area by direction (green up, red down). */
  setAreaTone(up: boolean) {
    if (up === this.areaUp) return;
    this.areaUp = up;
    this.chart.applyOptions({ theme: appTheme(up) });
  }

  // ---------------------------------------------------------------- data

  /**
   * Load candles. 'reset' for a new symbol/timeframe (jump to the latest bars);
   * 'merge' for a re-snapshot of the same view (keeps older history; the engine keeps the view).
   */
  load(symbol: string, tf: Timeframe, candles: Candle[], how: 'reset' | 'merge') {
    this.introCancel?.();
    const changed = symbol !== this.symbol || tf !== this.tf;
    let merged = candles;
    if (how === 'merge' && !changed && this.candles.length) {
      const first = candles.length ? candles[0].t : Infinity;
      merged = this.candles.filter((c) => c.t < first).concat(candles);
    }
    this.symbol = symbol;
    this.tf = tf;
    this.candles = merged.slice();
    this.version++;
    const last = this.candles[this.candles.length - 1];
    this.chart.applyOptions({ pricePrecision: decimalsFor(symbol, last?.c) });
    this.chart.setHistory(this.candles, { intervalMs: TF_MS[tf] });
    if (how === 'reset' || changed) this.showLatest();
    this.applyIndicators();
  }

  /** Show the latest ~N bars that fit nicely. */
  showLatest() {
    const last = this.lastBar();
    if (!last) return;
    const plotW = this.chart.getLayout()?.plot.w || this.container.clientWidth || 800;
    const bars = Math.max(40, Math.min(220, Math.round(plotW / 7)));
    const offset = this.rightOffset();
    const state = this.chart.getViewState();
    const spacing = plotW / (bars + offset);
    // Slots count from the chart's grid origin (weekly bars open on Mondays, stock bars at 09:30...).
    const origin = state.originMs ?? 0;
    this.chart.setViewState({ ...state, intervalMs: TF_MS[this.tf], barSpacing: spacing, rightSlot: (last.t - origin) / TF_MS[this.tf] + offset });
  }

  private rightOffset() {
    return Math.max(RIGHT_OFFSET, this.coneBars + 6);
  }

  scrollToNow() {
    this.chart.scrollToLive();
  }

  /** Prepend older candles. The engine's time-based scale keeps the view steady by itself. */
  prepend(older: Candle[]): number {
    if (!this.candles.length) return 0;
    const first = this.candles[0].t;
    const add = older.filter((c) => c.t < first).sort((a, b) => a.t - b.t);
    const uniq: Candle[] = [];
    for (const c of add) if (!uniq.length || uniq[uniq.length - 1].t !== c.t) uniq.push(c);
    if (!uniq.length) return 0;
    this.candles = uniq.concat(this.candles);
    this.version++;
    this.chart.merge(uniq);
    return uniq.length;
  }

  /**
   * A live bar. The engine decides (duplicate, stale, misaligned, update, new bar) and draws once per frame.
   * `authoritative`: the server's official candle (candle / candle:close messages). It always
   * replaces the bar, so a tick painted early (which can raise the high) is corrected.
   */
  queueBar(c: Candle, authoritative = false) {
    const result = this.chart.update(c, { authoritative });
    if (result !== 'appended' && result !== 'updated' && result !== 'inserted') return;
    // keep the app's copy in step with what the engine accepted
    const i = indexAtOrBefore(this.candles, c.t);
    if (i >= 0 && this.candles[i].t === c.t) this.candles[i] = c;
    else this.candles.splice(i + 1, 0, c);
    // The engine drops its oldest bars past its memory limit; drop the same ones from our copy.
    const kept = this.chart.getDataRange();
    if (kept && this.candles.length && this.candles[0].t < kept.from) {
      const cut = indexAtOrBefore(this.candles, kept.from - 1) + 1;
      if (cut > 0) this.candles.splice(0, cut);
    }
    this.version++;
    if (!this.paintRaf) {
      this.paintRaf = requestAnimationFrame(() => {
        this.paintRaf = 0;
        if (this.disposed) return;
        notePainted();
        this.glow.pulse();
      });
    }
  }

  // ---------------------------------------------------------------- indicators

  setIndicators(defs: IndicatorDef[]) {
    this.defs = defs;
    this.applyIndicators();
  }

  private applyIndicators() {
    this.indicators.setDefs(this.defs, this.mode === 'pro');
    if (this.mode !== 'pro') this.cb.panes?.([]);
    this.layoutPanes();
  }

  /** Each indicator pane gets ~20% of the height (at least 70 px); together at most 55%. */
  private layoutPanes() {
    if (this.disposed) return;
    const n = this.indicators.paneCount();
    const h = this.container.clientHeight || 400;
    const per = Math.max(70, h * 0.2);
    const reserve = n ? Math.min(h * 0.55, n * per) : 0;
    this.chart.applyOptions({ bottomReserve: reserve });
  }

  /** Latest value of an indicator (peeked at the live bar), for the explainer. */
  latestValue(id: string): IndicatorValue {
    return this.indicators.latestValue(id);
  }

  isActivity(id: string): boolean {
    return this.indicators.isActivity(id);
  }

  /** Re-measure panes. Pane geometry is reported by the indicator layer whenever it changes. */
  refreshPanes() {
    this.layoutPanes();
  }

  // ---------------------------------------------------------------- overlays

  setLevels(levels: Levels | null, labels: 'simple' | 'pro', show: boolean) {
    this.levelLines.set(show ? levels : null, labels);
  }

  setEvents(events: MarketEvent[], animateIds: string[] = []) {
    this.markers.setEvents(events, animateIds);
  }

  setMarkersVisible(v: boolean) {
    this.markers.visible = v;
    this.markers.requestUpdate();
  }

  setDrawings(list: Drawing[]) {
    this.drawings.setDrawings(list);
  }

  setSelectedDrawing(id: string | null) {
    this.drawings.setSelected(id);
  }

  setCone(result: ScenarioResult | null, label: string) {
    this.cone.setCone(result?.cone ?? null, result?.input.amount ?? 0, label);
    const bars = this.cone.barsNeeded();
    if (bars !== this.coneBars) {
      this.coneBars = bars;
      this.chart.applyOptions({ rightOffsetBars: this.rightOffset() });
    }
  }

  // ---------------------------------------------------------------- drawing tools

  setTool(tool: DrawingKind | null) {
    this.tool = tool;
    this.draft = null;
    this.dragging = false;
    this.drawings.setDraft(null);
    const drawing = tool !== null;
    this.chart.applyOptions({ interactive: !drawing }); // the tool owns the pointer while active
    this.container.style.touchAction = drawing ? 'none' : '';
    this.container.style.cursor = drawing ? 'crosshair' : '';
  }

  private eventPoint(e: PointerEvent, snap: boolean): { pt: DrawingPoint; x: number; y: number } | null {
    const main = this.chart.getLayout()?.main;
    if (!main || !this.candles.length) return null;
    const rect = this.container.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (y < main.y || y > main.y + main.h || x < main.x || x > main.x + main.w) return null;
    const t = this.chart.xToTime(x);
    const p = this.chart.yToPrice(y);
    if (!Number.isFinite(t) || !(p > 0)) return null;
    let pt: DrawingPoint = { t, p };
    if (snap) {
      const r = snapPoint(pt, this.candles, 0.3);
      if (r.snapped) pt = { t: r.t, p: r.p };
    }
    return { pt, x, y };
  }

  private onUserInput = () => {
    this.cb.userInteract?.();
  };

  private onPointerDown = (e: PointerEvent) => {
    this.cb.userInteract?.();
    if (!this.tool || e.button > 0) return;
    const hit = this.eventPoint(e, this.tool !== 'note');
    if (!hit) return;
    e.preventDefault();
    e.stopPropagation();
    const kind = this.tool;
    if (!TWO_POINT.has(kind)) {
      this.cb.createDrawing?.(kind, [hit.pt], { x: hit.x, y: hit.y });
      return;
    }
    if (this.draft && this.draft.points.length >= 1 && !this.dragging) {
      this.finishDraft(hit.pt, hit); // second tap of a tap-tap gesture
      return;
    }
    this.draft = { kind, points: [hit.pt, hit.pt] };
    this.dragging = true;
    this.downAt = { x: hit.x, y: hit.y };
    this.drawings.setDraft(this.draft);
    try {
      this.container.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.tool) {
      // hover: pointer cursor over markers and drawings (also highlights the hovered drawing)
      if (e.pointerType !== 'mouse') return;
      const rect = this.container.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const hit = this.markers.hitTest(x, y) ?? this.drawings.hitTest(x, y);
      this.container.style.cursor = hit ? 'pointer' : '';
      return;
    }
    if (!this.draft) return;
    const hit = this.eventPoint(e, this.tool !== 'note');
    if (!hit) return;
    this.draft = { kind: this.draft.kind, points: [this.draft.points[0], hit.pt] };
    this.drawings.setDraft(this.draft);
  };

  private onPointerUp = (e: PointerEvent) => {
    if (!this.tool || !this.draft || !this.dragging) return;
    this.dragging = false;
    try {
      this.container.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const hit = this.eventPoint(e, true);
    const moved = hit && this.downAt ? Math.hypot(hit.x - this.downAt.x, hit.y - this.downAt.y) : 0;
    if (hit && moved > 6) this.finishDraft(hit.pt, hit);
    // otherwise: wait for the second tap
  };

  private finishDraft(p2: DrawingPoint, at: { x: number; y: number }) {
    if (!this.draft) return;
    const kind = this.draft.kind;
    const p1 = this.draft.points[0];
    this.draft = null;
    this.dragging = false;
    this.drawings.setDraft(null);
    if (p1.t === p2.t && p1.p === p2.p) return;
    this.cb.createDrawing?.(kind, [p1, p2], at);
  }

  cancelDraft() {
    this.draft = null;
    this.dragging = false;
    this.drawings.setDraft(null);
  }

  // ---------------------------------------------------------------- clicks

  private onClick(x: number, y: number) {
    if (this.tool) return;
    const ev = this.markers.hitAt(x, y);
    if (ev) {
      this.cb.click?.({ kind: 'event', event: ev, x, y });
      return;
    }
    const d = this.drawings.hitAt(x, y);
    if (d) {
      this.cb.click?.({ kind: 'drawing', drawing: d, x, y });
      return;
    }
    this.cb.click?.({ kind: 'empty' });
  }

  // ---------------------------------------------------------------- intro

  /** Intro rewind: sweep the view from the past to now (≤ 1.3 s). Cancelled by any user input. */
  playIntro(onDone: () => void): () => void {
    const n = this.candles.length;
    const layout = this.chart.getLayout();
    if (n < 40 || !layout) {
      onDone();
      return () => {};
    }
    const iv = TF_MS[this.tf];
    this.showLatest();
    const end = this.chart.getViewState();
    const bars = Math.round(layout.plot.w / end.barSpacing);
    const start = { ...end, barSpacing: layout.plot.w / bars, rightSlot: (this.candles[0].t - (end.originMs ?? 0)) / iv + bars };
    const duration = 1300;
    const t0 = performance.now();
    let raf = 0;
    let done = false;
    const finish = (snap: boolean) => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      this.introCancel = null;
      if (snap) this.chart.setViewState(end);
      onDone();
    };
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / duration);
      const e = easeOutCubic(k);
      this.chart.setViewState({
        ...end,
        barSpacing: start.barSpacing + (end.barSpacing - start.barSpacing) * e,
        rightSlot: start.rightSlot + (end.rightSlot - start.rightSlot) * e,
      });
      if (k < 1) raf = requestAnimationFrame(step);
      else finish(true);
    };
    this.chart.setViewState(start);
    raf = requestAnimationFrame(step);
    this.introCancel = () => finish(false);
    return this.introCancel;
  }

  cancelIntro() {
    this.introCancel?.();
  }

  /** How the chart engine treated every live update so far (for the Feed health tab). */
  feedHealth(): ChartStats {
    return this.chart.getStats();
  }
}
