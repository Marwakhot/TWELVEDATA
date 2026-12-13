// Small drawing helpers shared by the built-in overlays (css px; the context is pre-scaled).

export function pill(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  opts: { bg: string; fg: string; align?: 'left' | 'right' | 'center'; font: string; alpha?: number },
): { x: number; w: number } {
  ctx.font = opts.font;
  const w = Math.ceil(ctx.measureText(text).width) + 10;
  const h = 16;
  const left = opts.align === 'right' ? x - w : opts.align === 'center' ? x - w / 2 : x;
  ctx.globalAlpha = opts.alpha ?? 0.92;
  ctx.fillStyle = opts.bg;
  roundRect(ctx, left, y - h / 2, w, h, 3);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = opts.fg;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, left + 5, y + 0.5);
  return { x: left, w };
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function fontOf(size: number, family: string, weight = ''): string {
  return `${weight ? weight + ' ' : ''}${size}px ${family}`;
}

/** Format a price with thousands separators, for labels people read (not axis ticks). */
export function money(v: number, decimals: number): string {
  return v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}
