// GET /ws (browser WebSocket) and GET /api/stream (SSE for agents)
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { badRequest } from '../errors.js';
import { SSE_INCLUDES, type SseInclude } from '../realtime/sse.js';
import { TimeframeSchema } from '../schemas.js';
import { symbolParam } from './helpers.js';

const StreamQuery = z.object({
  symbols: z.string().min(1).max(300).default('BTC/USD'),
  tf: TimeframeSchema.default('1m'),
  include: z.string().max(100).optional(),
});

export async function streamRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get('/ws', { websocket: true }, (socket, req) => {
    ctx.hub.handle(socket, (req.query as { clientId?: string }).clientId, req.ip);
  });

  app.get('/api/stream', async (req, reply) => {
    const q = StreamQuery.parse(req.query);
    const symbols = [...new Set(q.symbols.split(',').map((s) => s.trim()).filter(Boolean).map(symbolParam))];
    if (!symbols.length) throw badRequest('Give at least one symbol', 'e.g. /api/stream?symbols=BTC/USD,ETH/USD');
    if (symbols.length > 10) throw badRequest('At most 10 symbols per stream');
    let include: SseInclude[] = SSE_INCLUDES;
    if (q.include) {
      const parts = q.include.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
      const bad = parts.filter((p) => !(SSE_INCLUDES as string[]).includes(p));
      if (bad.length) throw badRequest(`Unknown include: ${bad.join(', ')}`, `Use any of: ${SSE_INCLUDES.join(',')}`);
      include = parts as SseInclude[];
    }
    for (const s of symbols) await ctx.symbols.verify(s);
    const lastIdRaw = req.headers['last-event-id'] ?? (req.query as Record<string, string | undefined>).lastEventId;
    const lastEventId = lastIdRaw !== undefined && /^\d+$/.test(String(lastIdRaw)) ? Number(lastIdRaw) : undefined;
    await ctx.sse.handle(req, reply, { symbols, tf: q.tf, include, lastEventId });
  });
}
