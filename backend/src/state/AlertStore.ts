// Alerts: price, indicator (RSI) and drawing alerts. Evaluated on every tick, fire once, then disarm.
import { randomUUID } from 'node:crypto';
import { assetName } from '../analysis/assets.js';
import { projectLine } from '../analysis/drawings.js';
import { formatPrice } from '../analysis/format.js';
import type { Bus } from '../bus.js';
import { ApiError, notFound } from '../errors.js';
import type { Drawing, DrawingAuthor, Tick, Timeframe } from '../types.js';
import type { DrawingStore } from './DrawingStore.js';
import { parseAlertText, type ParsedAlert } from './alertParser.js';

export interface Alert {
  id: string;
  symbol: string;
  kind: 'price' | 'indicator' | 'drawing';
  op: 'above' | 'below' | 'cross';
  price?: number;
  indicator?: { name: 'rsi'; period: number; tf: Timeframe };
  threshold?: number;
  drawingId?: string;
  text?: string;
  /** Plain-English description, e.g. "Bitcoin drops below $95,000" */
  description: string;
  author?: DrawingAuthor;
  createdAt: number;
  active: boolean;
  triggeredAt?: number;
  /** Message sent when it fired */
  message?: string;
  /** internal: last observed value for "cross" detection */
  lastValue?: number;
  /** internal: who created it (x-client-id, or ip:<address>). Alerts are private to their owner. */
  owner?: string;
  /** Set when the alert was stopped without firing, e.g. the provider has no live prices for the symbol. */
  stoppedReason?: string;
}

export interface AlertDeps {
  bus: Bus;
  drawings: DrawingStore;
  /** latest RSI etc. for symbol/tf (peek at the live candle) */
  indicatorNow: (symbol: string, tf: Timeframe, period: number) => number | null;
  acquire: (symbol: string) => void;
  release: (symbol: string) => void;
  /** make sure candles exist for indicator alerts */
  ensureSeeded: (symbol: string, tf: Timeframe) => Promise<unknown>;
  /** latest known price, to refuse "above X" when it is already above X. Null when unknown. */
  priceNow?: (symbol: string) => number | null;
}

const MAX_ALERTS = 500;
/** Per owner, so one caller can't fill the global list for everyone. */
export const MAX_ALERTS_PER_OWNER = 50;
const OP_WORD = { above: 'goes above', below: 'drops below', cross: 'crosses' } as const;

export class AlertStore {
  private alerts = new Map<string, Alert>();
  private bySymbol = new Map<string, Set<string>>();
  private lastPrice = new Map<string, number>();
  /** drawing id → armed (holds a feed ref) */
  private armedDrawings = new Map<string, string>();
  private unsubs: (() => void)[] = [];

  constructor(private readonly d: AlertDeps) {
    this.unsubs.push(
      d.bus.on('drawing:upsert', ({ drawing }) => this.syncDrawing(drawing)),
      d.bus.on('drawing:delete', ({ id }) => this.disarmDrawing(id)),
      // The provider refused live prices for a symbol: alerts on it could never fire, and each one
      // would hold an upstream subscription forever. Stop them and say why.
      d.bus.on('status', ({ symbol, feed, detail }) => {
        if (symbol && feed === 'rejected') this.stopSymbol(symbol, detail ?? `No live prices are available for ${symbol}.`);
      }),
    );
  }

  /** Disarm every active alert on `symbol` without firing it. */
  stopSymbol(symbol: string, reason: string): number {
    let n = 0;
    for (const id of this.bySymbol.get(symbol) ?? []) {
      const a = this.alerts.get(id);
      if (!a || !a.active) continue;
      a.active = false;
      a.stoppedReason = reason;
      this.d.release(a.symbol);
      n++;
    }
    return n;
  }

  close() {
    for (const u of this.unsubs) u();
  }

  /** Alerts belonging to `owner` (a browser's client id; undefined = alerts created without one, e.g. agents). */
  list(symbol?: string, owner?: string): Alert[] {
    const all = [...this.alerts.values()].filter((a) => a.owner === owner);
    return (symbol ? all.filter((a) => a.symbol === symbol) : all).sort((a, b) => b.createdAt - a.createdAt).map(publicAlert);
  }

  get(id: string): Alert | undefined {
    const a = this.alerts.get(id);
    return a ? publicAlert(a) : undefined;
  }

  createFromText(text: string, author?: DrawingAuthor, owner?: string): Alert {
    const parsed = parseAlertText(text);
    return this.createParsed(parsed, author, text, owner);
  }

