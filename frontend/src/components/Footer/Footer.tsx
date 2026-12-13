import { IconArrowRight, IconRoute } from '@tabler/icons-react';
import { navigate } from '../../lib/router';
import { friendlyWhen, utcOffsetLabel } from '../../lib/time';
import { assetClassOf } from '../../shared/analysis/assets';
import type { AssetClass } from '../../shared/types';
import { useMarket } from '../../store/useMarket';
import { usePractice } from '../../store/usePractice';
import { useUi } from '../../store/useUi';

const CLOSED_LABEL: Record<AssetClass, string> = {
  crypto: 'Crypto markets are',
  stock: 'Stocks are',
  forex: 'Forex markets are',
  commodity: 'Gold & oil markets are',
  etf: 'ETFs are',
  index: 'Indices are',
};

export function Footer() {
  const symbol = useMarket((s) => s.symbol);
  const status = useMarket((s) => s.marketStatus);
  const feed = useMarket((s) => s.feed);
  const feedDetail = useMarket((s) => s.feedDetail);
  const practicing = usePractice((s) => s.active);
  const setTourOpen = useUi((s) => s.setTourOpen);
  const cls = assetClassOf(symbol);

  let message: string | null = null;
  if (!practicing && feed === 'rejected') {
    message = feedDetail ?? `Twelve Data rejected the live subscription for ${symbol}, so there are no live prices for it. The chart shows the last real prices only.`;
  } else if (!practicing && feed === 'disconnected') {
    message = 'The live data connection is down, so prices are not updating. Reconnecting…';
  } else if (!practicing && status && !status.open) {
    message = `${CLOSED_LABEL[cls]} closed.${status.nextOpen ? ` They reopen ${friendlyWhen(status.nextOpen)} (${utcOffsetLabel()}).` : ''} Showing the last prices; Scenario Lab still works on history.`;
  }

  return (
    <footer className="footer">
      <div className="footer-status">
        {message && (
          <span className="footer-badge" role="status">
            {message}
          </span>
        )}
      </div>
      <button type="button" className="footer-tour" onClick={() => setTourOpen(true)}>
        <IconRoute size={14} aria-hidden="true" /> Take the tour
      </button>
      <a
        href="/agents"
        className="footer-agents"
        onClick={(e) => {
          e.preventDefault();
          navigate('/agents');
        }}
      >
        For developers and AI agents <IconArrowRight size={14} />
      </a>
      <span className="footer-attr">Charts by chart-core, our own canvas engine</span>
    </footer>
  );
}
