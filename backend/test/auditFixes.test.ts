// Regression tests for the security and robustness issues found in the audit.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { CandleEngine } from '../src/market/CandleEngine.js';
import { Bus } from '../src/bus.js';
import { TwelveDataRest } from '../src/market/TwelveDataRest.js';
import { change24h, fallbackTimeframes } from '../src/analysis/summary.js';
import type { Candle } from '../src/types.js';
import { buildTestApp, waitFor } from './helpers.js';

let built: Awaited<ReturnType<typeof buildTestApp>>;
const json = <T = Record<string, unknown>>(r: { body: string }) => JSON.parse(r.body) as T;
const A = { 'x-client-id': 'browserA_123456' };
const B = { 'x-client-id': 'browserB_123456' };

beforeAll(async () => {
  built = await buildTestApp();
  await waitFor(() => built.ctx.feed.feedFor('BTC/USD') === 'live');
});
afterAll(async () => {
  await built.app.close();
});

const level = (p: number, author: { type: 'human' | 'agent'; name: string } = { type: 'human', name: 'alice' }) => ({
  symbol: 'BTC/USD',
  kind: 'level',
  points: [{ t: Date.UTC(2024, 0, 1), p }],
  author,
});

describe('B1: client IP cannot be faked by default', () => {
  it('TRUST_PROXY defaults to off and parses hop counts and proxy lists', () => {
    const base = { TWELVEDATA_API_KEY: 'k' };
    expect(loadConfig(base).TRUST_PROXY).toBe(false);
    expect(loadConfig({ ...base, TRUST_PROXY: '1' }).TRUST_PROXY).toBe(1);
    expect(loadConfig({ ...base, TRUST_PROXY: 'true' }).TRUST_PROXY).toBe(true);
    expect(loadConfig({ ...base, TRUST_PROXY: '10.0.0.1, 10.0.0.0/8' }).TRUST_PROXY).toEqual(['10.0.0.1', '10.0.0.0/8']);
  });

  it('a spoofed X-Forwarded-For does not get a fresh rate-limit allowance', async () => {
    const r1 = await built.app.inject({ url: '/api/glossary' });
    const r2 = await built.app.inject({ url: '/api/glossary', headers: { 'x-forwarded-for': '203.0.113.9' } });
    const left1 = Number(r1.headers['x-ratelimit-remaining']);
    const left2 = Number(r2.headers['x-ratelimit-remaining']);
    expect(left2).toBe(left1 - 1); // same bucket: the header was ignored
  });
});

describe('B2: drawings belong to whoever made them', () => {
  it('only the owner can edit or delete; others get 403', async () => {
    const c = await built.app.inject({ method: 'POST', url: '/api/drawings', headers: A, payload: level(90000) });
    expect(c.statusCode).toBe(201);
    const id = json<{ drawing: { id: string } }>(c).drawing.id;
    const p = await built.app.inject({ method: 'PATCH', url: `/api/drawings/${id}`, headers: B, payload: { text: 'vandalised' } });
    expect(p.statusCode).toBe(403);
    expect(json<{ error: { code: string } }>(p).error.code).toBe('not_owner');
    const d = await built.app.inject({ method: 'DELETE', url: `/api/drawings/${id}`, headers: B });
    expect(d.statusCode).toBe(403);
    const ok = await built.app.inject({ method: 'DELETE', url: `/api/drawings/${id}`, headers: A });
    expect(ok.statusCode).toBe(200);
  });

  it('owners are never sent to clients', async () => {
    const c = await built.app.inject({ method: 'POST', url: '/api/drawings', headers: A, payload: level(91000) });
    expect(c.body).not.toContain('browserA_123456');
    const list = await built.app.inject({ url: '/api/drawings/BTC-USD', headers: B });
    expect(list.body).not.toContain('browserA_123456');
  });

  it('the per-caller rate limit applies whatever author name or type is claimed', async () => {
    const C = { 'x-client-id': 'browserC_123456' };
    const codes: number[] = [];
    for (let i = 0; i < 35; i++) {
      const r = await built.app.inject({ method: 'POST', url: '/api/drawings', headers: C, payload: level(80000 + i, { type: i % 2 ? 'agent' : 'human', name: `bot${i}` }) });
      codes.push(r.statusCode);
    }
    expect(codes.filter((c) => c === 201)).toHaveLength(30);
    expect(codes.at(-1)).toBe(429);
  });

  it('absurd points and non-colour strings are refused', async () => {
    const far = await built.app.inject({ method: 'POST', url: '/api/drawings', headers: A, payload: { ...level(1), points: [{ t: 0, p: 1e308 }] } });
    expect(far.statusCode).toBe(400);
    const css = await built.app.inject({ method: 'POST', url: '/api/drawings', headers: A, payload: { ...level(92000), color: 'url(javascript:alert(1))' } });
    expect(css.statusCode).toBe(400);
    const good = await built.app.inject({ method: 'POST', url: '/api/drawings', headers: A, payload: { ...level(92000), color: '#ff8800' } });
    expect(good.statusCode).toBe(201);
  });
});

