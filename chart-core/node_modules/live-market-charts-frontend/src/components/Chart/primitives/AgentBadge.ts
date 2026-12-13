// "🤖 name" badge drawn next to agent drawings (canvas helper).
import { COLORS, FONT, hexA, roundRect } from './base';

export function drawAgentBadge(ctx: CanvasRenderingContext2D, x: number, y: number, name: string, scale = 1, alpha = 1) {
  const text = `🤖 ${name}`;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.font = FONT;
  const w = ctx.measureText(text).width + 14;
  const h = 20;
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.shadowColor = hexA(COLORS.accent, 0.25);
  ctx.shadowBlur = 6;
  ctx.fillStyle = COLORS.accentTint;
  roundRect(ctx, 0, -h / 2, w, h, 10);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = hexA(COLORS.accent, 0.45);
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = COLORS.accent;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(text, 7, 0.5);
  ctx.restore();
  return w * scale;
}
