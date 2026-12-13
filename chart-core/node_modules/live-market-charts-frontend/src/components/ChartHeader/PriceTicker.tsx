// Odometer-style price: digits roll, the whole price flashes green/red for 400 ms on each change.
import { memo, useEffect, useRef, useState } from 'react';
import { formatPlain } from '../../lib/format';

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

const Digit = memo(function Digit({ d }: { d: number }) {
  return (
    <span className="roll-digit" aria-hidden="true">
      <span className="roll-strip" style={{ transform: `translateY(${-d * 1.2}em)` }}>
        {DIGITS.map((x) => (
          <span key={x}>{x}</span>
        ))}
      </span>
    </span>
  );
});

export function PriceTicker({ symbol, price, prefix }: { symbol: string; price: number | null; prefix?: string }) {
  const prev = useRef<number | null>(null);
  const [flash, setFlash] = useState<'up' | 'down' | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (price !== null && prev.current !== null && price !== prev.current) {
      setFlash(price > prev.current ? 'up' : 'down');
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setFlash(null), 400);
    }
    prev.current = price;
  }, [price]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  useEffect(() => {
    prev.current = null;
    setFlash(null);
  }, [symbol]);

  if (price === null) return <span className="price-ticker skeleton" style={{ width: 160, height: 34 }} aria-label="Loading price" />;
  const text = formatPlain(symbol, price);
  const chars = text.split('');
  return (
    <span className={`price-ticker mono${flash ? ` flash-${flash}` : ''}`} aria-live="off">
      <span className="sr-only">{`${prefix ?? ''}${text}`}</span>
      {prefix && <span className="price-prefix" aria-hidden="true">{prefix}</span>}
      {chars.map((ch, i) => {
        // key from the right so digits stay put when the integer part grows
        const k = chars.length - i;
        return /\d/.test(ch) ? (
          <Digit key={k} d={Number(ch)} />
        ) : (
          <span key={k} className="roll-sep" aria-hidden="true">
            {ch}
          </span>
        );
      })}
    </span>
  );
}
