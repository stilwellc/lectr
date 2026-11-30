'use client';
/**
 * return-state — a list comes back the way it was left (Nov 30 2026).
 *
 * Going Back to /sub, a sub-market page or /analytics restores what the reader
 * had set: the scroll position, the chosen tab / sort, the opened "show all"
 * lists and folds. All of it is navigation state, kept in sessionStorage keyed
 * by the page's path (per tab, gone when the tab closes); every access is
 * guarded, and a missing value simply means the page opens at its defaults.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';

const PREFIX = 'lectr:ui:';

/** when the reader last pressed Back / Forward (the module outlives the page) */
let poppedAt = 0;
if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => { poppedAt = Date.now(); });
}

function read<T>(key: string): T | undefined {
  try {
    const raw = window.sessionStorage.getItem(PREFIX + key);
    return raw == null ? undefined : (JSON.parse(raw) as T);
  } catch { return undefined; }
}
function write(key: string, v: unknown): void {
  try { window.sessionStorage.setItem(PREFIX + key, JSON.stringify(v)); } catch { /* private mode / quota */ }
}

/** useState whose value survives leaving the page and coming back. `name` is
 *  the control ("an:tf", "sub:open"); the key is the page's path + the name.
 *  The first paint is always `initial` (the prerendered HTML must match); the
 *  stored value lands right after mount. */
export function usePersisted<T>(name: string, initial: T): [T, (v: T | ((prev: T) => T)) => void] {
  const pathname = usePathname() || '';
  const key = `${pathname}#${name}`;
  const init = useRef(initial);
  const [state, setState] = useState<T>(initial);
  const live = useRef(state);
  live.current = state;
  useEffect(() => {
    const got = read<T>(key);
    setState(got === undefined ? init.current : got);
  }, [key]);
  const set = useCallback((v: T | ((prev: T) => T)) => {
    const next = typeof v === 'function' ? (v as (prev: T) => T)(live.current) : v;
    live.current = next;
    write(key, next);
    setState(next);
  }, [key]);
  return [state, set];
}

/** Remember how far down the page the reader was, and put them back there when
 *  they return with Back. `ready`: the page's content is on screen (its height
 *  is real). A fresh visit always opens at the top. */
export function useReturnScroll(ready: boolean): void {
  const pathname = usePathname() || '';
  const key = `${pathname}#scroll`;

  useEffect(() => {
    let t = 0;
    const save = () => {
      t = 0;
      // the next page's own scroll-to-top must not be saved as this page's place
      if (window.location.pathname.replace(/\/+$/, '') !== pathname.replace(/\/+$/, '')) return;
      write(key, Math.round(window.scrollY));
    };
    const on = () => { if (!t) t = window.setTimeout(save, 100); };
    window.addEventListener('scroll', on, { passive: true });
    return () => { window.removeEventListener('scroll', on); if (t) window.clearTimeout(t); };
  }, [key, pathname]);

  const done = useRef('');
  useEffect(() => {
    if (!ready || done.current === key) return;
    done.current = key;
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    const back = Date.now() - poppedAt < 5000 || (nav?.type === 'back_forward' && performance.now() < 8000);
    if (!back) return;
    const y = read<number>(key);
    if (!(typeof y === 'number' && y > 0)) return;
    let stop = false;
    const cancel = () => { stop = true; };
    const evs = ['wheel', 'touchstart', 'keydown', 'mousedown'] as const;
    evs.forEach(e => window.addEventListener(e, cancel, { passive: true, once: true }));
    const t0 = performance.now();
    let held = 0;
    const tick = () => {
      if (stop) return;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (Math.abs(window.scrollY - y) > 2) { window.scrollTo(0, Math.min(y, Math.max(0, max))); held = 0; }
      else held += 1;
      // the page grows as its lists and charts mount: hold the place until it settles
      if (held < 12 && performance.now() - t0 < 2500) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    // (dev double-mount) a cancelled run may be started again
    return () => { stop = true; done.current = ''; evs.forEach(e => window.removeEventListener(e, cancel)); };
  }, [ready, key]);
}
