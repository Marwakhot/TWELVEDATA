import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { ApiError, badRequest } from '../errors.js';
import { ownerOfRequest } from '../owner.js';
import { AlertCreateSchema, type AlertCreateInput } from '../schemas.js';
import type { Alert } from '../state/AlertStore.js';
import { ALERT_EXAMPLES, AlertParseError, parseAlertText, type ParsedAlert } from '../state/alertParser.js';
import type { DrawingAuthor } from '../types.js';
import { respond, symbolParam } from './helpers.js';

/**
 * Create an alert for `owner`, the one path for REST and MCP:
 * parse → check the symbol is real (no upstream subscriptions for made-up symbols) →
 * load the current price → create (refused when the condition is already true).
 */
export async function createAlertFor(ctx: AppContext, body: AlertCreateInput, owner: string): Promise<Alert> {
  let parsed: ParsedAlert;
  let text: string | undefined;
  try {
    if ('text' in body) {
      text = body.text;
      parsed = parseAlertText(body.text);
    } else if ('indicator' in body) {
      parsed = { kind: 'indicator', symbol: body.symbol, indicator: 'rsi', period: body.period, tf: body.tf, op: body.op, threshold: body.threshold };
    } else {
      parsed = { kind: 'price', symbol: body.symbol, op: body.op, price: body.price };
    }
  } catch (e) {
    if (e instanceof AlertParseError) {
      throw new ApiError(400, 'unparsed_alert', e.message, `Try phrases like: ${ALERT_EXAMPLES.map((x) => `"${x}"`).join(', ')}`);
    }
    throw e;
  }
  await ctx.symbols.verify(parsed.symbol);
  // The current price/RSI, so "drops below 95k" at 48k can be answered honestly instead of firing at once.
  await ctx.history.ensureSeeded(parsed.symbol, parsed.kind === 'indicator' ? parsed.tf : '1m');
  return ctx.alerts.createParsed(parsed, body.author as DrawingAuthor | undefined, text, owner);
}

export async function alertRoutes(app: FastifyInstance, ctx: AppContext) {
  app.get('/api/alerts', async (req) => {
    const q = z.object({ symbol: z.string().optional() }).parse(req.query);
    const symbol = q.symbol ? symbolParam(q.symbol) : undefined;
    const alerts = ctx.alerts.list(symbol, ownerOfRequest(req));
    const active = alerts.filter((a) => a.active).length;
    return respond(ctx.feed.globalFeed(), { alerts, headline: `${active} active alert${active === 1 ? '' : 's'}, ${alerts.length - active} already fired or stopped.` });
  });

  app.post('/api/alerts', async (req, reply) => {
    const body = AlertCreateSchema.parse(req.body);
    const alert = await createAlertFor(ctx, body, ownerOfRequest(req));
    reply.code(201);
    return respond(ctx.feed.feedFor(alert.symbol), { alert, headline: `OK, I'll tell you when ${alert.description}.` });
  });

  const del = async (id: string | undefined, owner: string) => {
    if (!id) throw badRequest('Missing alert id');
    ctx.alerts.deleteOrThrow(id, owner);
    return respond(ctx.feed.globalFeed(), { deleted: id, headline: `Alert ${id} deleted.` });
  };
  app.delete('/api/alerts/:id', async (req) => del((req.params as { id: string }).id, ownerOfRequest(req)));
  app.delete('/api/alerts', async (req) => del((req.query as { id?: string }).id, ownerOfRequest(req)));
}
