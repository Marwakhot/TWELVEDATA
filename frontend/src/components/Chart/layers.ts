// App layers drawn on chart-core: indicators (on the price area and in panes below it) and the
// backend's floor/ceiling lines. Indicator values come from the backend's own incremental states
// (src/shared/analysis), so the numbers on screen match the API exactly.
import type { Overlay, OverlayHost, OverlayView } from 'chart-core';
import type { Levels } from '../../api/types';
import { compact, formatPlain } from '../../lib/format';
import {
  createIndicator,
  type BandsValue,
  type IndicatorKind,
  type IndicatorSpec,
  type IndicatorValue,
  type MacdValue,
} from '../../shared/analysis/indicators';
import { indexAtOrBefore } from '../../shared/analysis/time';
import type { Candle } from '../../shared/types';

export interface IndicatorDef {
  id: string;
  spec: IndicatorSpec;
  color: string;
}

export interface PaneInfo {
  id: string;
  kind: IndicatorKind;
  title: string;
  color: string;
  pane: number;
  top: number;
  height: number;
}

const UP_SOFT = 'rgba(47,143,91,0.45)';
const DOWN_SOFT = 'rgba(207,85,54,0.45)';
const GUIDE = '#cbd5e1';
const FONT = "500 11px Adventor, 'Century Gothic', system-ui, sans-serif";

export const isOverlay = (k: IndicatorKind) => k === 'sma' || k === 'ema' || k === 'bb';

export function indicatorTitle(spec: IndicatorSpec, activity = false): string {
  const p = spec.params;
  switch (spec.kind) {
    case 'sma': return `SMA ${p[0]}`;
    case 'ema': return `EMA ${p[0]}`;
    case 'bb': return `Bollinger ${p[0]}, ${p[1]}`;
    case 'rsi': return `RSI ${p[0]}`;
    case 'macd': return `MACD ${p.join(', ')}`;
    case 'atr': return `ATR ${p[0]}`;
    case 'volume':
    case 'activity':
      return activity ? 'Activity (ticks)' : 'Volume';
  }
}

interface Runtime {
  def: IndicatorDef;
  /** 0 = on the price area; 1.. = pane index below it */
  pane: number;
  /** volume pane shows tick count when the feed has no volume */
  activity: boolean;
  values: IndicatorValue[];
}

/**
 * All indicators in one overlay. Values are recomputed when the data version changes (a closed
 * bar is pushed through the incremental state, the live bar is peeked), never on crosshair moves.
 */
export class IndicatorLayer implements Overlay {
  readonly id = 'app-indicators';
  readonly layer = 'above' as const;
  private runtimes: Runtime[] = [];
  private computedFor = -1;
  private host: OverlayHost | null = null;
  private paneKey = '';

  constructor(
    private readonly data: { candles(): readonly Candle[]; version(): number },
    private readonly onPanes: (panes: PaneInfo[]) => void,
  ) {}

  attached(host: OverlayHost) {
    this.host = host;
  }

  detached() {
    this.host = null;
  }

  /** Number of panes needed below the price area. */
  paneCount(): number {
    return this.runtimes.reduce((m, r) => Math.max(m, r.pane), 0);
  }

  setDefs(defs: IndicatorDef[], enabled: boolean) {
    const recent = this.data.candles().slice(-100);
    const activity = recent.length > 0 && recent.every((c) => c.v === null);
    let next = 1;
    this.runtimes = enabled
      ? defs.map((def) => ({ def, pane: isOverlay(def.spec.kind) ? 0 : next++, activity, values: [] }))
      : [];
    this.computedFor = -1;
    this.paneKey = '';
    this.host?.invalidate();
  }

  latestValue(id: string): IndicatorValue {
    this.compute();
    const rt = this.runtimes.find((r) => r.def.id === id);
    return rt ? rt.values[rt.values.length - 1] ?? null : null;
  }

  isActivity(id: string): boolean {
    return this.runtimes.find((r) => r.def.id === id)?.activity ?? false;
  }

  private compute() {
    const version = this.data.version();
    if (version === this.computedFor) return;
    this.computedFor = version;
    const candles = this.data.candles();
    const n = candles.length;
    for (const rt of this.runtimes) {
      const k = rt.def.spec.kind;
      const values: IndicatorValue[] = new Array(n);
      if (k === 'volume' || k === 'activity') {
        for (let i = 0; i < n; i++) values[i] = rt.activity ? candles[i].n : candles[i].v;
      } else {
        const inc = createIndicator(rt.def.spec);
        for (let i = 0; i < n; i++) values[i] = i < n - 1 ? inc.push(candles[i]) : inc.peek(candles[i]);
      }
      rt.values = values;
    }
  }

