import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import type { BuiltApp } from '../src/app.js';
import { MAX_SUBS_PER_SESSION } from '../src/realtime/ClientHub.js';
import { buildTestApp, waitFor } from './helpers.js';

let built: BuiltApp;
let port: number;

beforeAll(async () => {
  built = await buildTestApp();
  await built.app.listen({ port: 0, host: '127.0.0.1' });
  port = (built.app.server.address() as AddressInfo).port;
});

afterAll(async () => {
  await built.app.close();
});

function connect(): Promise<{ ws: WebSocket; messages: Record<string, any>[] }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const messages: Record<string, any>[] = [];
    ws.on('message', (d) => messages.push(JSON.parse(d.toString())));
    ws.on('open', () => resolve({ ws, messages }));
    ws.on('error', reject);
  });
}

describe('browser WebSocket', () => {
  it('subscribe → snapshot first, then live candle and tick updates', async () => {
    const { ws, messages } = await connect();
    ws.send(JSON.stringify({ type: 'subscribe', symbol: 'BTC/USD', tf: '1m', indicators: 'ema:20,rsi:14' }));
    const snap = await waitFor(() => messages.find((m) => m.type === 'snapshot'));
    expect(snap.candles.length).toBeGreaterThan(100);
    expect(snap.indicators['rsi:14'].points.length).toBe(snap.candles.length);
    expect(snap.summary.headline).toBeTypeOf('string');
    const snapIdx = messages.indexOf(snap);
    const candle = await waitFor(() => messages.slice(snapIdx + 1).find((m) => m.type === 'candle'));
    expect(candle.symbol).toBe('BTC/USD');
    expect(candle.indicators).toHaveProperty('rsi:14');
    const tick = await waitFor(() => messages.find((m) => m.type === 'tick'));
    expect(tick.sentAt).toBeGreaterThanOrEqual(tick.receivedAt);
    // nothing for the symbol was sent before the snapshot
    expect(messages.slice(0, snapIdx).some((m) => m.type === 'candle' || m.type === 'tick')).toBe(false);

    ws.send(JSON.stringify({ type: 'ping', clientTs: 123 }));
    const pong = await waitFor(() => messages.find((m) => m.type === 'pong'));
    expect(pong.clientTs).toBe(123);
    ws.close();
  });

  it('coalesces candle messages to at most one per 50 ms per symbol/tf', async () => {
    const { ws, messages } = await connect();
    ws.send(JSON.stringify({ type: 'subscribe', symbol: 'BTC/USD', tf: '1m' }));
    await waitFor(() => messages.find((m) => m.type === 'snapshot'));
    const start = messages.length;
    await new Promise((r) => setTimeout(r, 1000));
    const candles = messages.slice(start).filter((m) => m.type === 'candle');
    expect(candles.length).toBeGreaterThan(0);
    expect(candles.length).toBeLessThanOrEqual(25); // ~20 per second max (+ slack)
    ws.close();
  });

  it('an agent POST /api/drawings reaches the browser as drawing:upsert', async () => {
    const { ws, messages } = await connect();
    ws.send(JSON.stringify({ type: 'subscribe', symbol: 'BTC/USD', tf: '1m' }));
    await waitFor(() => messages.find((m) => m.type === 'snapshot'));
    const started = Date.now();
    const r = await built.app.inject({
      method: 'POST',
      url: '/api/drawings',
      payload: { symbol: 'BTC/USD', kind: 'note', points: [{ t: Date.now(), p: 97000 }], text: 'hello from an agent', author: { type: 'agent', name: 'bot' } },
    });
    expect(r.statusCode).toBe(201);
    const up = await waitFor(() => messages.find((m) => m.type === 'drawing:upsert' && m.drawing.text === 'hello from an agent'));
    expect(up.drawing.author).toEqual({ type: 'agent', name: 'bot' });
    expect(Date.now() - started).toBeLessThan(1000);
    ws.close();
  });

  it('caps subscriptions per connection, even when they all arrive in one burst', async () => {
    const { ws, messages } = await connect();
    const tfs = ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w'];
    // 4 symbols x 8 timeframes = 32 different charts, sent back-to-back without waiting.
    for (const symbol of ['BTC/USD', 'ETH/USD', 'SOL/USD', 'EUR/USD']) {
      for (const tf of tfs) ws.send(JSON.stringify({ type: 'subscribe', symbol, tf }));
    }
    await waitFor(() => messages.filter((m) => m.type === 'snapshot').length + messages.filter((m) => m.type === 'error').length >= 32, 15000);
    await new Promise((r) => setTimeout(r, 200)); // nothing extra may trickle in
    expect(messages.filter((m) => m.type === 'snapshot').length).toBe(MAX_SUBS_PER_SESSION);
    const errors = messages.filter((m) => m.type === 'error');
    expect(errors.length).toBe(2);
    expect(errors.every((m) => m.code === 'too_many_subscriptions')).toBe(true);
    // the same chart twice is not a new subscription
    const before = messages.length;
    ws.send(JSON.stringify({ type: 'subscribe', symbol: 'BTC/USD', tf: '1m' }));
    await waitFor(() => messages.slice(before).find((m) => m.type === 'snapshot'));
    expect(messages.slice(before).some((m) => m.type === 'error')).toBe(false);
    ws.close();
  }, 20000);

  it('rejects malformed messages with an error', async () => {
    const { ws, messages } = await connect();
    ws.send('not json');
    ws.send(JSON.stringify({ type: 'subscribe', symbol: 'BTC/USD', tf: '9m' }));
    await waitFor(() => messages.filter((m) => m.type === 'error').length >= 2);
    ws.close();
  });
});

