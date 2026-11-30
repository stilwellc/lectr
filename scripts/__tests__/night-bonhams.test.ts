/**
 * Bonhams: a maker search is read to its last hit, and a search that is NOT is loud.
 *
 * The crawl walked `page <= 10` at 250 a page and stopped: 2,500 lots per maker query, silently. On the corpus the big
 * makers sit right under it (Rolex 2,260 · Patek 2,202 · Omega 2,107 · Warhol 2,103 rows; Picasso 4,592 from deep runs).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BONHAMS_TRUNCATIONS, bonhamsHealthReason, bonhamsMaxPages, bonhamsTruncationOf, crawlBonhams, parseBonhamsLot,
} from '../lib/houses/bonhams';
import type { ArtistConfig } from '../lib/houses/artists';

const ARTIST = { slug: 'rolex', displayName: 'Rolex', bonhams: 'Rolex' } as unknown as ArtistConfig;
const doc = (n: number, over: Record<string, unknown> = {}) => ({
  auctionId: 30000 + Math.floor(n / 100), lotId: n + 1, title: `Rolex. A stainless steel wristwatch no. ${n}`,
  heading: 'Fine Watches', currency: { iso_code: 'GBP' }, price: { estimateLow: 1000, estimateHigh: 2000, hammerPrice: 1500, hammerPremium: 1920 },
  hammerTime: { datetime: '2024-06-12T13:00:00Z' }, status: 'SOLD', flags: { isAuctionEnded: true }, ...over,
});
/** a Typesense stand-in: `found` hits served 250 a page; `fail` = page → status */
function typesense(found: number, o: { fail?: Record<number, number>; lastPage?: number } = {}) {
  const pages: number[] = [];
  const fetchImpl = async (url: string) => {
    const u = new URL(url);
    const page = Number(u.searchParams.get('page')), per = Number(u.searchParams.get('per_page'));
    pages.push(page);
    if (o.fail?.[page]) return new Response('nope', { status: o.fail[page] });
    const start = (page - 1) * per;
    const n = o.lastPage && page > o.lastPage ? 0 : Math.max(0, Math.min(per, found - start));
    const hits = Array.from({ length: n }, (_, i) => ({ document: doc(start + i) }));
    return new Response(JSON.stringify({ found, hits }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { fetchImpl, pages };
}
const reset = () => { BONHAMS_TRUNCATIONS.length = 0; };

test('a 2,750-lot maker is read whole — the old loop stopped at 2,500', async () => {
  reset();
  const ts = typesense(2750);
  const lots = await crawlBonhams(ARTIST, { fetchImpl: ts.fetchImpl, pauseMs: 0 });
  assert.equal(lots.length, 2750);
  assert.equal(new Set(lots.map(l => l.id)).size, 2750);
  assert.deepEqual(ts.pages, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assert.equal(BONHAMS_TRUNCATIONS.length, 0);
  assert.equal(bonhamsHealthReason(), null);
});

test('a small maker is one request and no truncation', async () => {
  reset();
  const ts = typesense(40);
  assert.equal((await crawlBonhams(ARTIST, { fetchImpl: ts.fetchImpl, pauseMs: 0 })).length, 40);
  assert.deepEqual(ts.pages, [1]);
  assert.equal(BONHAMS_TRUNCATIONS.length, 0);
  // exactly one full page: no second, empty request
  const one = typesense(250);
  await crawlBonhams(ARTIST, { fetchImpl: one.fetchImpl, pauseMs: 0 });
  assert.deepEqual(one.pages, [1]);
});

test('the page ceiling is a recorded truncation with a health reason, not a quiet stop', async () => {
  reset();
  const ts = typesense(2750);
  const lots = await crawlBonhams(ARTIST, { fetchImpl: ts.fetchImpl, pauseMs: 0, maxPages: 10 });
  assert.equal(lots.length, 2500);
  assert.deepEqual(BONHAMS_TRUNCATIONS, [{ query: 'Rolex', found: 2750, fetched: 2500, why: 'page ceiling 10 × 250' }]);
  const why = bonhamsHealthReason()!;
  assert.match(why, /1 maker search\(es\) truncated, 250 lot\(s\) not read/);
  assert.match(why, /"Rolex" 2500\/2750/);
});

test('a page that fails mid-walk, or comes back empty, is a truncation too; the lots already read are kept', async () => {
  reset();
  const bad = typesense(1000, { fail: { 3: 503 } });
  assert.equal((await crawlBonhams(ARTIST, { fetchImpl: bad.fetchImpl, pauseMs: 0 })).length, 500);
  assert.equal(BONHAMS_TRUNCATIONS[0].why, 'HTTP 503 on page 3');
  const empty = typesense(1000, { lastPage: 2 });
  assert.equal((await crawlBonhams(ARTIST, { fetchImpl: empty.fetchImpl, pauseMs: 0 })).length, 500);
  assert.equal(BONHAMS_TRUNCATIONS[1].why, 'empty page 3');
  assert.deepEqual(empty.pages, [1, 2, 3], 'an empty page ends the walk — no spin to the ceiling');
  const thrown = await crawlBonhams(ARTIST, { pauseMs: 0, fetchImpl: async () => { throw new Error('socket hang up'); } });
  assert.equal(thrown.length, 0);
  assert.equal(BONHAMS_TRUNCATIONS.length, 2, 'a failed FIRST page reports no hits — the silent-zero gates own that case');
});

test('ceiling: 40 pages nightly, 400 deep, BONHAMS_MAX_PAGES overrides; truncationOf is null when read whole', () => {
  assert.equal(bonhamsMaxPages({}, false), 40);
  assert.equal(bonhamsMaxPages({}, true), 400);
  assert.equal(bonhamsMaxPages({ BONHAMS_MAX_PAGES: '7' }, false), 7);
  assert.equal(bonhamsMaxPages({ BONHAMS_MAX_PAGES: 'x' }, false), 40);
  assert.equal(bonhamsTruncationOf({ query: 'q', found: 10, fetched: 10, stop: null }), null);
  assert.equal(bonhamsTruncationOf({ query: 'q', found: 0, fetched: 0, stop: 'HTTP 500 on page 1' }), null);
});

test("unsoldExplicit rides only Bonhams' own BI status, never the ended-sale inference", () => {
  const bi = parseBonhamsLot(doc(1, { status: 'BI', price: { estimateLow: 1000, estimateHigh: 2000 } }), 'rolex') as unknown as Record<string, unknown>;
  assert.equal(bi.status, 'bought_in');
  assert.equal(bi.unsoldExplicit, true);
  const ended = parseBonhamsLot(doc(2, { status: 'NEW', price: { estimateLow: 1000, estimateHigh: 2000 } }), 'rolex') as unknown as Record<string, unknown>;
  assert.equal(ended.status, 'bought_in');
  assert.equal('unsoldExplicit' in ended, false);
  const sold = parseBonhamsLot(doc(3), 'rolex') as unknown as Record<string, unknown>;
  assert.equal(sold.status, 'sold');
  assert.equal('unsoldExplicit' in sold, false);
});
