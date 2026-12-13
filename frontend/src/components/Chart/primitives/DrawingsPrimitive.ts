// Renders every drawing (human + agent), the in-progress draft, selection handles and the live measure label.
import type { PrimitiveHoveredItem } from './base';
import { measure } from '../../../shared/analysis/drawings';
import { formatPrice } from '../../../shared/analysis/format';
import type { Drawing, DrawingKind, DrawingPoint } from '../../../shared/types';
import { prefersReducedMotion } from '../../../lib/throttle';
import { drawAgentBadge } from './AgentBadge';
import { BasePrimitive, COLORS, FONT, MONO, easeOutCubic, hexA, roundRect, type Mapper } from './base';

const APPEAR_MS = 250;
const HUMAN = '#334155';

export interface Draft {
  kind: DrawingKind;
  points: DrawingPoint[];
}

type Hit =
  | { id: string; type: 'seg'; x1: number; y1: number; x2: number; y2: number }
  | { id: string; type: 'hline'; y: number }
  | { id: string; type: 'rect'; x: number; y: number; w: number; h: number };

function distToSeg(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2)) : 0;
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/** What every drawing painter needs besides the drawing itself. */
interface PaintStyle {
  width: number;
  height: number;
  color: string;
  agent: boolean;
  isDraft: boolean;
  sel: boolean;
}

type BadgeAt = { x: number; y: number } | null;

export class DrawingsPrimitive extends BasePrimitive {
  private drawings: Drawing[] = [];
  private draft: Draft | null = null;
  private selected: string | null = null;
  private hovered: string | null = null;
  private appear = new Map<string, number>();
  private hits: Hit[] = [];
  private readonly reduced = prefersReducedMotion();

  constructor(mapper: Mapper) {
    super(mapper, 'normal');
  }

  setDrawings(list: Drawing[]) {
    this.drawings = list;
    this.requestUpdate();
  }

  /** Fade/scale in a drawing (agent arrivals). */
  animateIn(id: string) {
    if (this.reduced) return;
    this.appear.set(id, performance.now());
    this.animate();
  }

  setDraft(d: Draft | null) {
    this.draft = d;
    this.requestUpdate();
  }

  setSelected(id: string | null) {
    this.selected = id;
    this.requestUpdate();
  }

  protected override isAnimating() {
    const now = performance.now();
    for (const [id, t] of this.appear) {
      if (now - t < APPEAR_MS) return true;
      this.appear.delete(id);
    }
    return false;
  }

