/**
 * Christie's: a lot that failed to sell must leave the live book.
 *
 * Found on the Nov 29 2026 book: 25 Christie's lots (all www live-room lot urls, first seen July–October) were served as
 * "results pending" with saleDate = the crawl day. The auction crawler held every resultless lot as upcoming and, when
 * the sale date was past, re-anchored it to NOW each night — so a lot bought in at a sale in October 2025
 * (christies-auc-6551471, "American Greats", end_date 2025-10-22) was a fresh pending lot every morning, for ever.
 * The now-anchor exists for ONLINE sales only (www dates are stale there; onlineonly owns their close).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { christiesAuctionLotState } from '../lib/houses/christies';

const NOW = Date.parse('2026-11-29T12:00:00Z');
const DAY = 86_400_000;
// the shape www's window.chrComponents.lots / lotsearch gives a live-room lot (fields trimmed from the 19985-nyr page)
const room = (over: Record<string, unknown> = {}) => ({
  object_id: '6551471', lot_id_txt: '12', url: 'https://www.christies.com/en/lot/lot-6551471?ldp_breadcrumb=back',
  title_primary_txt: 'FINE BABE RUTH PROFESSIONAL MODEL BASEBALL BAT', price_realised: null, price_realised_txt: '',
  estimate_low: '30000.00', estimate_high: '50000.00', estimate_txt: 'USD 30,000 - USD 50,000',
  start_date: '2025-10-22T04:00:00.000Z', end_date: '2025-10-22T04:00:00.000Z', lot_withdrawn: false, ...over,
});
const online = (over: Record<string, unknown> = {}) => room({
  event_type: 'OnlineSale', url: 'https://www.christies.com/en/sso?ObjectID=24498.339&LotNumber=339',
  end_date: '2013-10-29T04:00:00.000Z', ...over,
});

test('a live-room lot with no price, past the results window, is bought in on its true sale date', () => {
  const s = christiesAuctionLotState(room(), NOW);
  assert.equal(s.status, 'bought_in');
  assert.equal(s.resultsPending, false);
  assert.equal(s.saleDate, '2025-10-22T04:00:00.000Z', 'the true date, never a now-anchor');
  assert.equal(s.dateTrusted, true);
  assert.equal(s.unsoldExplicit, false, 'inferred from "past and no price", not stated by the house');
});

test('inside the results window it is held pending — on the TRUE date, so the one-day served grace can end', () => {
  const end = new Date(NOW - 3 * DAY).toISOString();
  const s = christiesAuctionLotState(room({ end_date: end, start_date: end }), NOW);
  assert.equal(s.status, 'upcoming');
  assert.equal(s.resultsPending, true);
  assert.equal(s.saleDate, end);
  assert.equal(s.dateTrusted, true);
  // one day past the 14-day window: settled
  const old = new Date(NOW - 15 * DAY).toISOString();
  assert.equal(christiesAuctionLotState(room({ end_date: old }), NOW).status, 'bought_in');
});

test('the house saying so settles it at once: is_unsold and lot_withdrawn carry unsoldExplicit', () => {
  const end = new Date(NOW - 2 * DAY).toISOString();
  const u = christiesAuctionLotState(room({ end_date: end, is_unsold: true }), NOW);
  assert.equal(u.status, 'bought_in');
  assert.equal(u.unsoldExplicit, true);
  assert.equal(u.resultsPending, false);
  const future = new Date(NOW + 5 * DAY).toISOString();
  const w = christiesAuctionLotState(room({ end_date: future, lot_withdrawn: true }), NOW);
  assert.equal(w.status, 'withdrawn', 'a withdrawn lot leaves the book before its sale day, not after');
  assert.equal(w.unsoldExplicit, true);
  assert.equal(w.resultsPending, false);
  assert.equal(w.saleDate, future);
});

test('sold and genuinely upcoming lots are unchanged', () => {
  const sold = christiesAuctionLotState(room({ price_realised: '75600.00', price_realised_txt: 'USD 75,600' }), NOW);
  assert.equal(sold.status, 'sold');
  assert.equal(sold.saleDate, '2025-10-22T04:00:00.000Z');
  const future = new Date(NOW + 5 * DAY).toISOString();
  const up = christiesAuctionLotState(room({ end_date: future }), NOW);
  assert.deepEqual([up.status, up.resultsPending, up.saleDate, up.dateTrusted], ['upcoming', false, future, true]);
  // a price beats a withdrawn flag
  assert.equal(christiesAuctionLotState(room({ price_realised: '10.00', lot_withdrawn: true }), NOW).status, 'sold');
});

test('ONLINE lots keep the old rule: a stale www date never closes them (onlineonly owns the close)', () => {
  for (const l of [
    online(),
    online({ is_unsold: true }), // www is stale for online sales — even its unsold flag is not believed
    room({ url: 'https://onlineonly.christies.com/sso?ObjectID=24498.339&LotNumber=339' }),
    room({ url: '/s/photographs/andy-warhol-1928-1987-339/326588' }),
    room({ online_only_static_lot_data: { item_id: 1 } }),
  ]) {
    const s = christiesAuctionLotState(l, NOW);
    assert.equal(s.status, 'upcoming');
    assert.equal(s.resultsPending, true);
    assert.equal(s.dateTrusted, false);
    assert.equal(s.saleDate, new Date(NOW).toISOString(), 'anchored to now until the onlineonly pass dates it');
  }
});

test('never guessed: an undated lot, or one the page says is still open for bidding, stays visible', () => {
  const undated = christiesAuctionLotState(room({ end_date: null, start_date: null }), NOW);
  assert.deepEqual([undated.status, undated.resultsPending, undated.dateTrusted], ['upcoming', true, false]);
  const open = christiesAuctionLotState(room({ is_open_for_bidding: true }), NOW);
  assert.deepEqual([open.status, open.resultsPending, open.dateTrusted], ['upcoming', true, false]);
  const live = christiesAuctionLotState(room({ sale: { is_in_progress: true } }), NOW);
  assert.equal(live.status, 'upcoming');
});

// ── the resolver (scripts/resolve-christies.ts): a result page without a price ──
import { adjudicateResultless } from '../resolve-christies';

test('resolver: withdrawn / unsold on the page settle at once and are explicit; silence waits out the window', () => {
  const close = NOW - 2 * DAY;
  assert.deepEqual(adjudicateResultless({ lot_withdrawn: true }, close, NOW), { status: 'withdrawn', explicit: true });
  assert.deepEqual(adjudicateResultless({ is_unsold: true }, close, NOW), { status: 'bought_in', explicit: true });
  assert.deepEqual(adjudicateResultless({ price_realised: null }, close, NOW), { status: 'pending', explicit: false });
  assert.deepEqual(adjudicateResultless({ price_realised: null }, NOW - 15 * DAY, NOW), { status: 'bought_in', explicit: false });
  assert.deepEqual(adjudicateResultless({ is_unsold: null }, NaN, NOW), { status: 'bought_in', explicit: false });
});
