// Small UI flags: command bar, shortcut help and the onboarding tour.
import { create } from 'zustand';

interface UiState {
  commandOpen: boolean;
  helpOpen: boolean;
  tourOpen: boolean;
  setTourOpen: (v: boolean) => void;
  setCommandOpen: (v: boolean) => void;
  setHelpOpen: (v: boolean) => void;
}

export const useUi = create<UiState>((set) => ({
  commandOpen: false,
  helpOpen: false,
  tourOpen: false,
  setTourOpen: (tourOpen) => set({ tourOpen, ...(tourOpen ? { helpOpen: false, commandOpen: false } : {}) }),
  setCommandOpen: (commandOpen) => set({ commandOpen }),
  setHelpOpen: (helpOpen) => set({ helpOpen }),
}));