  createParsed(p: ParsedAlert, author?: DrawingAuthor, text?: string, owner?: string): Alert {
    if (this.countOwned(owner) >= MAX_ALERTS_PER_OWNER) this.evictOld({ owner });
    if (this.countOwned(owner) >= MAX_ALERTS_PER_OWNER) {
      throw new ApiError(409, 'too_many_alerts', `You can have at most ${MAX_ALERTS_PER_OWNER} alerts.`, 'Delete old alerts first.');
    }
    if (this.alerts.size >= MAX_ALERTS) this.evictOld();
    if (this.alerts.size >= MAX_ALERTS) throw new ApiError(409, 'too_many_alerts', `At most ${MAX_ALERTS} alerts.`, 'Delete old alerts first.');
    this.refuseIfAlreadyTrue(p);
    const name = assetName(p.symbol);
    const now = Date.now();
    const a: Alert =
      p.kind === 'price'
        ? {
            id: `a_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
            symbol: p.symbol, kind: 'price', op: p.op, price: p.price,
            description: `${name} ${OP_WORD[p.op]} ${formatPrice(p.symbol, p.price)}`,
            createdAt: now, active: true,
          }
        : {
            id: `a_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
            symbol: p.symbol, kind: 'indicator', op: p.op, threshold: p.threshold,
            indicator: { name: 'rsi', period: p.period, tf: p.tf },
            description: `RSI(${p.period}) on ${name} (${p.tf}) ${OP_WORD[p.op]} ${p.threshold}`,
            createdAt: now, active: true,
          };
    if (text) a.text = text;
    if (author) a.author = author;
    if (owner) a.owner = owner;
    this.alerts.set(a.id, a);
    if (!this.bySymbol.has(a.symbol)) this.bySymbol.set(a.symbol, new Set());
    this.bySymbol.get(a.symbol)!.add(a.id);
    this.d.acquire(a.symbol);
    if (a.indicator) void this.d.ensureSeeded(a.symbol, a.indicator.tf).catch(() => undefined);
    return publicAlert(a);
  }

  delete(id: string): boolean {
    const a = this.alerts.get(id);
    if (!a) return false;
    this.alerts.delete(id);
    this.bySymbol.get(a.symbol)?.delete(id);
    if (a.active) this.d.release(a.symbol);
    return true;
  }

  deleteOrThrow(id: string, owner?: string) {
    if (this.alerts.get(id)?.owner !== owner || !this.delete(id)) throw notFound(`Alert ${id} not found`);
  }

  private countOwned(owner: string | undefined): number {
    let n = 0;
    for (const a of this.alerts.values()) if (a.owner === owner) n++;
    return n;
  }

  /** Remove old fired/stopped alerts: everyone's, or only one owner's. */
  private evictOld(only?: { owner: string | undefined }) {
    const inactive = [...this.alerts.values()]
      .filter((a) => !a.active && (!only || a.owner === only.owner))
      .sort((a, b) => a.createdAt - b.createdAt);
    for (const a of inactive.slice(0, 100)) this.delete(a.id);
  }

  /**
   * "Tell me if bitcoin drops below 95k" while it is at 48k would fire at once and tell the user
   * nothing. Refuse it with the current value, and point to "crosses" for the next crossing.
   */
  private refuseIfAlreadyTrue(p: ParsedAlert) {
    if (p.op === 'cross') return;
    const name = assetName(p.symbol);
    if (p.kind === 'price') {
      const now = this.lastPrice.get(p.symbol) ?? this.d.priceNow?.(p.symbol) ?? null;
      if (now === null || !Number.isFinite(now)) return;
      const already = p.op === 'above' ? now >= p.price : now <= p.price;
      if (already) {
        throw new ApiError(
          409,
          'already_true',
          `${name} is already ${p.op} ${formatPrice(p.symbol, p.price)} (now ${formatPrice(p.symbol, now)}).`,
          `Pick a level it hasn't reached yet, or use "crosses" to hear the next time it crosses ${formatPrice(p.symbol, p.price)}.`,
        );
      }
    } else {
      const v = this.d.indicatorNow(p.symbol, p.tf, p.period);
      if (v === null) return;
      const already = p.op === 'above' ? v > p.threshold : v < p.threshold;
      if (already) {
        throw new ApiError(
          409,
          'already_true',
          `RSI(${p.period}) on ${name} (${p.tf}) is already ${p.op} ${p.threshold} (now ${v.toFixed(1)}).`,
          `Use "crosses" to hear the next time it crosses ${p.threshold}.`,
        );
      }
    }
  }

  // ------------------------------------------------------------------ drawing alerts

  private syncDrawing(d: Drawing) {
    const armed = !!d.alert?.enabled && !d.alert.triggeredAt;
    if (armed && !this.armedDrawings.has(d.id)) {
      this.armedDrawings.set(d.id, d.symbol);
      this.d.acquire(d.symbol);
    } else if (!armed && this.armedDrawings.has(d.id)) {
      this.disarmDrawing(d.id);
    }
  }

  private disarmDrawing(id: string) {
    const sym = this.armedDrawings.get(id);
    if (sym === undefined) return;
    this.armedDrawings.delete(id);
    this.d.release(sym);
  }

  // ------------------------------------------------------------------ evaluation

