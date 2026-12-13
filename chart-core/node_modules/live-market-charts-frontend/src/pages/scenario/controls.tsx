// Form controls for building a scenario: slider and stop/target rule box.
import type { ReactNode } from 'react';

export function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  display,
  disabled,
  dim,
  hint,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  display: string;
  disabled?: boolean;
  dim?: boolean;
  hint?: string;
}) {
  const fill = ((value - min) / (max - min)) * 100;
  return (
    <label className={`sl${disabled ? ' off' : ''}${dim ? ' dim' : ''}`}>
      <span className="sl-h">
        <span>{label}</span>
        <b>{display}</b>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ ['--fill' as string]: `${fill}%` }}
      />
      {hint && <span className="sl-hint">{hint}</span>}
    </label>
  );
}

/** A rule the user can switch on. Clicking anywhere on its header toggles it; moving its slider turns it on. */

export function RuleBox({
  icon,
  title,
  on,
  onToggle,
  label,
  value,
  max,
  onValue,
}: {
  icon: ReactNode;
  title: string;
  on: boolean;
  onToggle: (on: boolean) => void;
  label: string;
  value: number;
  max: number;
  onValue: (v: number) => void;
}) {
  return (
    <div className={`rule${on ? ' on' : ''}`}>
      <button type="button" className="rule-h" role="switch" aria-checked={on} onClick={() => onToggle(!on)}>
        <span className="switch" aria-hidden="true" />
        {icon}
        <span>{title}</span>
        <span className="rule-state">{on ? 'On' : 'Off'}</span>
      </button>
      <Slider label={label} value={value} min={1} max={max} step={1} onChange={onValue} display={`${value}%`} dim={!on} />
    </div>
  );
}