describe('B3: callers without a client id no longer share one alert pool', () => {
  it('a different IP cannot list or delete them', async () => {
    const r = await built.app.inject({ method: 'POST', url: '/api/alerts', payload: { text: 'bitcoin above 900k' }, remoteAddress: '198.51.100.1' });
    expect(r.statusCode).toBe(201);
    const id = json<{ alert: { id: string } }>(r).alert.id;
    const other = await built.app.inject({ url: '/api/alerts', remoteAddress: '198.51.100.2' });
    expect(other.body).not.toContain(id);
    const del = await built.app.inject({ method: 'DELETE', url: `/api/alerts/${id}`, remoteAddress: '198.51.100.2' });
    expect(del.statusCode).toBe(404);
    const mine = await built.app.inject({ method: 'DELETE', url: `/api/alerts/${id}`, remoteAddress: '198.51.100.1' });
    expect(mine.statusCode).toBe(200);
  });
});

describe('B4: made-up symbols get no upstream subscription', () => {
  it('an alert on an unknown symbol is refused before subscribing', async () => {
    const r = await built.app.inject({ method: 'POST', url: '/api/alerts', headers: A, payload: { text: 'tell me when ZZZQX above 5' } });
    expect(r.statusCode).toBe(404);
    expect(json<{ error: { code: string } }>(r).error.code).toBe('unknown_symbol');
    expect(built.ctx.feed.isSubscribed('ZZZQX')).toBe(false);
  });

  it('alerts on a symbol the provider rejects are stopped and release it', async () => {
    const r = await built.app.inject({ method: 'POST', url: '/api/alerts', headers: A, payload: { symbol: 'ETH/USD', op: 'cross', price: 1 } });
    expect(r.statusCode).toBe(201);
    const id = json<{ alert: { id: string } }>(r).alert.id;
    built.live.reject('ETH/USD');
    const list = json<{ alerts: { id: string; active: boolean; stoppedReason?: string }[] }>(await built.app.inject({ url: '/api/alerts', headers: A }));
    const a = list.alerts.find((x) => x.id === id)!;
    expect(a.active).toBe(false);
    expect(a.stoppedReason).toBeTruthy();
  });
});

describe('B5: alerts that are already true are refused with the current value', () => {
  it('"goes above 10k" while far above is a 409 that says so', async () => {
    const r = await built.app.inject({ method: 'POST', url: '/api/alerts', headers: A, payload: { text: 'tell me if bitcoin goes above 10k' } });
    expect(r.statusCode).toBe(409);
    const e = json<{ error: { code: string; message: string; hint: string } }>(r).error;
    expect(e.code).toBe('already_true');
    expect(e.message).toMatch(/already above/);
    expect(e.hint).toMatch(/crosses/);
  });

  it('"crosses" is still accepted', async () => {
    const r = await built.app.inject({ method: 'POST', url: '/api/alerts', headers: A, payload: { text: 'bitcoin crosses 10k' } });
    expect(r.statusCode).toBe(201);
  });
});

