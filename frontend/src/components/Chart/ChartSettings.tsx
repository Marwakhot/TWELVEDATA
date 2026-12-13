import { IconAdjustmentsHorizontal } from '@tabler/icons-react';
import { useRef, useState } from 'react';
import { useDismiss } from '../../lib/hooks';
import { useChart } from '../../store/useChart';
import { useMarket } from '../../store/useMarket';
import { useScenario } from '../../store/useScenario';

export function ChartSettings() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const showLevels = useChart((s) => s.showLevels);
  const showMarkers = useChart((s) => s.showMarkers);
  const setShowLevels = useChart((s) => s.setShowLevels);
  const setShowMarkers = useChart((s) => s.setShowMarkers);
  const logScale = useChart((s) => s.logScale);
  const setLogScale = useChart((s) => s.setLogScale);
  const showCone = useScenario((s) => s.showOnChart);
  const hasScenario = useScenario((s) => !!s.result);
  const setScenario = useScenario((s) => s.set);
  const mode = useMarket((s) => s.mode);
  useDismiss([ref], () => setOpen(false), open);
  const simple = mode === 'simple';
  return (
    <div className="chart-settings" ref={ref}>
      <button className={`icon-btn chart-settings-btn${open ? ' active' : ''}`} aria-label="Chart settings" aria-expanded={open} onClick={() => setOpen(!open)}>
        <IconAdjustmentsHorizontal size={18} />
      </button>
      {open && (
        <div className="popover settings-pop" role="dialog" aria-label="Chart settings">
          <label className="switch-row">
            <input type="checkbox" checked={showLevels} onChange={(e) => setShowLevels(e.target.checked)} />
            <span>{simple ? 'Floors & ceilings' : 'Support & resistance'}</span>
          </label>
          <label className="switch-row">
            <input type="checkbox" checked={showMarkers} onChange={(e) => setShowMarkers(e.target.checked)} />
            <span>Story markers</span>
          </label>
          <label className="switch-row" title="Equal percentage moves take equal height. Best for long histories.">
            <input type="checkbox" checked={logScale} onChange={(e) => setLogScale(e.target.checked)} />
            <span>Log scale</span>
          </label>
          <label className={`switch-row${hasScenario ? '' : ' disabled'}`}>
            <input type="checkbox" checked={showCone} disabled={!hasScenario} onChange={(e) => setScenario({ showOnChart: e.target.checked })} />
            <span>Scenario cone</span>
          </label>
        </div>
      )}
    </div>
  );
}
