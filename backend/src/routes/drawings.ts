// drawings CRUD, snap, measure
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { assetName } from '../analysis/assets.js';
import { measure, snapPoint } from '../analysis/drawings.js';
import { formatPrice } from '../analysis/format.js';
import { TF_MS } from '../analysis/time.js';
import type { AppContext } from '../context.js';
import { notFound } from '../errors.js';
import { ownerOfRequest } from '../owner.js';
import { DrawingCreateSchema, DrawingPatchSchema, PointSchema, SymbolSchema, TimeframeSchema } from '../schemas.js';
import type { Candle, Timeframe } from '../types.js';
import { respond, symbolParam } from './helpers.js';

async function candlesAround(ctx: AppContext, symbol: string, tf: Timeframe, t: number): Promise<Candle[]> {
  await ctx.history.ensureSeeded(symbol, tf);
  const mem = ctx.engine.getCandles(symbol, tf);
  if (mem.length && mem[0].t <= t) return mem;
  const page = await ctx.history.getCandles(symbol, tf, { before: t + 3 * TF_MS[tf], limit: 20 });
  return page.candles;
}

export async function drawingRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get('/api/drawings/:symbol', async (req) => {
    const symbol = symbolParam((req.params as { symbol: string }).symbol);
    const drawings = ctx.drawings.list(symbol);
    const agents = drawings.filter((d) => d.author.type === 'agent').length;
    return respond(ctx.feed.feedFor(symbol), {
      symbol,
      drawings,
      headline: `${drawings.length} drawing${drawings.length === 1 ? '' : 's'} on ${assetName(symbol)}${agents ? ` (${agents} by agents)` : ''}.`,
    });
  });

  app.post('/api/drawings', async (req, reply) => {
    const input = DrawingCreateSchema.parse(req.body);
    const d = ctx.drawings.create(input, ownerOfRequest(req));
    reply.code(201);
    return respond(ctx.feed.feedFor(d.symbol), { drawing: d, headline: d.analysis?.summary ?? `Added a ${d.kind} to ${assetName(d.symbol)}.` });
  });

  app.patch('/api/drawings/:id', async (req) => {
    const { id } = req.params as { id: string };
    const patch = DrawingPatchSchema.parse(req.body);
    const d = ctx.drawings.update(id, patch, ownerOfRequest(req));
    return respond(ctx.feed.feedFor(d.symbol), { drawing: d, headline: d.analysis?.summary ?? 'Drawing updated.' });
  });

  app.delete('/api/drawings/:id', async (req) => {
    const { id } = req.params as { id: string };
    const d = ctx.drawings.get(id);
    if (!d || !ctx.drawings.delete(id, ownerOfRequest(req))) throw notFound(`Drawing ${id} not found`);
    return respond(ctx.feed.feedFor(d.symbol), { deleted: id, headline: `Deleted ${d.kind} ${id}.` });
  });

  app.post('/api/drawings/snap', async (req) => {
    const body = z
      .object({ symbol: SymbolSchema, tf: TimeframeSchema.default('1m'), t: z.number().finite(), p: z.number().finite().positive() })
      .parse(req.body);
    const candles = await candlesAround(ctx, body.symbol, body.tf, body.t);
    const r = snapPoint({ t: body.t, p: body.p }, candles);
    return respond(ctx.feed.feedFor(body.symbol), {
      ...r,
      headline: r.snapped ? `Snapped to the candle ${r.to} at ${formatPrice(body.symbol, r.p)}.` : 'No high or low close enough to snap to.',
    });
  });

  app.post('/api/measure', async (req) => {
    const body = z
      .object({ symbol: SymbolSchema, tf: TimeframeSchema.default('1m'), from: PointSchema, to: PointSchema })
      .parse(req.body);
    const m = measure(body.from, body.to, TF_MS[body.tf]);
    return respond(ctx.feed.feedFor(body.symbol), { symbol: body.symbol, timeframe: body.tf, ...m, headline: m.summary });
  });
}
