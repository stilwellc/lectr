/**
 * Goldin's provisional "sold" rows (scripts/lib/houses/goldin-provisional.ts).
 *
 * Run: RAY_SKIP_MAIN=1 node --import tsx --test scripts/__tests__/night-goldin-provisional.test.ts
 *
 * WHY (Nov 29 2026 audit): when a Goldin auction completes, every tracked lot
 * with a bid is promoted to 'sold' at its last tracked bid (basis
 * 'last-tracked-bid'), for the per-auction sold sweep to correct. Nothing ever
 * took the promotion back. A lot with a bid under its reserve is not in
 * Goldin's sold list, so it stayed "sold" for good: on Oct 22 the corpus held
 * 60 such rows, 33 of them from auctions that closed in August and September
 * (an Elvis Presley army uniform "sold" for $7,930 on a $6,500 bid, eight
 * nights after its auction's sold list had been read without it).
 * The fixtures are those corpus rows, trimmed.
 */
import { test } from 'node:test';
import * as assert from 'assert';
import { provisionalVerdict, settleProvisionalUnsold, sweepRecord, GOLDIN_SOLD_INDEX_LAG_MS, type GoldinSweep } from '../lib/houses/goldin-provisional';

const AUCTION = '202609-0215-5812-e5457d88-353e-4aa8-b314-0c73177ee856';
const END = Date.parse('2026-10-15T02:00:00Z');
const elvis = () => ({
  id: 'goldin-202609-2200-4835-e7a194d4-10a7-4790-8953-696d72b57def',
  title: 'Elvis Presley Personally-Owned & Worn United States Army Field Uniform - Patty Presley-Geranen LOP',
  auctionHouse: 'Goldin', saleDate: '2026-10-14', saleDateTime: '2026-10-15T02:00:00Z',
  nativeCurrency: 'USD', hammerNative: 6500, premiumNative: 7930, realizedNative: 7930, hammerUsd: 6500, premiumUsd: 7930, realizedUsd: 7930,
  hammerPrice: 6500, premiumPrice: 7930, priceUsd: 7930, priceBasis: 'last-tracked-bid', compExclude: 'last-tracked-bid',
  status: 'sold', currentBid: 6500, bidCount: 4, buyerPremium: 22, auctionId: AUCTION,
} as Record<string, unknown>);
const sweepOf = (o: Partial<GoldinSweep> = {}): Map<string, GoldinSweep> =>
  new Map([[AUCTION, { complete: true, endMs: END, soldIds: new Set(['202609-1015-1630-4518714a-7c7f-452e-b968-8c24986af9cb']), ...o }]]);
const NOW = Date.parse('2026-10-22T06:00:00Z');

test('a promoted lot missing from its auction\'s fully read sold list, days after the close, did not sell', () => {
  assert.equal(provisionalVerdict(elvis(), sweepOf(), NOW), 'unsold');
});

test('the promotion stands while there is no proof: in the sold list, a partial read, an unread auction, or too soon after the close', () => {
  const id = '202609-2200-4835-e7a194d4-10a7-4790-8953-696d72b57def';
  assert.equal(provisionalVerdict(elvis(), sweepOf({ soldIds: new Set([id]) }), NOW), 'keep');
  assert.equal(provisionalVerdict(elvis(), sweepOf({ complete: false }), NOW), 'keep');
  assert.equal(provisionalVerdict(elvis(), new Map(), NOW), 'keep');
  assert.equal(provisionalVerdict(elvis(), sweepOf(), END + GOLDIN_SOLD_INDEX_LAG_MS - 1), 'keep');
  assert.equal(provisionalVerdict(elvis(), sweepOf(), END + GOLDIN_SOLD_INDEX_LAG_MS), 'unsold');
  assert.equal(provisionalVerdict({ ...elvis(), auctionId: undefined }, sweepOf(), NOW), 'keep');
});

test('only a provisional Goldin sale is judged: a final price, a live lot and another house are left alone', () => {
  assert.equal(provisionalVerdict({ ...elvis(), priceBasis: 'final-bid-plus-bp' }, sweepOf(), NOW), 'keep');
  assert.equal(provisionalVerdict({ ...elvis(), status: 'upcoming' }, sweepOf(), NOW), 'keep');
  assert.equal(provisionalVerdict({ ...elvis(), id: 'bonhams-1-2' }, sweepOf(), NOW), 'keep');
});

test('settling it: not sold, no price anywhere, the last bid kept as a fact, out of the comp-exclusion that named the provisional price', () => {
  const l = elvis();
  settleProvisionalUnsold(l);
  assert.equal(l.status, 'bought_in');
  for (const f of ['realizedUsd', 'realizedNative', 'hammerUsd', 'hammerNative', 'premiumUsd', 'premiumNative', 'hammerPrice', 'premiumPrice', 'priceUsd', 'priceBasis']) assert.equal(l[f], null, f);
  assert.equal(l.currentBid, 6500);
  assert.equal(l.bidCount, 4);
  assert.equal(l.unsoldExplicit, true);
  assert.ok(!('compExclude' in l));
  assert.equal(l.saleDate, '2026-10-14');
  assert.equal(provisionalVerdict(l, sweepOf(), NOW), 'keep'); // nothing left to judge
});

test('sweepRecord: complete only when every listed sold lot was read under the cap without an error', () => {
  assert.equal(sweepRecord({ endMs: END, total: 250, seen: 250, cap: 6000, failed: false, ids: ['a'] }).complete, true);
  assert.equal(sweepRecord({ endMs: END, total: 250, seen: 200, cap: 6000, failed: false, ids: [] }).complete, false);
  assert.equal(sweepRecord({ endMs: END, total: 7000, seen: 6000, cap: 6000, failed: false, ids: [] }).complete, false);
  assert.equal(sweepRecord({ endMs: END, total: 250, seen: 250, cap: 6000, failed: true, ids: [] }).complete, false);
  assert.equal(sweepRecord({ endMs: END, total: Infinity, seen: 0, cap: 6000, failed: false, ids: [] }).complete, false);
  // an auction that lists NO sold lots at all is not proof of anything (an empty answer is also what a broken filter returns)
  assert.equal(sweepRecord({ endMs: END, total: 0, seen: 0, cap: 6000, failed: false, ids: [] }).complete, false);
  assert.deepEqual(Array.from(sweepRecord({ endMs: END, total: 1, seen: 1, cap: 6000, failed: false, ids: ['x'] }).soldIds), ['x']);
});
