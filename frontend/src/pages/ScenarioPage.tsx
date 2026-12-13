// Scenario Lab tab: build a "what if" on the left, see it from every angle on the right.
// Everything updates as you move a control (same random seed, so changes are comparable),
// and keeps updating live with the market over the socket.
import { IconArrowLeft, IconChartAreaLine, IconEqual, IconShieldCheck, IconTrendingDown, IconTrendingUp } from '@tabler/icons-react';
import { useEffect, useRef } from 'react';
import { DotGrid } from '../components/Sidebar/DotGrid';
import { friendlyName } from '../lib/format';
import { navigate } from '../lib/router';
import { formatMoney } from '../shared/analysis/format';
import { useMarket } from '../store/useMarket';
import { HORIZONS, useScenario } from '../store/useScenario';
import { AskBox } from './scenario/AskBox';
import { BuildCard } from './scenario/BuildCard';
import { FanChart } from './scenario/FanChart';
import { Histogram } from './scenario/Histogram';
import { Rules } from './scenario/Rules';
import { Verdict } from './scenario/Verdict';
import { WhatIf } from './scenario/WhatIf';

export default function ScenarioPage() {
  const sc = useScenario();
  const chartSymbol = useMarket((s) => s.symbol);
  const setSymbol = useMarket((s) => s.setSymbol);
  const r = sc.result;
  const symbol = sc.symbol ?? chartSymbol;
  const first = useRef(true);

  // Run on open, then re-run (debounced) whenever an input changes.
  useEffect(() => {
    const st = useScenario.getState();
    if (first.current) {
      first.current = false;
      if (!st.result && !st.loading) void st.submit();
      return;
    }
    const t = setTimeout(() => {
      const cur = useScenario.getState();
      const same = cur.result && cur.result.input.symbol === symbol && cur.result.input.horizon === cur.horizon;
      void cur.submit({ quiet: !!same });
    }, 320);
    return () => clearTimeout(t);
  }, [sc.amount, sc.currency, symbol, sc.horizon, sc.stopLossOn, sc.stopLossPct, sc.takeProfitOn, sc.takeProfitPct, sc.volatility]);

  const horizonLabel = HORIZONS.find((h) => h.value === (r?.input.horizon ?? sc.horizon))?.label ?? '';
  const showOnChart = () => {
    if (!r) return;
    sc.set({ showOnChart: true });
    if (r.input.symbol !== chartSymbol) setSymbol(r.input.symbol);
    navigate('/app');
  };

  return (
    <div className="scn-page">
      <div className="scn-inner">
        <button className="back rv" onClick={() => navigate('/app')}>
          <IconArrowLeft size={15} aria-hidden="true" /> Back to the chart
        </button>
        <header className="scn-head rv" style={{ ['--d' as string]: '0.03s' }}>
          <div>
            <span className="scn-kick dark">Scenario Lab{r ? ` · ${(r.input.paths ?? r.dots.length).toLocaleString('en-US')} possible futures` : ''}</span>
            <h1 className="disp">
              What could happen to <span className="hl">{r ? formatMoney(r.input.amount, r.input.currency) : 'your money'}</span> in{' '}
              {friendlyName(r?.input.symbol ?? symbol)} over {horizonLabel}?
            </h1>
            <p className="lede">
              We replay the way {friendlyName(r?.input.symbol ?? symbol)} has really moved recently, thousands of times over, to show the whole range
              of outcomes. It shows what is possible, not what will happen.
            </p>
          </div>
          {r && (
            <button className="btn btn-dark" onClick={showOnChart}>
              <IconChartAreaLine size={16} aria-hidden="true" /> Show on the chart
            </button>
          )}
        </header>

        <AskBox />

        <div className="scn-grid">
          <BuildCard />
          <div className={`scn-main${sc.loading && r ? ' busy' : ''}`}>
            {!r && sc.loading && (
              <>
                <div className="scn-band skeleton-band">
                  <span className="skeleton" style={{ height: 14, width: 160, opacity: 0.3 }} />
                  <span className="skeleton" style={{ height: 30, width: '70%', marginTop: 16, opacity: 0.3 }} />
                  <p className="scn-running">Running the simulation…</p>
                </div>
                <div className="card scn-card">
                  <span className="skeleton" style={{ height: 300 }} />
                </div>
              </>
            )}
            {!r && !sc.loading && sc.error && (
              <div className="card scn-card scn-empty">
                <p>{sc.error}</p>
                <button className="btn btn-dark" onClick={() => void sc.submit()}>
                  Try again
                </button>
              </div>
            )}
            {r && (
              <>
                <Verdict r={r} />
                <FanChart r={r} revealId={sc.revealId} />
                <div className="scn-two">
                  <Histogram r={r} revealId={sc.revealId} />
                  <section className="card scn-card rv" style={{ ['--d' as string]: '0.22s' }} aria-labelledby="scn-dots">
                    <div className="card-h">
                      <div>
                        <h3 id="scn-dots">100 futures, side by side</h3>
                        <p className="hint">Each dot is one possible future, best at the top left.</p>
                      </div>
                    </div>
                    <DotGrid dots={r.dots} revealId={sc.revealId} />
                  </section>
                </div>
                <Rules r={r} />
                <WhatIf r={r} />
                <section className="card scn-card rv" style={{ ['--d' as string]: '0.3s' }} aria-labelledby="scn-plain">
                  <h3 id="scn-plain">In plain English</h3>
                  <ul className="plain-list">
                    <li>
                      <span className="pl-ic ink">
                        <IconEqual size={15} aria-hidden="true" />
                      </span>
                      <div>
                        <b>Typical</b>
                        <p>{r.plainEnglish.typical}</p>
                      </div>
                    </li>
                    <li>
                      <span className="pl-ic up">
                        <IconTrendingUp size={15} aria-hidden="true" />
                      </span>
                      <div>
                        <b>Good case</b>
                        <p>{r.plainEnglish.good}</p>
                      </div>
                    </li>
                    <li>
                      <span className="pl-ic down">
                        <IconTrendingDown size={15} aria-hidden="true" />
                      </span>
                      <div>
                        <b>Bad case</b>
                        <p>{r.plainEnglish.bad}</p>
                      </div>
                    </li>
                    {r.plainEnglish.rule && (
                      <li>
                        <span className="pl-ic ink">
                          <IconShieldCheck size={15} aria-hidden="true" />
                        </span>
                        <div>
                          <b>Your rules</b>
                          <p>{r.plainEnglish.rule}</p>
                        </div>
                      </li>
                    )}
                  </ul>
                  <details className="how">
                    <summary>How this works</summary>
                    <p>{r.plainEnglish.howItWorks}</p>
                    <p className="muted">
                      {r.basedOn}
                      {r.position.quoteCurrency !== r.input.currency &&
                        ` · ${r.position.quoteCurrency}→${r.input.currency} rate ${r.position.fxRate.toFixed(4)} from ${r.fxSource ?? 'the data provider'}${r.fxAt ? ` (fetched ${new Date(r.fxAt).toLocaleString()})` : ''}`}
                      {' '}· {r.computeMs} ms to compute. This is not a prediction or financial advice.
                    </p>
                  </details>
                </section>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
