import { IconPlayerPause, IconPlayerPlay, IconPlayerTrackNext, IconTarget } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { usePractice, type Speed } from '../../store/usePractice';

const SPEEDS: Speed[] = [1, 5, 20];

export function Practice() {
  const p = usePractice();
  const [storyId, setStoryId] = useState('');

  useEffect(() => {
    void p.loadStories();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <section className="card side-card practice rv" style={{ ['--d' as string]: '0.2s' }} aria-labelledby="pr-h">
      <h2 className="card-title" id="pr-h">
        Practice
        {p.active && (
          <span className="pr-score" aria-live="polite">
            <span title="Score">⭐ {p.score}</span>
            <span title="Streak">🔥 {p.streak}</span>
          </span>
        )}
      </h2>

      {!p.active ? (
        <div className="pr-start">
          <p className="muted">Jump to a random moment in the past. Guess what happens next, then watch it play out.</p>
          <button className="btn btn-primary" onClick={() => void p.start('random')} disabled={p.starting}>
            <IconTarget size={16} /> {p.starting ? 'Finding a moment…' : 'Random moment'}
          </button>
          <div className="pr-story">
            <select className="select" value={storyId} onChange={(e) => setStoryId(e.target.value)} aria-label="Famous moments">
              <option value="">Famous moments…</option>
              {p.stories.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
            <button className="btn" disabled={!storyId || p.starting} onClick={() => void p.start('story', storyId)}>
              Replay
            </button>
          </div>
        </div>
      ) : (
        <div className="pr-live">
          <div className="pr-controls">
            <button
              className="icon-btn pr-play"
              onClick={p.togglePlay}
              disabled={p.done || p.guessing || p.revealing}
              aria-label={p.playing ? 'Pause (Space)' : 'Play (Space)'}
              title={p.playing ? 'Pause (Space)' : 'Play (Space)'}
            >
              {p.playing ? <IconPlayerPause size={18} /> : <IconPlayerPlay size={18} />}
            </button>
            <button className="icon-btn" onClick={() => void p.step()} disabled={p.done || p.guessing || p.revealing} aria-label="Step one candle (→)" title="Step (→)">
              <IconPlayerTrackNext size={18} />
            </button>
            <div className="seg" role="group" aria-label="Speed">
              {SPEEDS.map((s) => (
                <button key={s} aria-pressed={p.speed === s} onClick={() => p.setSpeed(s)}>
                  {s}×
                </button>
              ))}
            </div>
          </div>
          <div className="pr-progress" aria-label={`${p.cursor} of ${p.session?.totalSteps ?? 0} candles revealed`}>
            <span style={{ width: `${p.session?.totalSteps ? (100 * p.cursor) / p.session.totalSteps : 0}%` }} />
          </div>
          <div className="pr-stats">
            <span>
              Score <b className="mono">{p.score}</b>
            </span>
            <span>
              Streak <b className="mono">{p.streak}</b>
            </span>
            <span>
              Best <b className="mono">{p.bestStreak}</b>
            </span>
            {p.accuracy !== null && (
              <span>
                Hit rate <b className="mono">{Math.round(p.accuracy * 100)}%</b>
              </span>
            )}
          </div>
          {p.lastResult && (
            <p className={`pr-last ${p.lastResult.correct ? 'up' : 'down'}`}>{p.lastResult.correct ? '✓ Right' : '✗ Wrong'}: {p.lastResult.explanation}</p>
          )}
          <button className="btn btn-sm" onClick={p.exit}>
            Exit practice
          </button>
        </div>
      )}
      {p.error && (
        <div className="error-line" role="alert">
          {p.error}
        </div>
      )}
    </section>
  );
}