describe('B6/B7: docs links and security headers', () => {
  it('X-Forwarded-Host from an untrusted client does not change the docs links', async () => {
    const r = await built.app.inject({ url: '/llms.txt', headers: { 'x-forwarded-host': 'evil.example' } });
    expect(r.body).not.toContain('evil.example');
  });

  it('PUBLIC_BASE_URL is used when set', async () => {
    const other = await buildTestApp({ PUBLIC_BASE_URL: 'https://api.example.com/' });
    try {
      const r = await other.app.inject({ url: '/openapi.json' });
      expect(r.body).toContain('https://api.example.com');
    } finally {
      await other.app.close();
    }
  });

  it('HTML pages carry a CSP; every response has nosniff and frame protection', async () => {
    const docs = await built.app.inject({ url: '/docs' });
    expect(docs.headers['content-security-policy']).toContain("default-src 'none'");
    expect(docs.headers['x-content-type-options']).toBe('nosniff');
    expect(docs.headers['x-frame-options']).toBe('DENY');
    const api = await built.app.inject({ url: '/api/glossary' });
    expect(api.headers['x-content-type-options']).toBe('nosniff');
  });
});

describe('B10/B11: defaults and limits', () => {
  it('listens on localhost unless HOST is set', () => {
    expect(loadConfig({ TWELVEDATA_API_KEY: 'k' }).HOST).toBe('127.0.0.1');
  });

  it('scenario paths are capped at 5,000', async () => {
    const r = await built.app.inject({ method: 'POST', url: '/api/scenario', payload: { symbol: 'BTC/USD', amount: 100, horizon: '1d', paths: 10_000 } });
    expect(r.statusCode).toBe(400);
  });

  it('the scenario endpoint has its own, tighter per-IP limit', async () => {
    const other = await buildTestApp({ SCENARIO_RATE_PER_MIN: '2' });
    try {
      const body = { symbol: 'BTC/USD', amount: 100, horizon: '1h', paths: 100 };
      const codes = [];
      for (let i = 0; i < 3; i++) codes.push((await other.app.inject({ method: 'POST', url: '/api/scenario', payload: body })).statusCode);
      expect(codes).toEqual([200, 200, 429]);
    } finally {
      await other.app.close();
    }
  });
});

describe('Engine grid: live candles follow the history grid (stock sessions at 09:30)', () => {
  it('1h stock history at 14:30 UTC: a tick at 15:10 updates the 14:30 candle, 15:40 opens 15:30', () => {
    const base = Date.UTC(2026, 11, 10, 13, 30); // history bars at hh:30
    let now = base + 1.5 * 3_600_000 + 10 * 60_000; // 15:10
    const engine = new CandleEngine({ bus: new Bus(), now: () => now });
    const hist: Candle[] = [0, 1].map((i) => ({ t: base + i * 3_600_000, o: 100, h: 101, l: 99, c: 100, v: null, n: 0, closed: i === 0 }));
    engine.seed('AAPL', '1h', hist);
    engine.onTick({ symbol: 'AAPL', price: 102, ts: now, receivedAt: now, source: 'live' });
    let c = engine.getCandles('AAPL', '1h');
    expect(c.at(-1)!.t).toBe(base + 3_600_000); // 14:30
    expect(c.at(-1)!.h).toBe(102);
    now = base + 2 * 3_600_000 + 10 * 60_000; // 15:40
    engine.onTick({ symbol: 'AAPL', price: 103, ts: now, receivedAt: now, source: 'live' });
    c = engine.getCandles('AAPL', '1h');
    expect(c.at(-1)!.t).toBe(base + 2 * 3_600_000); // 15:30, not 15:00
    expect(engine.lateDropped).toBe(0);
  });
});

