'use client';

/**
 * THE TOAST (Nov 30 2026) — the one confirmation every action answers with.
 *
 * Any control says what just happened and where to go next:
 *   window.dispatchEvent(new CustomEvent('lectr:toast', { detail: { text, href?, hrefLabel? } }))
 * (or `toast(text, href, hrefLabel)` below). The host is mounted once, site-wide
 * (app/layout.tsx). One toast at a time — a new one replaces the last; it leaves
 * after 3s, when the reader scrolls on, or at once when its link is followed.
 *
 * (Nov 30, E5) A TOAST NEVER COVERS THE CALL OR THE CONTROLS, AND NEVER REPEATS THE PAGE:
 *   · a phone docks it directly above the bottom action / tab bar (the lot page's action bar, the compare tray);
 *     a desktop puts it bottom-right, clear of the reading column;
 *   · 3 seconds, one at a time;
 *   · a message the page already shows inline is not said twice: when the page has just printed the same words, or
 *     the same next step (a visible link with the toast's own label and destination — "See your desk" under a
 *     Follow button), the toast stays silent.
 * Styles: app/globals.css (.lx-toast) + the placement rules below.
 */
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';

export const TOAST_EVENT = 'lectr:toast';
export interface ToastDetail { text: string; href?: string; hrefLabel?: string }

/** say it: `toast('Watching', '/profile', 'View on your desk')` */
export function toast(text: string, href?: string, hrefLabel?: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<ToastDetail>(TOAST_EVENT, { detail: { text, href, hrefLabel } }));
}

const LIFE_MS = 3000;
/** bars docked to the bottom edge that a toast must clear (the tab bar, the
 *  lot page's action bar, the compare tray, anything that opts in) */
const DOCKED = '.lx-tabbar, .lp-actionbar, .lp-bar, .mkc, [data-lx-docked]';

/** px from the bottom edge to the top of the tallest docked bar on screen */
function dockedHeight(): number {
  let top = window.innerHeight;
  document.querySelectorAll<HTMLElement>(DOCKED).forEach(el => {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position !== 'fixed') return;
    const r = el.getBoundingClientRect();
    // only a bar that reaches the lower third and is actually on screen
    if (r.height === 0 || r.top < window.innerHeight * 0.5 || r.top >= window.innerHeight) return;
    if (r.top < top) top = r.top;
  });
  return Math.max(0, window.innerHeight - top);
}

const fold = (t: string) => t.replace(/\s+/g, ' ').trim().toLowerCase();

/** on screen, and not part of the shell's own chrome (the nav, the tab bar, the toast itself) */
function shownInline(el: Element): boolean {
  if (el.closest('.lx-toast-host, .lx-tabbar, .ray-artist-nav, nav[aria-label="Primary"], header')) return false;
  const r = (el as HTMLElement).getBoundingClientRect();
  return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight;
}

/** THE PAGE ALREADY SAYS IT: the same next step is on screen as a link (same destination, same words), or a
 *  live confirmation line on the page carries the toast's own sentence. */
function saidInline(d: ToastDetail): boolean {
  try {
    if (d.href && d.hrefLabel) {
      const want = fold(d.hrefLabel);
      for (const a of Array.from(document.querySelectorAll<HTMLAnchorElement>(`a[href="${d.href.replace(/"/g, '')}"]`))) {
        if (fold(a.textContent || '') === want && shownInline(a)) return true;
      }
    }
    const said = fold(d.text.split(' · ')[0]);
    if (said.length >= 12) {
      for (const el of Array.from(document.querySelectorAll<HTMLElement>('[role="status"], [role="note"], [aria-live], [data-lx-confirm]'))) {
        if (shownInline(el) && fold(el.textContent || '').includes(said)) return true;
      }
    }
  } catch { /* a selector the browser refuses: say it */ }
  return false;
}

