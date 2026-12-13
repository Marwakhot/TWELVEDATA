// Dev tab, just for dev purposes: the chart engine on its own, on a simulated feed, with buttons
// that break the feed on purpose (drop, gaps, duplicates, out-of-order, bad data, bursts) and
// a live count of what the engine decided for every update. Plus real-browser checks and
// low-level renderer scenes. Nothing here touches the app's live market data.
import { IconArrowLeft, IconChevronRight } from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import type { ChartStats } from 'chart-core';
import { navigate } from '../lib/router';
import { BrowserChecks } from './dev/BrowserChecks';
import { DevLab, FEATURES, HORIZONS, SPEEDS, STYLES, SYMBOLS, TFS, type FeatureKey, type LogKind, type Status, type SymbolKey } from './dev/devLab';
import { RenderScenes } from './dev/RenderScenes';

interface LogLine {
  id: number;
  at: string;
  text: string;
  kind: LogKind;
}

const STAT_ROWS: [keyof ChartStats, string][] = [
  ['appended', 'appended'],
  ['updated', 'updated'],
  ['inserted', 'inserted (late / backfill)'],
  ['duplicate', 'duplicate (ignored)'],
  ['stale', 'stale / out-of-order (ignored)'],
  ['rejected', 'rejected (invalid)'],
  ['misaligned', 'misaligned (off the bar grid)'],
  ['buffered', 'held during resync'],
  ['dropped', 'dropped (resync buffer full)'],
  ['trimmed', 'trimmed (memory limit)'],
  ['gaps', 'gaps detected'],
  ['resyncs', 'resyncs'],
  ['frames', 'frames drawn'],
];

const MINIMAL = `import { createChart, INTERVALS } from 'chart-core';

const chart = createChart(document.getElementById('chart'), { intervalMs: INTERVALS['1m'] });
chart.setHistory(bars);              // history
socket.onmessage = (m) => chart.update(JSON.parse(m.data));   // live
// resizing: nothing to do, it follows its container (or call chart.resize(w, h))
chart.destroy();                    // removes every listener, timer, frame and observer

// No bundler? One classic tag, one global:
// <script src="chart-core.min.js"></script>  ->  ChartCore.createChart(...)`;

function Seg<T extends string | number>({ label, values, value, onChange, text = String }: { label: string; values: readonly T[]; value: T; onChange: (v: T) => void; text?: (v: T) => string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {values.map((v) => (
        <button key={String(v)} aria-pressed={v === value} onClick={() => onChange(v)}>
          {text(v)}
        </button>
      ))}
    </div>
  );
}

