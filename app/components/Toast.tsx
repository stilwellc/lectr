'use client';

/**
 * THE TOAST (Nov 30 2026) — the one confirmation every action answers with.
 *
 * Any control says what just happened and where to go next:
 *   window.dispatchEvent(new CustomEvent('lectr:toast', { detail: { text, href?, hrefLabel? } }))
 * (or `toast(text, href, hrefLabel)` below). The host is mounted once, site-wide
 * (app/layout.tsx). One toast at a time — a new one replaces the last; it leaves
 * after ~3.5s, or at once when its link is followed. On a phone it sits above
 * the bottom tab bar and above anything docked over that bar (the lot page's
 * action bar, the compare tray); on a desktop it sits bottom-centre.
 * Styles: app/lectr-system.css (.lx-toast).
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

const LIFE_MS = 3500;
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
    const onToast = (e: Event) => {
      const d = (e as CustomEvent<ToastDetail>).detail;
      if (!d || typeof d.text !== 'string' || !d.text.trim()) return;
      setLift(dockedHeight());
      setItem({ text: d.text.slice(0, 120), href: d.href, hrefLabel: d.hrefLabel, key: ++seq.current });
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(close, LIFE_MS);
    };
    window.addEventListener(TOAST_EVENT, onToast);
    // a Back / Forward leaves the page the toast was about
    window.addEventListener('popstate', close);
    // Escape dismisses it (only when no dialog is open: theirs comes first)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('[role="dialog"]')) close(); };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(TOAST_EVENT, onToast);
      window.removeEventListener('popstate', close);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  return (
    // the live region is always in the page, so a screen reader hears each one
    <div className="lx-toast-host" role="status" aria-live="polite" aria-atomic="true" style={{ bottom: lift }}>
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
