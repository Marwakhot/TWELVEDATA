import { IconX } from '@tabler/icons-react';
import { useRef } from 'react';
import { useDismiss } from '../../lib/hooks';
import { formatPrice } from '../../lib/format';
import { candleTime } from '../../lib/time';
import { useChart } from '../../store/useChart';
import { useMarket } from '../../store/useMarket';

export function EventPopover({ width, height }: { width: number; height: number }) {
  const pop = useChart((s) => s.eventPop);
  const setPop = useChart((s) => s.setEventPop);
  const tf = useMarket((s) => s.tf);
  const symbol = useMarket((s) => s.symbol);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss([ref], () => setPop(null), !!pop);
  if (!pop) return null;
  const W = 270;
  const left = Math.max(8, Math.min(width - W - 8, pop.x - W / 2));
  const top = pop.y > height / 2 ? Math.max(8, pop.y - 150) : pop.y + 16;
  const e = pop.event;
  return (
    <div className="popover event-pop" ref={ref} style={{ left, top, width: W }} role="dialog" aria-label={e.title}>
      <div className="dc-head">
        <span className={`ev-dir ${e.direction ?? 'flat'}`} aria-hidden="true">
          {e.direction === 'up' ? '▲' : e.direction === 'down' ? '▼' : '●'}
        </span>
        <span className="dc-kind">{e.title}</span>
        <button className="icon-btn dc-close" aria-label="Close" onClick={() => setPop(null)}>
          <IconX size={15} />
        </button>
      </div>
      <p className="dc-analysis">{e.detail}</p>
      <div className="muted small">
        {candleTime(e.t, tf)} · {formatPrice(symbol, e.price)}
      </div>
    </div>
  );
}