export default function DevPage() {
  const chartRef = useRef<HTMLDivElement>(null);
  const labRef = useRef<DevLab | null>(null);
  const logId = useRef(0);

  const [symbol, setSymbol] = useState<SymbolKey>('BTC');
  const [tf, setTf] = useState<(typeof TFS)[number]>('1m');
  const [style, setStyle] = useState<(typeof STYLES)[number]>('candles');
  const [speed, setSpeed] = useState(1);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [horizon, setHorizon] = useState(30);
  const [features, setFeatures] = useState(() => Object.fromEntries(FEATURES.map((f) => [f.key, f.on])) as Record<FeatureKey, boolean>);
  const [seq, setSeq] = useState(true);
  const [autoFill, setAutoFill] = useState(true);

  const [mounted, setMounted] = useState(false);
  const [status, setStatus] = useState<{ kind: Status; text: string }>({ kind: 'live', text: 'Live' });
  const [hover, setHover] = useState('Hover or tap the chart');
  const [range, setRange] = useState('–');
  const [atLive, setAtLive] = useState(true);
  const [log, setLog] = useState<LogLine[]>([]);
  const [stats, setStats] = useState<ChartStats | null>(null);

  const addLog = (text: string, kind: LogKind = '') =>
    setLog((l) => [{ id: ++logId.current, at: new Date().toLocaleTimeString(), text, kind }, ...l].slice(0, 30));

  useEffect(() => {
    const lab = new DevLab(chartRef.current!, {
      log: addLog,
      status: (kind, text) => setStatus({ kind, text }),
      hover: setHover,
      range: setRange,
      liveEdge: setAtLive,
      mounted: setMounted,
    });
    labRef.current = lab;
    lab.mount();
    addLog('Loaded 6 days of simulated history; live feed at ~1 event/second.');
    const t = setInterval(() => setStats(lab.stats()), 500);
    return () => {
      clearInterval(t);
      lab.dispose();
      labRef.current = null;
    };
  }, []);

  const lab = () => labRef.current;
  const toggleFeature = (key: FeatureKey) => {
    const on = !features[key];
    setFeatures((f) => ({ ...f, [key]: on }));
    lab()?.setFeature(key, on);
  };
  const toggleSeq = () => {
    const v = !seq;
    setSeq(v);
    if (lab()) lab()!.seq = v;
    addLog(`Sequence numbers: ${v ? 'on' : 'off'}`);
  };
  const toggleFill = () => {
    const v = !autoFill;
    setAutoFill(v);
    if (lab()) lab()!.autoFill = v;
    addLog(`Auto-backfill gaps: ${v ? 'on' : 'off'}`);
  };
  const recreate = () => {
    const l = lab();
    if (!l) return;
    if (l.isMounted()) {
      l.unmount();
      setStats(null);
      addLog('destroy(): chart removed with every listener, timer and frame.');
    } else {
      // A new chart picks up the current controls.
      Object.assign(l, { symbol, tf, style, theme, seq, autoFill });
      l.mount();
      addLog('createChart(): fresh chart, history reloaded.');
    }
  };

  return (
    <div className="scn-page dev-page">
      <div className="scn-inner">
        <button className="back rv" onClick={() => navigate('/app')}>
          <IconArrowLeft size={15} aria-hidden="true" /> Back to the chart
        </button>
        <header className="scn-head rv" style={{ ['--d' as string]: '0.03s' }}>
          <div>
            <span className="scn-kick dark">Just for dev purposes</span>
            <h1 className="disp">
              The chart engine, <span className="hl">on a broken feed</span>
            </h1>
            <p className="lede">
              chart-core on a simulated market (no API key, no backend). Break the feed on purpose and watch what the engine decides for every
              update. Nothing here touches the live data in the other tabs.
            </p>
          </div>
        </header>

        <section className="card dev-card dev-controls">
          <div className="dev-row">
            <select className="select" aria-label="Symbol" value={symbol} onChange={(e) => { const s = e.target.value as SymbolKey; setSymbol(s); lab()?.setSymbol(s); }}>
              {SYMBOLS.map((s) => (
                <option key={s.key} value={s.key}>{s.label}</option>
              ))}
            </select>
            <Seg label="Timeframe" values={TFS} value={tf} onChange={(v) => { setTf(v); lab()?.setTf(v); }} />
            <Seg label="Chart style" values={STYLES} value={style} onChange={(v) => { setStyle(v); lab()?.setStyle(v); }} text={(v) => v[0].toUpperCase() + v.slice(1)} />
            <Seg label="Feed speed" values={SPEEDS} value={speed} onChange={(v) => { setSpeed(v); lab()?.setSpeed(v); }} text={(v) => `${v}×`} />
            <div className="chips">
              <button className="chip" title="Fit all bars (Home)" onClick={() => lab()?.fit()}>Fit</button>
              <button className="chip" title="Default zoom, follow live (double-click)" onClick={() => lab()?.reset()}>Reset</button>
              <button className="chip" onClick={() => { const t = theme === 'dark' ? 'light' : 'dark'; setTheme(t); lab()?.setTheme(t); }}>
                {theme === 'dark' ? 'Light chart' : 'Dark chart'}
              </button>
              <button className="chip" title="destroy() then createChart() again" onClick={recreate}>Destroy / recreate</button>
            </div>
            <span className={`dev-status ${status.kind}`}>{status.text}</span>
          </div>
          <div className="dev-row">
            <span className="card-title dev-label">FEATURES</span>
            <div className="chips">
              {FEATURES.map((f) => (
                <button key={f.key} className={`chip${features[f.key] ? ' on' : ''}`} aria-pressed={features[f.key]} onClick={() => toggleFeature(f.key)}>
                  {f.color && <span className="dev-sw" style={{ background: f.color }} />}
                  {f.label}
                </button>
              ))}
            </div>
            <span className="card-title dev-label">CONE</span>
            <Seg label="Projection horizon" values={HORIZONS} value={horizon} onChange={(v) => { setHorizon(v); lab()?.setHorizon(v); }} text={(v) => `${v} bars`} />
          </div>
          <div className="dev-row">
            <span className="card-title dev-label">FEED TESTS</span>
            <div className="chips">
              <button className="chip" title="Connection drops for 4 s; then reconnect, backfill, replay held updates" onClick={() => void lab()?.dropConnection()}>Drop connection</button>
              <button className="chip" title="The client misses 6 bars; the chart detects the gap" onClick={() => lab()?.skipBars()}>Skip 6 bars</button>
              <button className="chip" title="Re-send the last update 5 times" onClick={() => lab()?.duplicates()}>Duplicates ×5</button>
              <button className="chip" title="Re-send the last 6 updates oldest-first, after newer ones" onClick={() => lab()?.outOfOrder()}>Out-of-order ×6</button>
              <button className="chip" title="NaN, high below low, missing fields, null" onClick={() => lab()?.badData()}>Bad data ×5</button>
              <button className="chip" title="1,000 updates in one go" onClick={() => void lab()?.burst()}>Burst ×1000</button>
            </div>
            <div className="chips">
              <button className={`chip${seq ? ' on' : ''}`} aria-pressed={seq} title="Feed sends sequence numbers. Off: the chart falls back to its high/low/volume rule" onClick={toggleSeq}>
                Seq numbers
              </button>
              <button className={`chip${autoFill ? ' on' : ''}`} aria-pressed={autoFill} title="Backfill gaps automatically when one is detected" onClick={toggleFill}>
                Auto-backfill gaps
              </button>
            </div>
          </div>
        </section>

        <div className="dev-grid">
          <section className="card dev-chart-card">
            <div className="dev-chart-wrap">
              <div ref={chartRef} className="dev-chart" />
              {mounted && !atLive && (
                <button className="btn btn-dark btn-sm dev-live" onClick={() => lab()?.toLive()}>
                  Go to live <IconChevronRight size={14} aria-hidden="true" />
                </button>
              )}
              {!mounted && <div className="dev-empty">Chart destroyed. Press “Destroy / recreate” again.</div>}
            </div>
            <div className="dev-foot">
              <span className="dev-mono">{hover}</span>
              <span>Visible: <b>{range}</b></span>
              <span className="hint">Mouse: drag, wheel, double-click. Touch: drag, pinch, tap / long-press. Keys: arrows, + / −, Home, End.</span>
            </div>
          </section>
          <aside className="dev-aside">
            <section className="card dev-card">
              <div className="card-title">HOW EACH UPDATE WAS TREATED</div>
              <div className="dev-stats">
                {STAT_ROWS.map(([k, label]) => (
                  <div key={k} className="dev-stat">
                    <span>{label}</span>
                    <b>{stats ? stats[k] : '–'}</b>
                  </div>
                ))}
              </div>
            </section>
            <section className="card dev-card dev-log-card">
              <div className="card-title">EVENT LOG</div>
              <ul className="dev-log">
                {log.map((l) => (
                  <li key={l.id}>
                    <time>{l.at}</time>
                    <span className={l.kind ? `dev-${l.kind}` : undefined}>{l.text}</span>
                  </li>
                ))}
              </ul>
            </section>
          </aside>
        </div>

        <BrowserChecks />
        <RenderScenes />

        <section className="card dev-card">
          <div className="card-h">
            <div>
              <h3>Smallest integration</h3>
              <p className="hint">One element, one import, a few calls. No framework, no build step needed.</p>
            </div>
          </div>
          <pre className="dev-code">{MINIMAL}</pre>
        </section>
      </div>
    </div>
  );
}
