// Home: "Hey, let's see what's happening today", then the main piece: a 3D curved carousel with one
// card per market telling the latest in plain English, and a compact strip of today's movers.
import { IconArrowLeft, IconArrowRight, IconArrowUpRight, IconBuildingBank, IconChartPie, IconCoinBitcoin, IconCurrencyDollar, IconDiamond } from '@tabler/icons-react';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { dirClass, formatPlain, signedPct } from '../lib/format';
import { navigate } from '../lib/router';
import { shortDuration } from '../lib/time';
import { useHome, type MarketStory } from '../store/useHome';
import { TAB_CLASSES, useMarket } from '../store/useMarket';
import type { AssetClass } from '../shared/types';

type Icon = typeof IconCoinBitcoin;

const ART: Record<AssetClass, { art: string; icon: Icon }> = {
  crypto: {
    icon: IconCoinBitcoin,
    art: 'radial-gradient(70% 70% at 25% 20%,#ffd39a,transparent 70%),radial-gradient(80% 80% at 85% 100%,#8a3a12,transparent 70%),#e8853f',
  },
  stock: {
    icon: IconBuildingBank,
    art: 'radial-gradient(70% 70% at 25% 20%,#c9cdff,transparent 70%),radial-gradient(80% 80% at 85% 100%,#23286b,transparent 70%),#6c79d6',
  },
  forex: {
    icon: IconCurrencyDollar,
    art: 'radial-gradient(70% 70% at 25% 20%,#9be0d0,transparent 70%),radial-gradient(80% 80% at 85% 100%,#1d4d50,transparent 70%),#3c8f86',
  },
  commodity: {
    icon: IconDiamond,
    art: 'radial-gradient(70% 70% at 25% 20%,#ffe9a8,transparent 70%),radial-gradient(80% 80% at 85% 100%,#6b4a0c,transparent 70%),#c9962b',
  },
  etf: {
    icon: IconChartPie,
    art: 'radial-gradient(70% 70% at 25% 20%,#ffc2d4,transparent 70%),radial-gradient(80% 80% at 85% 100%,#6b1838,transparent 70%),#d9607f',
  },
  index: {
    icon: IconChartPie,
    art: 'radial-gradient(70% 70% at 25% 20%,#d6d6d6,transparent 70%),#555',
  },
};

const ago = (t: number) => `${shortDuration(Date.now() - t)} ago`;

/** 24-hour change if known, else the 1-hour one, with its period so the label is honest. */
function changeOf(s: MarketStory): { ch: number; period: '24h' | '1h' } | null {
  const c = s.summary?.change;
  if (c?.['24h'] != null) return { ch: c['24h'], period: '24h' };
  if (c?.['1h'] != null) return { ch: c['1h'], period: '1h' };
  return null;
}

const FEED_NOTE: Partial<Record<string, string>> = {
  connecting: 'Waiting for live prices',
  disconnected: 'Live data disconnected',
  rejected: 'No live data for this symbol',
};

function openMarket(cls: AssetClass, symbol?: string) {
  const m = useMarket.getState();
  m.selectClass(cls, !symbol);
  if (symbol) m.setSymbol(symbol);
  navigate('/app');
}

// ---------------------------------------------------------------- carousel

