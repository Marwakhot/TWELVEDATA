import { useMarket } from '../../store/useMarket';

export function ModeToggle() {
  const mode = useMarket((s) => s.mode);
  const setMode = useMarket((s) => s.setMode);
  return (
    <div className="seg" role="group" aria-label="Chart mode">
      <button aria-pressed={mode === 'simple'} onClick={() => setMode('simple')} title="Simple mode (P)">
        Simple
      </button>
      <button aria-pressed={mode === 'pro'} onClick={() => setMode('pro')} title="Pro mode (P)">
        Pro
      </button>
    </div>
  );
}
