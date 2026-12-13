// The live readout inside a tour card: real values straight from the app's stores, updating as
// the market moves, so each step shows the feature actually working.
import { useEffect, useRef, useState } from 'react';
import { friendlyName } from '../../lib/format';
import { formatMoney, formatPrice } from '../../shared/analysis/format';
import { useChart } from '../../store/useChart';
import { useMarket } from '../../store/useMarket';
import { usePractice } from '../../store/usePractice';
import { useScenario } from '../../store/useScenario';
import { TOUR_AGENT, useTourState, type LiveKind } from './steps';

function Row({ children, waiting }: { children: React.ReactNode; waiting?: boolean }) {
  return (
    <div className={`tour-live${waiting ? ' waiting' : ''}`} aria-live="polite">
      <span className="tour-live-dot" aria-hidden="true" />
      <div className="tour-live-body">{children}</div>
    </div>
  );
}

function Price() {
  const symbol = useMarket((s) => s.symbol);
  const price = useChart((s) => s.price);
  const [ticks, setTicks] = useState(0);
  const [flash, setFlash] = useState<'up' | 'down' | null>(null);
  const prev = useRef<number | null>(null);
  useEffect(() => {
    setTicks(0);
    prev.current = null;
  }, [symbol]);
  useEffect(() => {
    if (price == null) return;
    if (prev.current != null && price !== prev.current) {
      setTicks((n) => n + 1);
      setFlash(price > prev.current ? 'up' : 'down');
      const t = setTimeout(() => setFlash(null), 600);
      prev.current = price;
      return () => clearTimeout(t);
    }
    prev.current = price;
  }, [price]);
  if (price == null) return <Row waiting>Waiting for the first live price of {friendlyName(symbol)}…</Row>;
  return (
    <Row>
      <strong className={`tour-live-num${flash ? ` ${flash}` : ''}`}>{formatPrice(symbol, price)}</strong>
      <span>
        {friendlyName(symbol)} · {ticks === 0 ? 'watching for the next change…' : `${ticks} live change${ticks === 1 ? '' : 's'} since this step opened`}
      </span>
    </Row>
  );
}

function Levels() {
  const symbol = useMarket((s) => s.symbol);
  const levels = useChart((s) => s.levels);
  const s = levels?.support[0];
  const r = levels?.resistance[0];
  if (!s && !r) return <Row waiting>Looking for floors and ceilings in the latest candles…</Row>;
  return (
    <Row>
      <span>
        {s && (
          <>
            Floor near <strong>{formatPrice(symbol, s.price)}</strong>
          </>
        )}
        {s && r && ' · '}
        {r && (
          <>
            Ceiling near <strong>{formatPrice(symbol, r.price)}</strong>
          </>
        )}
      </span>
    </Row>
  );
}

function Summary() {
  const summary = useChart((s) => s.summary);
  if (!summary) return <Row waiting>Reading the chart…</Row>;
  return (
    <Row>
      <span>“{summary.headline}”</span>
    </Row>
  );
}

function UserDraw() {
  const symbol = useMarket((s) => s.symbol);
  const id = useTourState((s) => s.drawnId);
  const d = useChart((s) => (id ? s.drawings.find((x) => x.id === id) : undefined));
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setGaveUp(true), 12000);
    return () => clearTimeout(t);
  }, []);
  if (!d) return gaveUp ? <Row>The chart wasn't ready to draw on. Try the Trend line tool yourself (T).</Row> : <Row waiting>Drawing with the Trend line tool…</Row>;
  const [p1, p2] = d.points;
  return (
    <Row>
      <span>
        Saved: trend line from <strong>{formatPrice(symbol, p1.p)}</strong> to <strong>{formatPrice(symbol, p2.p)}</strong>
        {d.analysis?.summary ? ` · ${d.analysis.summary}` : ''}
      </span>
    </Row>
  );
}

function DrawingLive() {
  const symbol = useMarket((s) => s.symbol);
  const mine = useChart((s) => s.drawings.find((d) => d.author?.name === TOUR_AGENT));
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setGaveUp(true), 7000);
    return () => clearTimeout(t);
  }, []);
  if (!mine) {
    return gaveUp ? (
      <Row>No clear level on this chart right now, so the agent drew nothing rather than make one up.</Row>
    ) : (
      <Row waiting>The agent is finding a level and sending it to the server…</Row>
    );
  }
  return (
    <Row>
      <span>
        Arrived live: <strong>{mine.text}</strong> at <strong>{formatPrice(symbol, mine.points[0].p)}</strong>
        {mine.analysis?.summary ? ` · ${mine.analysis.summary}` : ''}
      </span>
    </Row>
  );
}

function Practice() {
  const session = usePractice((s) => s.session);
  const remaining = usePractice((s) => s.remaining);
  const error = usePractice((s) => s.error);
  if (error) return <Row>{error}</Row>;
  if (!session) return <Row waiting>Picking a real moment from the past…</Row>;
  return (
    <Row>
      <span>
        <strong>{friendlyName(session.symbol)}</strong> · {session.story ? session.story.title : 'a random real moment'} · {remaining} real candles still hidden
      </span>
    </Row>
  );
}

function Scenario() {
  const r = useScenario((s) => s.result);
  const loading = useScenario((s) => s.loading);
  const error = useScenario((s) => s.error);
  if (error) return <Row>{error}</Row>;
  if (!r || loading) return <Row waiting>Running thousands of possible futures from real recent prices…</Row>;
  const o = r.outcomes;
  return (
    <Row>
      <span>
        Typical end: <strong>{formatMoney(o.p50, r.input.currency)}</strong> · chance of a gain <strong>{Math.round(o.probProfit * 100)}%</strong>
      </span>
    </Row>
  );
}

function Ask() {
  const enabled = useScenario((s) => s.askEnabled);
  const asking = useScenario((s) => s.asking);
  const askedAs = useScenario((s) => s.askedAs);
  const explanation = useScenario((s) => s.explanation);
  const explaining = useScenario((s) => s.explaining);
  const askError = useScenario((s) => s.askError);
  if (enabled === false) return null;
  if (askError) return <Row>{askError}</Row>;
  if (asking || !askedAs.length) return <Row waiting>Reading the sentence…</Row>;
  return (
    <Row>
      <span>
        Read as <strong>{askedAs.join(' · ')}</strong>
        {explaining ? ' · writing an explanation…' : explanation ? <em className="tour-live-quote"> “{explanation}”</em> : ''}
      </span>
    </Row>
  );
}

export function TourLive({ kind }: { kind: LiveKind }) {
  switch (kind) {
    case 'price':
      return <Price />;
    case 'levels':
      return <Levels />;
    case 'summary':
      return <Summary />;
    case 'userdraw':
      return <UserDraw />;
    case 'drawing':
      return <DrawingLive />;
    case 'practice':
      return <Practice />;
    case 'scenario':
      return <Scenario />;
    case 'ask':
      return <Ask />;
  }
}
