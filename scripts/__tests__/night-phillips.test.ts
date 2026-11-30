/**
 * The Phillips resolver (scripts/resolve-phillips.ts) — parse, match, verdict, write-back, the maker walk.
 *
 * Rows are from the phillips segment (ids, urls, sale days, estimates as stored); the API records carry the fields
 * crawlPhillips reads off api.phillips.com/api/maker/<id>/lots. Importing the resolver here must not run it
 * (RAY_SKIP_MAIN=1) — the first test would never be reached if it did.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AuctionLot } from '../../app/types';
import {
  PHILLIPS_LOOKBACK_DAYS, adjudicatePhillipsLot, applyPhillipsVerdict, detailId, fetchMakerLots, findRaw, indexMakerLots,
  phillipsMakerIds, phillipsTargets, resolverBlind, type RawLot,
} from '../resolve-phillips';
import { phillipsDayStamp } from '../lib/houses/phillips';
import { assertInvariants } from '../../app/lib/validate';

const NOW = Date.parse('2026-07-23T12:00:00Z');
type L = AuctionLot & { resultsPending?: boolean; unsoldExplicit?: boolean };
const lot = (over: Partial<L> = {}): L => ({
  id: 'phillips-NY030626-111', artist: 'pablo-picasso', title: 'Visage', year: null, medium: null, dimensions: null,
  category: 'ceramic', imageUrl: null, auctionHouse: 'Phillips', saleName: 'Editions & Works on Paper', saleDate: '2026-06-24',
  lotNumber: 111, currency: 'USD', nativeCurrency: 'USD', estimateLow: 5000, estimateHigh: 7000, estLowNative: 5000, estHighNative: 7000,
  status: 'bought_in', url: 'https://www.phillips.com/detail/pablo-picasso/235559', ...over,
} as L);
const raw = (over: RawLot = {}): RawLot => ({
  detailLink: '/detail/pablo-picasso/235559', saleNumber: 'NY030626', lotNumber: 111, currencySign: '$',
  lowEstimate: 5000, highEstimate: 7000, hammerPlusBP: 8890, hammerPrice: 7000, saleTypeId: 1,
  auctionStartDateTimeOffset: '2026-06-24T10:00:00-04:00', auctionEndDateTimeOffset: '0001-01-01T00:00:00+00:00', ...over,
});

test('maker ids come from the roster (not a regex over its source)', () => {
  const ids = phillipsMakerIds();
  assert.equal(ids['pablo-picasso'], '10800');
  assert.equal(ids['jean-michel-basquiat'], '11029');
  assert.equal(ids['meteorites'], undefined);
  assert.ok(Object.keys(ids).length >= 20);
});

test('targets: pending past the sale day, and bought_in/unknown inside the lookback or undated — not the 2013 archive', () => {
  const lots = [
    lot({ id: 'a', status: 'upcoming', resultsPending: true, saleDate: '2026-07-16' }),            // held pending
    lot({ id: 'b', status: 'upcoming', saleDate: '2026-08-02' }),                                  // genuinely live
    lot({ id: 'c', status: 'bought_in', saleDate: '2026-06-24' }),                                 // recent
    lot({ id: 'd', status: 'bought_in', saleDate: '2013-11-11' }),                                 // long settled
    lot({ id: 'e', status: 'unknown-result' as never, saleDate: '' }),                             // undated
    lot({ id: 'f', status: 'sold', saleDate: '2026-06-24' }),
    lot({ id: 'g', status: 'bought_in', saleDate: '2026-06-24', url: 'https://www.phillips.com/artist/10800/pablo-picasso' }),
    lot({ id: 'h', status: 'bought_in', saleDate: '2026-06-24', auctionHouse: 'Bonhams' }),
  ];
  assert.deepEqual(phillipsTargets(lots, NOW).map(l => l.id), ['a', 'c', 'e']);
  assert.deepEqual(phillipsTargets(lots, NOW, { all: true }).map(l => l.id), ['a', 'c', 'd', 'e']);
  assert.deepEqual(phillipsTargets(lots, NOW, { lookbackDays: 7 }).map(l => l.id), ['a', 'e']);
  assert.equal(PHILLIPS_LOOKBACK_DAYS, 120);
});

test('match: by the detail id, else by the crawler id; never the wrong lot', () => {
  assert.equal(detailId('https://www.phillips.com/detail/pablo-picasso/235559?fromSearch=1'), '235559');
  assert.equal(detailId('https://www.phillips.com/artist/10800/pablo-picasso'), null);
  const index = indexMakerLots([raw(), raw({ detailLink: '/detail/pablo-picasso/235561', lotNumber: 112, hammerPlusBP: 0 }), raw({ detailLink: undefined, url: undefined, saleNumber: 'UK010626', lotNumber: '61' })]);
  assert.equal(findRaw(index, lot())!.hammerPlusBP, 8890);
  assert.equal(findRaw(index, lot({ id: 'phillips-NY030626-112', url: 'https://www.phillips.com/detail/pablo-picasso/235561' }))!.hammerPlusBP, 0);
  assert.equal(findRaw(index, lot({ id: 'phillips-UK010626-61', url: 'https://www.phillips.com/detail/raymond-pettibon/234165' }))!.saleNumber, 'UK010626');
  assert.equal(findRaw(index, lot({ id: 'phillips-NY030626-999', url: 'https://www.phillips.com/detail/pablo-picasso/999999' })), null);
});

test('verdict: a price is a sale — premium-inclusive when hammerPlusBP is printed, hammer-only otherwise', () => {
  const v = adjudicatePhillipsLot(raw(), lot(), NOW);
  assert.deepEqual(v, { kind: 'sold', cur: 'USD', hammer: 7000, premium: 8890, basis: 'realized', saleDate: '2026-06-24', estLow: 5000, estHigh: 7000 });
  const h = adjudicatePhillipsLot(raw({ hammerPlusBP: null, hammerPrice: 7000, currencySign: '£', lowEstimate: null }), lot(), NOW);
  assert.deepEqual([h.kind, (h as { basis: string }).basis, (h as { cur: string }).cur, (h as { premium: unknown }).premium, (h as { estLow: unknown }).estLow], ['sold', 'hammer-only', 'GBP', null, 5000]);
  // an online sale is dated by its END stamp (the crawler's rule)
  const online = raw({ saleTypeId: 3, auctionStartDateTimeOffset: '2026-06-17T10:00:00-04:00', auctionEndDateTimeOffset: '2026-06-24T12:00:00-04:00' });
  assert.equal(phillipsDayStamp(online), '2026-06-24T12:00:00-04:00');
  assert.equal((adjudicatePhillipsLot(online, lot({ saleDate: '' }), NOW) as { saleDate: string }).saleDate, '2026-06-24');
  // a currency the money layer cannot convert is not guessed
  assert.deepEqual(adjudicatePhillipsLot(raw({ currencySign: 'kr' }), lot(), NOW), { kind: 'none', why: 'currency' });
});

test('verdict: no price — live, pending, the house\'s printed 0, or resultless past the window', () => {
  const closedAgo = (days: number) => new Date(NOW - days * 86_400_000).toISOString().replace('.000Z', '+00:00');
  const none = (days: number, price: number | null) => adjudicatePhillipsLot(raw({ hammerPlusBP: price, hammerPrice: null, auctionStartDateTimeOffset: closedAgo(days) }), lot(), NOW);
  assert.deepEqual(none(-5, 0), { kind: 'live' }, 'a sale that has not closed is never settled');
  assert.deepEqual(none(1, 0), { kind: 'pending' }, 'a 0 the day after the sale may be "not posted yet"');
  assert.deepEqual(none(3, 0), { kind: 'unsold', explicit: true, saleDate: closedAgo(3).slice(0, 10) });
  assert.deepEqual(none(3, null), { kind: 'pending' });
  assert.deepEqual(none(15, null), { kind: 'unsold', explicit: false, saleDate: closedAgo(15).slice(0, 10) });
  // no stamp on the record: the row's own sale day
  assert.equal(adjudicatePhillipsLot(raw({ hammerPlusBP: 0, hammerPrice: null, auctionStartDateTimeOffset: undefined }), lot(), NOW).kind, 'unsold');
  assert.deepEqual(adjudicatePhillipsLot(raw({ hammerPlusBP: null, hammerPrice: null, auctionStartDateTimeOffset: undefined }), lot({ saleDate: '' }), NOW), { kind: 'none', why: 'undated' });
});

test('write-back: a sold row passes the corpus invariants; an unsold one carries no price; the marker follows the house', () => {
  const a = lot({ status: 'upcoming', resultsPending: true, unsoldExplicit: true });
  assert.equal(applyPhillipsVerdict(a, adjudicatePhillipsLot(raw(), a, NOW)), 'sold');
  assert.deepEqual([a.status, a.resultsPending, a.priceBasis, a.premiumNative, a.hammerNative, a.realizedNative, a.realizedUsd, a.priceUsd, a.buyerPremiumPct],
    ['sold', false, 'realized', 8890, 7000, 8890, 8890, 8890, 27]);
  assert.equal('unsoldExplicit' in a, false, 'a sale clears the unsold marker');
  assert.deepEqual(assertInvariants([a], NOW).fatal, []);

  const b = lot({ status: 'unknown-result' as never, saleDate: '', realizedUsd: 123, priceUsd: 123 });
  const vb = adjudicatePhillipsLot(raw({ hammerPlusBP: 0, hammerPrice: null }), b, NOW);
  assert.equal(applyPhillipsVerdict(b, vb), 'unsold');
  assert.deepEqual([b.status, b.resultsPending, b.realizedUsd, b.priceUsd, b.saleDate, b.unsoldExplicit], ['bought_in', false, null, null, '2026-06-24', true]);
  assert.equal(b.estLowNative, 5000, 'estimates are facts of the lot — kept');
  assert.deepEqual(assertInvariants([b], NOW).fatal, []);

  const c = lot({ unsoldExplicit: true });
  applyPhillipsVerdict(c, { kind: 'unsold', explicit: false, saleDate: '2026-06-24' });
  assert.equal('unsoldExplicit' in c, false, 'an inferred bought-in is not the house saying so');

  const d = lot({ status: 'upcoming', resultsPending: true });
  const before = JSON.stringify(d);
  for (const v of [{ kind: 'pending' }, { kind: 'live' }, { kind: 'none', why: 'currency' }] as const) assert.equal(applyPhillipsVerdict(d, v), null);
  assert.equal(JSON.stringify(d), before, 'no verdict, no change');
});

/** a maker-lots API stand-in: `n` lots, newest first, 100 a page */
function api(n: number, o: { fail?: Record<number, number> } = {}) {
  const pages: number[] = [];
  const fetchImpl = async (url: string) => {
    const page = Number(new URL(url).searchParams.get('page'));
    pages.push(page);
    if (o.fail?.[page]) return new Response('no', { status: o.fail[page] });
    const start = (page - 1) * 100;
    const data = Array.from({ length: Math.max(0, Math.min(100, n - start)) }, (_, i) => raw({ detailLink: `/detail/pablo-picasso/${1000 + start + i}`, lotNumber: start + i + 1 }));
    return new Response(JSON.stringify({ data, totalPages: Math.ceil(n / 100), totalCount: n }), { status: 200 });
  };
  return { fetchImpl, pages };
}
const want = (n: number) => ({ id: `phillips-XX-${n}`, url: `https://www.phillips.com/detail/pablo-picasso/${1000 + n}` });

