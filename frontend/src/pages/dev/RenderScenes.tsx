// Static renderer scenes built from the LOW-LEVEL pieces (store, scales, frame math, renderer),
// without createChart(). Shows the layers are separate: the same core state could be painted by
// another backend. Each scene reports bars loaded vs. bars actually drawn.
import { useEffect, useRef } from 'react';
import { CandleStore, CanvasRenderer, computeFrame, darkTheme, lightTheme, PriceScale, TimeScale, type Bar, type SeriesStyle, type Theme } from 'chart-core';

const M = 60_000;

// Deterministic random walk, so every run looks the same.
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function walk(n: number, start: number, vol: number, intervalMs: number, seed: number, t0 = Date.UTC(2026, 11, 12, 20, 0)): Bar[] {
  const r = rng(seed);
  const out: Bar[] = [];
  let c = start;
  for (let i = 0; i < n; i++) {
    const o = c;
    c = o + (r() - 0.5) * vol;
    const h = Math.max(o, c) + r() * vol * 0.6;
    const l = Math.min(o, c) - r() * vol * 0.6;
    out.push({ t: t0 + i * intervalMs, o, h, l, c, v: Math.round(r() * 1000) });
  }
  return out;
}

interface SceneDef {
  title: string;
  style: SeriesStyle;
  theme: Theme;
  interval: number;
  bars: () => Bar[];
  spacing: number;
  timed?: boolean;
}

const SCENES: SceneDef[] = [
  { title: '1m candles, dark, BTC-like price (axis sizes to 6-digit labels)', style: 'candles', theme: darkTheme, interval: M, bars: () => walk(600, 101250, 60, M, 1), spacing: 8 },
  { title: 'Line with a 25-bar gap (line breaks, gap stays visible)', style: 'line', theme: darkTheme, interval: M, bars: () => walk(300, 1.0842, 0.0004, M, 2).filter((_, i) => i < 200 || i >= 225), spacing: 5 },
  { title: 'Area, light theme, 1h bars over ~2 months (date labels)', style: 'area', theme: lightTheme, interval: 60 * M, bars: () => walk(1500, 2650, 12, 60 * M, 3, Date.UTC(2026, 9, 1)), spacing: 1.2 },
  { title: 'Zoomed in: wide candles, crisp wicks centred in bodies', style: 'candles', theme: lightTheme, interval: 5 * M, bars: () => walk(120, 187.4, 0.6, 5 * M, 4), spacing: 28 },
  { title: 'Flat price (all bars equal) must not break the scale', style: 'candles', theme: darkTheme, interval: M, bars: () => Array.from({ length: 80 }, (_, i) => ({ t: Date.UTC(2026, 11, 13, 9) + i * M, o: 42, h: 42, l: 42, c: 42 })), spacing: 8 },
  { title: 'Very zoomed out: 20,000 bars loaded, only the visible ones drawn', style: 'candles', theme: darkTheme, interval: M, bars: () => walk(20000, 5000, 4, M, 5, Date.UTC(2026, 10, 30)), spacing: 0.6, timed: true },
];

function Scene({ s }: { s: SceneDef }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const infoRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const store = new CandleStore();
    const report = store.setHistory(s.bars());
    const time = new TimeScale(s.interval, { barSpacing: s.spacing });
    time.scrollToTime(store.last()!.t, 3);
    const price = new PriceScale();
    const renderer = new CanvasRenderer(canvas, s.theme);
    const dpr = window.devicePixelRatio || 1;
    renderer.setSize(rect.width, rect.height, dpr);

    const t0 = performance.now();
    const frame = computeFrame(rect.width, rect.height, store, time, price, renderer.measureText);
    renderer.render({ store, time, price, frame, style: s.style, tzOffsetMs: -new Date().getTimezoneOffset() * 60_000 });
    const ms = performance.now() - t0;

    const drawn = frame.visible.end - frame.visible.start;
    infoRef.current!.textContent = `loaded ${report.accepted}, drawn ${drawn}${s.timed ? `, ${ms.toFixed(1)} ms` : ''} · dpr ${dpr}`;
  }, [s]);

  return (
    <figure className="dev-scene">
      <figcaption>
        {s.title}
        <span ref={infoRef} className="dev-scene-info" />
      </figcaption>
      <div className="dev-scene-box">
        <canvas ref={canvasRef} />
      </div>
    </figure>
  );
}

export function RenderScenes() {
  return (
    <section className="card dev-card">
      <div className="card-h">
        <div>
          <h3>Renderer scenes</h3>
          <p className="hint">
            Drawn with the low-level pieces only (<code>CandleStore</code>, <code>TimeScale</code>, <code>PriceScale</code>, <code>computeFrame</code>,{' '}
            <code>CanvasRenderer</code>), no <code>createChart()</code>: the data, scale math and rendering layers stand on their own.
          </p>
        </div>
      </div>
      <div className="dev-scenes">
        {SCENES.map((s) => (
          <Scene key={s.title} s={s} />
        ))}
      </div>
    </section>
  );
}
