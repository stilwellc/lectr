/**
 * THE DESK'S ANSWERS (Nov 30 2026) — every action on the desk answers in two
 * places: the control changes where it sits, and the site's one toast
 * (app/components/Toast, `lectr:toast`) says what happened and offers the
 * next step. For an action that takes something away (stop watching, not for
 * me) the next step is Undo.
 *
 * The toast carries a link, not a callback. Undo rides that link as a
 * reserved fragment (`#lectr-undo`): one capture-phase listener catches the
 * tap before the link is followed and runs the last undo. One undo at a time —
 * the toast shows one message at a time too.
 */
const UNDO_HASH = '#lectr-undo';
let pending: (() => void) | null = null;
let wired = false;

function wire(): void {
  if (wired || typeof document === 'undefined') return;
  wired = true;
  document.addEventListener('click', e => {
    const a = (e.target as Element | null)?.closest?.('a[href]');
    if (!a || !(a.getAttribute('href') || '').endsWith(UNDO_HASH)) return;
    e.preventDefault();
    const run = pending;
    pending = null;
    run?.();
  }, true);
}

/** say it, with where to go next: `say('Watching', '/profile#watching', 'View on your desk')` */
export function say(text: string, href?: string, hrefLabel?: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('lectr:toast', { detail: { text, href, hrefLabel } }));
}

/** say it, with Undo as the next step */
export function sayUndo(text: string, undo: () => void): void {
  if (typeof window === 'undefined') return;
  wire();
  pending = undo;
  say(text, UNDO_HASH, 'Undo');
}
