// 100-dot grid (10×10): green = gain, red = loss, sorted. Dots fill in (8 ms stagger) on a new result;
// live updates transition colours smoothly.
import { memo, useEffect, useState } from 'react';
import type { ScenarioResult } from '../../api/types';
import { prefersReducedMotion } from '../../lib/throttle';

export const DotGrid = memo(function DotGrid({ dots, revealId }: { dots: ScenarioResult['dots']; revealId: number }) {
  const [shown, setShown] = useState(100);
  useEffect(() => {
    if (prefersReducedMotion()) {
      setShown(100);
      return;
    }
    setShown(0);
    let n = 0;
    const t = setInterval(() => {
      n = Math.min(100, n + 2);
      setShown(n);
      if (n >= 100) clearInterval(t);
    }, 16); // ~8 ms per dot
    return () => clearInterval(t);
  }, [revealId]);

  const sorted = [...dots].sort((a, b) => b.value - a.value).slice(0, 100);
  const gains = sorted.filter((d) => d.outcome === 'gain').length;
  const losses = sorted.filter((d) => d.outcome === 'loss').length;
  return (
    <div className="dotgrid-wrap">
      <div className="dotgrid" role="img" aria-label={`${gains} out of 100 outcomes were gains, ${losses} were losses.`}>
        {sorted.map((d, i) => (
          <span key={i} className={`dg-dot ${d.outcome}${i < shown ? ' on' : ''}`} />
        ))}
      </div>
      <div className="dotgrid-legend">
        <span>
          <i className="dg-dot gain on" aria-hidden="true" /> {gains} gain
        </span>
        <span>
          <i className="dg-dot loss on" aria-hidden="true" /> {losses} loss
        </span>
        <span className="muted">out of 100 futures</span>
      </div>
    </div>
  );
});