function StoryCard({ s }: { s: MarketStory }) {
  const I = ART[s.cls].icon;
  const sum = s.summary;
  const chg = changeOf(s);
  const feedNote = sum ? FEED_NOTE[sum.feed] : undefined;
  const lines = s.events.length
    ? s.events.slice(0, 3).map((e) => ({ key: e.id, text: e.title, when: ago(e.t), dir: e.direction }))
    : (sum?.plainEnglish ?? []).slice(0, 3).map((l, i) => ({ key: String(i), text: l, when: null, dir: undefined }));
  return (
    <div className="story" style={{ ['--g' as string]: ART[s.cls].art } as CSSProperties}>
      <div className="st-top">
        <span className="chip-ic">
          <I size={16} aria-hidden="true" />
        </span>
        <span className="st-cls">{s.label}</span>
        {s.open !== null && <span className={`st-tag${s.open ? '' : ' closed'}`}>{s.open ? 'Open' : 'Closed'}</span>}
      </div>
      <div className="st-name">{s.name}</div>
      {sum?.price != null ? (
        <div className="st-price">
          <span className="num">{formatPlain(s.symbol, sum.price)}</span>
          {chg && (
            <span className={`st-ch ${dirClass(chg.ch)}`} title={chg.period === '24h' ? 'Change over 24 hours' : 'Change over the last hour'}>
              {signedPct(chg.ch)} {chg.period}
            </span>
          )}
        </div>
      ) : (
        <div className="st-price">{s.loading ? <span className="skeleton light" style={{ width: 140, height: 30 }} /> : '–'}</div>
      )}
      <p className="st-head">{sum?.headline ?? (s.error || (s.loading ? 'Reading the latest…' : ''))}</p>
      {(s.stale || feedNote) && (
        <p className="st-head muted small">
          {feedNote}
          {feedNote && s.stale ? ' · ' : ''}
          {s.stale && s.updatedAt ? `Couldn't refresh; showing data from ${ago(s.updatedAt)}` : ''}
        </p>
      )}
      <div className="st-list">
        <small>Latest</small>
        {lines.length ? (
          lines.map((l) => (
            <div key={l.key} className="st-ev">
              <i className={l.dir ?? 'flat'} />
              <span>{l.text}</span>
              {l.when && <time>{l.when}</time>}
            </div>
          ))
        ) : (
          <div className="st-ev">
            <i className="flat" />
            <span>{s.loading ? 'Loading…' : 'No notable events detected on this chart.'}</span>
          </div>
        )}
      </div>
      <div className="st-foot">
        Open {s.label} charts <IconArrowUpRight size={15} aria-hidden="true" />
      </div>
    </div>
  );
}

