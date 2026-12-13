// Floating card for the selected drawing: analysis sentence, edit text, alert if crossed, delete.
import { IconBell, IconBellOff, IconPencil, IconTrash, IconX } from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import { useDismiss } from '../../lib/hooks';
import { chartFeed } from '../../store/chartFeed';
import { useChart } from '../../store/useChart';

const KIND_LABEL = { level: 'Level', trendline: 'Trend line', zone: 'Zone', measure: 'Measure', note: 'Note', arrow: 'Arrow' } as const;

export function DrawingCard({ width, height }: { width: number; height: number }) {
  const selected = useChart((s) => s.selected);
  const drawing = useChart((s) => s.drawings.find((d) => d.id === s.selected?.id) ?? null);
  const select = useChart((s) => s.select);
  const updateText = useChart((s) => s.updateDrawingText);
  const setAlert = useChart((s) => s.setDrawingAlert);
  const del = useChart((s) => s.deleteDrawing);
  const ref = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');

  useEffect(() => {
    setEditing(!!selected?.editing);
    setText(drawing?.text ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id]);

  useDismiss([ref], () => select(null), !!selected);

  if (!selected || !drawing) return null;
  const analysis = chartFeed.analyse(drawing);
  const canAlert = drawing.kind === 'level' || drawing.kind === 'trendline' || drawing.kind === 'zone';
  const alertOn = !!drawing.alert?.enabled;
  const W = 280;
  const left = Math.max(8, Math.min(width - W - 8, selected.x + 12));
  const top = Math.max(8, Math.min(height - 200, selected.y + 12));

  const saveText = () => {
    setEditing(false);
    if (text !== (drawing.text ?? '')) updateText(drawing.id, text.slice(0, 500));
  };

  return (
    <div className="popover drawing-card" ref={ref} style={{ left, top, width: W }} role="dialog" aria-label={`${KIND_LABEL[drawing.kind]} details`}>
      <div className="dc-head">
        <span className="dc-kind">{KIND_LABEL[drawing.kind]}</span>
        <span className={`dc-author${drawing.author.type === 'agent' ? ' agent' : ''}`}>
          {drawing.author.type === 'agent' ? `🤖 ${drawing.author.name}` : `by ${drawing.author.name}`}
        </span>
        <button className="icon-btn dc-close" aria-label="Close" onClick={() => select(null)}>
          <IconX size={15} />
        </button>
      </div>
      {analysis?.summary && <p className="dc-analysis">{analysis.summary}</p>}
      {editing ? (
        <input
          className="input dc-input"
          value={text}
          autoFocus
          maxLength={500}
          placeholder="Add a label"
          onChange={(e) => setText(e.target.value)}
          onBlur={saveText}
          onKeyDown={(e) => {
            if (e.key === 'Enter') saveText();
            if (e.key === 'Escape') {
              e.stopPropagation();
              setEditing(false);
              setText(drawing.text ?? '');
            }
          }}
          aria-label="Drawing label"
        />
      ) : (
        drawing.text && <p className="dc-text">“{drawing.text}”</p>
      )}
      <div className="dc-actions">
        <button className="btn btn-sm" onClick={() => setEditing(true)}>
          <IconPencil size={14} /> {drawing.text ? 'Edit text' : 'Add text'}
        </button>
        {canAlert && (
          <button className={`btn btn-sm${alertOn ? ' active-alert' : ''}`} onClick={() => setAlert(drawing.id, !alertOn)} aria-pressed={alertOn}>
            {alertOn ? <IconBellOff size={14} /> : <IconBell size={14} />} {alertOn ? 'Alert on' : 'Alert me if crossed'}
          </button>
        )}
        <button className="btn btn-sm btn-ghost dc-del" onClick={() => del(drawing.id)} aria-label="Delete drawing">
          <IconTrash size={14} /> Delete
        </button>
      </div>
    </div>
  );
}
