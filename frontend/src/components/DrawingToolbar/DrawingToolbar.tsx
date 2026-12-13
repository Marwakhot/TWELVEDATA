import {
  IconLine,
  IconMinus,
  IconNote,
  IconRuler2,
  IconSquare,
  IconTrash,
  IconTrashX,
} from '@tabler/icons-react';
import type { DrawingKind } from '../../shared/types';
import { useChart } from '../../store/useChart';

interface Tool {
  kind: DrawingKind;
  label: string;
  key: string;
  Icon: typeof IconLine;
}

export const TOOLS: Tool[] = [
  { kind: 'trendline', label: 'Trend line', key: 'T', Icon: IconLine },
  { kind: 'level', label: 'Level', key: 'L', Icon: IconMinus },
  { kind: 'zone', label: 'Zone', key: 'Z', Icon: IconSquare },
  { kind: 'measure', label: 'Measure', key: 'M', Icon: IconRuler2 },
  { kind: 'note', label: 'Note', key: 'N', Icon: IconNote },
];

export function DrawingToolbar() {
  const tool = useChart((s) => s.tool);
  const setTool = useChart((s) => s.setTool);
  const selected = useChart((s) => s.selected);
  const count = useChart((s) => s.drawings.length);
  const deleteDrawing = useChart((s) => s.deleteDrawing);
  const clearDrawings = useChart((s) => s.clearDrawings);

  return (
    <aside className="toolbar card" aria-label="Drawing tools">
      {TOOLS.map(({ kind, label, key, Icon }) => (
        <button
          key={kind}
          className={`icon-btn tool${tool === kind ? ' active' : ''}`}
          aria-pressed={tool === kind}
          aria-label={`${label} (${key})`}
          title={`${label} (${key})`}
          onClick={() => setTool(tool === kind ? null : kind)}
        >
          <Icon size={19} stroke={1.75} />
        </button>
      ))}
      <span className="toolbar-sep" aria-hidden="true" />
      <button
        className="icon-btn tool"
        aria-label="Delete selected drawing"
        title="Delete selected (Del)"
        disabled={!selected}
        onClick={() => selected && deleteDrawing(selected.id)}
      >
        <IconTrash size={19} stroke={1.75} />
      </button>
      <button className="icon-btn tool" aria-label="Clear all drawings" title="Clear all drawings" disabled={!count} onClick={clearDrawings}>
        <IconTrashX size={19} stroke={1.75} />
      </button>
      {tool && (
        <div className="toolbar-hint" role="status">
          {tool === 'level' || tool === 'note' ? 'Click the chart' : 'Drag, or tap twice'} · Esc to cancel
        </div>
      )}
    </aside>
  );
}
