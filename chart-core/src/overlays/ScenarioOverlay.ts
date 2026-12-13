import { simulateScenario, touchProbability, type Scenario } from '../core/analysis/scenario.js';
import type { Overlay, OverlayHost, OverlayView } from '../render/overlay.js';
import { fontOf, money, pill } from './draw.js';
import type { LevelsOverlay } from './LevelsOverlay.js';

export interface ScenarioOverlayOptions {
  /** How many bars ahead to project. Default 30. */
  horizonBars?: number;
  paths?: number;
  lookback?: number;
  volMultiplier?: number;
  /** Pass the levels overlay to show the chance of touching each floor/ceiling. */
  levels?: LevelsOverlay;
}

/**
 * A cone of plausible prices for the next N bars, drawn into the empty space right of the
 * newest candle: 90% of simulated paths end inside the light band, 50% inside the dark one.
 *
 * Combined with floors/ceilings it answers the question people actually have when they look at a
 * level: "how likely is price to get there soon?" It labels each level with the share of simulated
 * paths that touch it within the horizon. Neither TradingView nor the other tools reviewed
 * do this on the chart.
 *
 * Re-simulates only when a new bar opens (or settings change); live ticks just re-anchor the cone
 * to the latest close, which is free because the simulation is stored as multipliers.
 */
export class ScenarioOverlay implements Overlay {
  readonly layer = 'above' as const;
  private sim: Scenario | null = null;
  private key = '';
  private host: OverlayHost | null = null;

  constructor(
    private readonly opts: ScenarioOverlayOptions = {},
    readonly id = 'scenario',
  ) {}

  get horizonBars(): number {
    return Math.max(1, Math.min(240, Math.floor(this.opts.horizonBars ?? 30)));
  }

  setHorizon(bars: number): void {
    this.opts.horizonBars = bars;
    this.key = '';
    this.host?.relayout();
  }

  setVolatility(multiplier: number): void {
    this.opts.volMultiplier = multiplier;
    this.key = '';
    this.host?.invalidate();
  }

  /** The current simulation, for hosts that want the numbers (e.g. to show them in their own UI). */
  current(): Scenario | null {
    return this.sim;
  }

  attached(host: OverlayHost): void {
    this.host = host;
    this.key = ''; // new chart, new data: never reuse a simulation from elsewhere
  }

  detached(): void {
    this.host = null;
  }

  rightBarsNeeded(): number {
    return this.horizonBars;
  }

  draw(v: OverlayView): void {
    const n = v.bars.length;
    const last = v.bars.last();
    if (!last || n < 2) return;
    this.ensureSimulation(v);
    const sim = this.sim;
    const { ctx, theme } = v;
    const font = fontOf(theme.fontSize - 1, theme.fontFamily);
    const bold = fontOf(theme.fontSize - 1, theme.fontFamily, '600');

    if (!sim) {
      pill(ctx, 'Not enough history for a projection', v.timeToX(last.t) + 10, v.priceToY(last.c), { bg: theme.crosshairLabelBg, fg: theme.crosshairLabelText, font });
      return;
    }

    const p0 = last.c;
    const iv = v.intervalMs;
    const xs = sim.steps.map((s) => v.timeToX(last.t + s.step * iv));
    const y = (mult: number) => v.priceToY(p0 * mult);

    const band = (lo: 'p5' | 'p25', hi: 'p95' | 'p75', alpha: number) => {
      ctx.beginPath();
      sim.steps.forEach((s, i) => (i === 0 ? ctx.moveTo(xs[i], y(s[hi])) : ctx.lineTo(xs[i], y(s[hi]))));
      for (let i = sim.steps.length - 1; i >= 0; i--) ctx.lineTo(xs[i], y(sim.steps[i][lo]));
      ctx.closePath();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = theme.line;
      ctx.fill();
      ctx.globalAlpha = 1;
    };
    band('p5', 'p95', 0.13);
    band('p25', 'p75', 0.2);

    ctx.strokeStyle = theme.line;
    ctx.lineWidth = 1.25;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    sim.steps.forEach((s, i) => (i === 0 ? ctx.moveTo(xs[i], y(s.p50)) : ctx.lineTo(xs[i], y(s.p50))));
    ctx.stroke();
    ctx.setLineDash([]);

    // End-of-horizon range, in words a person reads
    const end = sim.steps[sim.steps.length - 1];
    const xEnd = xs[xs.length - 1];
    const d = v.priceDecimals;
    const clampY = (yy: number) => Math.min(v.plot.y + v.plot.h - 10, Math.max(v.plot.y + 10, yy));
    // One label: the range 90% of simulated paths end in, and over how long.
    pill(ctx, `In ${sim.horizonBars} bars, 90% of ${sim.paths} paths: ${money(p0 * end.p5, d)} – ${money(p0 * end.p95, d)}`, xEnd, clampY(y(end.p95) - 12), { bg: theme.line, fg: theme.tagText, font: bold, align: 'right', alpha: 0.85 });

    // Touch chances for floors and ceilings
    const lv = this.opts.levels?.compute(v.bars);
    if (!lv) return;
    const xMid = (xs[0] + xEnd) / 2;
    for (const level of [...lv.resistance, ...lv.support]) {
      const prob = touchProbability(sim, p0, level.price);
      const yl = v.priceToY(level.price);
      if (yl < v.plot.y + 8 || yl > v.plot.y + v.plot.h - 8) continue;
      const pct = prob >= 0.995 ? '>99%' : prob < 0.005 ? '<1%' : `${Math.round(prob * 100)}%`;
      pill(ctx, `${pct} touch`, xMid, yl, {
        bg: level.kind === 'support' ? theme.up : theme.down,
        fg: theme.tagText,
        font: bold,
        align: 'center',
        alpha: 0.9,
      });
    }
  }

  private ensureSimulation(v: OverlayView): void {
    const n = v.bars.length;
    const last = v.bars.last()!;
    // Re-simulate when a new bar opens or settings change, not on every tick of the live bar.
    const key = `${n}|${last.t}|${v.intervalMs}|${this.horizonBars}|${this.opts.volMultiplier ?? 1}|${this.opts.paths ?? 1000}`;
    if (key === this.key) return;
    this.key = key;
    const lookback = this.opts.lookback ?? 300;
    const closes: number[] = [];
    // Closed bars only: the forming bar's partial return would bias the sample.
    for (let i = Math.max(0, n - 1 - lookback - 1); i < n - 1; i++) closes.push(v.bars.at(i)!.c);
    this.sim = simulateScenario(closes, {
      horizonBars: this.horizonBars,
      paths: this.opts.paths ?? 1000,
      lookback,
      volMultiplier: this.opts.volMultiplier ?? 1,
      seed: Math.floor(last.t / v.intervalMs), // same bar -> same cone
    });
  }
}
