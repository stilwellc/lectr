/**
 * words.ts — the desk's shared WORDS, pure and Node-safe (no React, no DOM),
 * so the desk row, the lot page, the Daily Desk and the push notifications
 * print the same strings for the same lot (pass 16–18 parity law, docs/DESK.md §3).
 */
import type { AuctionLot } from '../../types';
import { fmtFace, liveBidUsd } from '../../lib/lot-face';

/** the reader's clock the paper and the push assume when no device says otherwise */
export const READER_TZ = 'America/New_York';

/** "My max $18K · bid passed it" (the USD live bid past it), "My max $18K ·
 *  $2K of room" (a bid under it), "My max $18K" (no readable bid); null with
 *  no max — ONE read for the desk row's pill, the lot page and the push */
export function myMaxText(lot: Pick<AuctionLot, 'currentBid' | 'currency' | 'fxRate' | 'priceUsd'>, max: number | null | undefined): string | null {
  if (max == null || !(max > 0)) return null;
  const usd = lot.priceUsd == null ? liveBidUsd(lot) : null;
  if (usd != null && usd > max) return `My max ${fmtFace(max)} · bid passed it`;
  // a bid within a dollar of the max has no room left to print ("$0 of room" read as a bug)
  if (usd != null && max - usd < 1) return `My max ${fmtFace(max)} · the bid is at it`;
  if (usd != null) return `My max ${fmtFace(max)} · ${fmtFace(max - usd)} of room`;
  return `My max ${fmtFace(max)}`;
}

/** "+20%" / "−8%" / "0%" — a signed whole percent (the paper's and the push's) */
export const signedPct = (x: number): string => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(Math.round(x))}%`;

/** a result against the reader's max: "+20% vs your max $10K" — the paper's
 *  results row and the hammer push; null without a max */
export function vsMaxText(price: number, max: number | null | undefined): string | null {
  if (max == null || !(max > 0) || !(price > 0)) return null;
  return `${signedPct((price / max - 1) * 100)} vs your max ${fmtFace(max)}`;
}

/** a calendar day in the desk's one form: "Dec 9" inside the reader's current
 *  year, "Dec 9, 2025" outside it. A date-only stamp ("2026-12-09") is its own
 *  day everywhere; a full timestamp is read on the reader's clock. Anything
 *  unreadable prints nothing (never "Invalid Date"). */
export function dayText(stamp: string | null | undefined, nowMs: number = Date.now()): string {
  if (!stamp) return '';
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(stamp);
  const d = new Date(dateOnly ? `${stamp}T12:00:00Z` : stamp);
  if (isNaN(d.getTime())) return '';
  const tz = dateOnly ? { timeZone: 'UTC' } : {};
  const year = Number(d.toLocaleDateString('en-US', { year: 'numeric', ...tz }));
  const sameYear = year === new Date(nowMs).getFullYear();
  return d.toLocaleDateString('en-US', sameYear ? { month: 'short', day: 'numeric', ...tz } : { month: 'short', day: 'numeric', year: 'numeric', ...tz });
}

/** when the book was last read, against the reader's own day: "today",
 *  "yesterday", else the day ("Nov 27"). The crawl is stamped in UTC, so a US
 *  evening read "Nov 30" on Nov 29 — a date from tomorrow. */
export function readText(stamp: string | null | undefined, nowMs: number = Date.now()): string {
  if (!stamp) return '';
  const d = new Date(stamp);
  if (isNaN(d.getTime())) return '';
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(new Date(nowMs)) - day(d)) / 864e5);
  return diff <= 0 ? 'today' : diff === 1 ? 'yesterday' : dayText(stamp, nowMs);
}


/* ── THE ESTIMATE SUM, in plain words (Nov 30 2026) ────────────────────────
   "$8K at its estimate (1 of 2 has one)" read as jargon. When every watched
   lot carries an estimate: "$24K at their estimates". When some do not, the
   count leads and the sum follows: "1 of 2 has an estimate: $8K" /
   "3 of 5 have estimates: $24K in all". */
export function estimateLead(priced: number, n: number): string {
  return `${priced} of ${n} ${priced === 1 ? 'has an estimate' : 'have estimates'}: `;
}
export function estimateSumText(total: string, priced: number, n: number): string {
  if (priced < n) return `${estimateLead(priced, n)}${total}${priced === 1 ? '' : ' in all'}`;
  return `${total} at ${priced === 1 ? 'its estimate' : 'their estimates'}`;
}
