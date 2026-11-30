/**
 * The status-sanitize / results-pending net (scripts/lib/sanitize-net.ts).
 *
 * Run: RAY_SKIP_MAIN=1 node --import tsx --test scripts/__tests__/night-sanitize-net.test.ts
 *
 * WHY (Nov 29 2026 audit): the net re-held EVERY resultless hidden row whose
 * sale closed inside the 14-day window as upcoming + resultsPending. A lot the
 * house itself reported unsold (Bonhams status BI, a resolver's unsold page)
 * was put back in the live book as "results pending" — about 180 stale lots.
 * An inferred bought-in (sale past, no price yet) is still held: results post
 * late. An explicit one is a result, and stays a result.
 */
import { test } from 'node:test';
import * as assert from 'assert';
import { sanitizeNet, carryUnsoldExplicit } from '../lib/sanitize-net';

const NOW = Date.parse('2026-11-29T12:00:00Z');
type L = Record<string, unknown>;
const lot = (o: L): L => ({ id: 'x', auctionHouse: 'Bonhams', status: 'bought_in', saleDate: '2026-11-27', realizedUsd: null, ...o });

test('an explicit bought-in is not put back in the live book; an inferred one inside the window still is', () => {
  const explicit = lot({ id: 'bonhams-1-1', unsoldExplicit: true });
  const inferred = lot({ id: 'bonhams-1-2' });
  const r = sanitizeNet([explicit, inferred] as never, NOW);
  assert.equal(explicit.status, 'bought_in');
  assert.ok(!explicit.resultsPending);
  assert.equal(inferred.status, 'upcoming');
  assert.equal(inferred.resultsPending, true);
  assert.deepEqual(r, { heldPending: 1, demoted: 0, explicitUnsold: 1 });
});

test('an explicit unsold row that an earlier night held as pending settles to bought_in', () => {
  const l = lot({ status: 'upcoming', resultsPending: true, unsoldExplicit: true });
  sanitizeNet([l] as never, NOW);
  assert.equal(l.status, 'bought_in');
  assert.equal(l.resultsPending, false);
});

test('a withdrawn row carrying the marker stays withdrawn', () => {
  const l = lot({ status: 'withdrawn', unsoldExplicit: true });
  sanitizeNet([l] as never, NOW);
  assert.equal(l.status, 'withdrawn');
});

test('the marker never touches a sold row or a lot whose sale has not happened', () => {
  const sold = lot({ status: 'sold', realizedUsd: 5000, unsoldExplicit: true });
  const future = lot({ status: 'upcoming', saleDate: '2026-12-05', unsoldExplicit: true });
  sanitizeNet([sold, future] as never, NOW);
  assert.equal(sold.status, 'sold');
  assert.equal(future.status, 'upcoming');
});

test('the rest of the net is unchanged: sold-no-price demotes and loses its money, stale upcoming demotes, pending past the window stays held, Goldin is skipped', () => {
  const soldNoPrice = lot({ status: 'sold', hammerUsd: 10, priceUsd: 0 });
  const staleUpcoming = lot({ status: 'upcoming', saleDate: '2026-10-01' });
  const heldLong = lot({ status: 'upcoming', saleDate: '2026-10-01', resultsPending: true });
  const justClosed = lot({ status: 'upcoming', saleDate: '2026-11-28' });
  const oldHidden = lot({ status: 'unknown-result', saleDate: '2026-10-01' });
  const goldin = lot({ auctionHouse: 'Goldin', status: 'upcoming', saleDate: '2026-10-01' });
  const today = lot({ status: 'upcoming', saleDate: '2026-11-29' });
  const r = sanitizeNet([soldNoPrice, staleUpcoming, heldLong, justClosed, oldHidden, goldin, today] as never, NOW);
  assert.equal(soldNoPrice.status, 'bought_in');
  assert.equal(soldNoPrice.hammerUsd, null);
  assert.equal(soldNoPrice.priceUsd, null);
  assert.equal(staleUpcoming.status, 'bought_in');
  assert.equal(heldLong.status, 'upcoming');
  assert.equal(justClosed.status, 'upcoming');
  assert.equal(justClosed.resultsPending, true);
  assert.equal(oldHidden.status, 'unknown-result');
  assert.equal(goldin.status, 'upcoming');
  assert.equal(today.status, 'upcoming');
  assert.ok(!today.resultsPending);
  assert.deepEqual(r, { heldPending: 2, demoted: 2, explicitUnsold: 0 });
});

test('running the net twice changes nothing the second time', () => {
  const rows = [lot({ unsoldExplicit: true }), lot({}), lot({ status: 'upcoming', saleDate: '2026-10-01' }), lot({ status: 'sold', saleDate: '2026-10-01' })];
  sanitizeNet(rows as never, NOW);
  const after = JSON.stringify(rows);
  sanitizeNet(rows as never, NOW);
  assert.equal(JSON.stringify(rows), after);
});

test('the marker is carried across nights until the lot sells or is live again', () => {
  // tonight's copy is the crawler's inference (no marker); last night a resolver read the unsold page
  assert.equal(carryUnsoldExplicit({ status: 'bought_in' }, { unsoldExplicit: true }), true);
  assert.equal(carryUnsoldExplicit({ status: 'unknown-result' }, { unsoldExplicit: true }), true);
  assert.equal(carryUnsoldExplicit({ status: 'bought_in', unsoldExplicit: true }, undefined), true);
  assert.equal(carryUnsoldExplicit({ status: 'sold' }, { unsoldExplicit: true }), false);
  assert.equal(carryUnsoldExplicit({ status: 'upcoming' }, { unsoldExplicit: true }), false);
  assert.equal(carryUnsoldExplicit({ status: 'bought_in' }, {}), false);
});
