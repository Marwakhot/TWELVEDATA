import { memo } from 'react';
import { dirClass, formatPlain, signedPct } from '../../lib/format';
import { TAB_LABEL, useMarket } from '../../store/useMarket';
import { MarketTabs } from '../TopBar/MarketTabs';
import { usePractice } from '../../store/usePractice';
import { Sparkline } from './Sparkline';

const Row = memo(function Row({ symbol, name, active }: { symbol: string; name: string; active: boolean }) {
  const q = useMarket((s) => s.quotes[symbol]);
  const setSymbol = useMarket((s) => s.setSymbol);
  const exitPractice = usePractice((s) => s.exit);
  const practicing = usePractice((s) => s.active);
  const dir = dirClass(q?.changePct);
  return (
    <button
      className={`wl-row${active ? ' active' : ''}`}
      onClick={() => {
        if (practicing) exitPractice();
        setSymbol(symbol);
      }}
      aria-current={active ? 'true' : undefined}
      aria-label={`${name}${q?.price != null ? `, ${formatPlain(symbol, q.price)}` : ''}${q?.changePct != null ? `, ${signedPct(q.changePct)}` : ''}`}
    >
      <span className="wl-name">
        <span className="wl-title">{name}</span>
        <span className="wl-sym mono">{symbol}</span>
      </span>
      {q?.spark?.length ? <Sparkline points={q.spark} up={(q.changePct ?? 0) >= 0} /> : <span className="skeleton" style={{ width: 64, height: 20 }} />}
      <span className="wl-nums">
        {q?.price != null ? <span className="wl-price mono">{formatPlain(symbol, q.price)}</span> : <span className="skeleton" style={{ width: 64, height: 14 }} />}
        <span className={`wl-chg mono ${dir}`}>{q?.changePct != null ? signedPct(q.changePct) : ' '}</span>
      </span>
    </button>
  );
});

export function Watchlist() {
  const watchlist = useMarket((s) => s.watchlist);
  const symbol = useMarket((s) => s.symbol);
  const cls = useMarket((s) => s.activeClass);
  const markets = useMarket((s) => s.markets);
  const closed = markets.find((m) => m.class === cls)?.open === false;
  return (
    <section className="card side-card watchlist rv" aria-labelledby="wl-h">
      <h2 className="card-title" id="wl-h">
        Watchlist <span className="card-sub">{TAB_LABEL[cls]}{closed ? ' · closed' : ''}</span>
      </h2>
      <MarketTabs />
      <div className="wl-list">
        {watchlist.map((w) => (
          <Row key={w.symbol} symbol={w.symbol} name={w.name} active={w.symbol === symbol} />
        ))}
      </div>
    </section>
  );
}
