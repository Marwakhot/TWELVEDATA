import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context.js';
import { AskSchema } from '../market/ScenarioAsk.js';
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
    const { text } = AskSchema.parse(req.body);
    return ctx.ask.parse(text);
  });
}
