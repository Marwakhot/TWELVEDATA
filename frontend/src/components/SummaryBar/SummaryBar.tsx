import { IconChevronDown, IconRefresh, IconSparkles } from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import { chartFeed } from '../../store/chartFeed';
import { useChart } from '../../store/useChart';
import { usePractice } from '../../store/usePractice';

const DISCLAIMER = 'Describes what the chart shows. Not financial advice.';

/** Shows the latest headline, changing at most once per second (cross-faded). */
function useThrottledText(text: string | null, minMs = 1000): string | null {
  const [shown, setShown] = useState(text);
  const last = useRef(0);
  useEffect(() => {
    const wait = minMs - (Date.now() - last.current);
    if (wait <= 0) {
      last.current = Date.now();
      setShown(text);
      return;
    }
    const t = setTimeout(() => {
      last.current = Date.now();
      setShown(text);
    }, wait);
    return () => clearTimeout(t);
  }, [text, minMs]);
  return shown;
}

export function SummaryBar() {
  const summary = useChart((s) => s.summary);
  const status = useChart((s) => s.status);
  const error = useChart((s) => s.error);
  const practicing = usePractice((s) => s.active);
  const session = usePractice((s) => s.session);
  const [open, setOpen] = useState(false);
  const headline = useThrottledText(summary?.headline ?? null);

  if (practicing) {
    return (
      <div className="summary-bar practice" role="status">
        <IconSparkles size={17} aria-hidden="true" />
        <span className="summary-text">
          {session?.story ? (
            <>
              <b>{session.story.title}.</b> {session.story.caption}
            </>
          ) : (
            'Where do you think it goes next?'
          )}
        </span>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="summary-bar error" role="alert">
        <span className="summary-text">{error ?? "Couldn't load this chart. Try again."}</span>
        <button className="btn btn-sm" onClick={() => chartFeed.retry()}>
          <IconRefresh size={14} /> Try again
        </button>
      </div>
    );
  }

  if (!headline) {
    return (
      <div className="summary-bar" aria-busy="true">
        <span className="skeleton" style={{ height: 14, width: '55%', background: 'rgba(79,70,229,0.12)' }} />
      </div>
    );
  }

  return (
    <div className={`summary-bar${open ? ' open' : ''}`}>
      <button className="summary-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
        <IconSparkles size={17} aria-hidden="true" />
        <span className="summary-text" key={headline}>
          {headline}
        </span>
        <IconChevronDown size={16} className="summary-chev" aria-hidden="true" />
      </button>
      {open && summary && (
        <div className="summary-more">
          <ul>
            {summary.plainEnglish.slice(0, 3).map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          <div className="summary-disclaimer">{summary.disclaimer || DISCLAIMER}</div>
        </div>
      )}
    </div>
  );
}