/* the placement (E5): the globals rule centres the host; a desktop moves it bottom-right, a phone keeps it on the
   docked bar's top edge with a small gap. Scoped by an attribute so these win without touching the shell's sheet. */
const PLACE_CSS = `
.lx-toast-host[data-lx-toast-host]{justify-content:flex-end;padding-right:max(24px, env(safe-area-inset-right, 0px));padding-bottom:calc(24px + env(safe-area-inset-bottom, 0px))}
@media (max-width:600px){.lx-toast-host[data-lx-toast-host]{justify-content:center;padding:0 12px 8px}}
`;

export default function ToastHost() {
  const [item, setItem] = useState<(ToastDetail & { key: number }) | null>(null);
  const [lift, setLift] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);
  // a pointer resting on the toast, or keyboard focus inside it, holds it:
  // its link is never pulled out from under a hand that is reaching for it
  const hold = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
  const release = () => { hold(); timer.current = setTimeout(() => setItem(null), LIFE_MS / 2); };

  useEffect(() => {
    const close = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; setItem(null); };
    let shownAtY = 0;
    let pending: ReturnType<typeof setTimeout> | null = null;
    const show = (d: ToastDetail) => {
      // the page has had a beat to answer in place: if it already says this, the toast does not repeat it
      if (saidInline(d)) return;
      setLift(dockedHeight());
      shownAtY = window.scrollY;
      setItem({ text: d.text.slice(0, 120), href: d.href, hrefLabel: d.hrefLabel, key: ++seq.current });
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(close, LIFE_MS);
    };
    const onToast = (e: Event) => {
      const d = (e as CustomEvent<ToastDetail>).detail;
      if (!d || typeof d.text !== 'string' || !d.text.trim()) return;
      if (pending) clearTimeout(pending);
      pending = setTimeout(() => { pending = null; show(d); }, 80);
    };
    window.addEventListener(TOAST_EVENT, onToast);
    // the reader has moved on: a toast does not ride down the page over what they are now reading
    const onScroll = () => { if (timer.current && Math.abs(window.scrollY - shownAtY) > 120) close(); };
    window.addEventListener('scroll', onScroll, { passive: true });
    // a bar that changes height under it (the My max step opening in the lot page's bar) re-docks it
    const onResize = () => setLift(dockedHeight());
    window.addEventListener('resize', onResize);
    // a Back / Forward leaves the page the toast was about
    window.addEventListener('popstate', close);
    // Escape dismisses it (only when no dialog is open: theirs comes first)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('[role="dialog"]')) close(); };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(TOAST_EVENT, onToast);
      window.removeEventListener('popstate', close);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      if (pending) clearTimeout(pending);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  return (
    // the live region is always in the page, so a screen reader hears each one
    <div className="lx-toast-host" data-lx-toast-host="" role="status" aria-live="polite" aria-atomic="true" style={{ bottom: lift }}>
      <style dangerouslySetInnerHTML={{ __html: PLACE_CSS }} />
      {item && (
        <div className="lx-toast" key={item.key} onPointerEnter={e => { if (e.pointerType === 'mouse') hold(); }} onPointerLeave={e => { if (e.pointerType === 'mouse') release(); }} onFocus={hold} onBlur={release}>
          {/* "what happened · what next": one line where it fits; on a phone the two halves stack (never a line that
              starts with the dot, never a sentence cut mid-word) */}
          <span className="lx-toast-text">
            {(() => {
              const at = item.text.indexOf(' · ');
              if (at < 0) return item.text;
              return <><span className="lx-toast-part">{item.text.slice(0, at)}</span><span className="lx-toast-sep" aria-hidden="true"> · </span><span className="sr-only">. </span><span className="lx-toast-part">{item.text.slice(at + 3)}</span></>;
            })()}
          </span>
          {item.href && (
            <Link href={item.href} className="lx-toast-link" onClick={() => setItem(null)}>
              {item.hrefLabel || 'View'}
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
