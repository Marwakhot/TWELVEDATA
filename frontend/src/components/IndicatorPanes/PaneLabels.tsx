// Labels for indicator panes (RSI / MACD / Volume) and the overlay legend; tap any → "what this means".
import { IconHelpCircle } from '@tabler/icons-react';
import { useState } from 'react';
import { useChart } from '../../store/useChart';
import { Explainer } from '../Explainer/Explainer';

export function PaneLabels() {
  const panes = useChart((s) => s.panes);
  const [open, setOpen] = useState<{ id: string; top: number; left: number } | null>(null);
  if (!panes.length) return null;
  const overlays = panes.filter((p) => p.pane === 0);
  const lower = panes.filter((p) => p.pane > 0);
  // one label per pane (MACD has several series but one def)
  const seen = new Set<number>();

  const openAt = (id: string, e: React.MouseEvent) => {
    const host = (e.currentTarget as HTMLElement).closest('.chart-area') as HTMLElement | null;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const hr = host?.getBoundingClientRect();
    const left = hr ? Math.min(r.left - hr.left, hr.width - 330) : 8;
    const top = hr ? r.bottom - hr.top + 6 : 30;
    setOpen({ id, top: Math.max(4, hr ? Math.min(top, hr.height - 260) : top), left: Math.max(4, left) });
  };

  return (
    <>
      {overlays.length > 0 && (
        <div className="legend" style={{ top: 8 }}>
          {overlays.map((p) => (
            <button key={p.id} className="legend-item" onClick={(e) => openAt(p.id, e)} aria-label={`${p.title}: what this means`}>
              <span className="legend-swatch" style={{ background: p.color }} aria-hidden="true" />
              {p.title}
              <IconHelpCircle size={13} aria-hidden="true" />
            </button>
          ))}
        </div>
      )}
      {lower.map((p) => {
        if (seen.has(p.pane)) return null;
        seen.add(p.pane);
        return (
          <div key={p.id} className="legend pane-legend" style={{ top: p.top + 6 }}>
            <button className="legend-item" onClick={(e) => openAt(p.id, e)} aria-label={`${p.title}: what this means`}>
              <span className="legend-swatch" style={{ background: p.color }} aria-hidden="true" />
              {p.title}
              <IconHelpCircle size={13} aria-hidden="true" />
            </button>
          </div>
        );
      })}
      {open && <Explainer id={open.id} top={open.top} left={open.left} onClose={() => setOpen(null)} />}
    </>
  );
}
