// localStorage / sessionStorage wrapped in try/catch (private mode, blocked storage, SSR).
export function load<T>(key: string, fallback: T, store: 'local' | 'session' = 'local'): T {
  try {
    const s = (store === 'local' ? window.localStorage : window.sessionStorage).getItem(key);
    return s === null ? fallback : (JSON.parse(s) as T);
  } catch {
    return fallback;
  }
}

export function save(key: string, value: unknown, store: 'local' | 'session' = 'local') {
  try {
    (store === 'local' ? window.localStorage : window.sessionStorage).setItem(key, JSON.stringify(value));
  } catch {
    // ignore
  }
}
