// /agents: "This chart speaks JSON." Live chart-state next to a mini chart of the same symbol, endpoint
// cards with copyable curl, a "make an agent draw" demo, and MCP setup.
import { IconArrowLeft, IconCheck, IconCopy, IconRobot } from '@tabler/icons-react';
import { createChart, lightTheme, type Overlay, type OverlayHost, type OverlayView } from 'chart-core';
import { decimalsFor } from '../shared/analysis/format';
import { useEffect, useRef, useState } from 'react';
import { api, friendlyError } from '../api/rest';
import { API_URL } from '../config';
import { formatPrice } from '../lib/format';
import { navigate } from '../lib/router';
import type { Drawing } from '../shared/types';

const SYMBOL = 'BTC/USD';
const PATH_SYMBOL = 'BTC-USD';

function CopyButton({ text, label = 'Copy curl' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="btn btn-sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          // clipboard blocked: select-and-copy fallback
          const ta = document.createElement('textarea');
          ta.value = text;
          document.body.appendChild(ta);
          ta.select();
          try {
            document.execCommand('copy');
          } catch {
            // ignore
          }
          ta.remove();
        }
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? <IconCheck size={14} /> : <IconCopy size={14} />} {done ? 'Copied' : label}
    </button>
  );
}

const ENDPOINTS: { method: string; path: string; desc: string; curl: string }[] = [
  {
    method: 'GET',
    path: '/api/chart-state/{symbol}',
    desc: 'Everything the chart shows: price, plain-English summary, indicators with meanings, levels, events and drawings.',
    curl: `curl -s "${API_URL}/api/chart-state/${PATH_SYMBOL}?tf=1m"`,
  },
  {
    method: 'GET',
    path: '/api/candles/{symbol}',
    desc: 'OHLC candles with paging (before=…) for zooming through history.',
    curl: `curl -s "${API_URL}/api/candles/${PATH_SYMBOL}?tf=1h&limit=200"`,
  },
  {
    method: 'GET',
    path: '/api/summary/{symbol}',
    desc: 'The headline and plain-English lines people see in the blue bar.',
    curl: `curl -s "${API_URL}/api/summary/${PATH_SYMBOL}?tf=1h"`,
  },
  {
    method: 'POST',
    path: '/api/scenario',
    desc: '"What could happen to my money": 2,000 simulated futures, percentiles and plain-English outcomes.',
    curl: `curl -s -X POST "${API_URL}/api/scenario" -H "content-type: application/json" -d '{"symbol":"BTC/USD","amount":1000,"currency":"AED","horizon":"1w"}'`,
  },
  {
    method: 'POST',
    path: '/api/drawings',
    desc: 'Draw on the chart people are looking at: levels, trend lines, zones and notes. It appears live with a 🤖 badge.',
    curl: `curl -s -X POST "${API_URL}/api/drawings" -H "content-type: application/json" -d '{"symbol":"BTC/USD","kind":"level","points":[{"t":${Date.now()},"p":95000}],"text":"Watch this floor","author":{"type":"agent","name":"Claude"}}'`,
  },
  {
    method: 'GET',
    path: '/api/stream',
    desc: 'Server-Sent Events: candles, summaries, events, drawings and alerts as they happen.',
    curl: `curl -N "${API_URL}/api/stream?symbols=BTC/USD&tf=1m"`,
  },
];

const MCP_SNIPPET = JSON.stringify({ mcpServers: { plainchart: { type: 'http', url: `${API_URL}/mcp` } } }, null, 2);

