// Story markers: small circles at event times; they pop in with a bounce. Click handling via hitAt().
import type { PrimitiveHoveredItem } from './base';
import type { MarketEvent } from '../../../api/types';
import { prefersReducedMotion } from '../../../lib/throttle';
import { BasePrimitive, COLORS, easeOutBack, hexA, type Mapper } from './base';

const POP_MS = 450;

const ICON: Record<MarketEvent['kind'], string> = {
  big_move: '⚡',
  level_break: '⇅',
  ema_cross: '×',
  macd_cross: '×',
  rsi_extreme: '!',
  activity_spike: '≋',
  session_high: '▲',
  session_low: '▼',
};

export class MarkersPrimitive extends BasePrimitive {
  private events: MarketEvent[] = [];
  private appear = new Map<string, number>();
  private drawn: { id: string; x: number; y: number; r: number }[] = [];
  private readonly reduced = prefersReducedMotion();
  visible = true;

  constructor(mapper: Mapper) {
    super(mapper, 'top');
  }

  setEvents(events: MarketEvent[], animateIds: string[] = []) {
    // DECISION: keep the chart calm: show the 12 most recent notable events (severity ≥ 2, else any).
    const notable = events.filter((e) => e.severity >= 2);
    this.events = (notable.length >= 3 ? notable : events).slice(-12);
    if (!this.reduced) {
      const now = performance.now();
      for (const id of animateIds) this.appear.set(id, now);
      if (animateIds.length) this.animate();
    }
    this.requestUpdate();
  }

  protected override isAnimating() {
    const now = performance.now();
    for (const [id, t] of this.appear) {
      if (now - t < POP_MS) return true;
      this.appear.delete(id);
    }
    return false;
  }

  hitAt(x: number, y: number): MarketEvent | null {
    for (let i = this.drawn.length - 1; i >= 0; i--) {
      const d = this.drawn[i];
      if (Math.hypot(d.x - x, d.y - y) <= d.r + 5) return this.events.find((e) => e.id === d.id) ?? null;
    }
    return null;
  }

  override hitTest(x: number, y: number): PrimitiveHoveredItem | null {
    const e = this.hitAt(x, y);
    return e ? { externalId: `event:${e.id}`, cursorStyle: 'pointer', zOrder: 'top', hitTestPriority: 2 } : null;
  }

  protected paint(ctx: CanvasRenderingContext2D, width: number) {
    this.drawn = [];
    if (!this.visible) return;
    const now = performance.now();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const e of this.events) {
      const x = this.mapper.timeToX(e.t);
      const y0 = this.mapper.priceToY(e.price);
      if (x === null || y0 === null || x < -10 || x > width + 10) continue;
      const r = e.severity >= 3 ? 9 : e.severity === 2 ? 8 : 7;
      // Sit just above (up) or below (down) the price so the marker doesn't hide the candle.
      const y = e.direction === 'down' ? y0 + r + 6 : y0 - r - 6;
      const start = this.appear.get(e.id);
      const k = start === undefined ? 1 : Math.max(0, easeOutBack(Math.min(1, (now - start) / POP_MS)));
      const rr = r * k;
      if (rr <= 0.5) continue;
      const color = e.direction === 'up' ? COLORS.up : e.direction === 'down' ? COLORS.down : COLORS.text2;
      ctx.beginPath();
      ctx.arc(x, y, rr + 2, 0, Math.PI * 2);
      ctx.fillStyle = hexA(color, 0.16);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, rr, 0, Math.PI * 2);
      ctx.fillStyle = COLORS.white;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = color;
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.font = `600 ${Math.round(10 * k)}px Adventor, 'Century Gothic', system-ui, sans-serif`;
      ctx.fillText(ICON[e.kind] ?? '•', x, y + 0.5);
      this.drawn.push({ id: e.id, x, y, r });
    }
  }
}
