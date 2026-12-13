// "What this means" popover for an indicator, computed locally with the shared explain.ts (same text as the API).
import { IconX } from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import { useDismiss } from '../../lib/hooks';
import type { Explanation } from '../../shared/analysis/explain';
import { chartFeed } from '../../store/chartFeed';

export function Explainer({ id, top, left, onClose }: { id: string; top: number; left: number; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [ex, setEx] = useState<Explanation | null>(() => chartFeed.explain(id));
  useDismiss([ref], onClose);

  // keep the value fresh while open
  useEffect(() => {
    const t = setInterval(() => setEx(chartFeed.explain(id)), 1000);
    return () => clearInterval(t);
  }, [id]);

  return (
    <div className="popover explainer" ref={ref} style={{ top, left }} role="dialog" aria-label="What this means">
      <div className="explainer-head">
        <div className="explainer-title">{ex?.title ?? 'Indicator'}</div>
        <button className="icon-btn" aria-label="Close" onClick={onClose}>
          <IconX size={15} />
        </button>
      </div>
      {ex ? (
        <>
          <div className="explainer-value mono">{ex.valueText}</div>
          <div className="explainer-sec">
            <div className="pop-label">What it means</div>
            <p>{ex.meaning}</p>
          </div>
          <div className="explainer-sec">
            <div className="pop-label">What to watch</div>
            <p>{ex.whatToWatch}</p>
          </div>
        </>
      ) : (
        <p className="muted">Not enough data yet.</p>
      )}
    </div>
  );
}
