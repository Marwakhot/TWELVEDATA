// Composition root: wires config → REST → feed → engine → services → routes, realtime and MCP.
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { ZodError } from 'zod';
import { makeSpec } from './analysis/indicators.js';
import { Bus } from './bus.js';
import type { Config } from './config.js';
import type { AppContext } from './context.js';
import { ApiError, UpstreamError } from './errors.js';
import { FeedManager } from './feed/FeedManager.js';
import type { FeedAdapter } from './feed/FeedAdapter.js';
import { createLiveAdapter } from './feed/index.js';
import { CandleEngine } from './market/CandleEngine.js';
import { ChartService } from './market/ChartService.js';
import { HistoryService } from './market/HistoryService.js';
import { InsightService, analyseWithEngine } from './market/InsightService.js';
import type { RestClient } from './market/RestClient.js';
import { ScenarioAsk } from './market/ScenarioAsk.js';
import { ScenarioService } from './market/ScenarioService.js';
import { SymbolService } from './market/SymbolService.js';
import { TwelveDataRest } from './market/TwelveDataRest.js';
import { mcpRoutes } from './mcp/server.js';
import { ClientHub } from './realtime/ClientHub.js';
import { SseHub } from './realtime/sse.js';
import { alertRoutes } from './routes/alerts.js';
import { analysisRoutes } from './routes/analysis.js';
import { docsRoutes } from './routes/docs.js';
import { drawingRoutes } from './routes/drawings.js';
import { marketRoutes } from './routes/market.js';
import { practiceRoutes } from './routes/practice.js';
import { scenarioRoutes } from './routes/scenario.js';
import { streamRoutes } from './routes/stream.js';
import { systemRoutes } from './routes/system.js';
import { AlertStore } from './state/AlertStore.js';
import { DrawingStore } from './state/DrawingStore.js';
import { PracticeStore } from './state/PracticeStore.js';

export interface BuildOptions {
  /** Override the REST client (tests). */
  rest?: RestClient;
  /** Override the live adapter (tests). */
  liveAdapter?: FeedAdapter;
  logger?: FastifyServerOptions['logger'];
}

export interface BuiltApp {
  app: FastifyInstance;
  ctx: AppContext;
  /** Connect feeds and start timers. Call before listen(). */
  start(): Promise<void>;
}

function trustHops(n: number) {
  return (_address: string, hop: number) => hop < n;
}

