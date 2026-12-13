import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { SymbolSchema, TimeframeSchema } from '../schemas.js';
import { respond } from './helpers.js';

const StartSchema = z.object({
  symbol: SymbolSchema.optional(),
  timeframe: TimeframeSchema.default('1m'),
  mode: z.enum(['random', 'story']).default('random'),
  storyId: z.string().max(60).optional(),
});

export async function practiceRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get('/api/practice/stories', async () =>
    respond('history', { stories: ctx.practice.stories(), headline: `${ctx.practice.stories().length} famous moments to replay.` }),
  );

  app.post('/api/practice/start', async (req, reply) => {
    const body = StartSchema.parse(req.body ?? {});
    if (body.symbol) await ctx.symbols.verify(body.symbol);
    const r = await ctx.practice.start(body);
    reply.code(201);
    return respond('history', r);
  });

  app.post('/api/practice/:id/step', async (req) => {
    const { id } = req.params as { id: string };
    const body = z.object({ n: z.number().int().min(1).max(500).default(1) }).parse(req.body ?? {});
    return respond('history', ctx.practice.step(id, body.n));
  });

  app.post('/api/practice/:id/guess', async (req) => {
    const { id } = req.params as { id: string };
    const body = z.object({ direction: z.enum(['up', 'down']), horizonBars: z.number().int().min(1).max(200).default(10) }).parse(req.body);
    const r = ctx.practice.guess(id, body.direction, body.horizonBars);
    return respond('history', { ...r, headline: r.explanation });
  });
}
