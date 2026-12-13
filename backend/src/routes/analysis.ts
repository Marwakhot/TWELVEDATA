// chart-state (the agent endpoint), summary, events, levels, explain
import type { FastifyInstance } from 'fastify';
import { assetName } from '../analysis/assets.js';
import { formatPrice } from '../analysis/format.js';
import type { AppContext } from '../context.js';
import { ChartStateQuery, EventsQuery, ExplainQuery, TfQuery, respond, symbolParam } from './helpers.js';

export async function analysisRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get('/api/chart-state/:symbol', async (req) => {
    const symbol = symbolParam((req.params as { symbol: string }).symbol);
    const q = ChartStateQuery.parse(req.query);
    const state = await ctx.chart.chartState(symbol, q.tf, { from: q.from, to: q.to, indicators: q.indicators, verbose: q.verbose });
    return respond(ctx.feed.feedFor(symbol), state);
  });

  app.get('/api/summary/:symbol', async (req) => {
    const symbol = symbolParam((req.params as { symbol: string }).symbol);
    const q = TfQuery.parse(req.query);
    await ctx.history.ensureSeeded24h(symbol, q.tf);
    const s = ctx.insight.summary(symbol, q.tf);
    return respond(ctx.feed.feedFor(symbol), s);
  });

  app.get('/api/events/:symbol', async (req) => {
    const symbol = symbolParam((req.params as { symbol: string }).symbol);
    const q = EventsQuery.parse(req.query);
    await ctx.history.ensureSeeded(symbol, q.tf);
    const events = ctx.insight.events(symbol, q.tf, q.limit);
    const last = events[events.length - 1];
    return respond(ctx.feed.feedFor(symbol), {
      symbol,
      timeframe: q.tf,
      events,
      headline: last ? `Latest on ${assetName(symbol)}: ${last.title}.` : `No notable events on ${assetName(symbol)} recently.`,
    });
  });

  app.get('/api/levels/:symbol', async (req) => {
    const symbol = symbolParam((req.params as { symbol: string }).symbol);
    const q = TfQuery.parse(req.query);
    await ctx.history.ensureSeeded(symbol, q.tf);
    const levels = ctx.insight.levels(symbol, q.tf);
    const s = levels.support[0];
    const r = levels.resistance[0];
    const parts: string[] = [];
    if (s) parts.push(`nearest floor ${formatPrice(symbol, s.price)}`);
    if (r) parts.push(`nearest ceiling ${formatPrice(symbol, r.price)}`);
    return respond(ctx.feed.feedFor(symbol), {
      symbol,
      timeframe: q.tf,
      ...levels,
      headline: parts.length ? `${assetName(symbol)}: ${parts.join(', ')}.` : `No clear support or resistance on ${assetName(symbol)} yet.`,
    });
  });

  app.get('/api/explain/:symbol', async (req) => {
    const symbol = symbolParam((req.params as { symbol: string }).symbol);
    const q = ExplainQuery.parse(req.query);
    return respond(ctx.feed.feedFor(symbol), await ctx.chart.explain(symbol, q.tf, q.indicator));
  });
}