export async function buildApp(config: Config, opts: BuildOptions = {}): Promise<BuiltApp> {
  const app = Fastify({
    logger: opts.logger ?? { level: config.LOG_LEVEL },
    bodyLimit: 256 * 1024,
    // Only trust X-Forwarded-For from configured proxies; otherwise anyone could fake an IP per request.
    // A hop count N means "trust the N proxies nearest to us".
    trustProxy: typeof config.TRUST_PROXY === 'number' ? trustHops(config.TRUST_PROXY) : config.TRUST_PROXY,
  });
  const log = app.log;
  const bus = new Bus();
  bus.onListenerError((err) => log.error({ err: err instanceof Error ? err.message : String(err) }, 'bus listener failed'));

  // ---------------------------------------------------------------- data sources
  // Live data only: there is no synthetic/demo data source (see test/fixtures for the test-only one).
  const rest: RestClient =
    opts.rest ?? new TwelveDataRest({ baseUrl: config.TWELVEDATA_REST_URL, apiKey: config.TWELVEDATA_API_KEY, perMinute: config.REST_RATE_PER_MIN, log });

  const symbols = new SymbolService(rest, log);
  const engine = new CandleEngine({ bus });
  const live = opts.liveAdapter ?? createLiveAdapter(config, log);
  const feed = new FeedManager({ config, live, engine, symbols, bus, log });
  const history = new HistoryService(rest, engine, feed, log);

  // ---------------------------------------------------------------- state & services
  const drawings = new DrawingStore(bus, (d) => analyseWithEngine(engine, d));
  const insight = new InsightService({
    engine,
    bus,
    log,
    feedFor: (s) => feed.feedFor(s),
    refreshDrawings: (s) => drawings.refresh(s),
  });
  const alerts = new AlertStore({
    bus,
    drawings,
    indicatorNow: (s, tf, period) => {
      const spec = makeSpec('rsi', [period]);
      const v = engine.latestIndicators(s, tf, [spec])[spec.key];
      return typeof v === 'number' ? v : null;
    },
    acquire: (s) => feed.acquire(s),
    release: (s) => feed.release(s),
    ensureSeeded: (s, tf) => history.ensureSeeded(s, tf),
    priceNow: (s) => engine.lastClose(s),
  });
  const practice = new PracticeStore(history);
  const scenario = new ScenarioService(history, rest, config.DEFAULT_CURRENCY, log);
  const ask = new ScenarioAsk(
    { apiKey: config.OPENROUTER_API_KEY, model: config.OPENROUTER_MODEL, url: config.OPENROUTER_URL, publicUrl: config.PUBLIC_BASE_URL || undefined },
    symbols,
  );
  const chart = new ChartService({ engine, history, insight, symbols, drawings, feedFor: (s) => feed.feedFor(s) });
  const hub = new ClientHub({ bus, engine, history, insight, feed, symbols, drawings, practice, scenario, chart, log });
  const sse = new SseHub({ bus, engine, history, insight, feed, drawings, log });

  // tick pipeline: CandleEngine → AlertStore → broadcast
  feed.onTick((t) => {
    engine.onTick(t);
    alerts.onTick(t);
    bus.emit('tick', t);
  });

  const ctx: AppContext = {
    config, log, bus, rest, symbols, engine, history, feed, insight, chart, scenario, ask, drawings, alerts, practice, hub, sse,
    startedAt: Date.now(),
  };

  // ---------------------------------------------------------------- HTTP plumbing
  const origins = config.ALLOWED_ORIGINS;
  if (origins.includes('*') && process.env.NODE_ENV === 'production') {
    log.warn('ALLOWED_ORIGINS is "*": any website can call this API from a browser. Set it to your frontend origin(s).');
  }
  await app.register(cors, {
    origin: origins.includes('*') ? true : origins,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['content-type', 'authorization', 'x-client-id', 'mcp-session-id', 'mcp-protocol-version', 'last-event-id', 'accept'],
    exposedHeaders: ['mcp-session-id', 'x-ratelimit-limit', 'x-ratelimit-remaining', 'retry-after'],
  });
  await app.register(rateLimit, {
    global: true,
    max: config.API_RATE_PER_MIN,
    timeWindow: 60_000,
    errorResponseBuilder: (_req, c) =>
      new ApiError(429, 'rate_limited', `Too many requests: limit is ${c.max} per minute per IP.`, `Retry after ${Math.ceil(c.ttl / 1000)} s.`),
  });
  await app.register(websocket, { options: { maxPayload: 256 * 1024 } });

  // Basic security headers on every response. HTML pages also get a Content-Security-Policy.
  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'no-referrer');
    reply.header('x-frame-options', 'DENY');
    const type = String(reply.getHeader('content-type') ?? '');
    if (type.startsWith('text/html')) {
      reply.header(
        'content-security-policy',
        "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      );
    }
    return payload;
  });

  app.setErrorHandler((err, req, reply) => {
    const feedMode = feed.globalFeed();
    const send = (status: number, code: string, message: string, hint?: string) =>
      reply.status(status).send({ error: { code, message, ...(hint ? { hint } : {}) }, asOf: Date.now(), feed: feedMode });
    if (err instanceof ApiError) return send(err.statusCode, err.code, err.message, err.hint);
    if (err instanceof ZodError) {
      return send(400, 'invalid_request', err.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; '), 'See /openapi.json for the expected shape.');
    }
    if (err instanceof UpstreamError) {
      req.log.warn({ kind: err.kind }, 'upstream error reached a route');
      switch (err.kind) {
        case 'rate_limited':
          return send(503, 'upstream_busy', 'The market data provider is busy right now.', 'Try again in a few seconds.');
        case 'no_data':
        case 'bad_symbol':
          return send(404, 'no_data', 'No data for that symbol or range.', 'Check the symbol with /api/symbols/search?q=...');
        default:
          return send(502, 'upstream_unavailable', 'The market data provider is unavailable right now.', 'Try again shortly.');
      }
    }
    const e = err as { statusCode?: number; code?: string; message?: string };
    const status = e.statusCode;
    const message = e.message ?? 'Request failed';
    if (status === 429) return send(429, 'rate_limited', message);
    if (status && status >= 400 && status < 500) return send(status, e.code?.toLowerCase() ?? 'bad_request', message);
    req.log.error({ err }, 'unhandled route error');
    return send(500, 'internal', 'Something went wrong on our side.', 'Try again; if it keeps happening, check /api/health.');
  });

  app.setNotFoundHandler((req, reply) => {
    reply.status(404).send({
      error: { code: 'not_found', message: `No route for ${req.method} ${req.url.split('?')[0]}`, hint: 'See /docs or /openapi.json' },
      asOf: Date.now(),
      feed: feed.globalFeed(),
    });
  });

  // ---------------------------------------------------------------- routes
  await systemRoutes(app, ctx);
  await marketRoutes(app, ctx);
  await analysisRoutes(app, ctx);
  await scenarioRoutes(app, ctx);
  await drawingRoutes(app, ctx);
  await alertRoutes(app, ctx);
  await practiceRoutes(app, ctx);
  await streamRoutes(app, ctx);
  await docsRoutes(app, config.PUBLIC_BASE_URL);
  await mcpRoutes(app, ctx);

  let started = false;
  app.addHook('onClose', async () => {
    hub.stop();
    sse.stop();
    insight.stop();
    engine.stop();
    symbols.stop();
    practice.stop();
    alerts.close();
    await feed.stop();
    rest.close();
  });

  return {
    app,
    ctx,
    async start() {
      if (started) return;
      started = true;
      engine.start();
      symbols.start();
      insight.start();
      hub.start();
      sse.start();
      practice.startSweeper();
      await feed.start();
      // Seed the default view for warm symbols so the first page load is instant.
      await Promise.all(config.WARM_SYMBOLS.map((s) => history.ensureSeeded(s, '1m')));
    },
  };
}
