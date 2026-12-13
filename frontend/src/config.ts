// Runtime config from Vite env (baked in at build time).
const env = import.meta.env;

function trimSlash(s: string): string {
  return s.replace(/\/+$/, '');
}

export const API_URL = trimSlash(env.VITE_API_URL || 'http://localhost:8080');

// DECISION: derive the WS URL from the API URL when VITE_WS_URL is not set (http→ws, https→wss).
export const WS_URL = env.VITE_WS_URL || `${API_URL.replace(/^http/, 'ws')}/ws`;

export const DEFAULT_SYMBOL = env.VITE_DEFAULT_SYMBOL || 'BTC/USD';
export const DEFAULT_CURRENCY = (env.VITE_DEFAULT_CURRENCY || 'AED').toUpperCase();

/** Random per-browser id so alerts stay private to this browser (sent as x-client-id and ?clientId=). */
export const CLIENT_ID: string = (() => {
  const KEY = 'lmc.clientId';
  try {
    const have = localStorage.getItem(KEY);
    if (have && /^[A-Za-z0-9_-]{8,64}$/.test(have)) return have;
    const id = crypto.randomUUID().replace(/-/g, '');
    localStorage.setItem(KEY, id);
    return id;
  } catch {
    return crypto.randomUUID().replace(/-/g, '');
  }
})();
