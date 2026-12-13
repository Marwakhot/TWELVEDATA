import { IconCommand, IconHelpCircle } from '@tabler/icons-react';
import { useUi } from '../../store/useUi';
import { AlertsBell } from './AlertsBell';
import { Logo } from './Logo';
import { ModeToggle } from './ModeToggle';
import { NavPill } from './NavPill';
import { SymbolSearch } from './SymbolSearch';

export function TopBar() {
  const setCommandOpen = useUi((s) => s.setCommandOpen);
  const setHelpOpen = useUi((s) => s.setHelpOpen);
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
  return (
    <header className="topbar">
      <div className="topbar-left">
        <Logo />
        <SymbolSearch />
      </div>
      <NavPill />
      <div className="topbar-right">
        <button className="cmd-btn" onClick={() => setCommandOpen(true)} aria-label="Open command bar">
          <IconCommand size={15} aria-hidden="true" />
          <span className="kbd">{isMac ? '⌘K' : 'Ctrl K'}</span>
        </button>
        <AlertsBell />
        <button className="icon-btn" aria-label="Keyboard shortcuts" onClick={() => setHelpOpen(true)}>
          <IconHelpCircle size={19} />
        </button>
        <ModeToggle />
      </div>
    </header>
  );
}
