// Shared plumbing for the app's chart layers. Each layer is a chart-core Overlay: the engine handles
// data, scales and input; a layer only reads coordinates through the Mapper and draws.
import type { Overlay, OverlayHost, OverlayView } from 'chart-core';
import type { Candle } from '../../../shared/types';

/** Coordinate mapping provided by the ChartController (works beyond the last bar, into the future). */
export interface Mapper {
  /** ms UTC → x (css px), extrapolating outside the loaded bars */
  timeToX(t: number): number | null;
  priceToY(p: number): number | null;
  lastBar(): Candle | null;
  barSpacing(): number;
  barMs(): number;
  symbol(): string;
}

/** What a layer reports when the pointer is over something it drew (for the cursor and clicks). */
export interface PrimitiveHoveredItem {
  externalId: string;
  cursorStyle?: string;
  zOrder?: string;
  hitTestPriority?: number;
}

export const COLORS = {
  up: '#2f8f5b',
  down: '#cf5536',
  accent: '#7b61e8',
  accentTint: '#eef2ff',
  text: '#0f172a',
  text2: '#475467',
  muted: '#98a2b3',
  warn: '#d97706',
  border: '#e4e7ec',
  white: '#ffffff',
};

export const FONT = "500 12px Adventor, 'Century Gothic', system-ui, sans-serif";
export const MONO = "500 11px Adventor, 'Century Gothic', system-ui, sans-serif";

export const easeOutCubic = (x: number) => 1 - Math.pow(1 - x, 3);
export const easeOutBack = (x: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export function hexA(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha))})`;
}

let nextId = 0;

/**
 * Base class: a chart-core overlay that draws in css px inside the price area, with an animation
 * loop that keeps asking for redraws while `isAnimating()` is true (and stops by itself).
 */
export abstract class BasePrimitive implements Overlay {
  readonly id: string;
  readonly layer: 'below' | 'above';
  private host: OverlayHost | null = null;
  private raf = 0;

  constructor(
    protected readonly mapper: Mapper,
    zOrder: 'bottom' | 'normal' | 'top' = 'normal',
  ) {
    this.id = `app-${this.constructor.name}-${nextId++}`;
    this.layer = zOrder === 'bottom' ? 'below' : 'above';
  }

  attached(host: OverlayHost) {
    this.host = host;
  }

  detached() {
    this.host = null;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  draw(view: OverlayView) {
    const { ctx, main } = view;
    ctx.save();
    // Stay inside the price area: indicator panes below are not ours to paint on.
    ctx.beginPath();
    ctx.rect(main.x, main.y, main.w, main.h);
    ctx.clip();
    try {
      this.paint(ctx, main.w, main.h);
    } finally {
      ctx.restore();
    }
  }

  hitTest(_x: number, _y: number): PrimitiveHoveredItem | null {
    return null;
  }

  requestUpdate() {
    this.host?.invalidate();
  }

  /** Start (or keep) the animation loop. */
  protected animate() {
    if (this.raf || !this.host) return;
    const loop = () => {
      this.raf = 0;
      this.requestUpdate();
      if (this.isAnimating() && this.host) this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  protected isAnimating(): boolean {
    return false;
  }

  protected abstract paint(ctx: CanvasRenderingContext2D, width: number, height: number): void;
}
