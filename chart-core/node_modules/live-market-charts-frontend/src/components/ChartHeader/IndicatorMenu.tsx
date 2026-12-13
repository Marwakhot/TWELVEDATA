import { IconPlus, IconX } from '@tabler/icons-react';
import { useRef, useState } from 'react';
import { useDismiss } from '../../lib/hooks';
import type { IndicatorKind } from '../../shared/analysis/indicators';
import { indicatorTitle, type IndicatorDef } from '../Chart/controller';
import { useChart } from '../../store/useChart';

interface Choice {
  kind: IndicatorKind;
  name: string;
  hint: string;
  params: { label: string; def: number; step?: number }[];
}

const CHOICES: Choice[] = [
  { kind: 'sma', name: 'SMA', hint: 'Simple moving average', params: [{ label: 'Period', def: 20 }] },
  { kind: 'ema', name: 'EMA', hint: 'Exponential moving average', params: [{ label: 'Period', def: 50 }] },
  { kind: 'bb', name: 'Bollinger Bands', hint: 'Usual price range', params: [{ label: 'Period', def: 20 }, { label: 'Width', def: 2, step: 0.5 }] },
  { kind: 'rsi', name: 'RSI', hint: 'Momentum, 0–100', params: [{ label: 'Period', def: 14 }] },
  { kind: 'macd', name: 'MACD', hint: 'Momentum crossovers', params: [{ label: 'Fast', def: 12 }, { label: 'Slow', def: 26 }, { label: 'Signal', def: 9 }] },
  { kind: 'volume', name: 'Volume / Activity', hint: 'Trading activity per candle', params: [] },
];

function ParamForm({
  choice,
  initial,
  submitLabel,
  onSubmit,
}: {
  choice: Choice;
  initial?: number[];
  submitLabel: string;
  onSubmit: (params: number[]) => string | null;
}) {
  const [vals, setVals] = useState<string[]>(choice.params.map((p, i) => String(initial?.[i] ?? p.def)));
  const [err, setErr] = useState<string | null>(null);
  return (
    <form
      className="ind-form"
      onSubmit={(e) => {
        e.preventDefault();
        const nums = vals.map(Number);
        if (nums.some((n) => !Number.isFinite(n) || n <= 0)) {
          setErr('Use positive numbers.');
          return;
        }
        setErr(onSubmit(nums));
      }}
    >
      {choice.params.map((p, i) => (
        <label key={p.label} className="ind-param">
          <span>{p.label}</span>
          <input
            className="input mono"
            inputMode="decimal"
            value={vals[i]}
            aria-label={`${choice.name} ${p.label}`}
            onChange={(e) => {
              const next = [...vals];
              next[i] = e.target.value;
              setVals(next);
              setErr(null);
            }}
          />
        </label>
      ))}
      <button className="btn btn-sm" type="submit">
        {submitLabel}
      </button>
      {err && <div className="error-line ind-err">{err}</div>}
    </form>
  );
}

function ActiveRow({ def }: { def: IndicatorDef }) {
  const [editing, setEditing] = useState(false);
  const updateIndicator = useChart((s) => s.updateIndicator);
  const removeIndicator = useChart((s) => s.removeIndicator);
  const choice = CHOICES.find((c) => c.kind === def.spec.kind || (c.kind === 'volume' && def.spec.kind === 'activity'));
  return (
    <div className="ind-active">
      <div className="ind-active-head">
        <span className="ind-swatch" style={{ background: def.color }} aria-hidden="true" />
        <button className="ind-active-name" onClick={() => setEditing(!editing)} disabled={!choice?.params.length} aria-expanded={editing}>
          {indicatorTitle(def.spec)}
        </button>
        <button className="icon-btn" aria-label={`Remove ${indicatorTitle(def.spec)}`} onClick={() => removeIndicator(def.id)}>
          <IconX size={15} />
        </button>
      </div>
      {editing && choice && choice.params.length > 0 && (
        <ParamForm
          choice={choice}
          initial={def.spec.params}
          submitLabel="Update"
          onSubmit={(p) => {
            const e = updateIndicator(def.id, p);
            if (!e) setEditing(false);
            return e;
          }}
        />
      )}
    </div>
  );
}

export function IndicatorMenu() {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<IndicatorKind | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const indicators = useChart((s) => s.indicators);
  const addIndicator = useChart((s) => s.addIndicator);
  useDismiss([wrap], () => setOpen(false), open);

  return (
    <div className="ind-menu" ref={wrap}>
      <button className="btn btn-sm" onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="dialog">
        <IconPlus size={15} /> Indicator
      </button>
      {open && (
        <div className="popover ind-pop" role="dialog" aria-label="Indicators">
          {indicators.length > 0 && (
            <>
              <div className="pop-label">On the chart</div>
              {indicators.map((d) => (
                <ActiveRow key={d.id} def={d} />
              ))}
              <div className="pop-divider" />
            </>
          )}
          <div className="pop-label">Add</div>
          {CHOICES.map((c) => (
            <div key={c.kind} className="ind-choice">
              <button
                className="ind-choice-head"
                aria-expanded={picked === c.kind}
                onClick={() => {
                  if (!c.params.length) {
                    addIndicator(c.kind);
                    return;
                  }
                  setPicked(picked === c.kind ? null : c.kind);
                }}
              >
                <span className="ind-choice-name">{c.name}</span>
                <span className="ind-choice-hint">{c.hint}</span>
              </button>
              {picked === c.kind && (
                <ParamForm
                  choice={c}
                  submitLabel="Add"
                  onSubmit={(p) => {
                    const e = addIndicator(c.kind, p);
                    if (!e) setPicked(null);
                    return e;
                  }}
                />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
