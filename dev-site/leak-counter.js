// Counts listeners, animation frames, timers and observers, so destroy() can be checked for leaks.
// Loaded as a classic script before anything else, so it sees every registration.
// ---- instrumentation: installed BEFORE the chart code loads ---------------
// Every listener, timer, animation frame and ResizeObserver is counted, so we can prove
// destroy() returns the page to exactly where it started.
(() => {
  const active = { listeners: [], rafs: new Set(), timeouts: new Set(), intervals: new Set(), observers: new Set() };
  window.__leaks = active;

  const add = EventTarget.prototype.addEventListener;
  const remove = EventTarget.prototype.removeEventListener;
  const cap = (o) => (typeof o === 'boolean' ? o : !!(o && o.capture));
  EventTarget.prototype.addEventListener = function (type, fn, opts) {
    if (fn && !active.listeners.some((l) => l[0] === this && l[1] === type && l[2] === fn && l[3] === cap(opts))) {
      active.listeners.push([this, type, fn, cap(opts)]);
    }
    return add.call(this, type, fn, opts);
  };
  EventTarget.prototype.removeEventListener = function (type, fn, opts) {
    const i = active.listeners.findIndex((l) => l[0] === this && l[1] === type && l[2] === fn && l[3] === cap(opts));
    if (i >= 0) active.listeners.splice(i, 1);
    return remove.call(this, type, fn, opts);
  };

  const raf = window.requestAnimationFrame.bind(window);
  const caf = window.cancelAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => {
    const id = raf((t) => { active.rafs.delete(id); cb(t); });
    active.rafs.add(id);
    return id;
  };
  window.cancelAnimationFrame = (id) => { active.rafs.delete(id); caf(id); };

  const st = window.setTimeout.bind(window);
  const ct = window.clearTimeout.bind(window);
  window.setTimeout = (cb, ms, ...a) => {
    const id = st((...x) => { active.timeouts.delete(id); typeof cb === 'function' && cb(...x); }, ms, ...a);
    active.timeouts.add(id);
    return id;
  };
  window.clearTimeout = (id) => { active.timeouts.delete(id); ct(id); };
  const si = window.setInterval.bind(window);
  const ci = window.clearInterval.bind(window);
  window.setInterval = (cb, ms, ...a) => { const id = si(cb, ms, ...a); active.intervals.add(id); return id; };
  window.clearInterval = (id) => { active.intervals.delete(id); ci(id); };

  const RO = window.ResizeObserver;
  window.ResizeObserver = class extends RO {
    observe(...a) { active.observers.add(this); return super.observe(...a); }
    disconnect() { active.observers.delete(this); return super.disconnect(); }
  };
})();
