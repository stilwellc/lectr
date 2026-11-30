'use client';
/**
 * THE DESK'S TRAIL (Nov 30 2026) — every lot link on the desk records the
 * list it sits in (app/lib/lot-trail setTrail) at the moment it is opened, so
 * the lot page can offer Previous / Next through that same list and a "Back
 * to Your desk · closing today" link.
 *
 * One delegated listener for the whole page rather than a handler on each of
 * the desk's lot links (the row grammar, the pick cards, the week ribbon, the
 * dashboard cards, the dossier's comps): the list is the nearest enclosing
 * element that names itself with `data-trail`, else the room the link sits
 * in; its lots are that element's lot links in the order shown.
 */
import { useEffect } from 'react';
import { setTrail } from '../../lib/lot-trail';

/** a room's id → what its list is called on the lot page */
const ROOM_LABEL: Record<string, string> = {
  today: 'Your desk · today',
  watching: 'Your desk · watching',
  'for-you': 'Your desk · picks',
  'for-collection': 'Your desk · picks',
  'pick-outcomes': 'Your desk · how your picks did',
  week: 'Your desk · your week',
  record: 'Your desk · your record',
  edge: 'Your desk · your calls',
  collection: 'Your desk · your collection',
  portfolio: 'Your desk · your collection',
  history: 'Your desk · settled',
  settled: 'Your desk · settled',
  names: 'Your desk · your names',
  market: 'Your desk · your names',
  budget: 'Your desk · budget',
  signals: 'Your desk · signals',
  results: 'Your desk · results in',
};

const LOT_LINK = 'a[href^="/lot?id="], a[href^="/lot/"]';

/** the lot id a desk link opens (`/lot?id=<id>` or `/lot/<id>`) */
export function lotIdOfHref(href: string | null | undefined): string | null {
  if (!href) return null;
  try {
    const q = href.match(/^\/lot\?(?:.*&)?id=([^&#]+)/);
    if (q) return decodeURIComponent(q[1]);
    const p = href.match(/^\/lot\/([^/?#]+)/);
    return p ? decodeURIComponent(p[1]) : null;
  } catch { return null; }
}

/** the ids of every lot link inside `scope`, in the order shown, once each */
function idsIn(scope: Element): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  scope.querySelectorAll<HTMLAnchorElement>(LOT_LINK).forEach(a => {
    const id = lotIdOfHref(a.getAttribute('href'));
    if (id && !seen.has(id)) { seen.add(id); out.push(id); }
  });
  return out;
}

/** mount once on the page: a tap on any lot link under `root` sets the trail */
export function useDeskTrail(root = '.ck-page'): void {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>(LOT_LINK);
      if (!a || !a.closest(root)) return;
      const named = a.closest<HTMLElement>('[data-trail]');
      const room = a.closest<HTMLElement>('section[id], [data-room-id]');
      const scope = named ?? room;
      if (!scope) return;
      const roomId = room?.id || room?.dataset.roomId || '';
      const label = named?.dataset.trail || ROOM_LABEL[roomId] || 'Your desk';
      const at = named?.dataset.trailHref || (roomId && roomId !== 'desk' ? `/profile#${roomId}` : '/profile');
      setTrail(idsIn(scope), label, at);
    };
    // capture: the trail is written before the link is followed
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [root]);
}
