'use client';

import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { storageGet, storageRemove, storageSet } from '../lib/safe-storage';

type Theme = 'dark' | 'light';

const STORAGE_KEY = 'costil-theme';
const LEGACY_KEY = 'mobi-theme';

const DARK_KEY = 'lectr-dark';

const ThemeContext = createContext<{
  theme: Theme;
  toggleTheme: () => void;
}>({
  theme: 'light',
  toggleTheme: () => {},
});

export function useTheme() {
  return useContext(ThemeContext);
}

export default function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<Theme>('light');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    // every storage touch goes through safe-storage: a browser that blocks
    // site data (Safari private, "Block all") throws on the property itself
    storageRemove(LEGACY_KEY);
    // THE PORCELAIN is the shipped default (Aug 29 2026) — the boot script in
    // layout.tsx <head> already painted it before hydration; this mirrors the
    // same logic so React state agrees. `?light=0` opts a session back to the
    // dark catalogue (stored in DARK_KEY), `?light=1` clears the opt-out.
    let dark = false;
    try {
      const q = new URLSearchParams(window.location.search).get('light');
      if (q === '0') storageSet(DARK_KEY, '1');
      else if (q === '1') storageRemove(DARK_KEY);
      dark = q === '0' || (q !== '1' && storageGet(DARK_KEY) === '1');
    } catch { /* no URL */ }
    storageRemove('lectr-light-poc'); // retired POC opt-in key
    setTheme(dark ? 'dark' : 'light');
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted) return;
    document.documentElement.setAttribute('data-theme', theme);
    // the porcelain attribute travels with the theme — every light rule keys
    // on the data-theme="light" + data-lectr-light pair
    document.documentElement.toggleAttribute('data-lectr-light', theme === 'light');
    storageSet(STORAGE_KEY, theme); // blocked: the theme still applies this visit
    // the browser's own chrome (the phone's status bar, the installed app's
    // title bar) wears the page's ground
    const ground = theme === 'light' ? '#FDFCFC' : '#08090a';
    document.querySelectorAll('meta[name="theme-color"]').forEach(m => m.setAttribute('content', ground));
  }, [theme, mounted]);

  // THE CHOICE PERSISTS (Nov 30): the boot script in layout.tsx reads DARK_KEY
  // before first paint, so the toggle writes that key — the next page and the
  // next visit open in the theme the reader chose. A `?light=` in the address
  // would overrule the choice on reload, so it is dropped from the URL.
  const toggleTheme = useCallback(() => {
    setTheme(prev => {
      const next: Theme = prev === 'dark' ? 'light' : 'dark';
      if (next === 'dark') storageSet(DARK_KEY, '1'); else storageRemove(DARK_KEY);
      try {
        const u = new URL(window.location.href);
        if (u.searchParams.has('light')) {
          u.searchParams.delete('light');
          window.history.replaceState(window.history.state, '', `${u.pathname}${u.search}${u.hash}`);
        }
      } catch { /* no URL */ }
      return next;
    });
  }, []);

  // THE IMAGE PLATE NEVER SHOWS A BROKEN PHOTO (Nov 30). Auction houses block
  // hotlinks without warning; any <img> inside a .lx-plate that fails is
  // hidden and the plate is marked data-noimg, which (lectr-system.css) steps
  // it back to the quiet ground and its monogram. One listener for the whole
  // site (error events do not bubble: capture), plus a slow sweep for the
  // failures that happened before this mounted or came from the cache.
  useEffect(() => {
    const fail = (img: HTMLImageElement) => {
      const plate = img.closest<HTMLElement>('.lx-plate');
      if (!plate) return;
      img.style.display = 'none';
      plate.setAttribute('data-noimg', '');
      plate.removeAttribute('data-loading');
      if (!plate.dataset.mono) {
        const letter = (img.alt || plate.getAttribute('aria-label') || '').trim().charAt(0);
        if (letter) plate.dataset.mono = letter;
      }
    };
    const onError = (e: Event) => { if (e.target instanceof HTMLImageElement) fail(e.target); };
    // a photo on screen that has neither arrived nor failed by its second look
    // (a host that hangs) is not left as a blank light box either: its plate waits as the quiet monogram, and the load listener
    // below turns it back into a photo plate the moment the photo lands
    const sweep = () => {
      if (document.hidden) return;
      document.querySelectorAll<HTMLImageElement>('.lx-plate img').forEach(img => {
        if (img.style.display === 'none') return;
        if (img.complete) {
          if (img.naturalWidth === 0 && img.currentSrc) fail(img);
          return;
        }
        // (only a photo on screen can be late: a lazy one below the fold has not been asked for yet)
        const r = img.getBoundingClientRect();
        if (r.bottom < 0 || r.top > window.innerHeight || r.width === 0) { delete img.dataset.lxWait; return; }
        if (img.dataset.lxWait) img.closest<HTMLElement>('.lx-plate')?.setAttribute('data-noimg', 'wait');
        else img.dataset.lxWait = '1';
      });
    };
    // a plate whose node is reused for a photo that does load is a photo plate again
    const onLoad = (e: Event) => {
      const img = e.target;
      if (!(img instanceof HTMLImageElement) || img.naturalWidth === 0) return;
      const plate = img.closest<HTMLElement>('.lx-plate[data-noimg]');
      if (!plate) return;
      plate.removeAttribute('data-noimg');
      img.style.display = '';
    };
    document.addEventListener('error', onError, true);
    document.addEventListener('load', onLoad, true);
    sweep();
    const t = window.setInterval(sweep, 1500);
    return () => {
      document.removeEventListener('error', onError, true);
      document.removeEventListener('load', onLoad, true);
      window.clearInterval(t);
    };
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}
