// Toasts + natural-language alerts.
import { create } from 'zustand';
import { ApiError, api } from '../api/rest';
import { socket } from '../api/socket';
import type { Alert } from '../api/types';

export type ToastKind = 'info' | 'success' | 'alert' | 'agent' | 'error';

export interface Toast {
  id: number;
  kind: ToastKind;
  title: string;
  body?: string;
}

interface AlertsState {
  toasts: Toast[];
  alerts: Alert[];
  creating: boolean;
  error: { message: string; hint?: string } | null;
  pushToast: (t: Omit<Toast, 'id'>) => void;
  dismissToast: (id: number) => void;
  createAlert: (text: string) => Promise<boolean>;
  deleteAlert: (id: string) => Promise<void>;
  refreshAlerts: () => Promise<void>;
  clearError: () => void;
}

let nextToast = 1;
const timers = new Map<number, ReturnType<typeof setTimeout>>();

/** Ask for browser notifications only when the person creates their first alert. */
export async function ensureNotificationPermission() {
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') await Notification.requestPermission();
  } catch {
    // ignore
  }
}

export const useAlerts = create<AlertsState>((set, get) => ({
  toasts: [],
  alerts: [],
  creating: false,
  error: null,

  pushToast: (t) => {
    const id = nextToast++;
    set((s) => {
      const toasts = [...s.toasts, { ...t, id }];
      // max 3 at once: drop the oldest
      while (toasts.length > 3) {
        const old = toasts.shift()!;
        const tm = timers.get(old.id);
        if (tm) clearTimeout(tm);
        timers.delete(old.id);
      }
      return { toasts };
    });
    timers.set(
      id,
      setTimeout(() => get().dismissToast(id), 5000),
    );
  },

  dismissToast: (id) => {
    const tm = timers.get(id);
    if (tm) clearTimeout(tm);
    timers.delete(id);
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },

  createAlert: async (text) => {
    const trimmed = text.trim();
    if (trimmed.length < 3) {
      set({ error: { message: 'Type what you want to be told about.', hint: 'e.g. "Tell me if Bitcoin drops below 95k"' } });
      return false;
    }
    set({ creating: true, error: null });
    try {
      const r = await api.createAlert(trimmed);
      void ensureNotificationPermission();
      set((s) => ({ creating: false, alerts: [r.alert, ...s.alerts.filter((a) => a.id !== r.alert.id)] }));
      get().pushToast({ kind: 'success', title: 'Alert set', body: r.headline });
      return true;
    } catch (e) {
      set({
        creating: false,
        error: e instanceof ApiError ? { message: e.message, hint: e.hint } : { message: "Couldn't create the alert. Try again." },
      });
      return false;
    }
  },

  deleteAlert: async (id) => {
    set((s) => ({ alerts: s.alerts.filter((a) => a.id !== id) }));
    try {
      await api.deleteAlert(id);
    } catch {
      // already gone
    }
  },

  refreshAlerts: async () => {
    try {
      const r = await api.alerts();
      set({ alerts: r.alerts });
    } catch {
      // keep what we have
    }
  },

  clearError: () => set({ error: null }),
}));

/** Socket wiring for triggered alerts. Returns cleanup. */
export function startAlerts(): () => void {
  return socket.on('alert:triggered', (m) => {
    const { pushToast } = useAlerts.getState();
    pushToast({ kind: 'alert', title: '🔔 Alert', body: m.message });
    useAlerts.setState((s) => ({ alerts: s.alerts.map((a) => (a.id === m.alert.id ? { ...a, ...m.alert } : a)) }));
    try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.visibilityState !== 'visible') {
        new Notification('Market alert', { body: m.message, icon: '/favicon.svg' });
      }
    } catch {
      // ignore
    }
  });
}
