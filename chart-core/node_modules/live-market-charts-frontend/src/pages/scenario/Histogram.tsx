// Where the simulated outcomes end up, as a histogram.
import { useMemo, useState } from 'react';
import type { ScenarioResult } from '../../api/types';
import { formatMoney } from '../../shared/analysis/format';
import { useWidth } from './hooks';

export function Histogram({ r, revealId }: { r: ScenarioResult; revealId: number }) {
  const [wrap, W] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const H = 220;
  const m = { l: 8, r: 8, t: 26, b: 30 };
  const cur = r.input.currency;
  const amt = r.input.amount;

  const geo = useMemo(() => {
    const vals = r.dots.map((d) => d.value);
    if (!vals.length || W < 50) return null;
    let lo = Math.min(...vals, amt);
    let hi = Math.max(...vals, amt);
    if (hi - lo < 1e-9) {
      lo -= 1;
      hi += 1;
    }
    const N = 18;
    const step = (hi - lo) / N;
    const bins = Array.from({ length: N }, (_, i) => ({ a: lo + i * step, b: lo + (i + 1) * step, n: 0 }));
    for (const v of vals) bins[Math.min(N - 1, Math.floor((v - lo) / step))].n++;
    const max = Math.max(...bins.map((b) => b.n), 1);
    const X = (v: number) => m.l + ((v - lo) / (hi - lo)) * (W - m.l - m.r);
    const bw = (W - m.l - m.r) / N;
    return { bins, max, X, bw, total: vals.length };
  }, [r.dots, W, amt, m.l, m.r]);

  const hb = hover != null && geo ? geo.bins[hover] : null;
  return (
    <section className="card scn-card rv" style={{ ['--d' as string]: '0.18s' }} aria-labelledby="scn-hist">
      <div className="card-h">
        <div>
          <h3 id="scn-hist">Where you could end up</h3>
          <p className="hint">Each bar counts futures that ended in that range. Green beats what you put in.</p>
        </div>
      </div>
      <div className="hist-wrap" ref={wrap}>
        {geo && (
          <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="hist" key={revealId} onPointerLeave={() => setHover(null)}>
            {geo.bins.map((b, i) => {
              const h = ((H - m.t - m.b) * b.n) / geo.max;
              const mid = (b.a + b.b) / 2;
              const cls = mid > amt ? 'gain' : 'loss';
              return (
                <g key={i} onPointerEnter={() => setHover(i)}>
                  <rect className="hist-hit" x={m.l + i * geo.bw} y={m.t} width={geo.bw} height={H - m.t - m.b} />
                  <rect
                    className={`hist-bar ${cls}${hover === i ? ' on' : ''}`}
                    x={m.l + i * geo.bw + 2}
                    y={H - m.b - h}
                    width={Math.max(1, geo.bw - 4)}
                    height={h}
                    rx={Math.min(6, geo.bw / 2 - 2)}
                    style={{ animationDelay: `${i * 22}ms` }}
                  />
                </g>
              );
            })}
            <g className="hist-mark start">
              <line x1={geo.X(amt)} x2={geo.X(amt)} y1={m.t - 8} y2={H - m.b} />
              <text x={geo.X(amt)} y={m.t - 12} textAnchor="middle">
                You put in
              </text>
            </g>
            <g className="hist-mark typical">
              <line x1={geo.X(r.outcomes.p50)} x2={geo.X(r.outcomes.p50)} y1={m.t + 6} y2={H - m.b} />
            </g>
            <text className="hist-x" x={m.l} y={H - 10}>
              {formatMoney(geo.bins[0].a, cur)}
            </text>
            <text className="hist-x" x={W - m.r} y={H - 10} textAnchor="end">
              {formatMoney(geo.bins[geo.bins.length - 1].b, cur)}
            </text>
          </svg>
        )}
        {hb && geo && (
          <div className="hist-tip" style={{ left: Math.min(Math.max(m.l + (hover ?? 0) * geo.bw - 60, 0), W - 200) }}>
            <b>
              {hb.n} of {geo.total} futures
            </b>
            <span>
              ended between {formatMoney(hb.a, cur)} and {formatMoney(hb.b, cur)}
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
