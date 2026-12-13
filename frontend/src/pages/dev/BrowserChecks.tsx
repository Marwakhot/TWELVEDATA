// Real-browser checks (input, overlays, destroy() leaving nothing behind, 50 create/destroy cycles)
// run in a fresh sandbox frame. A frame of its own matters: the leak counter has to patch
// addEventListener, timers, animation frames and ResizeObserver BEFORE the chart code loads,
// and the rest of this app must not add noise to those counts.
import { IconPlayerPlay } from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import bundle from 'chart-core/script?raw';
import checks from './sandbox/browser-checks.js?raw';
import leakCounter from './sandbox/leak-counter.js?raw';

interface Result {
  ok: boolean;
  text: string;
}

/** Inline scripts end at the first "</script"; escape it so the bundle can't close its own tag. */
const inline = (js: string) => js.replace(/<\/script/gi, '<\\/script');

const DOC = `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>body{margin:12px;background:#fff}#stage{width:800px;height:400px}</style>
<script>${inline(leakCounter)}</script>
<script>${inline(bundle)}</script>
</head><body><div id="stage"></div>
<script>${inline(checks)}</script>
</body></html>`;

export function BrowserChecks() {
  const [run, setRun] = useState(0);
  const [progress, setProgress] = useState<Result[]>([]);
  const [done, setDone] = useState<{ failed: number; total: number } | null>(null);
  const sandboxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!run) return;
    const on = (e: MessageEvent) => {
      // The sandbox has an opaque origin, which arrives as the string "null".
      if (e.origin !== 'null') return;
      if (e.data?.type === 'chart-core-check') setProgress((p) => [...p, e.data.result]);
      if (e.data?.type === 'chart-core-checks') setDone({ failed: e.data.failed, total: e.data.results.length });
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, [run]);

  // Browsers pause animation frames in frames that are off screen, and several checks wait for one.
  useEffect(() => {
    if (run) sandboxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [run]);

  const start = () => {
    setProgress([]);
    setDone(null);
    setRun((n) => n + 1);
  };

  return (
    <section className="card dev-card">
      <div className="card-h">
        <div>
          <h3>Browser checks</h3>
          <p className="hint">
            Pointer, pen, touch, wheel and keyboard input, overlays, resize, the plain <code>&lt;script&gt;</code> tag build, and a leak counter that
            proves <code>destroy()</code> removes every listener, timer, frame and observer, also across 50 create/destroy cycles. Takes about 5 s;
            keep the frame on screen while it runs (browsers pause animation in off-screen frames).
          </p>
        </div>
        <button className="btn btn-dark btn-sm" onClick={start} disabled={!!run && !done}>
          <IconPlayerPlay size={14} aria-hidden="true" /> {run ? 'Run again' : 'Run checks'}
        </button>
      </div>
      {!!run && (
        <>
          <div className="dev-sandbox" ref={sandboxRef}>
            <iframe key={run} title="chart-core browser checks sandbox" srcDoc={DOC} sandbox="allow-scripts" width={840} height={430} />
          </div>
          <p className={`dev-verdict ${done ? (done.failed ? 'bad' : 'ok') : ''}`}>
            {!done ? `Running… ${progress.length} checked` : done.failed ? `${done.failed} FAILED` : `ALL ${done.total} PASSED`}
          </p>
          <ul className="dev-results">
            {progress.map((r, i) => (
              <li key={i} className={r.ok ? 'ok' : 'bad'}>
                <b>{r.ok ? 'PASS' : 'FAIL'}</b> {r.text}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
