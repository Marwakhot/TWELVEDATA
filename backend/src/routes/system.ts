// health, markets, symbol search, market status, glossary
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { GLOSSARY } from '../analysis/explain.js';
import type { AppContext } from '../context.js';
import { respond, symbolParam } from './helpers.js';

export async function systemRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get('/api/health', async () => {
    const mem = process.memoryUsage();
    return respond(ctx.feed.globalFeed(), {
      status: ctx.feed.liveConnected ? 'ok' : 'degraded',
      uptimeSec: Math.round((Date.now() - ctx.startedAt) / 1000),
      feedStatus: ctx.feed.health(),
      rest: ctx.rest.state(),
      restSource: ctx.rest.source,
      engine: ctx.engine.stats(),
      clients: { websocket: ctx.hub.count(), sse: ctx.sse.count() },
      drawings: ctx.drawings.count(),
      practiceSessions: ctx.practice.size(),
      memoryMb: { rss: Math.round(mem.rss / 1048576), heapUsed: Math.round(mem.heapUsed / 1048576) },
      headline: ctx.feed.liveConnected
        ? `Live feed connected; ${ctx.feed.health().symbols.length} symbols subscribed.`
        : `Live feed is ${ctx.feed.globalFeed()}; no live prices are arriving.`,
    });
  });

  app.get('/api/markets', async () => {
    const classes = ctx.symbols.markets();
    const open = classes.filter((c) => c.open).map((c) => c.label);
    return respond(ctx.feed.globalFeed(), {
      classes,
      headline: open.length === classes.length ? 'All markets are open.' : `Open now: ${open.join(', ') || 'none'}.`,
    });
  });

  app.get('/api/symbols/search', async (req) => {
    const q = z.object({ q: z.string().trim().min(1).max(60), limit: z.coerce.number().int().min(1).max(50).default(20) }).parse(req.query);
    const { results, source } = await ctx.symbols.search(q.q, q.limit);
    return respond(ctx.feed.globalFeed(), {
      query: q.q,
      results,
      source,
      headline: results.length ? `Found ${results.length} match${results.length === 1 ? '' : 'es'} for "${q.q}".` : `No matches for "${q.q}".`,
    });
  });

  app.get('/api/market-status', async (req) => {
    const q = z.object({ symbol: z.string().min(1) }).parse(req.query);
    const symbol = symbolParam(q.symbol);
    return respond(ctx.feed.feedFor(symbol), ctx.symbols.marketStatus(symbol));
  });

  app.get('/api/glossary', async () => respond(ctx.feed.globalFeed(), { terms: GLOSSARY }));
}
