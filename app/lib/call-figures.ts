/**
 * ONE CALL, ONE NUMBER (Nov 30 2026).
 *
 * A fresh reader found the same lot printing comps of $14K on a home card and $11K on its own page (one all-in, one at
 * the hammer, neither saying which), and one gap written five ways. Every surface that prints a call now takes its
 * words and its comps figure from here, so a card and its page cannot disagree:
 *
 *   callWords(label, pct)   "2.6× under comps" / "64% over comps"        (app/lib/comps.ts — re-exported)
 *   compsAtHammerUsd(lot)   the comps figure the call was computed on: compMedianUsd ÷ premiumFactor (at the hammer)
 *   compsAllInUsd(lot)      the same pool's median as buyers paid it — for "The numbers" card and the comps sheet only
 *
 * Presentation only: these read what the engine stamped on the lot; they never recompute a value.
 */
import type { AuctionLot } from '../types';
import { callWords, signalMagnitude } from './comps';

export { callWords, signalMagnitude };

type Stamped = { compMedianUsd?: number | null; premiumFactor?: number | null };

/** The comps figure beside a call: the pool's own median AT THE HAMMER — `compMedianUsd` (the median of the comps as
 *  buyers paid them, all-in) carried through this lot's stamped buyer's premium (`premiumFactor`). That is the exact
 *  statistic the engine called the flag on (app/lib/value.ts: flagRatio = this ÷ (estimate mid × houseFactor)), so
 *  figure ÷ adjusted ask reproduces the printed multiple. NOT `compAdjUsd`: that is the all-in median carried forward
 *  in time (the prediction's input) and sat more than 10% off the call's basis on 243 of 309 flagged lots (Nov 30).
 *  No stamped premium → null rather than an all-in figure wearing the hammer's label. */
export function compsAtHammerUsd(lot: AuctionLot): number | null {
  const v = (lot as { value?: Stamped | null }).value;
  if (!v || !(typeof v.compMedianUsd === 'number' && v.compMedianUsd > 0)) return null;
  if (!(typeof v.premiumFactor === 'number' && v.premiumFactor >= 1)) return null;
  return Math.round(v.compMedianUsd / v.premiumFactor);
}

/** The same pool's median all-in (what buyers paid, premium included) — only where it is labelled "all-in". */
export function compsAllInUsd(lot: AuctionLot): number | null {
  const v = (lot as { value?: Stamped | null }).value;
  return v && typeof v.compMedianUsd === 'number' && v.compMedianUsd > 0 ? v.compMedianUsd : null;
}
