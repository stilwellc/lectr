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
import { jump } from '../rail';

const UNDO_HASH = '#lectr-undo';
const DESK_PATH = '/profile';
let pending: (() => void) | null = null;
let wired = false;

function wire(): void {
  if (wired || typeof document === 'undefined') return;
  wired = true;
  document.addEventListener('click', e => {
    const a = (e.target as Element | null)?.closest?.('a[href]');
    const href = a?.getAttribute('href') || '';
    if (!a || !href) return;
    if (href.endsWith(UNDO_HASH)) {
      e.preventDefault();
      const run = pending;
      pending = null;
      run?.();
      return;
    }
    // "View" on a desk toast, tapped ON the desk (/profile#collection): the
    // router moves the hash without a hashchange, so nothing opened the room —
    // the toast said "Added to your collection · View" and went nowhere. The
    // desk's own jump opens the fold or the card and lands on it.
    if (a.closest('.lx-toast') && href.startsWith(`${DESK_PATH}#`) && window.location.pathname.replace(/\/$/, '') === DESK_PATH) {
      e.preventDefault();
      jump(decodeURIComponent(href.slice(DESK_PATH.length + 1)));
    }
  }, true);
}

/** say it, with where to go next: `say('Watching', '/profile#watching', 'View on your desk')` */
export function say(text: string, href?: string, hrefLabel?: string): void {
  if (typeof window === 'undefined') return;
  // a message with no Undo replaces the toast that carried one: its undo goes with it
  if (href !== UNDO_HASH) pending = null;
  wire();
  window.dispatchEvent(new CustomEvent('lectr:toast', { detail: { text: fit(text), href, hrefLabel } }));
}

/** the toast holds one short line: a long lot title is cut at a word, with an
 *  ellipsis (the toast itself cuts at 120 characters, mid-word) */
const MAX = 72;
function fit(text: string): string {
  if (text.length <= MAX) return text;
  const cut = text.slice(0, MAX - 1);
  const at = cut.lastIndexOf(' ');
  return `${(at > MAX * 0.6 ? cut.slice(0, at) : cut).replace(/[\s·,;:–—-]+$/, '')}…`;
}

/** say it, with Undo as the next step */
export function sayUndo(text: string, undo: () => void): void {
  if (typeof window === 'undefined') return;
  wire();
  pending = undo;
  say(text, UNDO_HASH, 'Undo');
}
