import { IconPlayerTrackNext } from '@tabler/icons-react';
import { dirClass, friendlyName, signedPct } from '../../lib/format';
import { TF_LABEL, useMarket } from '../../store/useMarket';
import { chartFeed } from '../../store/chartFeed';
import { useChart } from '../../store/useChart';
import { usePractice } from '../../store/usePractice';
import { FeedPill } from './FeedPill';
import { IndicatorMenu } from './IndicatorMenu';
import { PriceTicker } from './PriceTicker';
import { TimeframeButtons } from './TimeframeButtons';

export function ChartHeader() {
  const liveSymbol = useMarket((s) => s.symbol);
  const mode = useMarket((s) => s.mode);
  const price = useChart((s) => s.price);
  const changePct = useChart((s) => s.changePct);
  const changePeriod = useChart((s) => s.changePeriod);
  const atLiveEdge = useChart((s) => s.atLiveEdge);
  const status = useChart((s) => s.status);
  const session = usePractice((s) => s.session);
  const practicing = usePractice((s) => s.active);
  const symbol = practicing && session ? session.symbol : liveSymbol;
  const dir = dirClass(changePct);

  return (
    <div className="chart-header">
      <div className="ch-left">
        <div className="ch-title">
          <span className="ch-symbol">{symbol}</span>
          <span className="ch-name">· {friendlyName(symbol)}</span>
          {practicing && session && <span className="ch-name">· {TF_LABEL[session.tf]} replay</span>}
        </div>
        <div className="ch-price-row">
          <PriceTicker symbol={symbol} price={status === 'error' ? null : price} />
          {!practicing && changePct !== null && changePeriod && (
            <span className={`ch-change ${dir}`} title={changePeriod === '24h' ? 'Change over the last 24 hours' : 'Change over the last hour (no 24-hour history yet)'}>
              {signedPct(changePct)} <small>{changePeriod === '24h' ? '24h' : '1h'}</small>
            </span>
          )}
          <FeedPill />
        </div>
      </div>
      <div className="ch-right">
        {!atLiveEdge && status === 'ready' && (
          <button className="btn btn-sm jump-now" onClick={() => chartFeed.scrollToNow()} aria-label="Jump to the latest candle">
            Now <IconPlayerTrackNext size={14} />
          </button>
        )}
        {!practicing && <TimeframeButtons />}
        {mode === 'pro' && <IndicatorMenu />}
      </div>
    </div>
  );
}
