/**
 * open-now.ts — A LOT PAST ITS CLOSE IS NEVER LISTED AS LIVE (Nov 30 2026).
 *
 * The shared live predicate (utils isOnBlock) keeps a lot through its sale's slack and a results-pending grace day,
 * so a "closed Nov 29" row could sit under "On the block" on Nov 30. Every live list the names and research pages
 * draw (name pages, the names ledger, reference pages, sub-markets) drops a lot whose printed close day is behind
 * the reader's today: it belongs in the results, not in the live list. Presentation only: nothing is recomputed.
 */
import { closeDayOf, localToday } from '../../utils';

type Closable = { status?: string | null; saleDate?: string | null; saleDateTime?: string | null; auctionHouse?: string | null };

/** true when the lot's printed close day ("closes Dec 9") is already behind the reader's calendar */
export function isPastClose(l: Closable, today: string = localToday()): boolean {
  const day = closeDayOf(l);
  return !!day && day < today;
}

/** the book without the un-resulted lots whose close day has passed (sold lots are untouched) */
export function withoutPastClose<L extends Closable>(lots: readonly L[], today: string = localToday()): L[] {
  let dropped = false;
  const out = lots.filter(l => {
    const gone = l.status === 'upcoming' && isPastClose(l, today);
    if (gone) dropped = true;
    return !gone;
  });
  return dropped ? out : (lots as L[]);
}
