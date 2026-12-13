import { describe, expect, it } from 'vitest';
import type { HistoryService } from '../src/market/HistoryService.js';
import { PracticeStore } from '../src/state/PracticeStore.js';
import { candlesFromCloses, randomWalk } from './helpers.js';

const candles = candlesFromCloses(randomWalk(1500, 11, 100, 0.4));
const fakeHistory = {
  getCandles: async () => ({ candles, hasMore: false, nextBefore: null, partial: false, source: 'memory' as const }),
  getRange: async (_s: string, _tf: string, from: number, to: number) => candles.filter((c) => c.t >= from && c.t < to),
} as unknown as HistoryService;

describe('practice mode', () => {
  it('start never leaks future candles', async () => {
    const store = new PracticeStore(fakeHistory, () => 0.5);
    const r = await store.start({ mode: 'random', symbol: 'BTC/USD', timeframe: '1m' });
    expect(r.context).toHaveLength(200);
    const session = store.get(r.sessionId);
    const startT = session.future[0].t;
    expect(r.context.every((c) => c.t < startT)).toBe(true);
    expect(JSON.stringify(r)).not.toContain(`"t":${startT}`);
    expect(r.totalSteps).toBe(session.future.length);
    expect(r.totalSteps).toBeGreaterThanOrEqual(300);
  });

  it('step reveals candles in order', async () => {
    const store = new PracticeStore(fakeHistory, () => 0.1);
    const r = await store.start({ mode: 'random' });
    const s = store.get(r.sessionId);
    const step = store.step(r.sessionId, 3);
    expect(step.candles.map((c) => c.t)).toEqual(s.future.slice(0, 3).map((c) => c.t));
    expect(step.cursor).toBe(3);
  });

  it('guess scoring is correct', async () => {
    const store = new PracticeStore(fakeHistory, () => 0.3);
    const r = await store.start({ mode: 'random' });
    const s = store.get(r.sessionId);
    const baseline = r.context[r.context.length - 1].c;
    const final = s.future[9].c;
    const right = final > baseline ? 'up' : 'down';
    const g = store.guess(r.sessionId, right, 10);
    expect(g.correct).toBe(true);
    expect(g.revealed).toHaveLength(10);
    expect(g.score).toBe(10);
    expect(g.streak).toBe(1);
    expect(g.explanation).toMatch(/guess was right/);
    const baseline2 = s.future[9].c;
    const final2 = s.future[14].c;
    const wrong = final2 > baseline2 ? 'down' : 'up';
    const g2 = store.guess(r.sessionId, wrong, 5);
    expect(g2.correct).toBe(false);
    expect(g2.streak).toBe(0);
    expect(g2.score).toBe(10);
  });

  it('story mode uses the preset dates', async () => {
    const store = new PracticeStore(
      {
        getRange: async (_s: string, _tf: string, from: number, to: number) => {
          const out = [];
          for (let t = from; t < to; t += 3_600_000) out.push({ t, o: 1, h: 1.1, l: 0.9, c: 1, v: null, n: 0, closed: true });
          return out;
        },
      } as unknown as HistoryService,
    );
    const r = await store.start({ mode: 'story', storyId: 'btc-ftx' });
    expect(r.symbol).toBe('BTC/USD');
    expect(r.story?.title).toBe('The FTX collapse');
    expect(r.context.every((c) => c.t < Date.parse('2022-11-06T00:00:00Z'))).toBe(true);
  });
});
