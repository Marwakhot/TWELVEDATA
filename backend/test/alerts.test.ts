import { describe, expect, it } from 'vitest';
import { Bus } from '../src/bus.js';
import { AlertStore } from '../src/state/AlertStore.js';
import { DrawingStore } from '../src/state/DrawingStore.js';
import { AlertParseError, parseAlertText } from '../src/state/alertParser.js';
import type { Tick } from '../src/types.js';

describe('natural-language alert parser', () => {
  it('"tell me if bitcoin drops below 95k"', () => {
    expect(parseAlertText('tell me if bitcoin drops below 95k')).toEqual({ kind: 'price', symbol: 'BTC/USD', op: 'below', price: 95_000 });
  });
  it('"alert when ETH goes above 4,000"', () => {
    expect(parseAlertText('alert when ETH goes above 4,000')).toEqual({ kind: 'price', symbol: 'ETH/USD', op: 'above', price: 4_000 });
  });
  it('"rsi over 70 on btc"', () => {
    expect(parseAlertText('rsi over 70 on btc')).toMatchObject({ kind: 'indicator', symbol: 'BTC/USD', indicator: 'rsi', period: 14, op: 'above', threshold: 70 });
  });
  it('aliases, explicit pairs, m suffix, crosses', () => {
    expect(parseAlertText('gold crosses 2,700')).toMatchObject({ symbol: 'XAU/USD', op: 'cross', price: 2700 });
    expect(parseAlertText('notify me when SOL/USD falls under 180.5')).toMatchObject({ symbol: 'SOL/USD', op: 'below', price: 180.5 });
    expect(parseAlertText('BTC above 1.2m')).toMatchObject({ price: 1_200_000, op: 'above' });
    expect(parseAlertText('ping me if ethereum drops to $3,000')).toMatchObject({ symbol: 'ETH/USD', op: 'below', price: 3000 });
  });
  it('helpful errors', () => {
    expect(() => parseAlertText('hello there')).toThrow(AlertParseError);
    try {
      parseAlertText('something vague');
    } catch (e) {
      expect((e as AlertParseError).examples.length).toBeGreaterThan(2);
    }
  });
});

describe('AlertStore', () => {
  function setup() {
    const bus = new Bus();
    const drawings = new DrawingStore(bus, () => undefined);
    const refs = new Map<string, number>();
    const store = new AlertStore({
      bus,
      drawings,
      indicatorNow: () => null,
      acquire: (s) => refs.set(s, (refs.get(s) ?? 0) + 1),
      release: (s) => refs.set(s, (refs.get(s) ?? 0) - 1),
      ensureSeeded: async () => true,
    });
    const fired: string[] = [];
    bus.on('alert:triggered', (e) => fired.push(e.message));
    const tick = (price: number): Tick => ({ symbol: 'BTC/USD', price, ts: Date.now(), receivedAt: Date.now(), source: 'live' });
    return { bus, drawings, store, fired, refs, tick };
  }

  it('fires once on a cross, then disarms', () => {
    const { store, fired, refs, tick } = setup();
    const a = store.createParsed({ kind: 'price', symbol: 'BTC/USD', op: 'cross', price: 100 });
    expect(refs.get('BTC/USD')).toBe(1);
    store.onTick(tick(99));
    expect(fired).toHaveLength(0);
    store.onTick(tick(101));
    expect(fired).toHaveLength(1);
    expect(fired[0]).toMatch(/crossed above \$100\.00/);
    store.onTick(tick(99));
    store.onTick(tick(101));
    expect(fired).toHaveLength(1);
    expect(store.get(a.id)!.active).toBe(false);
    expect(refs.get('BTC/USD')).toBe(0);
  });

  it('natural-language "below" fires when price drops below', () => {
    const { store, fired, tick } = setup();
    store.createFromText('tell me if bitcoin drops below 95k');
    store.onTick(tick(96_000));
    expect(fired).toHaveLength(0);
    store.onTick(tick(94_999));
    expect(fired).toHaveLength(1);
  });

  it('drawing alerts fire once on a level cross', () => {
    const { drawings, fired, tick, store } = setup();
    const d = drawings.create({
      symbol: 'BTC/USD', kind: 'level', points: [{ t: 0, p: 100 }],
      author: { type: 'agent', name: 'bot' }, alert: { enabled: true, direction: 'cross' },
    });
    store.onTick(tick(99));
    store.onTick(tick(101));
    store.onTick(tick(99));
    expect(fired).toHaveLength(1);
    expect(drawings.get(d.id)!.alert!.triggeredAt).toBeTypeOf('number');
  });
});
