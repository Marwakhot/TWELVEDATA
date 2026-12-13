// Main chart: creates the ChartController once, wires the crosshair tooltip directly to the DOM
// (no React re-render per mouse move), and hosts the overlays.
import { memo, useEffect, useRef, useState } from 'react';
import { formatPlain, formatPrice, compact } from '../../lib/format';
import { candleTime, tfPeriodPhrase } from '../../lib/time';
import { chartFeed } from '../../store/chartFeed';
import { useChart } from '../../store/useChart';
import { useMarket } from '../../store/useMarket';
import { usePractice } from '../../store/usePractice';
import type { Timeframe } from '../../shared/types';
import { PaneLabels } from '../IndicatorPanes/PaneLabels';
import { IntroLabel } from '../IntroRewind/IntroLabel';
import { SpeedBadge } from '../SpeedBadge/SpeedBadge';
import { ChartSettings } from './ChartSettings';
import { ChartController, type CrosshairInfo } from './controller';
import { DrawingCard } from './DrawingCard';
import { EventPopover } from './EventPopover';
import { PracticeOverlay } from './PracticeOverlay';

function current(): { symbol: string; tf: Timeframe; mode: 'simple' | 'pro' } {
  const p = usePractice.getState();
  const m = useMarket.getState();
  if (p.active && p.session) return { symbol: p.session.symbol, tf: p.session.tf, mode: m.mode };
  return { symbol: m.symbol, tf: m.tf, mode: m.mode };
}

function esc(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

function tooltipHtml(info: CrosshairInfo): string {
  const { symbol, tf, mode } = current();
  const c = info.candle;
  const ch = c.o ? ((c.c - c.o) / c.o) * 100 : 0;
  const dir = ch > 0 ? 'up' : ch < 0 ? 'down' : 'flat';
  const word = ch > 0 ? 'up' : ch < 0 ? 'down' : 'flat';
  const pct = `${Math.abs(ch).toFixed(Math.abs(ch) < 0.1 ? 2 : 1)}%`;
  const when = candleTime(c.t, tf);
  if (mode === 'simple') {
    return `At <b>${esc(when)}</b> the price was <b class="mono">${esc(formatPrice(symbol, c.c))}</b> <span class="${dir}">(${word === 'flat' ? 'flat' : `${word} ${pct}`} ${esc(tfPeriodPhrase(tf))})</span>`;
  }
  const f = (x: number) => esc(formatPlain(symbol, x));
  const vol = c.v !== null ? `<span>Vol</span><b class="mono">${compact(c.v)}</b>` : `<span>Ticks</span><b class="mono">${c.n}</b>`;
  return `<div class="tt-time">${esc(when)}</div><div class="tt-grid"><span>O</span><b class="mono">${f(c.o)}</b><span>H</span><b class="mono">${f(c.h)}</b><span>L</span><b class="mono">${f(c.l)}</b><span>C</span><b class="mono ${dir}">${f(c.c)}</b>${vol}<span>Chg</span><b class="mono ${dir}">${ch >= 0 ? '+' : '−'}${pct}</b></div>`;
}

function Skeleton() {
  return (
    <div className="chart-skeleton" aria-label="Loading chart">
      <div className="sk-bars">
        {Array.from({ length: 36 }, (_, i) => (
          <span key={i} className="skeleton" style={{ height: `${30 + 40 * Math.abs(Math.sin(i * 0.55)) + (i % 5) * 4}%` }} />
        ))}
      </div>
    </div>
  );
}

export const ChartView = memo(function ChartView() {
  const host = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 500 });
  const status = useChart((s) => s.status);
  const tool = useChart((s) => s.tool);
  const mode = useMarket((s) => s.mode);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const ctrl = new ChartController(el);
    let lastKey = -1;
    ctrl.on({
      crosshair: (info) => {
        const t = tip.current;
        if (!t) return;
        if (!info) {
          t.style.opacity = '0';
          lastKey = -1;
          return;
        }
        // Only rebuild the text when the hovered candle (or its live values) change.
        const key = info.candle.t + info.candle.c;
        if (key !== lastKey) {
          t.innerHTML = tooltipHtml(info);
          lastKey = key;
        }
        const w = t.offsetWidth;
        const W = el.clientWidth;
        const x = info.x + 16 + w > W - 60 ? info.x - w - 16 : info.x + 16;
        const y = Math.max(8, Math.min(info.y - 20, el.clientHeight - t.offsetHeight - 40));
        t.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
        t.style.opacity = '1';
      },
    });
    chartFeed.attach(ctrl);
    // Dev-only hook for automated checks (stripped from production builds).
    if (import.meta.env.DEV) (window as unknown as { __chart?: ChartController }).__chart = ctrl;
    return () => {
      chartFeed.detach(ctrl);
      ctrl.dispose();
    };
  }, []);

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    // pane separators can be dragged: re-measure pane labels after pointer interactions
    const onUp = () => setTimeout(() => chartFeed.controller()?.refreshPanes(), 30);
    el.addEventListener('pointerup', onUp);
    return () => {
      ro.disconnect();
      el.removeEventListener('pointerup', onUp);
    };
  }, []);

  return (
    <div className={`chart-area${tool ? ' drawing' : ''}`} ref={area}>
      <div className="chart-host" ref={host} />
      <div className={`chart-tooltip ${mode}`} ref={tip} aria-hidden="true" />
      {mode === 'pro' && <PaneLabels />}
      <ChartSettings />
      <PracticeOverlay />
      <DrawingCard width={size.w} height={size.h} />
      <EventPopover width={size.w} height={size.h} />
      <IntroLabel />
      <SpeedBadge />
      {status === 'loading' && <Skeleton />}
    </div>
  );
});
