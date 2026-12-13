// Drawings & annotations per symbol, shared live between people and agents.
import { randomUUID } from 'node:crypto';
import type { Bus } from '../bus.js';
import { ApiError, notFound } from '../errors.js';
import type { DrawingCreateInput, DrawingPatchInput } from '../schemas.js';
import type { Drawing, DrawingAnalysis } from '../types.js';

export const MAX_DRAWINGS_PER_SYMBOL = 200;
/** One caller can use at most this share of a symbol's drawings, so nobody can fill a chart alone. */
export const MAX_DRAWINGS_PER_OWNER_PER_SYMBOL = 50;
export const AGENT_DRAWINGS_PER_MIN = 20;
/** Every caller (person or agent), whatever author name it claims. */
export const OWNER_DRAWINGS_PER_MIN = 30;
const RATE_KEYS_MAX = 5000;

/** Owner used for drawings made by the server itself (tests, internal tools). */
export const SYSTEM_OWNER = 'system';

export class DrawingStore {
  private bySymbol = new Map<string, Map<string, Drawing>>();
  private idIndex = new Map<string, string>();
  /** drawing id → owner (client id or ip:...). Kept out of the Drawing object: owners are never broadcast. */
  private owners = new Map<string, string>();
  private hits = new Map<string, number[]>();

  constructor(
    private readonly bus: Bus,
    private readonly analyse: (d: Drawing) => DrawingAnalysis | undefined,
  ) {}

  list(symbol: string): Drawing[] {
    return [...(this.bySymbol.get(symbol)?.values() ?? [])].sort((a, b) => a.createdAt - b.createdAt);
  }

  symbols(): string[] {
    return [...this.bySymbol.keys()].filter((s) => (this.bySymbol.get(s)?.size ?? 0) > 0);
  }

  get(id: string): Drawing | undefined {
    const sym = this.idIndex.get(id);
    return sym ? this.bySymbol.get(sym)?.get(id) : undefined;
  }

  count(): number {
    return this.idIndex.size;
  }

  /** True when `owner` may change or delete drawing `id`. */
  isOwner(id: string, owner: string): boolean {
    return this.owners.get(id) === owner;
  }

  /** Sliding one-minute window per key. Old keys are pruned (never all reset at once). */
  private checkRate(key: string, limit: number, now: number, error: () => ApiError) {
    const hits = (this.hits.get(key) ?? []).filter((t) => now - t < 60_000);
    if (hits.length >= limit) throw error();
    hits.push(now);
    this.hits.set(key, hits);
    if (this.hits.size > RATE_KEYS_MAX) {
      for (const [k, v] of this.hits) if (!v.length || now - v[v.length - 1] >= 60_000) this.hits.delete(k);
    }
  }

  private checkRates(owner: string, input: DrawingCreateInput, now: number) {
    this.checkRate(`owner:${owner}`, OWNER_DRAWINGS_PER_MIN, now, () =>
      new ApiError(429, 'drawing_rate_limited', `At most ${OWNER_DRAWINGS_PER_MIN} new drawings per minute.`, 'Wait a little, or update existing drawings with PATCH instead of creating new ones.'),
    );
    if (input.author.type === 'agent') {
      const name = input.author.name;
      this.checkRate(`agent:${name.toLowerCase()}`, AGENT_DRAWINGS_PER_MIN, now, () =>
        new ApiError(429, 'agent_rate_limited', `Agent "${name}" can create at most ${AGENT_DRAWINGS_PER_MIN} drawings per minute.`, 'Wait a little, or update existing drawings with PATCH instead of creating new ones.'),
      );
    }
  }

  private ownedOn(symbol: string, owner: string): number {
    let n = 0;
    for (const id of this.bySymbol.get(symbol)?.keys() ?? []) if (this.owners.get(id) === owner) n++;
    return n;
  }

  private assertOwner(id: string, owner: string) {
    if (!this.isOwner(id, owner)) {
      throw new ApiError(403, 'not_owner', `Drawing ${id} belongs to someone else.`, 'You can change or delete only drawings you made.');
    }
  }

  private safeAnalyse(d: Drawing): DrawingAnalysis | undefined {
    try {
      return this.analyse(d);
    } catch {
      return undefined;
    }
  }