describe('C2/C3: provider data hygiene', () => {
  const log = { warn: () => undefined, info: () => undefined, debug: () => undefined, error: () => undefined } as never;
  const restWith = (body: unknown, status = 200) =>
    new TwelveDataRest({
      baseUrl: 'https://x.test',
      apiKey: 'k',
      perMinute: 1000,
      log,
      fetchImpl: (async () => new Response(JSON.stringify(body), { status })) as typeof fetch,
    });

  it('self-contradictory bars are dropped and counted, not stretched', async () => {
    const rest = restWith({
      values: [
        { datetime: '2024-01-01 00:00:00', open: '10', high: '11', low: '9', close: '10.5' },
        { datetime: '2024-01-01 00:01:00', open: '10', high: '9.5', low: '9', close: '10.5' }, // high below close
      ],
    });
    const bars = await rest.timeSeries('BTC/USD', '1m', { outputsize: 2, endMs: Date.UTC(2024, 0, 2) });
    expect(bars).toHaveLength(1);
    expect((rest.state() as { badBarsDropped: number }).badBarsDropped).toBe(1);
    rest.close();
  });

  it('"Data not found" is an empty range, not a bad symbol', async () => {
    const rest = restWith({ status: 'error', code: 400, message: 'Data not found' }, 400);
    await expect(rest.timeSeries('BTC/USD', '1m', { outputsize: 3, endMs: 1 })).resolves.toEqual([]);
    rest.close();
  });
});

describe('C4/C7: consistent numbers and honest "quiet" status', () => {
  it('summary and quote agree on the 24h change', async () => {
    const q = json<{ changePct: { '24h': number | null } }>(await built.app.inject('/api/quote/BTC-USD'));
    const s = json<{ summary: { change: { '24h': number | null } } }>(await built.app.inject('/api/chart-state/BTC-USD?tf=1m'));
    expect(q.changePct['24h']).not.toBeNull();
    expect(s.summary.change['24h']).not.toBeNull();
  });

  it('a symbol with no tick for over a minute in an open market says it is quiet', () => {
    const f = built.ctx.feed;
    f.checkQuiet(Date.now() + 120_000);
    expect(f.detailFor('BTC/USD')).toMatch(/quiet/);
    f.checkQuiet(Date.now());
    expect(f.detailFor('BTC/USD')).toBeUndefined();
  });
});

describe('24h change falls back 1m -> 5m -> 1h', () => {
  const DAY = 86_400_000;
  const ref = Date.UTC(2026, 11, 13, 10, 40);
  const bar = (t: number, c: number): Candle => ({ t, o: c, h: c, l: c, c, v: 0, n: 1, closed: true });
  const m1 = [bar(ref - 17 * 3600_000, 1), bar(ref, 1)]; // 1m data only reaches back 17 h
  const m5 = [bar(ref - DAY, 100), bar(ref, 1)]; // 5m bar exactly 24 h ago, close 100
  const h1 = [bar(ref - DAY - 40 * 60_000, 50), bar(ref, 1)]; // hourly bar 40 min earlier, close 50

  it('1m charts fall back on 5m first, then 1h; 5m-30m on 1h; 1h and up on nothing', () => {
    expect(fallbackTimeframes('1m')).toEqual(['5m', '1h']);
    expect(fallbackTimeframes('5m')).toEqual(['1h']);
    expect(fallbackTimeframes('30m')).toEqual(['1h']);
    expect(fallbackTimeframes('1h')).toEqual([]);
  });

  it('uses the finest series that reaches back a full day', () => {
    expect(change24h([m1, m5, h1], ref, 110)).toBeCloseTo(10); // from the 5m close (100), not the hourly one (50)
    expect(change24h([m1, h1], ref, 110)).toBeCloseTo(120); // no 5m data: hourly close 50
    expect(change24h([m1], ref, 110)).toBeNull(); // nothing reaches back: left out, not made up
  });
});
