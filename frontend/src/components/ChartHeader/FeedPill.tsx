import { useEffect, useState } from 'react';
import { useChart } from '../../store/useChart';
import { useMarket } from '../../store/useMarket';
import { usePractice } from '../../store/usePractice';

/** LIVE / CONNECTING / DISCONNECTED / NO LIVE DATA / CLOSED / PRACTICE. Only says LIVE when live ticks are arriving. */
export function FeedPill() {
  const feed = useMarket((s) => s.feed);
  const feedDetail = useMarket((s) => s.feedDetail);
  const symbol = useMarket((s) => s.symbol);
  const status = useMarket((s) => s.marketStatus);
  const practicing = usePractice((s) => s.active);
  const livePulse = useChart((s) => s.livePulse);
  const [pulse, setPulse] = useState(false);

  useEffect(() => {
    if (!livePulse) return;
    setPulse(true);
    const t = setTimeout(() => setPulse(false), 1500);
    return () => clearTimeout(t);
  }, [livePulse]);

  if (practicing) return <span className="pill pill-practice">PRACTICE</span>;
  if (feed === 'rejected') {
    return (
      <span className="pill pill-down" title={feedDetail ?? `Twelve Data rejected the live subscription for ${symbol}.`}>
        NO LIVE DATA
      </span>
    );
  }
  if (feed === 'disconnected') {
    return (
      <span className="pill pill-down" title="The connection to live market data is down. Reconnecting…">
        DISCONNECTED
      </span>
    );
  }
  if (feed === 'closed' || (status && !status.open)) {
    return (
      <span className="pill pill-closed" title={status?.headline ?? 'Market closed'}>
        CLOSED
      </span>
    );
  }
  if (feed === 'connecting') {
    return (
      <span className="pill pill-connecting" title="Waiting for the first live price.">
        CONNECTING…
      </span>
    );
  }
  // Live, but the server says no price has arrived for a while: say "quiet" instead of a bare LIVE.
  if (feedDetail) {
    return (
      <span className="pill pill-connecting" title={feedDetail}>
        <span className="dot" aria-hidden="true" /> LIVE · QUIET
      </span>
    );
  }
  return (
    <span className={`pill pill-live${pulse ? ' pulse' : ''}`} title="Streaming live prices">
      <span className="dot" aria-hidden="true" /> LIVE
    </span>
  );
}
