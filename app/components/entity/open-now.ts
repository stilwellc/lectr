/**
 * open-now.ts — A LOT PAST ITS CLOSE IS NEVER LISTED AS LIVE (Nov 30 2026).
 *
 * The shared live predicate (utils isOnBlock) keeps a lot through its sale's slack and a results-pending grace day,
 * so a "closed Nov 29" row could sit under "On the block" on Nov 30. Every live list the names and research pages
 * draw (name pages, the names ledger, reference pages, sub-markets) drops a lot whose printed close day is behind
 * the reader's today: it belongs in the results, not in the live list. Presentation only: nothing is recomputed.
 */
import { closeDayOf, isBeforeClose, isOnBlock, localToday } from '../../utils';

type Closable = Parameters<typeof isBeforeClose>[0] & { status?: string | null; auctionHouse?: string | null };

/** true when the lot's printed close day ("closes Dec 9") is already behind the reader's calendar */
export function isPastClose(l: Closable, today: string = localToday()): boolean {
  const day = closeDayOf(l);
  return !!day && day < today;
}

/** the book without the un-resulted lots that are past their close (sold lots are untouched): a lot the live
 *  predicate would still list (utils isOnBlock keeps its after-close slack) but THE ONE PREDICATE (utils isBeforeClose)
 *  says has closed, and any un-resulted lot whose printed close day is behind the reader's today */
export function withoutPastClose<L extends Closable>(lots: readonly L[], today: string = localToday(), nowMs: number = Date.now()): L[] {
  let dropped = false;
  const out = lots.filter(l => {
    const gone = l.status === 'upcoming' && (isPastClose(l, today) || (isOnBlock(l, today, nowMs) && !isBeforeClose(l, today, nowMs)));
    if (gone) dropped = true;
    return !gone;
  });
  return dropped ? out : (lots as L[]);
}