  draw(v: OverlayView) {
    if (!this.runtimes.length) return;
    this.compute();
    const candles = this.data.candles();
    if (!candles.length) return;
    const from = Math.max(0, indexAtOrBefore(candles, v.visibleTimes.from) - 1);
    const to = Math.min(candles.length - 1, indexAtOrBefore(candles, v.visibleTimes.to) + 1);
    const panes = this.paneCount();
    const paneH = panes ? v.reserve.h / panes : 0;
    this.emitPanes(v, paneH);

    const { ctx } = v;
    for (const rt of this.runtimes) {
      if (rt.pane === 0) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(v.main.x, v.main.y, v.main.w, v.main.h);
        ctx.clip();
        this.drawPriceIndicator(v, rt, candles, from, to);
        ctx.restore();
      } else {
        const top = v.reserve.y + (rt.pane - 1) * paneH;
        this.drawPane(v, rt, candles, from, to, top, paneH);
      }
    }
  }

  private emitPanes(v: OverlayView, paneH: number) {
    const out: PaneInfo[] = this.runtimes.map((rt) => ({
      id: rt.def.id,
      kind: rt.def.spec.kind,
      title: indicatorTitle(rt.def.spec, rt.activity),
      color: rt.def.color,
      pane: rt.pane,
      top: rt.pane === 0 ? 0 : v.reserve.y + (rt.pane - 1) * paneH,
      height: rt.pane === 0 ? v.main.h : paneH,
    }));
    const key = JSON.stringify(out);
    if (key === this.paneKey) return;
    this.paneKey = key;
    queueMicrotask(() => this.onPanes(out)); // not from inside a frame
  }

  private drawPriceIndicator(v: OverlayView, rt: Runtime, candles: readonly Candle[], from: number, to: number) {
    const { ctx } = v;
    const color = rt.def.color;
    if (rt.def.spec.kind === 'bb') {
      const pick = (key: keyof BandsValue) => (i: number) => (rt.values[i] as BandsValue | null)?.[key] ?? null;
      this.line(v, candles, from, to, pick('upper'), (p) => v.priceToY(p), color, 1);
      this.line(v, candles, from, to, pick('lower'), (p) => v.priceToY(p), color, 1);
      ctx.setLineDash([4, 3]);
      this.line(v, candles, from, to, pick('middle'), (p) => v.priceToY(p), color, 1);
      ctx.setLineDash([]);
      return;
    }
    this.line(v, candles, from, to, (i) => num(rt.values[i]), (p) => v.priceToY(p), color, 2);
  }

  private drawPane(v: OverlayView, rt: Runtime, candles: readonly Candle[], from: number, to: number, top: number, h: number) {
    const { ctx, plot } = v;
    const pad = 6;
    ctx.save();
    ctx.beginPath();
    ctx.rect(plot.x, top, plot.w, h);
    ctx.clip();
    // separator
    ctx.strokeStyle = 'rgba(18,18,18,0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plot.x, Math.round(top) + 0.5);
    ctx.lineTo(plot.x + plot.w, Math.round(top) + 0.5);
    ctx.stroke();

    const k = rt.def.spec.kind;
    // value range over the visible bars (RSI is always 0..100)
    let lo = Infinity;
    let hi = -Infinity;
    const take = (x: number | null) => {
      if (x === null || !Number.isFinite(x)) return;
      if (x < lo) lo = x;
      if (x > hi) hi = x;
    };
    for (let i = from; i <= to; i++) {
      const val = rt.values[i];
      if (k === 'macd') {
        const m = val as MacdValue | null;
        take(m?.macd ?? null);
        take(m?.signal ?? null);
        take(m?.histogram ?? null);
      } else take(num(val));
    }
    if (k === 'rsi') [lo, hi] = [0, 100];
    if (k === 'volume' || k === 'activity') lo = 0;
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
      ctx.restore();
      return;
    }
    if (hi - lo < 1e-12) hi = lo + 1;
    const y = (val: number) => top + pad + ((hi - val) / (hi - lo)) * (h - 2 * pad);

    const barW = Math.max(1, v.barSpacing * 0.7);
    if (k === 'rsi') {
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = GUIDE;
      ctx.beginPath();
      for (const g of [70, 30]) {
        ctx.moveTo(plot.x, Math.round(y(g)) + 0.5);
        ctx.lineTo(plot.x + plot.w, Math.round(y(g)) + 0.5);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      this.line(v, candles, from, to, (i) => num(rt.values[i]), y, rt.def.color, 2);
    } else if (k === 'macd') {
      const zero = y(0);
      for (let i = from; i <= to; i++) {
        const hist = (rt.values[i] as MacdValue | null)?.histogram;
        if (hist === null || hist === undefined) continue;
        ctx.fillStyle = hist >= 0 ? UP_SOFT : DOWN_SOFT;
        const yy = y(hist);
        ctx.fillRect(v.timeToX(candles[i].t) - barW / 2, Math.min(yy, zero), barW, Math.max(1, Math.abs(yy - zero)));
      }
      this.line(v, candles, from, to, (i) => (rt.values[i] as MacdValue | null)?.macd ?? null, y, '#0ea5e9', 2);
      this.line(v, candles, from, to, (i) => (rt.values[i] as MacdValue | null)?.signal ?? null, y, '#f59e0b', 1);
    } else if (k === 'volume' || k === 'activity') {
      const base = y(0);
      for (let i = from; i <= to; i++) {
        const val = num(rt.values[i]);
        if (val === null) continue;
        const c = candles[i];
        ctx.fillStyle = c.c >= c.o ? UP_SOFT : DOWN_SOFT;
        const yy = y(val);
        ctx.fillRect(v.timeToX(c.t) - barW / 2, yy, barW, Math.max(1, base - yy));
      }
    } else {
      this.line(v, candles, from, to, (i) => num(rt.values[i]), y, rt.def.color, 2);
    }

    // latest value, top-right of the pane
    const last = rt.values[rt.values.length - 1];
    const lastNum = k === 'macd' ? (last as MacdValue | null)?.macd ?? null : num(last);
    if (lastNum !== null) {
      const text = k === 'volume' || k === 'activity' ? compact(lastNum) : k === 'rsi' ? lastNum.toFixed(1) : fmtSmall(lastNum);
      ctx.font = FONT;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillStyle = rt.def.color;
      ctx.fillText(text, plot.x + plot.w - 6, top + 4);
    }
    ctx.restore();
  }

  /** A line through the visible bars, broken where values are missing or bars are missing. */
  private line(
    v: OverlayView,
    candles: readonly Candle[],
    from: number,
    to: number,
    value: (i: number) => number | null,
    toY: (val: number) => number,
    color: string,
    width: number,
  ) {
    const { ctx } = v;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    let pen = false;
    for (let i = from; i <= to; i++) {
      const val = value(i);
      if (val === null || !Number.isFinite(val) || (i > from && candles[i].t - candles[i - 1].t > v.intervalMs)) {
        pen = false;
        if (val === null || !Number.isFinite(val)) continue;
      }
      const x = v.timeToX(candles[i].t);
      const yy = toY(val);
      if (pen) ctx.lineTo(x, yy);
      else ctx.moveTo(x, yy);
      pen = true;
    }
    ctx.stroke();
  }
}