  /** O(alerts for this symbol). */
  onTick(tick: Tick) {
    const sym = tick.symbol;
    const price = tick.price;
    const prev = this.lastPrice.get(sym);
    this.lastPrice.set(sym, price);

    const ids = this.bySymbol.get(sym);
    if (ids && ids.size) {
      for (const id of ids) {
        const a = this.alerts.get(id);
        if (!a || !a.active) continue;
        if (a.kind === 'price' && a.price !== undefined) {
          const lvl = a.price;
          const hit =
            a.op === 'above' ? price >= lvl
              : a.op === 'below' ? price <= lvl
                : prev !== undefined && ((prev < lvl && price >= lvl) || (prev > lvl && price <= lvl));
          if (hit) {
            const dir = a.op === 'cross' ? (prev !== undefined && prev < lvl ? 'crossed above' : 'crossed below') : a.op === 'above' ? 'is above' : 'is below';
            this.fire(a, price, tick.receivedAt, `${assetName(sym)} ${dir} ${formatPrice(sym, lvl)} (now ${formatPrice(sym, price)}).`);
          }
        } else if (a.kind === 'indicator' && a.indicator && a.threshold !== undefined) {
          const v = this.d.indicatorNow(sym, a.indicator.tf, a.indicator.period);
          if (v === null) continue;
          const last = a.lastValue;
          a.lastValue = v;
          const th = a.threshold;
          const hit =
            a.op === 'above' ? v > th
              : a.op === 'below' ? v < th
                : last !== undefined && ((last <= th && v > th) || (last >= th && v < th));
          if (hit) {
            this.fire(a, price, tick.receivedAt, `RSI on ${assetName(sym)} (${a.indicator.tf}) is ${v.toFixed(1)}, ${v > th ? 'above' : 'below'} ${th}. Price ${formatPrice(sym, price)}.`);
          }
        }
      }
    }

    // drawing alerts
    if (!this.armedDrawings.size) return;
    for (const [id, dsym] of this.armedDrawings) {
      if (dsym !== sym) continue;
      const d = this.d.drawings.get(id);
      if (!d?.alert?.enabled || d.alert.triggeredAt) continue;
      const msg = evaluateDrawingAlert(d, prev, price, tick.ts);
      if (msg) {
        const alert: Alert = {
          id: `a_${id}`, symbol: sym, kind: 'drawing', op: d.alert.direction, drawingId: id,
          description: `Alert on ${d.kind}${d.text ? ` "${d.text}"` : ''}`, createdAt: d.createdAt, active: false,
          triggeredAt: tick.receivedAt, message: msg, author: d.author,
        };
        this.d.drawings.markAlertTriggered(id, tick.receivedAt); // emits drawing:upsert → disarms
        this.d.bus.emit('alert:triggered', { symbol: sym, alert, message: msg, price });
      }
    }
  }

  private fire(a: Alert, price: number, at: number, message: string) {
    a.active = false;
    a.triggeredAt = at;
    a.message = message;
    this.d.release(a.symbol);
    this.d.bus.emit('alert:triggered', { symbol: a.symbol, alert: publicAlert(a), message, price, owner: a.owner });
  }
}

function publicAlert(a: Alert): Alert {
  const { lastValue: _lv, owner: _o, ...rest } = a;
  return { ...rest };
}

/** Returns a plain-English message if the drawing's alert condition is met by this tick. */
export function evaluateDrawingAlert(d: Drawing, prev: number | undefined, price: number, ts: number): string | null {
  if (!d.alert) return null;
  const name = assetName(d.symbol);
  const fp = (x: number) => formatPrice(d.symbol, x);
  const dir = d.alert.direction;
  if (d.kind === 'zone' && d.points.length >= 2) {
    const top = Math.max(d.points[0].p, d.points[1].p);
    const bottom = Math.min(d.points[0].p, d.points[1].p);
    const inside = (x: number) => x >= bottom && x <= top;
    if (dir === 'above' && price > top) return `${name} moved above your zone (${fp(bottom)}–${fp(top)}), now ${fp(price)}.`;
    if (dir === 'below' && price < bottom) return `${name} moved below your zone (${fp(bottom)}–${fp(top)}), now ${fp(price)}.`;
    if (dir === 'cross' && prev !== undefined && !inside(prev) && inside(price)) return `${name} entered your zone (${fp(bottom)}–${fp(top)}) at ${fp(price)}.`;
    return null;
  }
  let line: number;
  if (d.kind === 'level') line = d.points[0].p;
  else if (d.kind === 'trendline' && d.points.length >= 2) line = projectLine([...d.points].sort((a, b) => a.t - b.t), ts);
  else return null;
  const label = d.kind === 'level' ? 'your level' : 'your trend line';
  if (dir === 'above' && price > line) return `${name} is above ${label} at ${fp(line)} (now ${fp(price)}).`;
  if (dir === 'below' && price < line) return `${name} is below ${label} at ${fp(line)} (now ${fp(price)}).`;
  if (dir === 'cross' && prev !== undefined && ((prev < line && price >= line) || (prev > line && price <= line))) {
    return `${name} crossed ${price >= line ? 'above' : 'below'} ${label} at ${fp(line)} (now ${fp(price)}).`;
  }
  return null;
}

