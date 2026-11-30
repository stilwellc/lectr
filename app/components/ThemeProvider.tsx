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
    // the page is up: the recovery boot (layout.tsx RECOVER_JS) reads this to tell a page that never
    // started (a full notice) from a running page that lost one late file (a small one)
    document.documentElement.setAttribute('data-lectr-up', '');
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
      // a stand-in is tried once before the plate steps back (components/maker-photo: the maker's latest sold photo)
      const standIn = img.dataset.standin;
      if (standIn && img.getAttribute('src') !== standIn) {
        delete img.dataset.standin;
        plate.setAttribute('data-standin', '');
        img.src = standIn;
        return;
      }
      img.style.display = 'none';
      img.removeAttribute('data-lit');
      plate.setAttribute('data-noimg', '');
      plate.removeAttribute('data-loading');
      if (!plate.dataset.mono) {
        const letter = (img.alt || plate.getAttribute('aria-label') || '').trim().charAt(0);
        if (letter) plate.dataset.mono = letter;
      }
    };
    const onError = (e: Event) => { if (e.target instanceof HTMLImageElement) fail(e.target); };
    // photos that have landed since this mounted, and the hosts that answered a hotlink with silence (see sweep)
    let landed = 0;
    const silentHosts = new Set<string>();
    const hostOf = (img: HTMLImageElement) => { try { return new URL(img.currentSrc || img.src).host; } catch { return ''; } };
    // A photo with pixels is marked lit (img[data-lit]: in dark its plate turns from the quiet well to the light
    // plate). The mark is an attribute React did not render, so it is only written on a node React has already
    // hydrated: written earlier (a page still hydrating under Suspense), React reports the extra attribute as a
    // mismatch. A node React never owns (static HTML) is marked on its third look.
    const looks = new WeakMap<HTMLImageElement, number>();
    const owned = (img: HTMLImageElement) => Object.keys(img).some(k => k.startsWith('__reactFiber$') || k.startsWith('__reactProps$'));
    const lit = (img: HTMLImageElement, late: boolean) => {
      if (img.hasAttribute('data-lit')) return;
      if (owned(img)) { img.setAttribute('data-lit', ''); return; }
      if (!late) return;
      const n = (looks.get(img) ?? 0) + 1;
      if (n >= 3) img.setAttribute('data-lit', ''); else looks.set(img, n);
    };
    // a photo on screen that has neither arrived nor failed by its second look
    // (a host that hangs) is not left as a blank light box either: its plate waits as the quiet monogram, and the load listener
    // below turns it back into a photo plate the moment the photo lands
    const sweep = () => {
      if (document.hidden) return;
      // (every photo that already has pixels is marked lit: the cache, or a load before this mounted)
      document.querySelectorAll<HTMLImageElement>('img:not([data-lit])').forEach(img => { if (img.complete && img.naturalWidth > 0) lit(img, true); });
      document.querySelectorAll<HTMLImageElement>('.lx-plate img').forEach(img => {
        if (img.style.display === 'none') return;
        if (img.complete) {
          if (img.naturalWidth === 0 && img.currentSrc) fail(img);
          return;
        }
        // (only a photo on screen can be late: a lazy one below the fold has not been asked for yet)
        const r = img.getBoundingClientRect();
        if (r.bottom < 0 || r.top > window.innerHeight || r.width === 0) { delete img.dataset.lxWait; return; }
        // its second look: the plate waits as the quiet monogram. Its fourth (about six seconds on screen with no
        // bytes: Christie's answers a hotlink with silence): the photo is treated as failed, so its row or card
        // steps down to the compact no-photo form instead of standing as a letter square (critic 4). A photo that
        // does land later is put back by the load listener below.
        // Only once some photo HAS landed on this visit (with none, the connection itself is the likelier cause, and
        // nothing is dropped for that). The silent host is remembered for this visit, so its next photos step down on their first look
        // instead of each standing six seconds first; one that loads clears the mark.
        const looksN = Number(img.dataset.lxWait || 0) + 1;
        img.dataset.lxWait = String(looksN);
        const host = hostOf(img);
        if (host && silentHosts.has(host)) { fail(img); return; }
        if (looksN >= 4 && landed > 0) { if (host) silentHosts.add(host); fail(img); }
        else if (looksN >= 2) img.closest<HTMLElement>('.lx-plate')?.setAttribute('data-noimg', 'wait');
      });
    };
    // a plate whose node is reused for a photo that does load is a photo plate again
    const onLoad = (e: Event) => {
      const img = e.target;
      if (!(img instanceof HTMLImageElement) || img.naturalWidth === 0) return;
      landed++;
      silentHosts.delete(hostOf(img));
      // DARK: a plate is the quiet dark well until its photo has pixels, and only then the light plate that
      // flatters the object (lectr-system: img[data-lit]). A host that hangs never leaves a white box.
      lit(img, false);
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
