// The Dev tab's engine room: one chart-core instance on a simulated feed, plus the feed-test
// actions. Plain TypeScript, no React, so it reads like any host's integration code.
// React only renders the controls and shows what this reports through `LabEvents`.
import {
  createChart,
  formatDateTime,
  GapOverlay,
  INTERVALS,
  LevelsOverlay,
  MovingAverageOverlay,
  ScenarioOverlay,
  type Bar,
  type ChartApi,
  type ChartStats,
  type CrosshairEvent,
  type Gap,
  type LiveResult,
  type Overlay,
  type Range,
} from 'chart-core';
import { SimFeed } from './simFeed';

export type SymbolKey = 'BTC' | 'EUR' | 'GOLD';
export type Tf = '1m' | '5m' | '15m' | '1h' | '4h' | '1d';
export type Style = 'candles' | 'line' | 'area';
export type FeatureKey = 'levels' | 'scenario' | 'gaps' | 'ma20' | 'ema50';
export type LogKind = 'ok' | 'warn' | 'bad' | '';
export type Status = 'live' | 'offline' | 'resync';

export const SYMBOLS: { key: SymbolKey; label: string }[] = [
  { key: 'BTC', label: 'SIM BTC/USD' },
  { key: 'EUR', label: 'SIM EUR/USD' },
  { key: 'GOLD', label: 'SIM XAU/USD' },
];
export const TFS: Tf[] = ['1m', '5m', '15m', '1h', '4h', '1d'];
export const STYLES: Style[] = ['candles', 'line', 'area'];
export const SPEEDS = [1, 10, 60];
export const HORIZONS = [15, 30, 60];
export const FEATURES: { key: FeatureKey; label: string; color?: string; on: boolean }[] = [
  { key: 'levels', label: 'Floors & ceilings', on: true },
  { key: 'scenario', label: 'Scenario cone + touch odds', on: true },
  { key: 'gaps', label: 'Gap shading', on: true },
  { key: 'ma20', label: 'SMA 20', color: '#f5a524', on: false },
  { key: 'ema50', label: 'EMA 50', color: '#c678dd', on: false },
];

const PRECISION: Record<SymbolKey, number> = { BTC: 2, EUR: 5, GOLD: 2 };

export interface LabEvents {
  log(text: string, kind?: LogKind): void;
  status(kind: Status, text: string): void;
  hover(text: string): void;
  range(text: string): void;
  liveEdge(atLive: boolean): void;
  mounted(on: boolean): void;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tz = -new Date().getTimezoneOffset() * 60000;

export const tally = (results: LiveResult[]) =>
  Object.entries(results.reduce<Record<string, number>>((m, r) => ((m[r] = (m[r] || 0) + 1), m), {}))
    .map(([k, n]) => `${n} ${k}`)
    .join(', ');

export class DevLab {
  symbol: SymbolKey = 'BTC';
  tf: Tf = '1m';
  style: Style = 'candles';
  theme: 'light' | 'dark' = 'light';
  seq = true;
  autoFill = true;

  private chart: ChartApi | null = null;
  private unsubscribe: (() => void) | null = null;
  private sent: { bar: Bar; seq: number }[] = []; // recent deliveries, to replay out of order
  private dead = false;
  private readonly feeds: Record<SymbolKey, SimFeed> = {
    BTC: new SimFeed({ symbol: 'BTC/USD', start: 101200, vol: 45, seed: 11 }),
    EUR: new SimFeed({ symbol: 'EUR/USD', start: 1.0842, vol: 0.00018, seed: 22 }),
    GOLD: new SimFeed({ symbol: 'XAU/USD', start: 2650, vol: 1.1, seed: 33 }),
  };
  // Feature overlays: plain objects plugged into the engine with chart.addOverlay().
  private readonly levels = new LevelsOverlay();
  private readonly scenario = new ScenarioOverlay({ horizonBars: 30, levels: this.levels });
  private readonly overlays: Record<FeatureKey, Overlay> = {
    levels: this.levels,
    scenario: this.scenario,
    gaps: new GapOverlay(),
    ma20: new MovingAverageOverlay({ period: 20, color: '#f5a524' }),
    ema50: new MovingAverageOverlay({ period: 50, kind: 'ema', color: '#c678dd' }),
  };
  private readonly featureOn = Object.fromEntries(FEATURES.map((f) => [f.key, f.on])) as Record<FeatureKey, boolean>;

