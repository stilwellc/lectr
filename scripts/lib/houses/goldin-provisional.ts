/**
 * Goldin's PROVISIONAL sales, and taking one back.
 *
 * When a Goldin auction flips to Completed, the merge (ray-crawl.ts) promotes
 * every tracked lot that carried a bid to 'sold' at its LAST TRACKED bid
 * (priceBasis 'last-tracked-bid') — Goldin purges closed lots from its live
 * feed, so that snapshot is all we hold until the per-auction sold sweep
 * (houses/goldin.ts §3b) re-reads the auction's sold list and overwrites the
 * row with the true price.
 *
 * A bid is not a sale. A lot bid under its reserve never appears in that sold
 * list, so nothing corrected it and it stayed "sold" at a price nobody paid
 * (Nov 29 2026 audit; 60 rows in the Oct 22 corpus, 33 from auctions more
 * than three weeks closed). The sweep is the proof either way:
 *
 *   the auction's sold list was read IN FULL this run, the close is at least
 *   GOLDIN_SOLD_INDEX_LAG_MS old (Goldin indexes results within ~2 days), and
 *   the lot is not in it  →  it did not sell.
 *
 * Anything short of that (a failed or capped read, an auction outside the
 * sweep window, too soon after the close) leaves the provisional row alone —
 * it is already labelled provisional and kept out of comps.
 */

/** One Completed auction's sold list as this run's sweep read it. `soldIds`
 *  are RAW Goldin lot ids (no 'goldin-' prefix), taken BEFORE the ingest
 *  gates — a lot the gates drop was still sold. */
export interface GoldinSweep { complete: boolean; endMs: number; soldIds: Set<string> }

/** How long after the close Goldin's sold index may still be filling in. */
export const GOLDIN_SOLD_INDEX_LAG_MS = 3 * 86_400_000;

export function sweepRecord(a: { endMs: number; total: number; seen: number; cap: number; failed: boolean; ids: Iterable<string> }): GoldinSweep {
  const complete = !a.failed && Number.isFinite(a.total) && a.total > 0 && a.total <= a.cap && a.seen >= a.total;
  return { complete, endMs: a.endMs, soldIds: new Set(a.ids) };
}

type Row = { id?: unknown; status?: unknown; priceBasis?: unknown; auctionId?: unknown };

export function provisionalVerdict(lot: Row, sweeps: Map<string, GoldinSweep>, nowMs: number = Date.now()): 'keep' | 'unsold' {
  const id = typeof lot.id === 'string' ? lot.id : '';
  if (!id.startsWith('goldin-') || lot.status !== 'sold' || lot.priceBasis !== 'last-tracked-bid') return 'keep';
  const s = typeof lot.auctionId === 'string' ? sweeps.get(lot.auctionId) : undefined;
  if (!s || !s.complete) return 'keep';
  if (!Number.isFinite(s.endMs) || nowMs - s.endMs < GOLDIN_SOLD_INDEX_LAG_MS) return 'keep';
  return s.soldIds.has(id.slice('goldin-'.length)) ? 'keep' : 'unsold';
}

const MONEY = ['realizedUsd', 'realizedNative', 'hammerUsd', 'hammerNative', 'premiumUsd', 'premiumNative', 'hammerPrice', 'premiumPrice', 'priceUsd', 'priceBasis'];

/** In place: the row becomes an unsold result. Every price field is nulled
 *  (the non-sold-null-price invariant); currentBid/bidCount stay — the last
 *  bid we saw is a fact about the lot, it just was not a sale. */
export function settleProvisionalUnsold(lot: Record<string, unknown>): void {
  lot.status = 'bought_in';
  for (const f of MONEY) lot[f] = null;
  if (lot.compExclude === 'last-tracked-bid') delete lot.compExclude;
  lot.unsoldExplicit = true;
  lot.resultsPending = false;
}
