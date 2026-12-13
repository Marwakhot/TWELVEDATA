// What-if card: drag a move and see the result with your rules applied.
import { useState } from 'react';
import type { ScenarioResult } from '../../api/types';
import { friendlyName } from '../../lib/format';
import { formatMoney } from '../../shared/analysis/format';
import { HORIZONS } from '../../store/useScenario';
import { Slider } from './controls';
import { afterMove, sgn, signedMoney } from './format';

export function WhatIf({ r }: { r: ScenarioResult }) {
  const [move, setMove] = useState(-10);
  const cur = r.input.currency;
  const amt = r.input.amount;
  const stop = r.input.stopLossPct ?? null;
  const { value, capped } = afterMove(amt, move, stop);
  const diff = value - amt;
  const tone = move === 0 ? 'flat' : diff > 0 ? 'up' : 'down';
  const lo = (r.outcomes.p5 / amt - 1) * 100;
  const hi = (r.outcomes.p95 / amt - 1) * 100;
  const horizon = HORIZONS.find((h) => h.value === r.input.horizon)?.label ?? '';
  const context =
    move < lo
      ? `A fall this big showed up in fewer than 1 in 20 of the futures above for ${horizon}. Rare, but it happens.`
      : move > hi
        ? `A rise this big showed up in fewer than 1 in 20 of the futures above for ${horizon}.`
        : `This is inside the usual range for ${horizon} (${sgn(lo)} to ${sgn(hi)}).`;
  return (
    <section className="card scn-card rv" style={{ ['--d' as string]: '0.24s' }} aria-labelledby="scn-whatif">
      <div className="card-h">
        <div>
          <h3 id="scn-whatif">What if it moves…</h3>
          <p className="hint">Pick a move and see what it does to your money. No dice, just the maths.</p>
        </div>
      </div>
      <div className="wi">
        <div className="wi-ctl">
          <Slider
            label={`If ${friendlyName(r.input.symbol)} ${move < 0 ? 'drops' : 'rises'} by`}
            value={move}
            min={-60}
            max={60}
            step={1}
            onChange={setMove}
            display={`${move > 0 ? '+' : move < 0 ? '−' : ''}${Math.abs(move)}%`}
          />
          <div className="chips" role="group" aria-label="Quick moves">
            {[-30, -10, -5, 5, 10, 30].map((m) => (
              <button key={m} type="button" className={`chip${m === move ? ' on' : ''}`} aria-pressed={m === move} onClick={() => setMove(m)}>
                {m > 0 ? '+' : '−'}
                {Math.abs(m)}%
              </button>
            ))}
          </div>
        </div>
        <div className={`wi-out ${tone}`} aria-live="polite">
          <span className="wi-lbl">Your {formatMoney(amt, cur)} becomes</span>
          <b className="wi-val">{formatMoney(value, cur)}</b>
          <span className="wi-diff">{signedMoney(diff, cur)}</span>
        </div>
      </div>
      <p className="wi-note">
        {capped && (
          <>
            Your safety rule sells at −{stop}% first, so you keep {formatMoney(value, cur)} (if the price jumps past it, you could get a bit less).{' '}
          </>
        )}
        {context}
      </p>
    </section>
  );
}
