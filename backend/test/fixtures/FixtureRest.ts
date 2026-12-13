// TEST FIXTURE ONLY: REST client serving deterministic made-up candles for offline tests. Never used by the app.
import { CATALOGUE, assetClassOf } from '../../src/analysis/assets.js';
import { TF_MS, bucketStart } from '../../src/analysis/time.js';
import type { AssetClass, Candle, Timeframe } from '../../src/types.js';
import type { RestClient, RestQuote, SymbolHit, TimeSeriesOpts } from '../../src/market/RestClient.js';
import { synthCandle, synthPrice } from './synthetic.js';

const FX: Record<string, number> = { USD: 1, AED: 3.6725, EUR: 0.95, GBP: 0.79, JPY: 152, CHF: 0.89, AUD: 1.56, SAR: 3.75 };

export class FixtureRest implements RestClient {
  readonly source = 'test-fixture' as const;
  calls = 0;

  constructor(private readonly clock: () => number = Date.now) {}

  async timeSeries(symbol: string, tf: Timeframe, opts: TimeSeriesOpts): Promise<Candle[]> {
    this.calls++;
    const now = this.clock();
    const tfMs = TF_MS[tf];
    const latestClosed = bucketStart(now, tf) - tfMs;
    const endLimit = opts.endMs !== undefined ? bucketStart(opts.endMs - 1, tf) : Infinity;
    let t = Math.min(latestClosed, endLimit);
    const out: Candle[] = [];
    const size = Math.max(1, Math.min(5000, Math.floor(opts.outputsize)));
    while (out.length < size) {
      if (opts.startMs !== undefined && t < opts.startMs) break;
      out.push(synthCandle(symbol, t, tfMs));
      t -= tfMs;
    }
    return out.reverse();
  }

  async quote(symbol: string): Promise<RestQuote> {
    this.calls++;
    const now = this.clock();
    const price = synthPrice(symbol, now);
    const prev = synthPrice(symbol, now - 86_400_000);
    return { symbol, price, prevClose: prev, changePct: ((price - prev) / prev) * 100, ts: now, isMarketOpen: true };
  }

  async symbolSearch(query: string): Promise<SymbolHit[]> {
    const q = query.trim().toLowerCase();
    return CATALOGUE.filter(
      (a) => a.symbol.toLowerCase().includes(q) || a.name.toLowerCase().includes(q) || a.aliases.some((x) => x.includes(q)),
    ).map((a) => ({ symbol: a.symbol, name: a.name, class: a.class }));
  }

  async exchangeRate(from: string, to: string): Promise<number> {
    if (from === to) return 1;
    const f = FX[from];
    const t = FX[to];
    if (f && t) return t / f;
    return 1;
  }

  async assetList(kind: AssetClass): Promise<SymbolHit[]> {
    return CATALOGUE.filter((a) => a.class === kind).map((a) => ({ symbol: a.symbol, name: a.name, class: assetClassOf(a.symbol) }));
  }

  canSpend(): boolean {
    return true;
  }

  state() {
    return { source: this.source, limiter: null, calls: this.calls };
  }

  close() {}
}