  constructor(
    private readonly container: HTMLElement,
    private readonly ev: LabEvents,
  ) {}

  private feed = () => this.feeds[this.symbol];
  private iv = () => INTERVALS[this.tf];

  // ---- the integration ---------------------------------------------------

  mount() {
    if (this.chart || this.dead) return;
    const chart = createChart(this.container, { intervalMs: this.iv(), style: this.style, theme: this.theme, pricePrecision: PRECISION[this.symbol] });
    this.chart = chart;
    chart.on('crosshair', (e) => this.ev.hover(this.hoverText(e)));
    chart.on('liveedge', (live) => this.ev.liveEdge(live));
    chart.on('viewchange', (r: Range) => this.ev.range(`${formatDateTime(r.from, tz)} → ${formatDateTime(r.to, tz)}`));
    chart.on('gap', (g) => void this.onGap(g));
    this.applyFeatures();
    this.load();
    this.ev.mounted(true);
  }

  unmount() {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.chart?.destroy();
    this.chart = null;
    this.ev.liveEdge(true);
    this.ev.mounted(false);
  }

  /** Leaving the tab: destroy the chart and stop every feed timer. */
  dispose() {
    this.dead = true;
    this.unmount();
    Object.values(this.feeds).forEach((f) => f.stop());
  }

  isMounted() {
    return !!this.chart;
  }

  stats(): ChartStats | null {
    return this.chart?.getStats() ?? null;
  }

  private load() {
    const chart = this.chart;
    if (!chart) return;
    this.unsubscribe?.();
    this.sent = [];
    chart.setHistory(this.feed().history(this.iv()), { intervalMs: this.iv() });
    chart.applyOptions({ pricePrecision: PRECISION[this.symbol] });
    this.unsubscribe = this.feed().subscribe(this.iv(), (bar, seq) => this.deliver(bar, seq));
  }

  /** Every live message goes through here, exactly like a WebSocket onmessage handler. */
  private deliver(bar: Bar, seq: number) {
    this.sent.push({ bar: { ...bar }, seq });
    if (this.sent.length > 20) this.sent.shift();
    return this.chart?.update(bar, this.seq ? { seq } : undefined);
  }

  private async onGap(gap: Gap) {
    this.ev.log(`Gap detected: ${gap.bars} missing bar${gap.bars > 1 ? 's' : ''} (${formatDateTime(gap.from, tz)} → ${formatDateTime(gap.to, tz)})`, 'warn');
    if (!this.autoFill) return;
    await sleep(1200); // pretend to call the REST history endpoint
    if (!this.chart) return;
    const bars = this.feed().historySince(this.iv(), gap.from - this.iv()).filter((b) => b.t <= gap.to);
    const r = this.chart.merge(bars);
    this.ev.log(`Gap backfilled: ${r.inserted} bar${r.inserted === 1 ? '' : 's'} inserted`, 'ok');
  }

  private applyFeatures() {
    for (const key of Object.keys(this.overlays) as FeatureKey[]) {
      if (this.featureOn[key]) this.chart?.addOverlay(this.overlays[key]);
      else this.chart?.removeOverlay(this.overlays[key].id);
    }
  }

  private hoverText(e: CrosshairEvent | null) {
    if (!e) return 'Hover or tap the chart';
    const d = PRECISION[this.symbol];
    const time = formatDateTime(e.time, tz);
    return e.bar
      ? `${time}  O ${e.bar.o.toFixed(d)}  H ${e.bar.h.toFixed(d)}  L ${e.bar.l.toFixed(d)}  C ${e.bar.c.toFixed(d)}`
      : `${time}  (no bar here)  price ${e.price.toFixed(d)}`;
  }

  // ---- controls ----------------------------------------------------------

  setSymbol(s: SymbolKey) {
    this.symbol = s;
    this.load();
  }
  setTf(tf: Tf) {
    this.tf = tf;
    this.load();
  }
  setStyle(s: Style) {
    this.style = s;
    this.chart?.applyOptions({ style: s });
  }
  setTheme(t: 'light' | 'dark') {
    this.theme = t;
    this.chart?.applyOptions({ theme: t });
  }
  setSpeed(n: number) {
    Object.values(this.feeds).forEach((f) => (f.speed = n));
  }
  setHorizon(n: number) {
    this.scenario.setHorizon(n);
  }
  setFeature(key: FeatureKey, on: boolean) {
    this.featureOn[key] = on;
    this.applyFeatures();
  }
  fit = () => this.chart?.fitContent();
  reset = () => this.chart?.resetView();
  toLive = () => this.chart?.scrollToLive();

