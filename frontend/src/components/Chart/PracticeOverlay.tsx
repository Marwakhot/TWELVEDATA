// Practice takes over the chart: banner, big Up/Down buttons, and the result card.
import { IconArrowDown, IconArrowUp, IconX } from '@tabler/icons-react';
import { formatPct } from '../../lib/format';
import { usePractice } from '../../store/usePractice';

export function PracticeOverlay() {
  const active = usePractice((s) => s.active);
  const session = usePractice((s) => s.session);
  const guessing = usePractice((s) => s.guessing);
  const revealing = usePractice((s) => s.revealing);
  const done = usePractice((s) => s.done);
  const result = usePractice((s) => s.lastResult);
  const guess = usePractice((s) => s.guess);
  const dismiss = usePractice((s) => s.dismissResult);
  const exit = usePractice((s) => s.exit);
  if (!active || !session) return null;
  const busy = guessing || revealing;

  return (
    <>
      <div className="practice-banner" role="status">
        <span className="pill pill-practice">PRACTICE</span>
        <span className="practice-banner-text">{session.story ? session.story.title : 'Random moment from the past'}</span>
        <button className="icon-btn" aria-label="Exit practice" onClick={exit}>
          <IconX size={16} />
        </button>
      </div>

      {result && !busy ? (
        <div className={`practice-result ${result.correct ? 'win' : 'lose'}`} role="alert">
          <div className="pr-head">
            <span className="pr-title">{result.correct ? `Correct! +${result.points} points` : 'Not this time'}</span>
            <button className="icon-btn" aria-label="Close result" onClick={dismiss}>
              <IconX size={15} />
            </button>
          </div>
          <div className={`pr-move ${result.changePct >= 0 ? 'up' : 'down'}`}>
            {result.changePct >= 0 ? '▲' : '▼'} {formatPct(result.changePct, 1, true)} over the next {result.revealed.length} candles
          </div>
          <p className="pr-expl">{result.explanation}</p>
        </div>
      ) : (
        !done && (
          <div className="practice-guess" aria-label="Make a guess">
            <span className="pg-q">{busy ? 'Revealing…' : 'Up or down over the next 10 candles?'}</span>
            <button className="btn btn-up pg-btn" disabled={busy} onClick={() => void guess('up')}>
              <IconArrowUp size={18} /> Up
            </button>
            <button className="btn btn-down pg-btn" disabled={busy} onClick={() => void guess('down')}>
              <IconArrowDown size={18} /> Down
            </button>
          </div>
        )
      )}
      {done && !result && (
        <div className="practice-guess">
          <span className="pg-q">That's the end of this moment.</span>
          <button className="btn btn-sm" onClick={exit}>
            Back to live
          </button>
        </div>
      )}
    </>
  );
}