function Curve({ stories, index, setIndex }: { stories: MarketStory[]; index: number; setIndex: (i: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(800);
  const drag = useRef<{ x: number; moved: boolean } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const narrow = w < 560;
  const gap = narrow ? 190 : 255;
  const rot = 22;
  const max = 2;
  const go = (i: number) => setIndex(Math.max(0, Math.min(stories.length - 1, i)));

  const onDown = (e: PointerEvent) => {
    drag.current = { x: e.clientX, moved: false };
  };
  const onMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (Math.abs(dx) > 50) {
      go(index + (dx < 0 ? 1 : -1));
      d.x = e.clientX;
      d.moved = true;
    }
  };
  const onUp = () => {
    setTimeout(() => (drag.current = null), 0);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight') go(index + 1);
    if (e.key === 'ArrowLeft') go(index - 1);
    if (e.key === 'Enter') openMarket(stories[index].cls);
  };

  return (
    <div
      className="curve"
      ref={ref}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerLeave={onUp}
      onKeyDown={onKey}
      tabIndex={0}
      role="region"
      aria-roledescription="carousel"
      aria-label="What's happening in each market. Use the arrow keys to move."
    >
      {stories.map((s, k) => {
        const o = k - index;
        const a = Math.abs(o);
        return (
          <div
            key={s.cls}
            className={`cv${o === 0 ? ' cur' : ''}`}
            aria-hidden={o !== 0}
            style={{
              transform: `translateX(${o * gap}px) translateZ(${-(a * a * 10 + a * 40)}px) rotateY(${-o * rot}deg)`,
              opacity: a > max ? 0 : 1,
              pointerEvents: a > max ? 'none' : undefined,
              zIndex: 100 - a,
            }}
            onClick={() => {
              if (drag.current?.moved) return;
              if (o !== 0) go(k);
              else openMarket(s.cls);
            }}
          >
            <StoryCard s={s} />
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------- movers

function Movers({ stories, onPick, active }: { stories: MarketStory[]; onPick: (i: number) => void; active: number }) {
  const rows = stories.map((s, i) => {
    const c = changeOf(s);
    return { s, i, ch: c?.ch ?? null, period: c?.period ?? null };
  });
  const maxAbs = Math.max(0.5, ...rows.map((r) => Math.abs(r.ch ?? 0)));
  return (
    <div className="movers">
      {rows.map(({ s, i, ch, period }) => {
        const pct = ch == null ? 0 : (Math.abs(ch) / maxAbs) * 50;
        return (
          <button key={s.cls} className={`mv${i === active ? ' on' : ''}`} onClick={() => onPick(i)}>
            <span className="mv-name">
              <b>{s.label}</b>
              <small>{s.name}</small>
            </span>
            <span className="mv-bar" aria-hidden="true">
              <span className="mv-axis" />
              {ch != null && <span className={`mv-fill ${dirClass(ch)}`} style={ch >= 0 ? { left: '50%', width: `${pct}%` } : { right: '50%', width: `${pct}%` }} />}
            </span>
            <span className={`mv-pct ${dirClass(ch)}`} title={period === '1h' ? 'Last hour (no 24-hour history yet)' : undefined}>
              {ch == null ? '–' : `${signedPct(ch, 2)}${period === '1h' ? ' 1h' : ''}`}
            </span>
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------- page

export default function HomePage() {
  const stories = useHome((s) => s.stories);
  const refresh = useHome((s) => s.refresh);
  const allMarkets = useMarket((s) => s.markets);
  const markets = allMarkets.filter((m) => (TAB_CLASSES as string[]).includes(m.class));
  const [index, setIndex] = useState(0);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), 60_000);
    return () => clearInterval(t);
  }, [refresh, allMarkets.length]);

  const cur = stories[index];
  const open = markets.filter((m) => m.open).map((m) => m.label);
  const today = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <div className="home-page">
      <div className="home-inner">
        <section className="band band-main rv" aria-labelledby="home-hello">
          <div className="bh bh-hero">
            <div>
              <span className="home-date">
                <i /> {today}
              </span>
              <h1 className="home-hello" id="home-hello">
                Hey, let&rsquo;s see what&rsquo;s happening <span className="grad">today.</span>
              </h1>
              <p className="home-sub">
                {markets.length
                  ? open.length
                    ? `Open right now: ${open.join(', ')}. Swipe through each market below.`
                    : 'All markets are closed right now. Here is where each one left off.'
                  : 'Checking which markets are open…'}
              </p>
            </div>
            <div className="bh-nav">
              <button className="round" onClick={() => setIndex(Math.max(0, index - 1))} aria-label="Previous market" disabled={index === 0}>
                <IconArrowLeft size={18} />
              </button>
              <button
                className="round dark"
                onClick={() => setIndex(Math.min(stories.length - 1, index + 1))}
                aria-label="Next market"
                disabled={index === stories.length - 1}
              >
                <IconArrowRight size={18} />
              </button>
            </div>
          </div>
          <Curve stories={stories} index={index} setIndex={setIndex} />
          <div className="cv-dots" role="tablist" aria-label="Markets">
            {stories.map((s, k) => (
              <button key={s.cls} role="tab" aria-selected={k === index} aria-label={s.label} className={k === index ? 'on' : ''} onClick={() => setIndex(k)} />
            ))}
          </div>
          <p className="sr-only" aria-live="polite">
            {cur ? `${cur.label}: ${cur.summary?.headline ?? ''}` : ''}
          </p>

          <div className="bh bh-sub">
            <h3>Today&rsquo;s movers</h3>
            <span className="mv-note">24-hour change of each market&rsquo;s lead asset (marked 1h when only the last hour is known). Tap one to see its story.</span>
          </div>
          <Movers stories={stories} onPick={setIndex} active={index} />
        </section>
      </div>
    </div>
  );
}