test('maker walk: stops as soon as every wanted lot is found; walks past the old 40-page cap when it must', async () => {
  const near = api(5500);
  const w1 = await fetchMakerLots('10800', [want(3), want(150)], { fetchImpl: near.fetchImpl, pauseMs: 0 });
  assert.deepEqual(near.pages, [1, 2]);
  assert.deepEqual([w1.complete, w1.stop, w1.totalPages], [true, null, 55]);
  const deep = api(5500);
  const w2 = await fetchMakerLots('10800', [want(5400)], { fetchImpl: deep.fetchImpl, pauseMs: 0 });
  assert.equal(deep.pages.length, 55, 'page 55 holds the lot — the old cap stopped at 40 and called the lot "not in the API"');
  assert.ok(findRaw(w2.index, want(5400)));
  assert.equal(w2.complete, true);
});

test('maker walk: a failed page ends it short and says so — an unfound lot then proves nothing', async () => {
  const bad = api(900, { fail: { 3: 503 } });
  const w = await fetchMakerLots('10800', [want(850)], { fetchImpl: bad.fetchImpl, pauseMs: 0 });
  assert.deepEqual([w.complete, w.stop, w.pages], [false, 'HTTP 503 on page 3', 2]);
  assert.equal(findRaw(w.index, want(850)), null);
  const dead = await fetchMakerLots('10800', [want(1)], { pauseMs: 0, fetchImpl: async () => { throw new Error('ECONNRESET'); } });
  assert.deepEqual([dead.complete, dead.pages, dead.stop], [false, 0, 'page 1: ECONNRESET']);
  const capped = await fetchMakerLots('10800', [want(850)], { fetchImpl: api(900).fetchImpl, pauseMs: 0, maxPages: 2 });
  assert.deepEqual([capped.complete, capped.stop], [false, 'page ceiling 2 of 9']);
  // a lot the API truly does not list: the whole history read, complete
  const gone = await fetchMakerLots('10800', [want(99999)], { fetchImpl: api(250).fetchImpl, pauseMs: 0 });
  assert.deepEqual([gone.complete, gone.stop, gone.pages], [true, null, 3]);
});

test('a run that could not read most makers is not a clean run', () => {
  assert.equal(resolverBlind(24, 13), true);
  assert.equal(resolverBlind(24, 12), false);
  assert.equal(resolverBlind(2, 2), false, 'too few makers to call');
});
