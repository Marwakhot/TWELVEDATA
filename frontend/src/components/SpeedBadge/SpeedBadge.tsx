// "42 ms · 60 fps": rolling median server→paint latency (clock-skew adjusted) and frame rate.
// The exchange→server leg depends on the data provider, so it is shown in the breakdown, not the headline.
import { useEffect, useRef, useState } from 'react';
import { latencyStats } from '../../lib/perf';
import { useChart } from '../../store/useChart';

export function SpeedBadge() {
  const [stats, setStats] = useState<ReturnType<typeof latencyStats>>(null);
  const [fps, setFps] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const loadMs = useChart((s) => s.loadMs);
  const frames = useRef(0);

  useEffect(() => {
    let raf = 0;
    const loop = () => {
      frames.current++;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    let last = performance.now();
    const t = setInterval(() => {
      const now = performance.now();
      setFps(Math.round((frames.current * 1000) / (now - last)));
      frames.current = 0;
      last = now;
      setStats(latencyStats());
    }, 1000);
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(t);
    };
  }, []);

  const ms = stats ? Math.round(stats.ours) : null;
  const tone = ms === null ? 'idle' : ms < 150 ? 'good' : ms < 500 ? 'ok' : 'bad';
  return (
    <div
      className={`speed-badge ${tone}`}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      tabIndex={0}
      aria-label={`Latency ${ms ?? 'unknown'} milliseconds, ${fps ?? 0} frames per second`}
    >
      <span className="speed-dot" aria-hidden="true" />
      <span className="mono">{ms === null ? '– ms' : `${ms} ms`}</span>
      <span className="speed-sep">·</span>
      <span className="mono">{fps ?? '–'} fps</span>
      {open && (
        <div className="speed-pop popover" role="tooltip">
          <div className="pop-label">Server → your screen (median of last {stats?.n ?? 0})</div>
          {stats ? (
            <table>
              <tbody>
                <tr><td>Server → you</td><td className="mono">{Math.round(stats.network)} ms</td></tr>
                <tr><td>Draw</td><td className="mono">{Math.round(stats.draw)} ms</td></tr>
                <tr><td>Exchange → server (data provider)</td><td className="mono">{Math.round(stats.upstream)} ms</td></tr>
                {stats.rtt !== null && <tr><td>Round trip (ping)</td><td className="mono">{Math.round(stats.rtt)} ms</td></tr>}
              </tbody>
            </table>
          ) : (
            <p className="muted small">Waiting for live ticks…</p>
          )}
          {loadMs !== null && <div className="muted small">Chart loaded in {loadMs} ms</div>}
        </div>
      )}
    </div>
  );
}
