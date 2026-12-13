// Left column: build the "what if" (asset, amount, horizon, rules).
import { IconDice5, IconShieldCheck, IconTargetArrow } from '@tabler/icons-react';
import { friendlyName } from '../../lib/format';
import { useMarket } from '../../store/useMarket';
import { CURRENCIES, HORIZONS, useScenario } from '../../store/useScenario';
import { RuleBox, Slider } from './controls';
import { bumpyWord } from './format';

export function BuildCard() {
  const sc = useScenario();
  const chartSymbol = useMarket((s) => s.symbol);
  const watchlist = useMarket((s) => s.watchlist);
  const symbol = sc.symbol ?? chartSymbol;
  const options = [...new Set([chartSymbol, symbol, ...watchlist.map((w) => w.symbol)])].slice(0, 9);

  return (
    <aside className="card scn-build rv" aria-labelledby="scn-build-h">
      <h3 id="scn-build-h">Build your own</h3>
      <p className="hint">Change anything and the answer updates. The dice stay the same, so you see the effect of your change.</p>

      <div className="field">
        <span className="field-lbl">If I put in</span>
        <div className="amount-row">
          <div className="seg" role="group" aria-label="Currency">
            {CURRENCIES.map((c) => (
              <button key={c} type="button" aria-pressed={sc.currency === c} onClick={() => sc.set({ currency: c })}>
                {c}
              </button>
            ))}
          </div>
          <input
            className={`amount-input${sc.amountError ? ' invalid' : ''}`}
            inputMode="decimal"
            value={sc.amount}
            onChange={(e) => sc.set({ amount: e.target.value })}
            aria-label="Amount"
            aria-invalid={!!sc.amountError}
          />
        </div>
        <div className="quick-amts">
          {[100, 1000, 10000].map((a) => (
            <button key={a} type="button" className="chip" onClick={() => sc.set({ amount: String(a) })}>
              {a.toLocaleString('en-US')}
            </button>
          ))}
        </div>
        {sc.amountError && (
          <div className="error-line" role="alert">
            {sc.amountError}
          </div>
        )}
      </div>

      <div className="field">
        <span className="field-lbl">Into</span>
        <div className="chips" role="group" aria-label="Asset">
          {options.map((s) => (
            <button
              key={s}
              type="button"
              className={`chip${s === symbol ? ' on' : ''}`}
              aria-pressed={s === symbol}
              onClick={() => sc.set({ symbol: s === chartSymbol ? null : s })}
            >
              {friendlyName(s)}
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <span className="field-lbl">For</span>
        <div className="seg seg-wide" role="group" aria-label="Time horizon">
          {HORIZONS.map((h) => (
            <button key={h.value} type="button" aria-pressed={sc.horizon === h.value} onClick={() => sc.set({ horizon: h.value })}>
              {h.label}
            </button>
          ))}
        </div>
      </div>

      <div className="scn-div" />

      <Slider
        label="How bumpy is the ride?"
        value={sc.volatility}
        min={0.5}
        max={2}
        step={0.1}
        onChange={(v) => sc.set({ volatility: v })}
        display={`${sc.volatility.toFixed(1)}×`}
        hint={bumpyWord(sc.volatility)}
      />

      <RuleBox
        icon={<IconShieldCheck size={16} aria-hidden="true" />}
        title="Safety rule"
        on={sc.stopLossOn}
        onToggle={(on) => sc.set({ stopLossOn: on })}
        label="Sell if I'm down by"
        value={Number(sc.stopLossPct) || 10}
        max={50}
        onValue={(v) => sc.set({ stopLossPct: String(v), stopLossOn: true })}
      />

      <RuleBox
        icon={<IconTargetArrow size={16} aria-hidden="true" />}
        title="Take-profit rule"
        on={sc.takeProfitOn}
        onToggle={(on) => sc.set({ takeProfitOn: on })}
        label="Sell if I'm up by"
        value={Number(sc.takeProfitPct) || 20}
        max={100}
        onValue={(v) => sc.set({ takeProfitPct: String(v), takeProfitOn: true })}
      />

      <button
        type="button"
        className="btn btn-block"
        onClick={() => {
          useScenario.setState({ seed: null });
          void sc.submit();
        }}
        disabled={sc.loading}
      >
        <IconDice5 size={16} aria-hidden="true" /> Roll new dice
      </button>
      {sc.error && (
        <div className="error-line" role="alert">
          {sc.error}
        </div>
      )}
    </aside>
  );
}

/** Value after a move, with the safety rule applied if it would have fired first (ignores price gaps). */
