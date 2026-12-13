// quote, candles (zoom & scroll), indicator series
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context.js';
import { CandlesQuery, IndicatorsQuery, respond, symbolParam } from './helpers.js';

export async function marketRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get('/api/quote/:symbol', async (req) => {
    const symbol = symbolParam((req.params as { symbol: string }).symbol);
    const q = await ctx.chart.quote(symbol);
    return respond(ctx.feed.feedFor(symbol), q);
  });

  app.get('/api/candles/:symbol', async (req) => {
    const symbol = symbolParam((req.params as { symbol: string }).symbol);
    const q = CandlesQuery.parse(req.query);
    const page = await ctx.history.getCandles(symbol, q.tf, { before: q.before, limit: q.limit });
    return respond(ctx.feed.feedFor(symbol), {
      symbol,
      timeframe: q.tf,
      count: page.candles.length,
      candles: page.candles,
      hasMore: page.hasMore,
      nextBefore: page.nextBefore,
      partial: page.partial,
    });
  });

  app.get('/api/indicators/:symbol', async (req) => {
    const symbol = symbolParam((req.params as { symbol: string }).symbol);
    const q = IndicatorsQuery.parse(req.query);
    const r = await ctx.chart.indicators(symbol, q.tf, q.indicators, { before: q.before, limit: q.limit });
    return respond(ctx.feed.feedFor(symbol), r);
  });
}
