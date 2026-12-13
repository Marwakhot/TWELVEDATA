// How the stop-loss and take-profit rules changed the outcome.
import type { ScenarioResult } from '../../api/types';
import { Ring } from './bits';
import { pct } from './format';

export function Rules({ r }: { r: ScenarioResult }) {
  if (!r.stopLoss && !r.takeProfit) return null;
  return (
    <section className="card scn-card rv" style={{ ['--d' as string]: '0.26s' }}>
      <h3>Your rules</h3>
      <div className="rules-grid">
        {r.stopLoss && (
          <div className="rule-stat">
            <Ring value={r.stopLoss.hitProbability} tone="down" />
            <div>
              <b>{pct(r.stopLoss.hitProbability)}</b>
              <span>chance the safety rule sells for you at −{r.input.stopLossPct}%</span>
            </div>
          </div>
        )}
        {r.takeProfit && (
          <div className="rule-stat">
            <Ring value={r.takeProfit.hitProbability} tone="up" />
            <div>
              <b>{pct(r.takeProfit.hitProbability)}</b>
              <span>chance you lock in +{r.input.takeProfitPct}%</span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
