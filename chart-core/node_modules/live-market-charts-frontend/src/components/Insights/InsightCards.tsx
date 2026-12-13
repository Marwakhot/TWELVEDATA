// Four small plain-English cards under the chart: last hour, direction, momentum, calm or choppy.
// All read from the live summary the backend already sends.
import { IconArrowNarrowRight, IconArrowUpRight, IconArrowDownRight, IconWaveSine } from '@tabler/icons-react';
import type { ChartSummary } from '../../api/types';
import { dirClass, signedPct } from '../../lib/format';
import { useChart } from '../../store/useChart';
import { usePractice } from '../../store/usePractice';

const TREND_WORD: Record<ChartSummary['trend']['direction'], string> = { up: 'Rising', down: 'Falling', sideways: 'Drifting sideways' };
const STRENGTH_WORD: Record<ChartSummary['trend']['strength'], string> = { strong: 'clearly', moderate: 'steadily', weak: 'gently' };

const MOMENTUM: Record<ChartSummary['momentum']['state'], { word: string; line: string }> = {
  overbought: { word: 'Stretched up', line: 'It has risen unusually fast.' },
  strong: { word: 'Buyers leading', line: 'Buyers have the upper hand.' },
  neutral: { word: 'Balanced', line: 'Neither side is in control.' },
  weak: { word: 'Sellers leading', line: 'Sellers have the upper hand.' },
  oversold: { word: 'Stretched down', line: 'It has fallen unusually fast.' },
  unknown: { word: 'Not enough data', line: 'Waiting for more candles.' },
};

const VOL: Record<ChartSummary['volatility']['state'], { word: string; line: string; bars: number }> = {
  low: { word: 'Calm', line: 'Smaller swings than usual.', bars: 1 },
  normal: { word: 'Normal', line: 'Swings are about usual.', bars: 3 },
  high: { word: 'Choppy', line: 'Bigger swings than usual.', bars: 5 },
  unknown: { word: 'Not enough data', line: 'Waiting for more candles.', bars: 0 },
};

/** Half-ring gauge, 0..100. */
function Gauge({ value }: { value: number | null }) {
  // Unknown RSI draws an empty gauge, not a fake neutral 50.
  const v = value == null ? 0 : Math.max(0, Math.min(100, value));
  const a = Math.PI * (1 - v / 100);
  const r = 26;
  const x = 32 + r * Math.cos(a);
  const y = 32 - r * Math.sin(a);
  return (
    <svg className="ins-gauge" viewBox="0 0 64 38" aria-hidden="true">
      <path d="M6 32 A26 26 0 0 1 58 32" className="g-track" />
      <path d="M6 32 A26 26 0 0 1 58 32" className="g-fill" pathLength={100} style={{ strokeDasharray: `${v} 100` }} />
      {value != null && <circle cx={x} cy={y} r="4" className="g-knob" />}
    </svg>
  );
}

function Bars({ n }: { n: number }) {
  return (
    <span className="ins-bars" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((i) => (
        <i key={i} className={i < n ? 'on' : ''} style={{ height: `${8 + i * 4}px` }} />
      ))}
    </span>
  );
}

export function InsightCards() {
  const s = useChart((st) => st.summary);
  const practicing = usePractice((st) => st.active);
  if (practicing) return null;

  if (!s) {
    return (
      <div className="insights" aria-busy="true">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="ins-card">
            <span className="skeleton" style={{ height: 12, width: '50%' }} />
            <span className="skeleton" style={{ height: 26, width: '70%', marginTop: 12 }} />
          </div>
        ))}
      </div>
    );
  }

  const h1 = s.change['1h'];
  const h24 = s.change['24h'];
  const trend = s.trend;
  const TrendIcon = trend.direction === 'up' ? IconArrowUpRight : trend.direction === 'down' ? IconArrowDownRight : IconArrowNarrowRight;
  const mom = MOMENTUM[s.momentum.state];
  const vol = VOL[s.volatility.state];

  return (
    <div className="insights" aria-label="What the chart says">
      <div className="ins-card rv" style={{ ['--d' as string]: '0.05s' }}>
        <span className="ins-lbl">Last hour</span>
        <span className={`ins-big ${dirClass(h1)}`}>{h1 == null ? '–' : signedPct(h1)}</span>
        <span className="ins-line">{h24 == null ? 'No 24-hour change yet.' : `${signedPct(h24)} over 24 hours`}</span>
      </div>
      <div className={`ins-card rv tone-${trend.direction}`} style={{ ['--d' as string]: '0.1s' }}>
        <span className="ins-lbl">Direction</span>
        <span className="ins-big ins-row">
          <span className={`ins-ic ${trend.direction}`}>
            <TrendIcon size={16} aria-hidden="true" />
          </span>
          {TREND_WORD[trend.direction]}
        </span>
        <span className="ins-line" title={trend.basis}>
          {trend.direction === 'sideways' ? 'No clear direction right now.' : `Moving ${STRENGTH_WORD[trend.strength]} ${trend.direction}.`}
        </span>
      </div>
      <div className="ins-card rv" style={{ ['--d' as string]: '0.15s' }}>
        <span className="ins-lbl">Momentum</span>
        <span className="ins-big ins-row">
          <Gauge value={s.momentum.rsi} />
          {mom.word}
        </span>
        <span className="ins-line">
          {mom.line}
          {s.momentum.rsi != null && <span className="ins-dim"> RSI {Math.round(s.momentum.rsi)}</span>}
        </span>
      </div>
      <div className="ins-card rv" style={{ ['--d' as string]: '0.2s' }}>
        <span className="ins-lbl">
          <IconWaveSine size={12} aria-hidden="true" /> Calm or choppy
        </span>
        <span className="ins-big ins-row">
          <Bars n={vol.bars} />
          {vol.word}
        </span>
        <span className="ins-line">{vol.line}</span>
      </div>
    </div>
  );
}
