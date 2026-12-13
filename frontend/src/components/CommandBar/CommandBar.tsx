// ⌘K / Ctrl+K palette (code-split). Actions: go to a symbol, timeframes, indicators, practice, modes.
import { IconSearch } from '@tabler/icons-react';
import { useMemo, useRef, useState } from 'react';
import { useDismiss } from '../../lib/hooks';
import { navigate } from '../../lib/router';
import { CATALOGUE } from '../../shared/analysis/assets';
import type { IndicatorKind } from '../../shared/analysis/indicators';
import { chartFeed } from '../../store/chartFeed';
import { useChart } from '../../store/useChart';
import { TF_LABEL, TF_PRO, useMarket } from '../../store/useMarket';
import { usePractice } from '../../store/usePractice';
import { useScenario } from '../../store/useScenario';
import { useUi } from '../../store/useUi';

interface Cmd {
  id: string;
  label: string;
  hint?: string;
  run: () => void;
}

const IND_NAMES: Record<string, IndicatorKind> = { sma: 'sma', ema: 'ema', rsi: 'rsi', macd: 'macd', bb: 'bb', bollinger: 'bb', volume: 'volume' };

function addInd(kind: IndicatorKind, params?: number[]) {
  useMarket.getState().setMode('pro');
  useChart.getState().addIndicator(kind, params);
}

function baseCommands(): Cmd[] {
  const m = useMarket.getState();
  const cmds: Cmd[] = [];
  for (const a of CATALOGUE) {
    cmds.push({ id: `go:${a.symbol}`, label: `Go to ${a.name}`, hint: a.symbol, run: () => m.setSymbol(a.symbol) });
  }
  for (const tf of TF_PRO) cmds.push({ id: `tf:${tf}`, label: TF_LABEL[tf], hint: 'Timeframe', run: () => m.setTf(tf) });
  cmds.push(
    { id: 'ind:ema20', label: 'Add EMA 20', hint: 'Indicator', run: () => addInd('ema', [20]) },
    { id: 'ind:ema50', label: 'Add EMA 50', hint: 'Indicator', run: () => addInd('ema', [50]) },
    { id: 'ind:sma20', label: 'Add SMA 20', hint: 'Indicator', run: () => addInd('sma', [20]) },
    { id: 'ind:bb', label: 'Add Bollinger Bands', hint: 'Indicator', run: () => addInd('bb', [20, 2]) },
    { id: 'ind:rsi', label: 'Add RSI 14', hint: 'Indicator', run: () => addInd('rsi', [14]) },
    { id: 'ind:macd', label: 'Add MACD', hint: 'Indicator', run: () => addInd('macd', [12, 26, 9]) },
    { id: 'ind:vol', label: 'Add Volume / Activity', hint: 'Indicator', run: () => addInd('volume') },
    { id: 'practice', label: 'Practice: random moment', hint: 'Game', run: () => {
        navigate('/practice');
        void usePractice.getState().start('random');
      },
    },
    { id: 'practice-open', label: 'Open Practice', hint: '/practice', run: () => navigate('/practice') },
    { id: 'scenario-open', label: 'Open the Scenario Lab', hint: '/scenario', run: () => navigate('/scenario') },
    {
      id: 'scenario',
      label: 'Scenario: AED 1,000 in Bitcoin for 1 week',
      hint: 'Scenario Lab',
      run: () => {
        useScenario.getState().tryExample();
        navigate('/scenario');
      },
    },
    { id: 'pro', label: m.mode === 'pro' ? 'Simple mode' : 'Pro mode', hint: 'P', run: () => m.toggleMode() },
    { id: 'focus', label: m.focus ? 'Exit focus mode' : 'Focus mode', hint: 'F', run: () => m.setFocus(!m.focus) },
    { id: 'now', label: 'Jump to now', hint: 'Chart', run: () => chartFeed.scrollToNow() },
    { id: 'agents', label: 'Open the developer & agent page', hint: '/agents', run: () => navigate('/agents') },
  );
  return cmds;
}

function dynamicCommands(q: string): Cmd[] {
  const mm = /^(?:add\s+)?([a-z]+)\s+(\d+(?:\.\d+)?)(?:[\s,]+(\d+(?:\.\d+)?))?(?:[\s,]+(\d+(?:\.\d+)?))?$/.exec(q);
  if (!mm) return [];
  const kind = IND_NAMES[mm[1]];
  if (!kind) return [];
  const params = [mm[2], mm[3], mm[4]].filter(Boolean).map(Number);
  return [{ id: `dyn:${q}`, label: `Add ${kind.toUpperCase()} ${params.join(', ')}`, hint: 'Indicator', run: () => addInd(kind, params) }];
}

export default function CommandBar() {
  const setOpen = useUi((s) => s.setCommandOpen);
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  useDismiss([ref], () => setOpen(false));

  const items = useMemo(() => {
    const query = q.trim().toLowerCase();
    const all = baseCommands();
    if (!query) return all.filter((c) => !c.id.startsWith('go:') || ['go:BTC/USD', 'go:ETH/USD', 'go:AAPL', 'go:XAU/USD'].includes(c.id)).slice(0, 14);
    const words = query.replace(/^go to\s+/, '').split(/\s+/);
    const scored = all
      .map((c) => {
        const hay = `${c.label} ${c.hint ?? ''}`.toLowerCase();
        if (!words.every((w) => hay.includes(w))) return null;
        return { c, score: hay.startsWith(query) ? 0 : hay.indexOf(words[0]) };
      })
      .filter((x): x is { c: Cmd; score: number } => !!x)
      .sort((a, b) => a.score - b.score)
      .map((x) => x.c);
    return [...dynamicCommands(query), ...scored].slice(0, 14);
  }, [q]);

  const run = (c: Cmd | undefined) => {
    if (!c) return;
    setOpen(false);
    c.run();
  };

  return (
    <div className="modal-backdrop cmd-backdrop">
      <div className="cmd card" ref={ref} role="dialog" aria-modal="true" aria-label="Command bar">
        <div className="cmd-input-row">
          <IconSearch size={17} aria-hidden="true" />
          <input
            autoFocus
            className="cmd-input"
            placeholder='Try "ETH", "1h", "Add EMA 50", "Practice", "Pro mode"'
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setIdx((i) => Math.min(items.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                run(items[idx]);
              }
            }}
            role="combobox"
            aria-expanded="true"
            aria-controls="cmd-list"
            aria-activedescendant={items[idx] ? `cmd-${idx}` : undefined}
            aria-label="Command"
          />
          <span className="kbd">Esc</span>
        </div>
        <div className="cmd-list" id="cmd-list" role="listbox">
          {items.length === 0 && <div className="search-empty">No matching actions.</div>}
          {items.map((c, i) => (
            <button
              key={c.id}
              id={`cmd-${i}`}
              role="option"
              aria-selected={i === idx}
              className={`cmd-item${i === idx ? ' active' : ''}`}
              onMouseEnter={() => setIdx(i)}
              onClick={() => run(c)}
            >
              <span>{c.label}</span>
              {c.hint && <span className="cmd-hint">{c.hint}</span>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
