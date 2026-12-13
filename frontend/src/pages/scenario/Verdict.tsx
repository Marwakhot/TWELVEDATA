// The headline card: what usually happens, in one sentence and three numbers.
import { IconEqual, IconTrendingDown, IconTrendingUp } from '@tabler/icons-react';
import type { ScenarioResult } from '../../api/types';
import { Money, Ring } from './bits';
import { signedMoney } from './format';
import { useCountUp } from './hooks';

export function Verdict({ r }: { r: ScenarioResult }) {
  const cur = r.input.currency;
  const amt = r.input.amount;
  const o = r.outcomes;
  const diff = o.p50 - amt;
  const chance = useCountUp(o.probProfit * 100);
  const tone = Math.abs(diff) < amt * 0.001 ? 'flat' : diff > 0 ? 'up' : 'down';
  const ToneIcon = tone === 'up' ? IconTrendingUp : tone === 'down' ? IconTrendingDown : IconEqual;
  return (
    <section className="scn-band rv" style={{ ['--d' as string]: '0.05s' }} aria-labelledby="scn-verdict">
      <div className="scn-band-top">
        <span className="scn-kick">The short answer</span>
        {r.feed === 'live' ? (
          <span className="scn-live">
            <i /> updating live
          </span>
        ) : (
          <span className="scn-live off" title="Live prices aren't arriving for this asset, so the result won't change until they do.">
            {r.feed === 'closed' ? 'market closed: based on the last real prices' : 'not updating: no live prices right now'}
          </span>
        )}
      </div>
      <h2 id="scn-verdict" className="scn-headline">
        {r.headline}
      </h2>
      <div className="scn-stats">
        <div className="scn-stat main">
          <small>Typical result</small>
          <b>
            <Money value={o.p50} currency={cur} />
          </b>
          <span className={`scn-delta ${tone}`}>
            <ToneIcon size={14} aria-hidden="true" /> {signedMoney(diff, cur)} ({((diff / amt) * 100).toFixed(1)}%)
          </span>
        </div>
        <div className="scn-stat">
          <small>Chance you end up ahead</small>
          <b className="scn-stat-ring">
            <Ring value={o.probProfit} tone={o.probProfit >= 0.5 ? 'up' : 'down'} />
            {Math.round(chance)}%
          </b>
          <span className="scn-sub">{Math.round(o.probLoss * 100)}% chance of a loss</span>
        </div>
        <div className="scn-stat">
          <small>Good case</small>
          <b className="up">
            <Money value={o.p90} currency={cur} />
          </b>
          <span className="scn-sub">1 in 10 futures did better</span>
        </div>
        <div className="scn-stat">
          <small>Bad case</small>
          <b className="down">
            <Money value={o.p10} currency={cur} />
          </b>
          <span className="scn-sub">1 in 10 futures did worse</span>
        </div>
      </div>
    </section>
  );
}