/** Level lines on the mini chart (agent levels dashed purple with a 🤖 tag). */
class LevelLines implements Overlay {
  readonly id = 'agents-levels';
  readonly layer = 'above' as const;
  private list: Drawing[] = [];
  private host: OverlayHost | null = null;
  set(list: Drawing[]) {
    this.list = list.filter((d) => d.kind === 'level' && d.points[0]);
    this.host?.invalidate();
  }
  attached(host: OverlayHost) {
    this.host = host;
  }
  detached() {
    this.host = null;
  }
  draw(v: OverlayView) {
    const { ctx, main } = v;
    ctx.save();
    ctx.font = `11px ${v.theme.fontFamily}`;
    ctx.textBaseline = 'bottom';
    for (const d of this.list) {
      const y = Math.round(v.priceToY(d.points[0].p)) + 0.5;
      if (!Number.isFinite(y) || y < main.y || y > main.y + main.h) continue;
      const agent = d.author.type === 'agent';
      ctx.strokeStyle = ctx.fillStyle = agent ? '#7b61e8' : '#334155';
      ctx.setLineDash(agent ? [5, 4] : []);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(main.x, y);
      ctx.lineTo(main.x + main.w, y);
      ctx.stroke();
      const title = agent ? `🤖 ${d.author.name}` : d.text ?? '';
      if (title) ctx.fillText(title, main.x + 6, y - 3);
    }
    ctx.restore();
  }
}

function MiniChart({ drawings }: { drawings: Drawing[] }) {
  const host = useRef<HTMLDivElement>(null);
  const levels = useRef(new LevelLines());

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const c = createChart(el, {
      intervalMs: 60_000,
      style: 'area',
      legend: false,
      interactive: false,
      theme: {
        ...lightTheme,
        background: '#ffffff',
        grid: '#f1f3f6',
        axisLine: '#eef0f3',
        text: '#98a2b3',
        line: '#2f8f5b',
        areaTop: 'rgba(47,143,91,0.16)',
        areaBottom: 'rgba(255,255,255,0)',
        fontFamily: "Adventor, 'Century Gothic', system-ui, sans-serif",
      },
    });
    c.addOverlay(levels.current);
    let alive = true;
    let first = true;
    const load = async () => {
      try {
        const page = await api.candles(SYMBOL, '1m', { limit: 120 });
        if (!alive) return;
        c.applyOptions({ pricePrecision: decimalsFor(SYMBOL, page.candles[page.candles.length - 1]?.c) });
        if (first) c.setHistory(page.candles);
        else c.merge(page.candles); // the engine applies its normal rules (duplicates ignored, newer bars updated)
        if (first) c.fitContent();
        first = false;
      } catch {
        // keep the last data
      }
    };
    void load();
    const t = setInterval(load, 2000);
    return () => {
      alive = false;
      clearInterval(t);
      c.destroy();
    };
  }, []);

  useEffect(() => {
    levels.current.set(drawings);
  }, [drawings]);

  return <div className="mini-chart" ref={host} />;
}