  create(input: DrawingCreateInput, owner: string = SYSTEM_OWNER, now = Date.now()): Drawing {
    const map = this.bySymbol.get(input.symbol) ?? new Map<string, Drawing>();
    if (map.size >= MAX_DRAWINGS_PER_SYMBOL) {
      throw new ApiError(409, 'too_many_drawings', `At most ${MAX_DRAWINGS_PER_SYMBOL} drawings per symbol.`, 'Delete old drawings first.');
    }
    if (this.ownedOn(input.symbol, owner) >= MAX_DRAWINGS_PER_OWNER_PER_SYMBOL) {
      throw new ApiError(409, 'too_many_drawings', `You have ${MAX_DRAWINGS_PER_OWNER_PER_SYMBOL} drawings on this symbol already.`, 'Delete some of yours first.');
    }
    this.checkRates(owner, input, now);
    const points = input.kind === 'level' || input.kind === 'note' ? input.points.slice(0, 1) : input.points;
    const d: Drawing = {
      id: `d_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
      symbol: input.symbol,
      kind: input.kind,
      points: points.map((p) => ({ t: p.t, p: p.p })),
      author: { type: input.author.type, name: input.author.name },
      createdAt: now,
      updatedAt: now,
    };
    if (input.text !== undefined) d.text = input.text;
    if (input.color !== undefined) d.color = input.color;
    if (input.alert) d.alert = { enabled: input.alert.enabled, direction: input.alert.direction };
    d.analysis = this.safeAnalyse(d);
    map.set(d.id, d);
    this.bySymbol.set(d.symbol, map);
    this.idIndex.set(d.id, d.symbol);
    this.owners.set(d.id, owner);
    this.bus.emit('drawing:upsert', { symbol: d.symbol, drawing: d });
    return d;
  }

  update(id: string, patch: DrawingPatchInput, owner: string = SYSTEM_OWNER, now = Date.now()): Drawing {
    const d = this.get(id);
    if (!d) throw notFound(`Drawing ${id} not found`);
    this.assertOwner(id, owner);
    if (patch.points) {
      const needTwo = d.kind === 'trendline' || d.kind === 'zone' || d.kind === 'measure';
      if (needTwo && patch.points.length !== 2) throw new ApiError(400, 'bad_request', `A ${d.kind} needs exactly 2 points`);
      d.points = (d.kind === 'level' || d.kind === 'note' ? patch.points.slice(0, 1) : patch.points).map((p) => ({ t: p.t, p: p.p }));
    }
    if (patch.text !== undefined) d.text = patch.text;
    if (patch.color !== undefined) d.color = patch.color;
    if (patch.alert === null) delete d.alert;
    else if (patch.alert) {
      if (patch.alert.enabled && !['level', 'trendline', 'zone'].includes(d.kind)) {
        throw new ApiError(400, 'bad_request', 'Alerts work on level, trendline and zone drawings');
      }
      d.alert = { enabled: patch.alert.enabled, direction: patch.alert.direction };
    }
    d.updatedAt = now;
    d.analysis = this.safeAnalyse(d);
    this.bus.emit('drawing:upsert', { symbol: d.symbol, drawing: d });
    return d;
  }

  /** Delete a drawing. Pass `owner` to enforce ownership (403 for someone else's); false when not found. */
  delete(id: string, owner?: string): boolean {
    const sym = this.idIndex.get(id);
    if (!sym) return false;
    if (owner !== undefined) this.assertOwner(id, owner);
    this.bySymbol.get(sym)?.delete(id);
    this.idIndex.delete(id);
    this.owners.delete(id);
    this.bus.emit('drawing:delete', { symbol: sym, id });
    return true;
  }

  markAlertTriggered(id: string, at: number): Drawing | undefined {
    const d = this.get(id);
    if (!d?.alert) return undefined;
    d.alert.triggeredAt = at;
    d.alert.enabled = false;
    d.updatedAt = at;
    this.bus.emit('drawing:upsert', { symbol: d.symbol, drawing: d });
    return d;
  }

  /** Re-run analysis for every drawing of a symbol; broadcast only the ones whose analysis changed. */
  refresh(symbol: string): number {
    let changed = 0;
    for (const d of this.bySymbol.get(symbol)?.values() ?? []) {
      const before = d.analysis ? JSON.stringify({ ...d.analysis, computedAt: 0 }) : '';
      const next = this.safeAnalyse(d);
      const after = next ? JSON.stringify({ ...next, computedAt: 0 }) : '';
      d.analysis = next;
      if (before !== after) {
        changed++;
        this.bus.emit('drawing:upsert', { symbol, drawing: d });
      }
    }
    return changed;
  }
}