  /** Top-most drawing under (x, y), in media px. */
  hitAt(x: number, y: number): Drawing | null {
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const h = this.hits[i];
      let hit = false;
      if (h.type === 'seg') hit = distToSeg(x, y, h.x1, h.y1, h.x2, h.y2) <= 6;
      else if (h.type === 'hline') hit = Math.abs(y - h.y) <= 6;
      else hit = x >= h.x - 3 && x <= h.x + h.w + 3 && y >= h.y - 3 && y <= h.y + h.h + 3;
      if (hit) return this.drawings.find((d) => d.id === h.id) ?? null;
    }
    return null;
  }

  override hitTest(x: number, y: number): PrimitiveHoveredItem | null {
    const d = this.hitAt(x, y);
    const id = d?.id ?? null;
    if (id !== this.hovered) {
      this.hovered = id;
      this.requestUpdate();
    }
    return d ? { externalId: `drawing:${d.id}`, cursorStyle: 'pointer', zOrder: 'normal', hitTestPriority: 1 } : null;
  }

  private xy(p: DrawingPoint): { x: number; y: number } | null {
    const x = this.mapper.timeToX(p.t);
    const y = this.mapper.priceToY(p.p);
    return x === null || y === null ? null : { x, y };
  }

  protected paint(ctx: CanvasRenderingContext2D, width: number, height: number) {
    this.hits = [];
    const now = performance.now();
    for (const d of this.drawings) {
      const start = this.appear.get(d.id);
      const k = start === undefined ? 1 : easeOutCubic(Math.min(1, (now - start) / APPEAR_MS));
      this.drawOne(ctx, d, width, height, k, false);
    }
    if (this.draft) {
      const fake: Drawing = {
        id: '__draft__',
        symbol: this.mapper.symbol(),
        kind: this.draft.kind,
        points: this.draft.points,
        author: { type: 'human', name: 'You' },
        createdAt: 0,
        updatedAt: 0,
      };
      this.drawOne(ctx, fake, width, height, 1, true);
      this.hits = this.hits.filter((h) => h.id !== '__draft__');
    }
  }

  private drawOne(ctx: CanvasRenderingContext2D, d: Drawing, width: number, height: number, k: number, isDraft: boolean) {
    const agent = d.author.type === 'agent';
    const sel = d.id === this.selected;
    const hov = d.id === this.hovered;
    const color = isDraft ? COLORS.accent : agent ? COLORS.accent : d.color || HUMAN;
    const lw = sel ? 2.5 : hov ? 2 : 1.5;
    ctx.save();
    ctx.globalAlpha = k;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = lw;
    ctx.setLineDash(agent ? [6, 4] : isDraft ? [4, 3] : []);
    const st: PaintStyle = { width, height, color, agent, isDraft, sel };
    const painter = { level: this.drawLevel, trendline: this.drawLine, arrow: this.drawLine, zone: this.drawZone, measure: this.drawMeasure, note: this.drawNote }[d.kind];
    const badgeAt = painter.call(this, ctx, d, st);
    if (sel && !isDraft) this.drawHandles(ctx, d, width, color);
    ctx.restore();

    if (agent && badgeAt && !isDraft) {
      const scale = 0.6 + 0.4 * k;
      drawAgentBadge(ctx, Math.min(width - 130, badgeAt.x), badgeAt.y, d.author.name, scale, k);
    }
  }

  /** Horizontal level across the chart with a price pill. Returns where the agent badge goes, or null when off screen. */
  private drawLevel(ctx: CanvasRenderingContext2D, d: Drawing, st: PaintStyle): BadgeAt {
    const { width, color, agent, isDraft } = st;
    const fp = (p: number) => formatPrice(d.symbol, p);
    const y = this.mapper.priceToY(d.points[0].p);
    if (y === null) return null;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
    const label = d.text ? `${d.text} · ${fp(d.points[0].p)}` : fp(d.points[0].p);
    this.pill(ctx, 8, y, label, color, agent || isDraft);
    this.hits.push({ id: d.id, type: 'hline', y });
    return { x: 8 + this.textW(ctx, label) + 22, y };
  }

  /** Trend line (dots at the ends) or arrow, with an optional label. Returns where the agent badge goes, or null when off screen. */
  private drawLine(ctx: CanvasRenderingContext2D, d: Drawing, st: PaintStyle): BadgeAt {
    const { color, agent } = st;
    const a = this.xy(d.points[0]);
    const b = d.points[1] ? this.xy(d.points[1]) : null;
    if (!a || !b) return null;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    if (d.kind === 'arrow') this.arrowHead(ctx, a, b, color);
    else this.dots(ctx, [a, b], color);
    if (d.text) this.pill(ctx, (a.x + b.x) / 2 - this.textW(ctx, d.text) / 2 - 7, Math.min(a.y, b.y) - 14, d.text, color, agent);
    this.hits.push({ id: d.id, type: 'seg', x1: a.x, y1: a.y, x2: b.x, y2: b.y });
    return { x: Math.max(a.x, b.x) + 8, y: a.x > b.x ? a.y : b.y };
  }

  /** Shaded price/time box. Returns where the agent badge goes, or null when off screen. */
  private drawZone(ctx: CanvasRenderingContext2D, d: Drawing, st: PaintStyle): BadgeAt {
    const { color, agent } = st;
    const a = this.xy(d.points[0]);
    const b = d.points[1] ? this.xy(d.points[1]) : null;
    if (!a || !b) return null;
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    const w = Math.max(2, Math.abs(b.x - a.x));
    const h = Math.max(2, Math.abs(b.y - a.y));
    ctx.fillStyle = hexA(color === HUMAN ? COLORS.warn : color, 0.1);
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = hexA(color === HUMAN ? COLORS.warn : color, 0.7);
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, w, h);
    if (d.text) this.pill(ctx, x + 4, y + 12, d.text, color === HUMAN ? COLORS.warn : color, agent);
    this.hits.push({ id: d.id, type: 'rect', x, y, w, h });
    return { x: x + w + 6, y: y + 10 };
  }

  /** Measure box: arrow from start to end and a pill with the change. Returns where the agent badge goes, or null when off screen. */
  private drawMeasure(ctx: CanvasRenderingContext2D, d: Drawing, st: PaintStyle): BadgeAt {
    const { width, height } = st;
    const a = this.xy(d.points[0]);
    const b = d.points[1] ? this.xy(d.points[1]) : null;
    if (!a || !b) return null;
    const up = d.points[1].p >= d.points[0].p;
    const c = up ? COLORS.up : COLORS.down;
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    const w = Math.max(2, Math.abs(b.x - a.x));
    const h = Math.max(2, Math.abs(b.y - a.y));
    ctx.fillStyle = hexA(c, 0.1);
    ctx.fillRect(x, y, w, h);
    ctx.setLineDash([]);
    ctx.strokeStyle = c;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    this.arrowHead(ctx, a, b, c);
    const m = measure(d.points[0], d.points[1], this.mapper.barMs());
    const label = d.text || m.summary;
    const lw2 = this.textW(ctx, label) + 16;
    const lx = Math.max(4, Math.min(width - lw2 - 4, (a.x + b.x) / 2 - lw2 / 2));
    const ly = up ? Math.max(4, y - 28) : Math.min(height - 28, y + h + 6);
    ctx.fillStyle = c;
    roundRect(ctx, lx, ly, lw2, 22, 11);
    ctx.fill();
    ctx.fillStyle = COLORS.white;
    ctx.font = FONT;
    ctx.textBaseline = 'middle';
    ctx.fillText(label, lx + 8, ly + 11.5);
    this.hits.push({ id: d.id, type: 'rect', x, y, w, h });
    return { x: x + w + 6, y: y };
  }

  /** Text note pinned to a point. Returns where the agent badge goes, or null when off screen. */
  private drawNote(ctx: CanvasRenderingContext2D, d: Drawing, st: PaintStyle): BadgeAt {
    const { agent, sel } = st;
    const a = this.xy(d.points[0]);
    if (!a) return null;
    const text = d.text || 'Note';
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(a.x, a.y, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = FONT;
    const w = Math.min(240, this.textW(ctx, text) + 16);
    const bx = a.x + 8;
    const by = a.y - 30;
    ctx.fillStyle = agent ? COLORS.accentTint : '#fffbeb';
    ctx.strokeStyle = agent ? hexA(COLORS.accent, 0.5) : hexA(COLORS.warn, 0.5);
    ctx.lineWidth = sel ? 2 : 1;
    roundRect(ctx, bx, by, w, 24, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = COLORS.text;
    ctx.textBaseline = 'middle';
    ctx.fillText(this.ellipsize(ctx, text, w - 16), bx + 8, by + 12.5);
    this.hits.push({ id: d.id, type: 'rect', x: a.x - 6, y: by, w: w + 14, h: 30 + 6 });
    return { x: bx + w + 6, y: by + 12 };
  }

  /** Round handles on the points of the selected drawing. */
  private drawHandles(ctx: CanvasRenderingContext2D, d: Drawing, width: number, color: string) {
    const pts = d.points.map((p) => this.xy(p)).filter((p): p is { x: number; y: number } => !!p);
    ctx.setLineDash([]);
    for (const p of pts) {
      ctx.beginPath();
      ctx.arc(d.kind === 'level' ? Math.min(width - 60, Math.max(60, p.x)) : p.x, p.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = COLORS.white;
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  private textW(ctx: CanvasRenderingContext2D, s: string) {
    ctx.font = FONT;
    return ctx.measureText(s).width;
  }

  private ellipsize(ctx: CanvasRenderingContext2D, s: string, max: number) {
    if (ctx.measureText(s).width <= max) return s;
    let t = s;
    while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1);
    return t + '…';
  }

  private pill(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, color: string, tinted: boolean) {
    ctx.save();
    ctx.setLineDash([]);
    ctx.font = text.match(/[\d$€£¥]/) ? MONO : FONT;
    const w = ctx.measureText(text).width + 14;
    ctx.fillStyle = tinted ? COLORS.accentTint : COLORS.white;
    roundRect(ctx, x, y - 10, w, 20, 10);
    ctx.fill();
    ctx.strokeStyle = hexA(color, 0.5);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + 7, y + 0.5);
    ctx.restore();
  }

  private dots(ctx: CanvasRenderingContext2D, pts: { x: number; y: number }[], color: string) {
    ctx.save();
    ctx.setLineDash([]);
    for (const p of pts) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    }
    ctx.restore();
  }

  private arrowHead(ctx: CanvasRenderingContext2D, a: { x: number; y: number }, b: { x: number; y: number }, color: string) {
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const s = 9;
    ctx.save();
    ctx.setLineDash([]);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x - s * Math.cos(ang - 0.4), b.y - s * Math.sin(ang - 0.4));
    ctx.lineTo(b.x - s * Math.cos(ang + 0.4), b.y - s * Math.sin(ang + 0.4));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
