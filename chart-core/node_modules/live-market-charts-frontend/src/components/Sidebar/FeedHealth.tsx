// Feed health: how the chart engine treated every live update for the open chart.
// Lets a user (or a support engineer) tell "the market is quiet" apart from "the feed is broken".
import { useEffect, useState } from 'react';
import type { ChartStats } from 'chart-core';
import { chartFeed } from '../../store/chartFeed';
import { useMarket } from '../../store/useMarket';

type Key = keyof ChartStats;

interface Row {
  key: Key;
  label: string;
  meaning: string;
  /** A non-zero count is worth a look (amber), not a failure. */
  warn?: boolean;
}

const GROUPS: { title: string; rows: Row[] }[] = [
  {
    title: 'Applied',
    rows: [
      { key: 'appended', label: 'New candles', meaning: 'A new bar after the last one.' },
      { key: 'updated', label: 'Updated', meaning: 'The forming candle changed.' },
      { key: 'inserted', label: 'Filled in late', meaning: 'A missing bar arrived later and was put in place.' },
    ],
  },
  {
    title: 'Ignored (on purpose)',
    rows: [
      { key: 'duplicate', label: 'Duplicates', meaning: 'Same values as already shown.' },
      { key: 'stale', label: 'Out of order', meaning: 'An older version of a bar arrived late.', warn: true },
      { key: 'misaligned', label: 'Off the bar grid', meaning: "Its time doesn't fit this timeframe.", warn: true },
      { key: 'rejected', label: 'Invalid', meaning: 'Broken numbers, e.g. high below low.', warn: true },
    ],
  },
  {
    title: 'Connection',
    rows: [
      { key: 'gaps', label: 'Gaps', meaning: 'Intervals with no data (shown hatched on the chart).', warn: true },
      { key: 'resyncs', label: 'Resyncs', meaning: 'Reconnects where missed bars were filled in.' },
      { key: 'buffered', label: 'Held during resync', meaning: 'Updates paused while catching up, then applied.' },
      { key: 'dropped', label: 'Dropped (buffer full)', meaning: 'Too many updates during a long resync.', warn: true },
    ],
  },
  {
    title: 'Engine',
    rows: [
      { key: 'trimmed', label: 'Old bars released', meaning: 'Oldest bars freed to keep memory bounded.' },
      { key: 'frames', label: 'Frames drawn', meaning: 'Many updates share one frame: no flicker.' },
    ],
  },
];

const FEED_WORD: Record<string, string> = {
  live: 'Live',
  closed: 'Market closed',
  connecting: 'Connecting',
  disconnected: 'Disconnected',
  rejected: 'Not available on this plan',
  history: 'History',
};

function verdict(s: ChartStats | null, feed: string): string {
  if (!s) return 'Waiting for the chart…';
  if (feed === 'disconnected') return 'The connection dropped. The chart keeps what it has and will catch up when it is back.';
  if (feed === 'closed') return 'The market is closed, so no new prices are expected.';
  if (s.rejected + s.misaligned + s.dropped > 0) return 'Some updates were bad and were ignored. The chart only shows data it could trust.';
  if (s.gaps > 0) return 'There were gaps in the data. They stay visible on the chart instead of being hidden.';
  return 'Everything that arrived was applied cleanly.';
}

export function FeedHealth() {
  const [stats, setStats] = useState<ChartStats | null>(() => chartFeed.controller()?.feedHealth() ?? null);
  const feed = useMarket((s) => s.feed);
  const symbol = useMarket((s) => s.symbol);
  const tf = useMarket((s) => s.tf);

  useEffect(() => {
    const read = () => setStats(chartFeed.controller()?.feedHealth() ?? null);
    read();
    const id = window.setInterval(read, 1000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <section className="card side-card feed-health" aria-label="Feed health">
      <div className="fh-head">
        <div>
          <div className="card-title">FEED HEALTH</div>
          <h3>
            {symbol} · {tf}
          </h3>
        </div>
        <span className={`fh-pill fh-${feed}`}>{FEED_WORD[feed] ?? feed}</span>
      </div>
      <p className="hint fh-verdict">{verdict(stats, feed)}</p>
      {GROUPS.map((g) => (
        <div key={g.title} className="fh-group">
          <div className="fh-group-title">{g.title}</div>
          {g.rows.map((r) => {
            const v = stats ? stats[r.key] : 0;
            return (
              <div key={r.key} className={`fh-row${r.warn && v > 0 ? ' fh-warn' : ''}`} title={r.meaning}>
                <span className="fh-label">
                  {r.label}
                  <small>{r.meaning}</small>
                </span>
                <b className="mono">{v.toLocaleString()}</b>
              </div>
            );
          })}
        </div>
      ))}
      <p className="hint fh-foot">Counts since this chart opened. Switching symbol or timeframe keeps counting.</p>
    </section>
  );
}
