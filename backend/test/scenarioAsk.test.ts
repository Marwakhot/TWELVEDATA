import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildTestApp } from './helpers.js';

const OR_URL = 'https://openrouter.test/chat';

/** Fake OpenRouter: answers with a set_scenario tool call carrying `args`. */
function stubModel(args: unknown, status = 200) {
  const real = globalThis.fetch;
  const spy = vi.fn(async (url: unknown, init?: RequestInit) => {
    if (String(url) !== OR_URL) return real(url as string, init);
    const body = { choices: [{ message: { tool_calls: [{ function: { name: 'set_scenario', arguments: JSON.stringify(args) } }] } }] };
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  });
  vi.stubGlobal('fetch', spy);
  return spy;
}

afterEach(() => vi.unstubAllGlobals());

describe('POST /api/scenario/ask', () => {
  it('is off without a key', async () => {
    const t = await buildTestApp();
    try {
      expect((await t.app.inject({ url: '/api/scenario/ask' })).json()).toEqual({ enabled: false });
      const r = await t.app.inject({ method: 'POST', url: '/api/scenario/ask', payload: { text: '1000 in bitcoin for a week' } });
      expect(r.statusCode).toBe(503);
      expect(r.json().error.code).toBe('ask_unavailable');
    } finally {
      await t.app.close();
    }
  });

  it('turns a sentence into checked settings, resolving the asset with our own search', async () => {
    const spy = stubModel({ asset: 'bitcoin', amount: 5000, currency: 'aed', horizon: '1m', stopLossPct: 10, understood: true });
    const t = await buildTestApp({ OPENROUTER_API_KEY: 'k', OPENROUTER_URL: OR_URL });
    try {
      expect((await t.app.inject({ url: '/api/scenario/ask' })).json()).toEqual({ enabled: true });
      const r = await t.app.inject({ method: 'POST', url: '/api/scenario/ask', payload: { text: '5k dirhams in bitcoin for a month, sell if it drops 10%' } });
      expect(r.statusCode).toBe(200);
      expect(r.json().params).toEqual({ symbol: 'BTC/USD', amount: 5000, currency: 'AED', horizon: '1m', stopLossPct: 10 });
      const sent = JSON.parse(String((spy.mock.calls.find((c) => String(c[0]) === OR_URL)![1] as RequestInit).body));
      expect(sent.tool_choice.function.name).toBe('set_scenario');
      // The settings run through the normal simulation.
      const run = await t.app.inject({ method: 'POST', url: '/api/scenario', payload: { ...r.json().params, paths: 200 } });
      expect(run.statusCode).toBe(200);
    } finally {
      await t.app.close();
    }
  });

  it('rejects out-of-range or off-topic answers instead of guessing', async () => {
    stubModel({ horizon: '10y', understood: true });
    const t = await buildTestApp({ OPENROUTER_API_KEY: 'k', OPENROUTER_URL: OR_URL });
    try {
      const bad = await t.app.inject({ method: 'POST', url: '/api/scenario/ask', payload: { text: 'bitcoin for ten years' } });
      expect(bad.statusCode).toBe(422);
      stubModel({ understood: false });
      const off = await t.app.inject({ method: 'POST', url: '/api/scenario/ask', payload: { text: 'what is the weather' } });
      expect(off.statusCode).toBe(422);
      expect(off.json().error.code).toBe('not_understood');
    } finally {
      await t.app.close();
    }
  });

  it('reports a model outage as a friendly 502', async () => {
    stubModel({}, 500);
    const t = await buildTestApp({ OPENROUTER_API_KEY: 'k', OPENROUTER_URL: OR_URL });
    try {
      const r = await t.app.inject({ method: 'POST', url: '/api/scenario/ask', payload: { text: '1000 in bitcoin' } });
      expect(r.statusCode).toBe(502);
      expect(r.json().error.code).toBe('ask_failed');
    } finally {
      await t.app.close();
    }
  });
});
