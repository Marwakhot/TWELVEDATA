import { movingAverage, type MaKind } from '../core/analysis/movingAverage.js';
import type { Overlay, OverlayView } from '../render/overlay.js';

export interface MovingAverageOptions {
  period: number;
  kind?: MaKind;
  color?: string;
  id?: string;
}

/**
 * A moving-average line. Included to show that ordinary indicators are just overlays on the same
 * engine. Values are recomputed only when the data changes; only the visible part is drawn.
 */
export class MovingAverageOverlay implements Overlay {
  readonly layer = 'above' as const;
  readonly id: string;
  private version = -1;
  private source: OverlayView['bars'] | null = null;
  private values: ArrayLike<number> = new Float64Array(0);

  constructor(private readonly opts: MovingAverageOptions) {
    this.id = opts.id ?? `${opts.kind ?? 'sma'}${opts.period}`;
  }

  draw(v: OverlayView): void {
    const { ctx, bars } = v;
    if (bars !== this.source || bars.version !== this.version) {
      this.source = bars;
      this.version = bars.version;
      const closes = new Float64Array(bars.length);
      for (let i = 0; i < bars.length; i++) closes[i] = bars.at(i)!.c;
      this.values = movingAverage(closes, this.opts.period, this.opts.kind ?? 'sma');
    }
    const iv = v.intervalMs;
    ctx.strokeStyle = this.opts.color ?? '#f5a524';
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    let pen = false;
    let prevT = -Infinity;
    const end = Math.min(bars.length, v.visible.end);
    for (let i = v.visible.start; i < end; i++) {
      const val = this.values[i];
      const t = bars.at(i)!.t;
      if (Number.isNaN(val) || t - prevT > iv) pen = false; // break across gaps and warm-up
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
}
