import { IconBell, IconTrash } from '@tabler/icons-react';
import { useRef, useState } from 'react';
import { useDismiss } from '../../lib/hooks';
import { useAlerts } from '../../store/useAlerts';

export function AlertsBell() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const wrap = useRef<HTMLDivElement>(null);
  const { alerts, creating, error, createAlert, deleteAlert, refreshAlerts, clearError } = useAlerts();
  const active = alerts.filter((a) => a.active);

  useDismiss([wrap], () => setOpen(false), open);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await createAlert(text)) setText('');
  };

  return (
    <div className="bell" ref={wrap}>
      <button
        className={`icon-btn${open ? ' active' : ''}`}
        aria-label={`Alerts (${active.length} active)`}
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          if (!open) void refreshAlerts();
        }}
      >
        <IconBell size={19} />
        {active.length > 0 && <span className="badge-count">{active.length}</span>}
      </button>
      {open && (
        <div className="popover bell-pop">
          <form onSubmit={submit}>
            <label className="bell-label" htmlFor="alert-text">
              Tell me when…
            </label>
            <div className="bell-row">
              <input
                id="alert-text"
                className={`input${error ? ' invalid' : ''}`}
                placeholder="Tell me if Bitcoin drops below 95k"
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  if (error) clearError();
                }}
                autoFocus
              />
              <button className="btn btn-primary" disabled={creating} type="submit">
                {creating ? 'Setting…' : 'Set alert'}
              </button>
            </div>
            {error && (
              <div className="bell-error" role="alert">
                <div className="error-line">{error.message}</div>
                {error.hint && <div className="muted small">{error.hint}</div>}
              </div>
            )}
          </form>
          <div className="bell-list">
            {alerts.length === 0 && <div className="muted small">No alerts yet. Alerts fire once, then switch off.</div>}
            {alerts.slice(0, 8).map((a) => (
              <div key={a.id} className={`bell-item${a.active ? '' : ' fired'}`}>
                <span className="bell-desc">
                  {a.active ? '🔔' : '✓'} {a.description}
                </span>
                <button className="icon-btn" aria-label="Delete alert" onClick={() => void deleteAlert(a.id)}>
                  <IconTrash size={15} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
