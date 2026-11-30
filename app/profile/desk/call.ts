/**
 * THE DESK'S CALL AND ITS CLOCK (Nov 30 2026) — two presentational reads every
 * desk list shares, so no room words a call or judges "still open" its own way.
 *
 *   callOf(lot)       the engine's call in the ONE grammar (lib/call-figures
 *                     callWords: "2.6× under comps" / "64% over comps"), with
 *                     the comps figure it was measured on (at the hammer).
 *   openAt(lot, now)  the lot's published close is still ahead of the clock (and of the reader's day).
 *                     The live pool keeps a lot for a few hours past its close
 *                     (the house may still be posting): that grace is right for
 *                     a count, wrong for a "Top pick today" — a pick, a closing
 *                     row or a card is only ever a lot that can still be bid on.
 *
 * Nothing is computed here: the call is the build's stamp (liveSignalOf), the
 * close is house-tz's (closeMsOf).
 */
import type { AuctionLot } from '../../types';
import { callWords, compsAtHammerUsd } from '../../lib/call-figures';
import { fmtFace, liveSignalOf } from '../../lib/lot-face';
import { closeMsOf } from '../../lib/priority';
import { closeDays } from './derive';
import { isBeforeClose } from '../../utils';

export interface DeskCall {
  /** "2.6× under comps" / "64% over comps" */
  words: string;
  /** under its comps: good for the reader (green); over: bad (red) */
  good: boolean;
  /** the comps figure the call was measured on, at the hammer ("$11K"), when the lot carries one */
  comps: string | null;
}

export function callOf(lot: AuctionLot): DeskCall | null {
  const sig = liveSignalOf(lot);
  if (!sig) return null;
  const usd = compsAtHammerUsd(lot);
  return { words: callWords(sig.label, sig.pct), good: sig.label === 'Below Market', comps: usd != null && usd > 0 ? fmtFace(usd) : null };
}

/** a signal the desk already holds (signalById) in the same words */
export const sigWords = (sig: { label: string; pct: number }): string => callWords(sig.label, sig.pct);

/** the lot can still be bid on, as the reader would see it: its close instant is ahead of `now` AND its sale day
 *  has not passed on the reader's calendar (a date-only sale "closes" when its day ends where it is held — a West
 *  Coast sale dated yesterday is still inside that day at 2 AM in New York, and its row would print "result
 *  pending": never a pick). A lot with no usable date stays. */
export function openAt(lot: AuctionLot, now: number): boolean {
  // the one predicate (utils isBeforeClose) on the desk's clock, then the desk's own two checks on top
  const d = new Date(now);
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  if (lot.status === 'upcoming' && !isBeforeClose(lot, today, now)) return false;
  const ms = closeMsOf(lot);
  if (ms != null && ms <= now && lot.closeKind !== 'session') return false;
  return !(closeDays(lot) < 0);
}

/** the chip a flagged pick wears: the call in words; a pick flagged with no figure on the lot says only that it is under comps */
export function flagWords(lot: AuctionLot, flagged: boolean): string | null {
  const c = callOf(lot);
  if (c?.good) return c.words;
  return flagged ? 'Under comps' : null;
}
