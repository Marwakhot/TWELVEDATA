import { IconSearch } from '@tabler/icons-react';
import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../../api/rest';
import type { SymbolHit } from '../../api/types';
import { CLASS_EMOJI } from '../../lib/format';
import { useDismiss } from '../../lib/hooks';
import { useMarket } from '../../store/useMarket';

export function SymbolSearch() {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<SymbolHit[]>([]);
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [idx, setIdx] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const watchlist = useMarket((s) => s.watchlist);
  const setSymbol = useMarket((s) => s.setSymbol);

  useDismiss([wrap], () => setOpen(false), open);

  useEffect(() => {
    const query = q.trim();
    if (!query) {
      setResults([]);
      setStatus('idle');
      return;
    }
    const ctl = new AbortController();
    setStatus('loading');
    const t = setTimeout(async () => {
      try {
        const r = await api.search(query, ctl.signal);
        setResults(r.results);
        setStatus('idle');
        setIdx(0);
      } catch (e) {
        if ((e as { name?: string }).name !== 'AbortError') setStatus('error');
      }
    }, 200);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [q]);

  const items: SymbolHit[] = q.trim() ? results : watchlist.map((w) => ({ symbol: w.symbol, name: w.name, class: w.class, open: w.open }));

  const choose = (h: SymbolHit | undefined) => {
    if (!h) return;
    setSymbol(h.symbol);
    setQ('');
    setOpen(false);
    input.current?.blur();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setIdx((i) => Math.min(items.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(items[idx]);
    } else if (e.key === 'Escape') {
      setOpen(false);
      input.current?.blur();
    }
  };

  return (
    <div className="search" ref={wrap}>
      <IconSearch size={16} className="search-icon" aria-hidden="true" />
      <input
        ref={input}
        className="search-input"
        placeholder="Search, e.g. Bitcoin"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
          setIdx(0);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKey}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && items[idx] ? `${listId}-${idx}` : undefined}
        aria-label="Search symbols"
      />
      {open && (
        <div className="search-pop popover" role="listbox" id={listId}>
          {!q.trim() && <div className="search-hint">Popular in this market</div>}
          {status === 'error' && <div className="search-empty">Couldn't search right now. Try again.</div>}
          {status !== 'error' && q.trim() && status === 'idle' && !items.length && (
            <div className="search-empty">No matches for “{q.trim()}”.</div>
          )}
          {status === 'loading' && !items.length && <div className="search-empty">Searching…</div>}
          {items.map((h, i) => (
            <button
              key={h.symbol}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === idx}
              className={`search-item${i === idx ? ' active' : ''}`}
              onMouseEnter={() => setIdx(i)}
              onClick={() => choose(h)}
            >
              <span className="search-cls" aria-hidden="true">
                {CLASS_EMOJI[h.class] ?? '•'}
              </span>
              <span className="search-name">{h.name}</span>
              <span className="search-sym mono">{h.symbol}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
