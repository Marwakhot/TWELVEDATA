// Tiny display pieces shared by the Scenario Lab cards.
import { formatMoney } from '../../shared/analysis/format';
import { useCountUp } from './hooks';

export function Money({ value, currency }: { value: number; currency: string }) {
  const v = useCountUp(value);
  return <>{formatMoney(v, currency)}</>;
}

export function Ring({ value, tone }: { value: number; tone: 'up' | 'down' | 'ink' }) {
  const v = Math.max(0, Math.min(1, value));
  return (
    <svg className={`scn-ring ${tone}`} viewBox="0 0 44 44" aria-hidden="true">
      <circle cx="22" cy="22" r="18" className="r-track" />
      <circle cx="22" cy="22" r="18" className="r-fill" pathLength={100} style={{ strokeDasharray: `${v * 100} 100` }} />
    </svg>
  );
}
