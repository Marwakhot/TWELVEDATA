// Scenario Lab service: gathers candles + FX, then runs the pure Monte Carlo engine.
import type { FastifyBaseLogger } from 'fastify';
import { assetName, quoteCurrency } from '../analysis/assets.js';
import { HORIZON_BAR_TF, ScenarioError, runScenario, type ScenarioResult } from '../analysis/scenario.js';
import { ApiError } from '../errors.js';
import type { ScenarioRequest } from '../schemas.js';
import type { HistoryService } from './HistoryService.js';
import type { RestClient } from './RestClient.js';

// Every exchange rate comes from the live provider: no hardcoded pegs, no assumed rates.
const FX_TTL = 6 * 3_600_000;

export class ScenarioService {
  private fxCache = new Map<string, { rate: number; at: number }>();

  constructor(
    private readonly history: HistoryService,
    private readonly rest: RestClient,
    private readonly defaultCurrency: string,
    private readonly log: FastifyBaseLogger,
  ) {}

  /** Units of `to` per 1 unit of `from`, from the live provider (cached 6h). Never guesses a rate. */
  async fx(from: string, to: string): Promise<{ rate: number; source: string; at: number }> {
    if (from === to) return { rate: 1, source: 'same currency', at: Date.now() };
    const k = `${from}/${to}`;
    const hit = this.fxCache.get(k);
    if (hit && Date.now() - hit.at < FX_TTL) return { rate: hit.rate, source: this.rest.source, at: hit.at };
    try {
      const rate = await this.rest.exchangeRate(from, to);
      const at = Date.now();
      this.fxCache.set(k, { rate, at });
      return { rate, source: this.rest.source, at };
    } catch (e) {
      this.log.warn({ pair: k, err: e instanceof Error ? e.message : String(e) }, 'fx lookup failed');
      throw new ApiError(503, 'fx_unavailable', `Couldn't get the live ${from}→${to} exchange rate right now.`, 'Try again shortly, or pick the asset\'s own currency.');
    }
  }

  async run(req: ScenarioRequest): Promise<ScenarioResult & { fxSource: string; fxAt: number }> {
    const currency = req.currency ?? this.defaultCurrency;
    const barTf = HORIZON_BAR_TF[req.horizon];
    const page = await this.history.getCandles(req.symbol, barTf, { limit: 501 });
    const closed = page.candles.filter((c) => c.closed).slice(-500);
    const quote = quoteCurrency(req.symbol);
    const fx = await this.fx(quote, currency);
    try {
      // DECISION: FX is held constant over the horizon, so outcome ratios don't depend on it; it sets position units.
      const result = runScenario(
        { ...req, currency, paths: req.paths ?? 2000 },
        { candles: closed, assetName: assetName(req.symbol), quoteCurrency: quote, fxRate: fx.rate, now: Date.now() },
      );
      return { ...result, fxSource: fx.source, fxAt: fx.at };
    } catch (e) {
      if (e instanceof ScenarioError) throw new ApiError(422, 'scenario_failed', e.message, 'Try another symbol or a shorter horizon.');
      throw e;
    }
  }
}
