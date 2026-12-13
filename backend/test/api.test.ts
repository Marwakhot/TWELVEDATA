import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Candle } from '../src/types.js';
import { buildTestApp, waitFor } from './helpers.js';

let built: Awaited<ReturnType<typeof buildTestApp>>;

beforeAll(async () => {
  built = await buildTestApp();
  // Nothing is "live" until the first live tick arrives.
  await waitFor(() => built.ctx.feed.feedFor('BTC/USD') === 'live');
});

afterAll(async () => {
  await built.app.close();
});

const json = <T = Record<string, unknown>>(r: { body: string }) => JSON.parse(r.body) as T;

describe('HTTP API (test fixtures, offline)', () => {
  it('GET /api/health', async () => {
    const r = await built.app.inject('/api/health');
    expect(r.statusCode).toBe(200);
    const b = json(r);
    expect(b.status).toBe('ok');
    expect(b.feed).toBe('live');
    expect(typeof b.asOf).toBe('number');
    expect(b.restSource).toBe('test-fixture');
  });

  it('GET /api/candles pages backward with hasMore/nextBefore and no duplicates', async () => {
    const r1 = await built.app.inject('/api/candles/BTC-USD?tf=1m&limit=300');
    expect(r1.statusCode).toBe(200);
    const p1 = json<{ candles: Candle[]; hasMore: boolean; nextBefore: number; feed: string; symbol: string }>(r1);
    expect(p1.symbol).toBe('BTC/USD');
    expect(p1.feed).toBe('live');
    expect(p1.candles).toHaveLength(300);
    expect(p1.hasMore).toBe(true);
    expect(p1.nextBefore).toBe(p1.candles[0].t);
    for (let i = 1; i < p1.candles.length; i++) expect(p1.candles[i].t).toBeGreaterThan(p1.candles[i - 1].t);

    const r2 = await built.app.inject(`/api/candles/BTC%2FUSD?tf=1m&limit=1500&before=${p1.nextBefore}`);
    expect(r2.statusCode).toBe(200);
    const p2 = json<{ candles: Candle[]; hasMore: boolean; nextBefore: number }>(r2);
    expect(p2.candles.length).toBe(1500);
    expect(p2.candles.every((c) => c.t < p1.nextBefore)).toBe(true);
    const all = [...p2.candles, ...p1.candles].map((c) => c.t);
    expect(new Set(all).size).toBe(all.length);
    for (let i = 1; i < p2.candles.length; i++) expect(p2.candles[i].t - p2.candles[i - 1].t).toBe(60_000);
  });

  it('live prices continue from the seeded history (no jump at the live edge)', async () => {
    const p = json<{ candles: Candle[] }>(await built.app.inject('/api/candles/BTC-USD?tf=1m&limit=5'));
    expect(p.candles.length).toBe(5);
    const live = await waitFor(() => {
      const c = built.ctx.engine.getCandles('BTC/USD', '1m');
      return c.some((x) => x.n > 0) ? c : null;
    });
    const i = live.findIndex((c) => c.n > 0);
    expect(i).toBeGreaterThan(0);
    expect(Math.abs(live[i].c / live[i - 1].c - 1)).toBeLessThan(0.005);
  });

  it('GET /api/candles rejects a bad timeframe', async () => {
    const r = await built.app.inject('/api/candles/BTC-USD?tf=7m');
    expect(r.statusCode).toBe(400);
    expect(json<{ error: { code: string } }>(r).error.code).toBe('invalid_request');
  });

  it('GET /api/chart-state has the agent shape', async () => {
    const r = await built.app.inject('/api/chart-state/BTC-USD?tf=1m');
    expect(r.statusCode).toBe(200);
    const b = json<Record<string, any>>(r);
    expect(typeof b.headline).toBe('string');
    expect(Array.isArray(b.plainEnglish)).toBe(true);
    expect(b.plainEnglish.length).toBeLessThanOrEqual(3);
    expect(b.summary.trend.direction).toMatch(/up|down|sideways/);
    expect(b.keyLevels).toHaveProperty('support');
    expect(b.indicators['rsi:14']).toHaveProperty('meaning');
    expect(b.visible.candles).toBeGreaterThan(0);
    expect(Array.isArray(b.events)).toBe(true);
    expect(Array.isArray(b.drawings)).toBe(true);
    expect(b.feed).toBe('live');
    expect(typeof b.asOf).toBe('number');
  });

  it('GET /api/indicators aligns values with candles', async () => {
    const r = await built.app.inject('/api/indicators/BTC-USD?tf=1m&limit=100&indicators=sma:20,rsi:14,bb:20:2,macd:12:26:9');
    expect(r.statusCode).toBe(200);
    const b = json<Record<string, any>>(r);
    expect(b.t).toHaveLength(100);
    expect(b.indicators['sma:20'].points).toHaveLength(100);
    expect(b.indicators['sma:20'].points[0].value).not.toBeNull(); // warm-up fetched
    expect(b.indicators['bb:20:2'].points[99]).toHaveProperty('upper');
  });

  it('summary, events, levels, explain, quote, glossary, markets, search', async () => {
    for (const url of [
      '/api/summary/BTC-USD?tf=1m',
      '/api/events/BTC-USD?tf=1m',
      '/api/levels/BTC-USD?tf=1m',
      '/api/explain/BTC-USD?tf=1m&indicator=rsi',
      '/api/quote/BTC-USD',
      '/api/glossary',
      '/api/markets',
      '/api/symbols/search?q=bitcoin',
      '/api/market-status?symbol=AAPL',
    ]) {
      const r = await built.app.inject(url);
      expect(r.statusCode, url).toBe(200);
      expect(json(r).asOf, url).toBeTypeOf('number');
    }
    const s = json<{ results: { symbol: string }[] }>(await built.app.inject('/api/symbols/search?q=bitcoin'));
    expect(s.results[0].symbol).toBe('BTC/USD');
  });

  it('POST /api/scenario', async () => {
    const r = await built.app.inject({
      method: 'POST',
      url: '/api/scenario',
      payload: { symbol: 'BTC/USD', amount: 1000, currency: 'AED', horizon: '1d', stopLossPct: 10, seed: 7 },
    });
    expect(r.statusCode).toBe(200);
    const b = json<Record<string, any>>(r);
    expect(b.dots).toHaveLength(100);
    expect(b.outcomes.p5).toBeLessThanOrEqual(b.outcomes.p95);
    expect(b.plainEnglish.typical).toMatch(/AED/);
    expect(b.seed).toBe(7);
    expect(b.stopLoss.hitProbability).toBeGreaterThanOrEqual(0);
  });

  it('drawings CRUD', async () => {
    const t = Date.now() - 600_000;
    const c = await built.app.inject({
      method: 'POST',
      url: '/api/drawings',
      payload: { symbol: 'BTC/USD', kind: 'level', points: [{ t, p: 97000 }], text: 'Floor', author: { type: 'agent', name: 'test-bot' } },
    });
    expect(c.statusCode).toBe(201);
    const d = json<{ drawing: { id: string; analysis: { summary: string } } }>(c).drawing;
    expect(d.id).toMatch(/^d_/);
    expect(typeof d.analysis.summary).toBe('string');

    const list = json<{ drawings: { id: string }[] }>(await built.app.inject('/api/drawings/BTC-USD'));
    expect(list.drawings.map((x) => x.id)).toContain(d.id);

    const p = await built.app.inject({ method: 'PATCH', url: `/api/drawings/${d.id}`, payload: { text: 'Strong floor' } });
    expect(p.statusCode).toBe(200);
    expect(json<{ drawing: { text: string } }>(p).drawing.text).toBe('Strong floor');

    const bad = await built.app.inject({ method: 'POST', url: '/api/drawings', payload: { symbol: 'BTC/USD', kind: 'trendline', points: [{ t, p: 1 }], author: { type: 'human', name: 'x' } } });
    expect(bad.statusCode).toBe(400);

    const del = await built.app.inject({ method: 'DELETE', url: `/api/drawings/${d.id}` });
    expect(del.statusCode).toBe(200);
    const gone = await built.app.inject({ method: 'DELETE', url: `/api/drawings/${d.id}` });
    expect(gone.statusCode).toBe(404);
  });

  it('snap and measure', async () => {
    const page = json<{ candles: Candle[] }>(await built.app.inject('/api/candles/BTC-USD?tf=1m&limit=10'));
    const c = page.candles[2];
    const s = await built.app.inject({ method: 'POST', url: '/api/drawings/snap', payload: { symbol: 'BTC/USD', tf: '1m', t: c.t + 1000, p: c.h * 1.0005 } });
    expect(s.statusCode).toBe(200);
    expect(json<{ snapped: boolean }>(s).snapped).toBe(true);
    const m = await built.app.inject({ method: 'POST', url: '/api/measure', payload: { symbol: 'BTC/USD', tf: '5m', from: { t: 0, p: 100 }, to: { t: 10_800_000, p: 104.2 } } });
    expect(json<{ summary: string }>(m).summary).toBe('+4.2% in 3 hours (36 candles).');
  });

  it('alerts: natural language and errors', async () => {
    const r = await built.app.inject({ method: 'POST', url: '/api/alerts', payload: { text: 'tell me if bitcoin drops below 95k' } });
    expect(r.statusCode).toBe(201);
    const a = json<{ alert: { id: string; price: number } }>(r).alert;
    expect(a.price).toBe(95000);
    const bad = await built.app.inject({ method: 'POST', url: '/api/alerts', payload: { text: 'make me rich' } });
    expect(bad.statusCode).toBe(400);
    expect(json<{ error: { hint: string } }>(bad).error.hint).toMatch(/bitcoin drops below 95k/);
    expect((await built.app.inject({ method: 'DELETE', url: `/api/alerts/${a.id}` })).statusCode).toBe(200);
  });

  it('practice start/step/guess over HTTP', async () => {
    const s = await built.app.inject({ method: 'POST', url: '/api/practice/start', payload: { symbol: 'BTC/USD', timeframe: '1m', mode: 'random' } });
    expect(s.statusCode).toBe(201);
    const { sessionId, context } = json<{ sessionId: string; context: Candle[] }>(s);
    expect(context).toHaveLength(200);
    const st = await built.app.inject({ method: 'POST', url: `/api/practice/${sessionId}/step`, payload: { n: 2 } });
    expect(json<{ candles: Candle[] }>(st).candles).toHaveLength(2);
    const g = await built.app.inject({ method: 'POST', url: `/api/practice/${sessionId}/guess`, payload: { direction: 'up', horizonBars: 5 } });
    expect(g.statusCode).toBe(200);
    expect(json<{ explanation: string }>(g).explanation).toMatch(/guess was (right|wrong)/);
  });

  it('reports disconnected and rejected honestly (no simulated fallback)', async () => {
    built.live.setConnected(false);
    let h = json<Record<string, any>>(await built.app.inject('/api/health'));
    expect(h.status).toBe('degraded');
    expect(h.feed).toBe('disconnected');
    built.live.setConnected(true);
    built.live.reject('BTC/USD');
    const c = json<{ feed: string }>(await built.app.inject('/api/candles/BTC-USD?tf=1m&limit=5'));
    expect(c.feed).toBe('rejected');
    h = json<Record<string, any>>(await built.app.inject('/api/health'));
    expect(h.feedStatus.symbols.find((s: any) => s.symbol === 'BTC/USD').detail).toMatch(/Twelve Data rejected/);
    built.live.subscribe(['BTC/USD']); // ticks resume
    await waitFor(() => built.ctx.feed.feedFor('BTC/USD') === 'live'); // a live tick clears the rejection
  });

  it('alerts are private to the browser that made them', async () => {
    const mk = await built.app.inject({ method: 'POST', url: '/api/alerts', headers: { 'x-client-id': 'browser-aaaa' }, payload: { text: 'tell me if bitcoin drops below 1k' } });
    expect(mk.statusCode).toBe(201);
    const mine = json<{ alerts: unknown[] }>(await built.app.inject({ url: '/api/alerts', headers: { 'x-client-id': 'browser-aaaa' } }));
    const theirs = json<{ alerts: unknown[] }>(await built.app.inject({ url: '/api/alerts', headers: { 'x-client-id': 'browser-bbbb' } }));
    expect(mine.alerts.length).toBe(1);
    expect(theirs.alerts.length).toBe(0);
  });

  it('/openapi.json is a valid OpenAPI 3.1 document with an example for every endpoint', async () => {
    const r = await built.app.inject('/openapi.json');
    expect(r.statusCode).toBe(200);
    const spec = json<{ openapi: string; info: { title: string }; paths: Record<string, Record<string, any>> }>(r);
    expect(spec.openapi).toBe('3.1.0');
    expect(spec.info.title).toBeTruthy();
    const methods = ['get', 'post', 'patch', 'delete'];
    let ops = 0;
    for (const [path, item] of Object.entries(spec.paths)) {
      expect(path.startsWith('/')).toBe(true);
      for (const [m, op] of Object.entries(item)) {
        expect(methods).toContain(m);
        ops++;
        expect(op.responses, `${m} ${path}`).toBeTruthy();
        const ok = op.responses['200'] ?? op.responses['201'];
        const content = Object.values(ok.content as Record<string, { example?: unknown }>)[0];
        expect(content.example, `${m} ${path} example`).toBeDefined();
        for (const p of op.parameters ?? []) {
          expect(['path', 'query', 'header']).toContain(p.in);
          if (p.in === 'path') expect(path).toContain(`{${p.name}}`);
        }
      }
    }
    expect(ops).toBeGreaterThanOrEqual(25);
  });

  it('/llms.txt and /docs', async () => {
    const l = await built.app.inject('/llms.txt');
    expect(l.statusCode).toBe(200);
    expect(l.headers['content-type']).toMatch(/text\/plain/);
    expect(l.body).toMatch(/chart-state/);
    const d = await built.app.inject('/docs');
    expect(d.statusCode).toBe(200);
    expect(d.body).toMatch(/<html/);
  });

  it('unknown routes give the error shape', async () => {
    const r = await built.app.inject('/api/nope');
    expect(r.statusCode).toBe(404);
    expect(json<{ error: { code: string } }>(r).error.code).toBe('not_found');
  });

  it('MCP: initialize and list tools', async () => {
    const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
    const init = await built.app.inject({
      method: 'POST', url: '/mcp', headers,
      payload: { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1' } } },
    });
    expect(init.statusCode).toBe(200);
    expect(json<{ result: { serverInfo: { name: string } } }>(init).result.serverInfo.name).toBe('live-market-charts');
    const list = await built.app.inject({ method: 'POST', url: '/mcp', headers, payload: { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} } });
    expect(list.statusCode).toBe(200);
    const names = json<{ result: { tools: { name: string }[] } }>(list).result.tools.map((t) => t.name);
    for (const n of ['get_chart_state', 'get_candles', 'run_scenario', 'draw_on_chart', 'create_alert', 'list_markets']) expect(names).toContain(n);
    const call = await built.app.inject({
      method: 'POST', url: '/mcp', headers,
      payload: { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_chart_state', arguments: { symbol: 'BTC/USD', timeframe: '1m' } } },
    });
    const res = json<{ result: { content: { text: string }[] } }>(call).result;
    expect(JSON.parse(res.content[0].text).headline).toBeTypeOf('string');
  });
});
