import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context.js';
import { AskSchema, ExplainSchema } from '../market/ScenarioAsk.js';
import { ScenarioSchema } from '../schemas.js';
import { respond } from './helpers.js';

export async function scenarioRoutes(app: FastifyInstance, ctx: AppContext) {
  // Monte Carlo runs are CPU-heavy: a tighter per-IP limit than the general API limit.
  app.post('/api/scenario', { config: { rateLimit: { max: ctx.config.SCENARIO_RATE_PER_MIN, timeWindow: 60_000 } } }, async (req) => {
    const body = ScenarioSchema.parse(req.body);
    await ctx.symbols.verify(body.symbol);
    const result = await ctx.scenario.run(body);
    return respond(ctx.feed.feedFor(body.symbol), result);
  });

  // Is the sentence box available? Lets the UI hide it when no LLM key is set.
  app.get('/api/scenario/ask', async () => ({ enabled: ctx.ask.enabled }));

  // A sentence → scenario settings (via an LLM). Returns settings only; the client runs /api/scenario.
  app.post('/api/scenario/ask', { config: { rateLimit: { max: ctx.config.ASK_RATE_PER_MIN, timeWindow: 60_000 } } }, async (req) => {
    return ctx.ask.parse(AskSchema.parse(req.body));
  });

  // A finished result's numbers → 2-3 plain sentences (via the same LLM). Numbers only in, text out.
  app.post('/api/scenario/explain', { config: { rateLimit: { max: ctx.config.ASK_RATE_PER_MIN, timeWindow: 60_000 } } }, async (req) => {
    return ctx.ask.explain(ExplainSchema.parse(req.body));
  });
}
