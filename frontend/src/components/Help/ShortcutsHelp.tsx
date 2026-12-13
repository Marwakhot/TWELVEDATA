import { IconRoute, IconX } from '@tabler/icons-react';
import { useRef } from 'react';
import { useDismiss } from '../../lib/hooks';
import { useUi } from '../../store/useUi';

const ROWS: [string, string][] = [
  ['⌘/Ctrl + K', 'Command bar'],
  ['1 – 6', 'Timeframes (1m, 5m, 15m, 1h, 4h, 1D)'],
  ['T  L  Z  M  N', 'Trend line, Level, Zone, Measure, Note (Pro)'],
  ['Del', 'Delete the selected drawing'],
  ['Esc', 'Cancel tool / close popover'],
  ['Space', 'Play / pause in practice'],
  ['→  /  ←', 'Step / pause in practice'],
  ['P', 'Switch Simple / Pro'],
  ['F', 'Focus mode (chart only)'],
  ['?', 'This help'],
];

export function ShortcutsHelp() {
  const setOpen = useUi((s) => s.setHelpOpen);
  const setTourOpen = useUi((s) => s.setTourOpen);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss([ref], () => setOpen(false));
  return (
    <div className="modal-backdrop">
      <div className="modal card" ref={ref} role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">
        <div className="modal-head">
          <h2>Keyboard shortcuts</h2>
          <button className="btn btn-sm tour-again" onClick={() => setTourOpen(true)}>
            <IconRoute size={14} aria-hidden="true" /> Take the tour
          </button>
          <button className="icon-btn" aria-label="Close" onClick={() => setOpen(false)} autoFocus>
            <IconX size={16} />
          </button>
        </div>
        <table className="shortcuts">
          <tbody>
            {ROWS.map(([k, v]) => (
              <tr key={k}>
                <td>
                  {k.split('  ').map((x) => (
                    <span key={x} className="kbd">
                      {x}
                    </span>
                  ))}
                </td>
                <td>{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
