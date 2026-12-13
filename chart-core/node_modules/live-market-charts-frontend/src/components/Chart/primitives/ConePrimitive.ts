// Scenario cone (clipped to the pane; it never stretches the price scale, so candles stay readable): p5–p95 (light) and p25–p75 (darker) bands plus a dotted p50 line, from the last candle into the future.
import type { ScenarioResult } from '../../../api/types';
import { BasePrimitive, COLORS, FONT, hexA, roundRect, type Mapper } from './base';

/** Max bars the cone may span on screen. */
export const CONE_MAX_BARS = 60;

interface ConeState {
  cone: ScenarioResult['cone'];
  amount: number;
  label: string;
}

export class ConePrimitive extends BasePrimitive {
  private state: ConeState | null = null;
  private appearAt = 0;

  constructor(mapper: Mapper) {
    super(mapper, 'bottom');
  }

  setCone(cone: ScenarioResult['cone'] | null, amount: number, label: string) {
    const isNew = !this.state && !!cone;
    this.state = cone && cone.length > 1 && amount > 0 ? { cone, amount, label } : null;
    if (isNew) {
      this.appearAt = performance.now();
      this.animate();
    }
    this.requestUpdate();
  }

  /** Bars the cone needs to the right of the last candle. */
  barsNeeded(): number {
    const s = this.state;
    if (!s) return 0;
    const span = s.cone[s.cone.length - 1].t - s.cone[0].t;
    return Math.min(CONE_MAX_BARS, Math.ceil(span / this.mapper.barMs()));
  }

  protected override isAnimating() {
    return performance.now() - this.appearAt < 400;
  }

  /** Price for a money value: anchored on the live close so the cone starts at the last candle. */
  private priceOf(value: number, lastClose: number): number {
    return lastClose * (value / this.state!.amount);
  }

  private xFor(t: number, t0: number, tEnd: number, x0: number): number | null {
    const span = tEnd - t0;
    const realBars = span / this.mapper.barMs();
    if (realBars <= CONE_MAX_BARS) return this.mapper.timeToX(this.mapper.lastBar()!.t + (t - t0));
    // DECISION: long horizons are compressed into CONE_MAX_BARS on screen and labelled, so the cone stays visible.
    return x0 + ((t - t0) / span) * CONE_MAX_BARS * this.mapper.barSpacing();
  }

  protected paint(ctx: CanvasRenderingContext2D) {
    const s = this.state;
    const bar = this.mapper.lastBar();
    if (!s || !bar) return;
    const x0 = this.mapper.timeToX(bar.t);
    if (x0 === null) return;
    const t0 = s.cone[0].t;
    const tEnd = s.cone[s.cone.length - 1].t;
    const pts: { x: number; y5: number; y25: number; y50: number; y75: number; y95: number }[] = [];
    for (const c of s.cone) {
      const x = this.xFor(c.t, t0, tEnd, x0);
      const ys = [c.p5, c.p25, c.p50, c.p75, c.p95].map((v) => this.mapper.priceToY(this.priceOf(v, bar.c)));
      if (x === null || ys.some((y) => y === null)) continue;
      const [y5, y25, y50, y75, y95] = ys as number[];
      pts.push({ x, y5, y25, y50, y75, y95 });
    }
    if (pts.length < 2) return;
    const k = Math.min(1, (performance.now() - this.appearAt) / 400);
    ctx.globalAlpha = k;

    const band = (top: (p: (typeof pts)[number]) => number, bot: (p: (typeof pts)[number]) => number, color: string) => {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, top(pts[0]));
      for (const p of pts) ctx.lineTo(p.x, top(p));
      for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(pts[i].x, bot(pts[i]));
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    };
    band((p) => p.y95, (p) => p.y5, hexA(COLORS.accent, 0.08));
    band((p) => p.y75, (p) => p.y25, hexA(COLORS.accent, 0.16));

    ctx.setLineDash([2, 4]);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = COLORS.accent;
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y50) : ctx.moveTo(p.x, p.y50)));
    ctx.stroke();
    ctx.setLineDash([]);

    const last = pts[pts.length - 1];
    ctx.font = FONT;
    const text = s.label;
    const w = ctx.measureText(text).width + 14;
    const lx = Math.max(4, last.x - w);
    const ly = Math.max(4, last.y95 - 26);
    ctx.fillStyle = hexA(COLORS.white, 0.92);
    roundRect(ctx, lx, ly, w, 20, 10);
    ctx.fill();
    ctx.strokeStyle = hexA(COLORS.accent, 0.35);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = COLORS.accent;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, lx + 7, ly + 10);
  }
}
