// Live candle glow: a soft halo behind the last bar for 300 ms after each live update.
import { prefersReducedMotion } from '../../../lib/throttle';
import { BasePrimitive, COLORS, hexA, type Mapper } from './base';

const DURATION = 300;

export class GlowPrimitive extends BasePrimitive {
  private start = 0;
  private readonly reduced = prefersReducedMotion();
  mode: 'candle' | 'area' = 'candle';

  constructor(mapper: Mapper) {
    super(mapper, 'bottom');
  }

  pulse() {
    if (this.reduced) return;
    this.start = performance.now();
    this.animate();
  }

  protected override isAnimating() {
    return performance.now() - this.start < DURATION;
  }

  protected paint(ctx: CanvasRenderingContext2D) {
    const age = performance.now() - this.start;
    if (age >= DURATION) return;
    const bar = this.mapper.lastBar();
    if (!bar) return;
    const x = this.mapper.timeToX(bar.t);
    if (x === null) return;
    const k = 1 - age / DURATION;
    const color = bar.c >= bar.o ? COLORS.up : COLORS.down;
    ctx.shadowColor = hexA(color, 0.55 * k);
    ctx.shadowBlur = 18;
    ctx.fillStyle = hexA(color, 0.18 * k);
    if (this.mode === 'area') {
      const y = this.mapper.priceToY(bar.c);
      if (y === null) return;
      ctx.beginPath();
      ctx.arc(x, y, 6 + 4 * k, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    const yTop = this.mapper.priceToY(Math.max(bar.o, bar.c));
    const yBot = this.mapper.priceToY(Math.min(bar.o, bar.c));
    if (yTop === null || yBot === null) return;
    const w = Math.max(4, this.mapper.barSpacing() * 0.8);
    const h = Math.max(3, yBot - yTop);
    ctx.fillRect(x - w / 2 - 2, yTop - 2, w + 4, h + 4);
  }
}
