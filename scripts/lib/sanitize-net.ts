/**
 * THE GLOBAL status-sanitize + results-pending net (house-agnostic), moved out
 * of ray-crawl.ts's main() so it can be tested.
 *
 * EVERY house has the same failure mode: a sale closes, the house has not
 * posted hammers yet, and the lot lands in a state that (a) hides it from both
 * active and sold (the "double miss") or (b) is outright invalid (upcoming
 * with a past date; sold with no price — flaky artist-page scrapes produce
 * both). The write-gate is all-or-nothing, so a handful of such rows would
 * block the entire publish. This one pass sanitizes them so the gate passes
 * AND no just-closed lot vanishes: a resultless lot whose sale closed within
 * RESULT_PENDING_MS is held VISIBLE as pending (upcoming); anything past the
 * window or otherwise invalid settles to bought_in. Goldin is excluded — its
 * Completed-flip pass owns its own adjudication.
 *
 * EXPLICIT UNSOLD (Nov 29 2026): "sale is past and there is no price" is an
 * inference, and late results are why the net holds those rows. A lot the
 * HOUSE reported unsold (Bonhams status BI, an unsold result a resolver read
 * off the lot page) carries `unsoldExplicit: true`; that is a result, so the
 * net never puts it back in the live book. Before this, every explicit
 * bought-in inside the window was re-held as "results pending" each night
 * (about 180 stale lots in the live book).
 */
import type { AuctionLot } from '../../app/types';
import { RESULT_PENDING_MS } from './skip-set';

type NetLot = AuctionLot & { resultsPending?: boolean; unsoldExplicit?: boolean };

const HIDDEN = new Set(['bought_in', 'withdrawn', 'unknown-result']);
const MONEY = ['realizedUsd', 'realizedNative', 'hammerUsd', 'hammerNative', 'premiumUsd', 'premiumNative', 'hammerPrice', 'premiumPrice', 'priceUsd', 'priceBasis'];

export interface SanitizeCounts { heldPending: number; demoted: number; explicitUnsold: number }

/** Mutates the rows in place (as the inline pass did) and returns its tallies. */
export function sanitizeNet(lots: Iterable<AuctionLot>, nowMs: number = Date.now()): SanitizeCounts {
  const todayStr = new Date(nowMs).toISOString().slice(0, 10);
  let heldPending = 0, demoted = 0, explicitUnsold = 0;
  const held = (lot: NetLot) => { lot.status = 'upcoming'; lot.resultsPending = true; heldPending++; };
  for (const lot of Array.from(lots) as NetLot[]) {
    if (lot.auctionHouse === 'Goldin') continue;
    const hasHammer = (lot.realizedUsd || 0) > 0;
    const sMs = new Date(lot.saleDate).getTime();
    const saleStr = (lot.saleDate || '').slice(0, 10);
    const past = /^\d{4}-\d{2}-\d{2}$/.test(saleStr) && saleStr < todayStr;
    const withinWindow = !isNaN(sMs) && sMs <= nowMs && nowMs - sMs <= RESULT_PENDING_MS;

    // (a) 'sold' with no usable price is a parse miss, not a real sale → demote
    //     to bought_in AND strip any partial money (the non-sold-null-price
    //     invariant requires every realized/hammer/premium field be null).
    if (lot.status === 'sold' && !hasHammer) {
      lot.status = 'bought_in';
      const L = lot as unknown as Record<string, unknown>;
      for (const f of MONEY) L[f] = null;
      demoted++; continue;
    }
    // (x) the house said it did not sell: a result, never "results pending".
    //     A hidden row stays as it is; a row an earlier night held as pending
    //     settles. A sold row or a lot whose sale has not happened is not
    //     this rule's business (the marker is stale there).
    if (lot.unsoldExplicit && !hasHammer && past) {
      if (HIDDEN.has(lot.status as string)) { explicitUnsold++; continue; }
      if (lot.status === 'upcoming') { lot.status = 'bought_in'; lot.resultsPending = false; explicitUnsold++; continue; }
    }
    // (b) hidden + resultless + just-closed → hold visible as pending
    if (HIDDEN.has(lot.status as string) && !hasHammer && past && withinWindow) { held(lot); continue; }
    // (c) 'upcoming' with a PAST sale date — keep it VISIBLE if it is just-closed
    //     OR already flagged results-pending (a deliberately-held live lot whose
    //     source date is stale, e.g. Christie's online sales). Only a stale
    //     upcoming with NO pending flag beyond the window is a real closed
    //     listing → bought_in. NEVER demote a results-pending lot (that is how
    //     live lots were being lost).
    if (lot.status === 'upcoming' && past) {
      if (withinWindow || lot.resultsPending) held(lot);
      else { lot.status = 'bought_in'; demoted++; }
    }
  }
  return { heldPending, demoted, explicitUnsold };
}

/** Whether tonight's merged row keeps the explicit-unsold marker. Tonight's
 *  copy wins when it has one; otherwise last night's survives while the lot is
 *  still an unsold result (the crawler's nightly copy is only the inference
 *  and would wipe what a resolver read). A sale, or a lot live again, ends it. */
export function carryUnsoldExplicit(
  fresh: { status?: unknown; unsoldExplicit?: unknown },
  prev: { unsoldExplicit?: unknown } | undefined,
): boolean {
  if (fresh.status === 'sold' || fresh.status === 'upcoming') return false;
  return !!(fresh.unsoldExplicit || prev?.unsoldExplicit);
}
