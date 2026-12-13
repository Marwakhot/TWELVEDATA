// Fan chart: the spread of simulated paths over time, revealed left to right.
import { type PointerEvent as RPointerEvent, useMemo, useState } from 'react';
import type { ScenarioResult } from '../../api/types';
import { formatMoney } from '../../shared/analysis/format';
import { HORIZONS } from '../../store/useScenario';
import { afterLabel, relLabel } from './format';
import { useWidth } from './hooks';

export function FanChart({ r, revealId }: { r: ScenarioResult; revealId: number }) {
  const [wrap, W] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const H = 340;
  const m = { l: 78, r: 18, t: 18, b: 34 };
  const cone = r.cone;
  const amt = r.input.amount;
  const cur = r.input.currency;

  const geo = useMemo(() => {
    if (!cone.length || W < 50) return null;
    const t0 = cone[0].t;
    const t1 = cone[cone.length - 1].t;
    let lo = Math.min(amt, ...cone.map((c) => c.p5));
    let hi = Math.max(amt, ...cone.map((c) => c.p95));
    const pad = (hi - lo) * 0.08 || amt * 0.01;
    lo -= pad;
    hi += pad;
    const X = (t: number) => m.l + ((t - t0) / Math.max(1, t1 - t0)) * (W - m.l - m.r);
    const Y = (v: number) => m.t + (1 - (v - lo) / (hi - lo)) * (H - m.t - m.b);
    const line = (k: 'p5' | 'p25' | 'p50' | 'p75' | 'p95') => cone.map((c, i) => `${i ? 'L' : 'M'}${X(c.t).toFixed(1)},${Y(c[k]).toFixed(1)}`).join('');
    const band = (a: 'p5' | 'p25', b: 'p75' | 'p95') =>
      cone.map((c, i) => `${i ? 'L' : 'M'}${X(c.t).toFixed(1)},${Y(c[b]).toFixed(1)}`).join('') +
      [...cone].reverse().map((c) => `L${X(c.t).toFixed(1)},${Y(c[a]).toFixed(1)}`).join('') +
      'Z';
    const ticks = Array.from({ length: 5 }, (_, i) => lo + ((hi - lo) * (i + 0.5)) / 5);
    const xt = Array.from({ length: 5 }, (_, i) => t0 + ((t1 - t0) * i) / 4);
    return { t0, X, Y, outer: band('p5', 'p95'), inner: band('p25', 'p75'), mid: line('p50'), ticks, xt };
  }, [cone, W, amt, m.l, m.r, m.t, m.b]);

  const onMove = (e: RPointerEvent<SVGSVGElement>) => {
    if (!geo) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    let best = 0;
    let bd = Infinity;
    cone.forEach((c, i) => {
      const d = Math.abs(geo.X(c.t) - x);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    setHover(best);
  };

  const h = hover != null ? cone[hover] : null;
  return (
    <section className="card scn-card rv" style={{ ['--d' as string]: '0.12s' }} aria-labelledby="scn-fan">
      <div className="card-h">
        <div>
          <h3 id="scn-fan">How it could unfold</h3>
          <p className="hint">Every future starts at what you put in, then fans out. Hover to read any moment.</p>
        </div>
      </div>
      <div className="fan-wrap" ref={wrap}>
        {geo && (
          <svg
            className="fan"
            width={W}
            height={H}
            viewBox={`0 0 ${W} ${H}`}
            onPointerMove={onMove}
            onPointerLeave={() => setHover(null)}
            role="img"
            aria-label={`Range of outcomes over ${HORIZONS.find((x) => x.value === r.input.horizon)?.label}. Middle path ends at ${formatMoney(r.outcomes.p50, cur)}.`}
          >
            <defs>
              <linearGradient id="fanOuter" x1="0" x2="1">
                <stop offset="0" stopColor="#f4a26b" stopOpacity="0.28" />
                <stop offset="0.5" stopColor="#ec8fae" stopOpacity="0.3" />
                <stop offset="1" stopColor="#a99cf2" stopOpacity="0.34" />
              </linearGradient>
              <linearGradient id="fanInner" x1="0" x2="1">
                <stop offset="0" stopColor="#f4a26b" stopOpacity="0.5" />
                <stop offset="0.5" stopColor="#ec8fae" stopOpacity="0.55" />
                <stop offset="1" stopColor="#a99cf2" stopOpacity="0.6" />
              </linearGradient>
            </defs>
            {geo.ticks.map((v) => (
              <g key={v} className="fan-grid">
                <line x1={m.l} x2={W - m.r} y1={geo.Y(v)} y2={geo.Y(v)} />
                <text x={m.l - 10} y={geo.Y(v) + 4} textAnchor="end">
                  {formatMoney(v, cur)}
                </text>
              </g>
            ))}
            {geo.xt.map((t, i) => (
              <text key={t} className="fan-x" x={geo.X(t)} y={H - 10} textAnchor={i === 0 ? 'start' : i === 4 ? 'end' : 'middle'}>
                {relLabel(t - geo.t0)}
              </text>
            ))}
            <g className="fan-draw" key={revealId}>
              <path className="fan-outer" d={geo.outer} fill="url(#fanOuter)" />
              <path className="fan-inner" d={geo.inner} fill="url(#fanInner)" />
              <path className="fan-mid" d={geo.mid} />
            </g>
            <line className="fan-start" x1={m.l} x2={W - m.r} y1={geo.Y(amt)} y2={geo.Y(amt)} />
            <text className="fan-start-lbl" x={W - m.r - 4} y={geo.Y(amt) - 7} textAnchor="end">
              You put in {formatMoney(amt, cur)}
            </text>
            {h && (
              <g className="fan-hover">
                <line x1={geo.X(h.t)} x2={geo.X(h.t)} y1={m.t} y2={H - m.b} />
                <circle cx={geo.X(h.t)} cy={geo.Y(h.p95)} r="3.5" className="hp-o" />
                <circle cx={geo.X(h.t)} cy={geo.Y(h.p5)} r="3.5" className="hp-o" />
                <circle cx={geo.X(h.t)} cy={geo.Y(h.p50)} r="5.5" className="hp-m" />
              </g>
            )}
          </svg>
        )}
        {h && geo && (
          <div
            className="fan-tip"
            style={{
              left: geo.X(h.t) + 290 > W ? geo.X(h.t) - 286 : geo.X(h.t) + 14,
              top: Math.max(8, geo.Y(h.p50) - 70),
            }}
          >
            <b>{afterLabel(h.t - geo.t0)}</b>
            <span>
              Middle path <em>{formatMoney(h.p50, cur)}</em>
            </span>
            <span>
              Half of futures <em>{formatMoney(h.p25, cur)} – {formatMoney(h.p75, cur)}</em>
            </span>
            <span>
              9 in 10 futures <em>{formatMoney(h.p5, cur)} – {formatMoney(h.p95, cur)}</em>
            </span>
          </div>
        )}
      </div>
      <div className="fan-legend">
        <span>
          <i className="sw outer" /> 9 in 10 futures
        </span>
        <span>
          <i className="sw inner" /> Half of futures
        </span>
        <span>
          <i className="sw mid" /> Middle path
        </span>
        <span>
          <i className="sw start" /> What you put in
        </span>
      </div>
    </section>
  );
}
