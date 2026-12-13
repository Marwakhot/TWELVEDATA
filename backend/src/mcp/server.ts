// MCP server at /mcp (streamable HTTP, stateless). Thin wrappers over the same services as the REST API.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { normalizeSymbol } from '../analysis/assets.js';
import type { AppContext } from '../context.js';
import { ApiError, UpstreamError } from '../errors.js';
import { AlertCreateSchema, DrawingCreateSchema, ScenarioSchema, TimeframeSchema, type AlertCreateInput } from '../schemas.js';
import { createAlertFor } from '../routes/alerts.js';
import { ownerOfRequest } from '../owner.js';
import { AlertParseError, ALERT_EXAMPLES } from '../state/alertParser.js';
import { SYSTEM_OWNER } from '../state/DrawingStore.js';

type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };

function ok(data: Record<string, unknown>): ToolResult {
  return { content: [{ type: 'text', text: JSON.stringify({ ...data, asOf: Date.now() }) }] };
}

function fail(e: unknown): ToolResult {
  let error: { code: string; message: string; hint?: string };
  if (e instanceof ApiError) error = { code: e.code, message: e.message, hint: e.hint };
  else if (e instanceof z.ZodError) error = { code: 'invalid_input', message: e.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') };
  else if (e instanceof AlertParseError) error = { code: 'unparsed_alert', message: e.message, hint: `Examples: ${ALERT_EXAMPLES.join(' | ')}` };
  else if (e instanceof UpstreamError) error = { code: 'upstream_unavailable', message: 'Market data provider is busy or unavailable; try again shortly.' };
  else error = { code: 'internal', message: 'Something went wrong.' };
  return { content: [{ type: 'text', text: JSON.stringify({ error, headline: error.message }) }], isError: true };
}

const wrap =
  <A>(fn: (args: A) => Promise<Record<string, unknown>>) =>
  async (args: A): Promise<ToolResult> => {
    try {
      return ok(await fn(args));
    } catch (e) {
      return fail(e);
    }
  };

const tf = TimeframeSchema.default('1m').describe('Timeframe: 1m, 5m, 15m, 30m, 1h, 4h, 1d or 1w');
const symbol = z.string().min(1).max(40).describe('Symbol such as BTC/USD, ETH/USD, AAPL, EUR/USD, XAU/USD');

/** `owner` is the caller (client id or ip:...), so agents own the drawings and alerts they make. */
export function buildMcpServer(ctx: AppContext, owner: string = SYSTEM_OWNER): McpServer {
  const server = new McpServer({ name: 'live-market-charts', version: '1.0.0' });

  server.registerTool(
    'list_markets',
    { description: 'List asset classes (crypto, stocks, forex, commodities, ETFs, indices) with popular symbols and whether each market is open now.', inputSchema: {} },
    wrap(async () => {
      const classes = ctx.symbols.markets().map((c) => ({ class: c.class, open: c.open, nextOpen: c.nextOpen, symbols: c.symbols.map((s) => `${s.symbol} (${s.name})`) }));
      return { classes, headline: `Open now: ${classes.filter((c) => c.open).map((c) => c.class).join(', ') || 'none'}.` };
    }),
  );

  server.registerTool(
    'search_symbols',
    { description: 'Find a tradable symbol by ticker or plain name, e.g. "bitcoin", "apple", "gold", "euro".', inputSchema: { query: z.string().min(1).max(60) } },
    wrap(async ({ query }) => {
      const { results } = await ctx.symbols.search(query, 10);
      return { results, headline: results.length ? `Best match: ${results[0].symbol} (${results[0].name}).` : `No match for "${query}".` };
    }),
  );

  server.registerTool(
    'get_quote',
    { description: 'Latest price, percent change over 1h and 24h, day high/low and last tick time for a symbol.', inputSchema: { symbol } },
    wrap(async (a) => {
      const s = normalizeSymbol(a.symbol);
      return { ...(await ctx.chart.quote(s)) };
    }),
  );

  server.registerTool(
    'get_chart_state',
    {
      description:
        'Everything the chart shows, in one call: a plain-English headline and up to 3 lines, trend, momentum (RSI), volatility, latest indicator values with explanations, support/resistance, recent story markers and drawings (including ones by agents). Start here to understand a market.',
      inputSchema: {
        symbol,
        timeframe: tf,
        indicators: z.string().max(300).optional().describe('Indicator specs, e.g. "ema:20,ema:50,rsi:14,macd:12:26:9,bb:20:2"'),
        from: z.number().int().optional().describe('Visible range start, ms UTC'),
        to: z.number().int().optional().describe('Visible range end, ms UTC'),
      },
    },
    wrap(async (a) => {
      const s = normalizeSymbol(a.symbol);
      return { ...(await ctx.chart.chartState(s, a.timeframe, { indicators: a.indicators, from: a.from, to: a.to })) };
    }),
  );

  server.registerTool(
    'get_candles',
    {
      description: 'Raw OHLC candles, oldest first. t = open time (ms UTC), v = volume (null for crypto), n = tick count. Page back with before = nextBefore.',
      inputSchema: { symbol, timeframe: tf, limit: z.number().int().min(1).max(500).default(100), before: z.number().int().optional() },
    },
    wrap(async (a) => {
      const s = normalizeSymbol(a.symbol);
      const page = await ctx.history.getCandles(s, a.timeframe, { before: a.before, limit: a.limit });
      const last = page.candles[page.candles.length - 1];
      return {
        symbol: s, timeframe: a.timeframe, feed: ctx.feed.feedFor(s),
        candles: page.candles.map((c) => [c.t, c.o, c.h, c.l, c.c, c.v, c.n]),
        columns: ['t', 'o', 'h', 'l', 'c', 'v', 'n'],
        hasMore: page.hasMore, nextBefore: page.nextBefore,
        headline: last ? `${page.candles.length} ${a.timeframe} candles for ${s}; last close ${last.c}.` : `No candles for ${s}.`,
      };
    }),
  );

  server.registerTool(
    'get_indicator',
    {
      description: 'Latest value of one indicator with a plain-English explanation. indicator: rsi, macd, bb, sma:50, ema:20, atr, activity or volume.',
      inputSchema: { symbol, timeframe: tf, indicator: z.string().min(2).max(30) },
    },
    wrap(async (a) => ({ ...(await ctx.chart.explain(normalizeSymbol(a.symbol), a.timeframe, a.indicator)) })),
  );

  server.registerTool(
    'get_key_levels',
    { description: 'Support (floors) below and resistance (ceilings) above the current price, with touches and strength 0–1.', inputSchema: { symbol, timeframe: tf } },
    wrap(async (a) => {
      const s = normalizeSymbol(a.symbol);
      await ctx.history.ensureSeeded(s, a.timeframe);
      const levels = ctx.insight.levels(s, a.timeframe);
      return { symbol: s, timeframe: a.timeframe, ...levels, headline: `${levels.support.length} supports and ${levels.resistance.length} resistances found.` };
    }),
  );

  server.registerTool(
    'get_events',
    { description: 'Story markers on the chart: big moves, level breaks, trend/momentum crosses, RSI extremes, activity spikes, 24h highs/lows.', inputSchema: { symbol, timeframe: tf, limit: z.number().int().min(1).max(50).default(10) } },
    wrap(async (a) => {
      const s = normalizeSymbol(a.symbol);
      await ctx.history.ensureSeeded(s, a.timeframe);
      const events = ctx.insight.events(s, a.timeframe, a.limit);
      return { symbol: s, timeframe: a.timeframe, events, headline: events.length ? `Latest: ${events[events.length - 1].title}.` : 'No notable events recently.' };
    }),
  );

  server.registerTool(
    'run_scenario',
    {
      description:
        'Scenario Lab: "if I put <amount> <currency> into <symbol> for <horizon>…". Simulates thousands of paths from recent price moves (no trend assumed) and returns ranges in plain words. Not a prediction or advice.',
      inputSchema: {
        symbol,
        amount: z.number().positive(),
        currency: z.string().length(3).optional().describe('Default AED'),
        horizon: z.enum(['1h', '1d', '1w', '1m']).describe('1h, 1d, 1w or 1m (one month)'),
        stopLossPct: z.number().positive().max(99).optional(),
        takeProfitPct: z.number().positive().optional(),
      },
    },
    wrap(async (a) => {
      const req = ScenarioSchema.parse({ ...a, symbol: normalizeSymbol(a.symbol) });
      const r = await ctx.scenario.run(req);
      return {
        headline: r.headline, plainEnglish: r.plainEnglish, outcomes: r.outcomes, stopLoss: r.stopLoss, takeProfit: r.takeProfit,
        basedOn: r.basedOn, seed: r.seed, currency: r.input.currency,
        dots: { gain: r.dots.filter((d) => d.outcome === 'gain').length, loss: r.dots.filter((d) => d.outcome === 'loss').length },
      };
    }),
  );

  server.registerTool(
    'draw_on_chart',
    {
      description:
        "Draw on the person's live chart; it appears on their screen within ~100 ms with a robot badge. kinds: level/note/arrow take 1 point, trendline/zone/measure take 2. Points are {t: ms UTC, p: price}. Returns the drawing with live analysis.",
      inputSchema: {
        symbol,
        kind: z.enum(['trendline', 'level', 'zone', 'measure', 'note', 'arrow']),
        points: z.array(z.object({ t: z.number(), p: z.number() })).min(1).max(2),
        text: z.string().max(500).optional(),
        color: z.string().max(32).optional(),
        agentName: z.string().min(1).max(60).describe('Your agent name, shown next to the drawing'),
        alertDirection: z.enum(['cross', 'above', 'below']).optional().describe('Optional: alert when price crosses/goes above/below the drawing'),
      },
    },
    wrap(async (a) => {
      const input = DrawingCreateSchema.parse({
        symbol: a.symbol, kind: a.kind, points: a.points, text: a.text, color: a.color,
        author: { type: 'agent', name: a.agentName },
        alert: a.alertDirection ? { enabled: true, direction: a.alertDirection } : undefined,
      });
      const d = ctx.drawings.create(input, owner);
      return { drawing: d, headline: d.analysis?.summary ?? `Added a ${d.kind} to ${d.symbol}.` };
    }),
  );

  server.registerTool(
    'list_drawings',
    { description: 'List drawings on a symbol (by people and agents) with their live analysis.', inputSchema: { symbol } },
    wrap(async (a) => {
      const s = normalizeSymbol(a.symbol);
      const drawings = ctx.drawings.list(s);
      return { symbol: s, drawings, headline: `${drawings.length} drawings on ${s}.` };
    }),
  );

  server.registerTool(
    'delete_drawing',
    { description: 'Delete a drawing by id (removes it from every chart).', inputSchema: { id: z.string().min(1).max(80) } },
    wrap(async ({ id }) => {
      if (!ctx.drawings.delete(id, owner)) throw new ApiError(404, 'not_found', `Drawing ${id} not found`);
      return { deleted: id, headline: `Deleted drawing ${id}.` };
    }),
  );

  server.registerTool(
    'create_alert',
    {
      description:
        'Create an alert that fires once. Either plain text ("tell me if bitcoin drops below 95k", "RSI over 70 on BTC") or structured: symbol + op (above/below/cross) + price.',
      inputSchema: {
        text: z.string().max(300).optional(),
        symbol: z.string().max(40).optional(),
        op: z.enum(['above', 'below', 'cross']).optional(),
        price: z.number().positive().optional(),
        agentName: z.string().max(60).optional(),
      },
    },
    wrap(async (a) => {
      const author = a.agentName ? { type: 'agent' as const, name: a.agentName } : undefined;
      let body: AlertCreateInput;
      if (a.text) body = AlertCreateSchema.parse({ text: a.text, author });
      else if (a.symbol && a.op && a.price) body = AlertCreateSchema.parse({ symbol: a.symbol, op: a.op, price: a.price, author });
      else throw new ApiError(400, 'bad_request', 'Give either text, or symbol + op + price.', `Examples: ${ALERT_EXAMPLES.join(' | ')}`);
      const alert = await createAlertFor(ctx, body, owner);
      return { alert, headline: `OK, I'll alert when ${alert.description}.` };
    }),
  );

  return server;
}

export async function mcpRoutes(app: FastifyInstance, ctx: AppContext) {
  app.post('/mcp', async (req, reply) => {
    const server = buildMcpServer(ctx, ownerOfRequest(req));
    // DECISION: stateless mode (no session ids) with JSON responses — simplest for agents and survives restarts.
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    for (const [k, v] of Object.entries(reply.getHeaders())) if (v !== undefined) reply.raw.setHeader(k, v as string);
    reply.hijack();
    reply.raw.on('close', () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req.raw, reply.raw, req.body);
    } catch (e) {
      ctx.log.error({ err: e instanceof Error ? e.message : String(e) }, 'mcp request failed');
      if (!reply.raw.headersSent) {
        reply.raw.writeHead(500, { 'content-type': 'application/json' });
        reply.raw.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error' }, id: null }));
      }
    }
  });

  const notAllowed = async (_req: unknown, reply: import('fastify').FastifyReply) => {
    reply.code(405).header('allow', 'POST');
    return { jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed. This MCP server is stateless: use POST.' }, id: null };
  };
  app.get('/mcp', notAllowed);
  app.delete('/mcp', notAllowed);
}
