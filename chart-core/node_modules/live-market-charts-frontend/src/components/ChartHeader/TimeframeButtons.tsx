import { TF_LABEL, TF_PRO, TF_SIMPLE, useMarket } from '../../store/useMarket';
import { usePractice } from '../../store/usePractice';

export function TimeframeButtons() {
  const tf = useMarket((s) => s.tf);
  const mode = useMarket((s) => s.mode);
  const setTf = useMarket((s) => s.setTf);
  const practicing = usePractice((s) => s.active);
  const list = mode === 'pro' ? TF_PRO : TF_SIMPLE;
  return (
    <div className="seg tf-seg" role="group" aria-label="Timeframe">
      {list.map((t) => (
        <button
          key={t}
          aria-pressed={tf === t && !practicing}
          onClick={() => setTf(t)}
          title={`${TF_LABEL[t]} candles (${TF_PRO.indexOf(t) + 1})`}
        >
          {TF_LABEL[t]}
        </button>
      ))}
    </div>
  );
}