describe('SSE stream for agents', () => {
  it('sends a snapshot, then drawing events', async () => {
    const chunks: string[] = [];
    const req = http.get(`http://127.0.0.1:${port}/api/stream?symbols=BTC/USD&tf=1m&include=candles,summary,events,drawings,alerts`);
    const res = await new Promise<http.IncomingMessage>((resolve) => req.on('response', resolve));
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/event-stream/);
    res.setEncoding('utf8');
    res.on('data', (d: string) => chunks.push(d));
    await waitFor(() => chunks.join('').includes('event: snapshot'));
    await built.app.inject({
      method: 'POST',
      url: '/api/drawings',
      payload: { symbol: 'BTC/USD', kind: 'note', points: [{ t: Date.now(), p: 97000 }], text: 'sse-check', author: { type: 'agent', name: 'bot' } },
    });
    await waitFor(() => /id: \d+\nevent: drawing\ndata: .*sse-check/.test(chunks.join('')));
    await waitFor(() => chunks.join('').includes('event: candle'), 5000);
    const text = chunks.join('');
    expect(text.indexOf('event: snapshot')).toBeLessThan(text.indexOf('event: drawing'));
    req.destroy();
  });

  it('resumes events with Last-Event-ID', async () => {
    const r = await built.app.inject({
      method: 'POST',
      url: '/api/drawings',
      payload: { symbol: 'BTC/USD', kind: 'note', points: [{ t: Date.now(), p: 97000 }], text: 'missed-while-away', author: { type: 'agent', name: 'bot' } },
    });
    expect(r.statusCode).toBe(201);
    const chunks: string[] = [];
    const req = http.get(`http://127.0.0.1:${port}/api/stream?symbols=BTC/USD&tf=1m&include=drawings`, { headers: { 'last-event-id': '0' } });
    const res = await new Promise<http.IncomingMessage>((resolve) => req.on('response', resolve));
    res.setEncoding('utf8');
    res.on('data', (d: string) => chunks.push(d));
    await waitFor(() => chunks.join('').includes('missed-while-away'));
    expect(chunks.join('')).not.toContain('event: candle');
    req.destroy();
  });
});