  // ---- feed tests --------------------------------------------------------

  /** Connection drops for 4 s; then reconnect, backfill, replay held updates. */
  async dropConnection() {
    const f = this.feed();
    if (!this.chart || !f.connected) return;
    const lastSeen = this.sent.at(-1)?.bar.t ?? Date.now();
    f.connected = false;
    this.ev.status('offline', 'Disconnected');
    this.ev.log('Connection lost. The market keeps moving; nothing reaches the chart.', 'bad');
    await sleep(4000);
    if (this.dead) return;
    this.ev.status('resync', 'Reconnecting · backfill');
    this.chart?.beginResync(); // from now on, live updates are held
    f.connected = true;
    this.ev.log('Reconnected. Live updates are held while history since the drop is fetched…', 'warn');
    await sleep(1500); // REST latency: the stream keeps arriving meanwhile (held)
    if (!this.chart) return;
    const r = this.chart.endResync(f.historySince(this.iv(), lastSeen));
    const m = r.merged;
    this.ev.log(
      `Resync done: backfill ${m.appended} new / ${m.updated} corrected / ${m.duplicate} same; ${r.replayed} held update${r.replayed === 1 ? '' : 's'} replayed`,
      'ok',
    );
    this.ev.status('live', 'Live');
  }

  /** The client misses 6 bars; the chart detects the gap. */
  skipBars() {
    if (!this.chart) return;
    this.feed().skip(7 * this.iv()); // jump 7 intervals ahead: the 6 bars in between never arrive
    this.ev.log(`The client misses the next 6 ${this.tf} bars…`, 'warn');
  }

  /** Re-send the last update 5 times. */
  duplicates() {
    const last = this.sent.at(-1);
    if (!this.chart || !last) return;
    const res = Array.from({ length: 5 }, () => this.chart!.update(last.bar, this.seq ? { seq: last.seq } : undefined));
    this.ev.log(`Sent the same update 5×: ${tally(res)}`, 'ok');
  }

  /** Re-send the last 6 updates oldest-first, after newer ones. */
  outOfOrder() {
    if (!this.chart || this.sent.length < 2) return;
    const old = this.sent.slice(-7, -1); // older than the newest one we delivered
    const res = old.map((m) => this.chart!.update(m.bar, this.seq ? { seq: m.seq } : undefined));
    this.ev.log(`Replayed ${old.length} older updates out of order: ${tally(res)}${this.seq ? ' (by sequence number)' : ' (by high/low/volume rule)'}`, 'ok');
  }

  /** NaN, high below low, a non-numeric time, missing fields, null. */
  badData() {
    if (!this.chart) return;
    const t = this.sent.at(-1)?.bar.t ?? Date.now();
    const bad = [{ t, o: NaN, h: 1, l: 1, c: 1 }, { t, o: 5, h: 4, l: 6, c: 5 }, { t: 'yesterday', o: 1, h: 1, l: 1, c: 1 }, { t }, null];
    // Deliberately malformed: these bypass the Bar type the way bad JSON off the wire would.
    const res = bad.map((b) => this.chart!.update(b as unknown as Bar));
    this.ev.log(`Sent 5 malformed messages: ${tally(res)}. Chart unchanged.`, 'ok');
  }

  /** 1,000 updates in one go: they should share about one drawn frame. */
  async burst() {
    const last = this.sent.at(-1)?.bar;
    const chart = this.chart;
    if (!chart || !last) return;
    const before = chart.getStats().frames;
    // A realistic burst: like real ticks, the high only rises, the low only falls, volume grows.
    const res: LiveResult[] = [];
    let { h, l } = last;
    const range = last.h - last.l || last.c * 0.0005;
    for (let i = 1; i <= 1000; i++) {
      const c = last.c + (Math.sin(i / 30) * range) / 2;
      h = Math.max(h, c);
      l = Math.min(l, c);
      res.push(chart.update({ ...last, c, h, l, v: (last.v ?? 0) + i }));
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    if (chart.isDestroyed()) return;
    const frames = chart.getStats().frames - before;
    this.ev.log(`1,000 updates in one go → ${frames} frame${frames === 1 ? '' : 's'} drawn (${tally(res)})`, 'ok');
  }
}