function num(v: IndicatorValue): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function fmtSmall(x: number): string {
  return Math.abs(x) >= 100 ? x.toFixed(1) : Math.abs(x) >= 1 ? x.toFixed(2) : x.toFixed(4);
}

/**
 * The backend's floors and ceilings as dashed lines (two per side). Simple mode says
 * "Floor"/"Ceiling"; Pro mode says "S"/"R" and shows the price.
 */
export class LevelLinesLayer implements Overlay {
  readonly id = 'app-levels';
  readonly layer = 'below' as const;
  private levels: Levels | null = null;
  private labels: 'simple' | 'pro' = 'simple';
  private host: OverlayHost | null = null;

  constructor(private readonly symbol: () => string) {}

  attached(host: OverlayHost) {
    this.host = host;
  }

  detached() {
    this.host = null;
  }

  set(levels: Levels | null, labels: 'simple' | 'pro') {
    this.levels = levels;
    this.labels = labels;
    this.host?.invalidate();
  }

  draw(v: OverlayView) {
    if (!this.levels) return;
    const { ctx, main } = v;
    const simple = this.labels === 'simple';
    const items = [
      ...this.levels.support.slice(0, 2).map((l) => ({ l, color: 'rgba(47,143,91,0.65)', name: simple ? 'Floor' : 'S' })),
      ...this.levels.resistance.slice(0, 2).map((l) => ({ l, color: 'rgba(207,85,54,0.6)', name: simple ? 'Ceiling' : 'R' })),
    ];
    ctx.font = FONT;
    ctx.textBaseline = 'bottom';
    ctx.textAlign = 'right';
    for (const { l, color, name } of items) {
      const y = v.priceToY(l.price);
      if (y < main.y + 4 || y > main.y + main.h - 2) continue;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(main.x, Math.round(y) + 0.5);
      ctx.lineTo(main.x + main.w, Math.round(y) + 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = color;
      const label = simple ? name : `${name} ${formatPlain(this.symbol(), l.price)}`;
      ctx.fillText(label, main.x + main.w - 6, y - 3);
    }
  }
}