export default function AgentsPage() {
  const [state, setState] = useState<Record<string, unknown> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [demo, setDemo] = useState<{ busy: boolean; msg: string | null; ok: boolean }>({ busy: false, msg: null, ok: true });

  useEffect(() => {
    let alive = true;
    let ctl: AbortController | null = null;
    const load = async () => {
      ctl?.abort();
      ctl = new AbortController();
      try {
        const s = await api.chartState(SYMBOL, '1m', ctl.signal);
        if (alive) {
          setState(s);
          setErr(null);
        }
      } catch (e) {
        if ((e as { name?: string }).name === 'AbortError') return;
        if (alive) setErr(friendlyError(e, "Couldn't load the chart state. Is the backend running?"));
      }
    };
    void load();
    const t = setInterval(load, 2000);
    return () => {
      alive = false;
      clearInterval(t);
      ctl?.abort();
    };
  }, []);

  const drawings = (state?.drawings as Drawing[] | undefined) ?? [];

  const makeAgentDraw = async () => {
    setDemo({ busy: true, msg: null, ok: true });
    try {
      const levels = state?.keyLevels as { support?: { price: number }[] } | undefined;
      // Only draw a support level the backend actually detected. (Removed: inventing one 0.5% below the price.)
      const target = levels?.support?.[0]?.price;
      if (!target) {
        setDemo({ busy: false, ok: false, msg: 'No support level is detected on this chart right now, so there is nothing real to draw. Try again later.' });
        return;
      }
      const r = await api.createDrawing({
        symbol: SYMBOL,
        kind: 'level',
        points: [{ t: Date.now(), p: target }],
        text: 'Nearest support',
        author: { type: 'agent', name: 'Example agent' },
      });
      setDemo({ busy: false, ok: true, msg: `Added a level at ${formatPrice(SYMBOL, target)}. Open the main chart in another tab to watch it arrive. ${r.drawing.analysis?.summary ?? ''}` });
    } catch (e) {
      setDemo({ busy: false, ok: false, msg: friendlyError(e, "Couldn't add the drawing. Is the backend running?") });
    }
  };

  return (
    <div className="agents">
      <header className="agents-top">
        <a
          href="/app"
          className="btn btn-sm btn-ghost"
          onClick={(e) => {
            e.preventDefault();
            navigate('/app');
          }}
        >
          <IconArrowLeft size={15} /> Back to the chart
        </a>
      </header>

      <section className="agents-hero">
        <h1>This chart speaks JSON.</h1>
        <p className="agents-sub">Agents see exactly what people see: the same candles, the same plain-English summary, the same drawings.</p>
      </section>

      <section className="agents-demo">
        <div className="card agents-json">
          <div className="card-title">
            GET /api/chart-state/{PATH_SYMBOL}?tf=1m <span className="live-tag">● refreshes every 2 s</span>
          </div>
          {err && <div className="error-line">{err}</div>}
          <pre className="code">{state ? JSON.stringify(state, null, 2) : 'Loading…'}</pre>
        </div>
        <div className="card agents-mini">
          <div className="card-title">Same chart, for people</div>
          <MiniChart drawings={drawings} />
          {typeof state?.headline === 'string' && <p className="agents-headline">{state.headline as string}</p>}
          <div className="agents-try">
            <button className="btn btn-primary" onClick={() => void makeAgentDraw()} disabled={demo.busy}>
              <IconRobot size={16} /> {demo.busy ? 'Drawing…' : 'Try it: make an agent draw'}
            </button>
            {demo.msg && <p className={demo.ok ? 'muted small' : 'error-line'}>{demo.msg}</p>}
          </div>
        </div>
      </section>

      <section>
        <h2 className="agents-h2">Endpoints</h2>
        <div className="endpoints">
          {ENDPOINTS.map((e) => (
            <div key={e.path + e.method} className="card endpoint">
              <div className="endpoint-head">
                <span className={`method ${e.method.toLowerCase()}`}>{e.method}</span>
                <code>{e.path}</code>
              </div>
              <p>{e.desc}</p>
              <CopyButton text={e.curl} />
            </div>
          ))}
        </div>
      </section>

      <section className="card agents-mcp">
        <h2 className="agents-h2">MCP</h2>
        <p>
          Connect any MCP client to <code>{API_URL}/mcp</code> (streamable HTTP). Tools cover chart state, candles, scenarios, drawings and alerts.
        </p>
        <pre className="code">{MCP_SNIPPET}</pre>
        <div className="agents-links">
          <CopyButton text={MCP_SNIPPET} label="Copy config" />
          <a className="btn btn-sm" href={`${API_URL}/openapi.json`} target="_blank" rel="noreferrer">
            /openapi.json
          </a>
          <a className="btn btn-sm" href={`${API_URL}/llms.txt`} target="_blank" rel="noreferrer">
            /llms.txt
          </a>
          <a className="btn btn-sm" href={`${API_URL}/docs`} target="_blank" rel="noreferrer">
            API docs
          </a>
        </div>
      </section>

      <footer className="agents-foot muted small">
        Charts drawn by our own engine (chart-core). Describes what the chart shows. Not financial advice.
      </footer>
    </div>
  );
}
