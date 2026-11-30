/**
 * still-open.ts — A LOT PAST ITS CLOSE IS NEVER A FLAG, A CALL OR A CLOSING-SOON CARD (Nov 30 2026, D8).
 *
 * The shared live predicate (utils isOnBlock) keeps a lot for hours after its stamped close (a house's extended
 * bidding) and through a results-pending grace day, so a lot "hammered Nov 29" could still sit on the value desk as a
 * live flag on Nov 30. Every list of calls and flags that home and the value desk build asks this as well: the lot
 * is not results-pending, and its close is still ahead of the reader's clock (the stamped time, or the end of the
 * sale day where it is held; a live room's stamp is the session's START, so those lots run to the end of that day).
 * Presentation only: nothing is recomputed, and a lot it drops is still in the live book's own lists.
 */
import { closeMs, liveUntilMs } from '../lib/house-tz';

type Closable = Parameters<typeof liveUntilMs>[0] & { resultsPending?: boolean | null };

export function stillOpen(l: Closable, nowMs: number = Date.now()): boolean {
  if (l.resultsPending) return false;
  const ms = l.closeKind === 'session' ? liveUntilMs(l) : closeMs(l);
  return ms == null || ms > nowMs;
}
