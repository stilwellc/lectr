/**
 * THE SHADOW ROW IS THE CANDIDATE AS IT WOULD BE SERVED (Nov 30 2026). build-market's shadow value used to price the
 * served engine's comps under the candidate's flags and stop: a rule that changes what may sit in a pool, or one that
 * acts where a live bid meets the value (W34 bidPassed), never reached the value tape. shadowValueOf re-forms the pool
 * under the given flags and takes the publish path's bid steps — without touching the lot or the flags in force.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shadowValueOf } from '../build-market';
import { setCalibration, setEngineFlags, getEngineFlags, estimateValueEx, resolveComps, ENGINE_FLAGS_CURRENT, ENGINE_FLAGS_W24, ENGINE_FLAGS_W33, type EngineCalibration, type EngineFlags } from '../../app/lib/value';
import { buildIdf, buildVectors } from '../../app/lib/similarity';
import type { AuctionLot } from '../../app/types';

type L = AuctionLot & { _v?: Record<string, number> };
const TODAY = '2026-11-30', NOW = Date.parse('2026-11-30T01:22:24Z');
const cal: EngineCalibration = {
  edges: [0.6, 0.9, 1.3, 2.0, 10],
  beatRate: { global: [40, 40, 45, 63, 70, 70] },
  band: { high: { lo: 0.7, hi: 1.5 }, medium: { lo: 0.6, hi: 1.8 }, low: { lo: 0.5, hi: 2.5 } },
  marketBySlug: { 'entertainment-memorabilia': 'culture', 'george-nakashima': 'design' },
};
const sold = (id: string, title: string, usd: number, saleDate: string, extra: object = {}) => ({
  id, artist: 'entertainment-memorabilia', category: 'object', formKey: 'unknown', auctionHouse: 'RR Auction', title, status: 'sold',
  realizedUsd: usd, priceUsd: usd, saleDate, ...extra,
}) as unknown as L;
const live = (id: string, title: string, extra: object = {}) => ({
  id, artist: 'entertainment-memorabilia', category: 'object', formKey: 'unknown', auctionHouse: 'RR Auction', title, status: 'upcoming',
  saleDate: '2026-12-10', saleDateTime: '2026-12-11T00:00:00Z', ...extra,
}) as unknown as L;
const toks = (t: string) => t.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 1);
const world = (target: L, roster: L[]) => {
  const all = [target, ...roster];
  for (const l of all) (l as { titleTokens?: string[] }).titleTokens = toks(l.title);
  // the rest of the book, so the shared words carry weight (a word in every title has none)
  const rest = ['Apollo 11 flown mission patch', 'Babe Ruth signed baseball', 'Abraham Lincoln autograph letter signed', 'Marilyn Monroe signed check', 'Conoid bench walnut',
    'Neil Armstrong signed photograph', 'Beatles signed album', 'Albert Einstein typed letter signed', 'Star Wars one sheet poster', 'Mickey Mantle game used bat',
    'Winston Churchill document signed', 'Elvis Presley stage worn scarf', 'Steve Jobs business card', 'Muhammad Ali signed boxing glove', 'Walt Disney signed book',
    'Jimi Hendrix handwritten lyrics'].map(t => ({ titleTokens: toks(t) }));
  const tbl = buildIdf([...all, ...rest]); buildVectors(all, tbl); return tbl;
};

// five tight sales at $2,300 all-in (hammer $1,840) on a "$400+" ask: 4.6× — a 'below' read at medium confidence
const frostRoster = () => [2289, 2300, 2310, 2295, 2305].map((p, i) => sold(`rr-frost-${i}`, 'Robert Frost Signature', p, `2025-0${i + 1}-15`));

test('shadowValueOf: the bid steps of the publish path — a bid past the walk-away withdraws the candidate\'s flag; the lot is never touched', () => {
  setCalibration(cal);
  try {
    const stamp = { label: 'Below Market', pct: 300 };
    const lot = live('rrauction-755-351997307550530', 'Robert Frost Signature', { estLowUsd: 400, currentBid: 0, signal: stamp });
    const roster = frostRoster();
    const tbl = world(lot, roster);
    const before = getEngineFlags();

    // no bid: the engine's own value, flagged
    const v0 = shadowValueOf(lot, roster, tbl, TODAY, NOW, ENGINE_FLAGS_CURRENT)!;
    assert.equal(v0.signal!.label, 'below comparable market');
    assert.ok(v0.maxBidUsd! > 0);
    assert.deepEqual(v0, estimateValueEx(lot, resolveComps(lot, roster, tbl, TODAY), tbl).value, 'no bid: exactly the engine value');

    // a bid under the walk-away: floored where the floor applies, still flagged
    (lot as { currentBid: number }).currentBid = Math.floor(v0.maxBidUsd! / 2);
    assert.equal(shadowValueOf(lot, roster, tbl, TODAY, NOW, ENGINE_FLAGS_CURRENT)!.signal!.label, 'below comparable market');

    // a bid past it: the served engine (W34, bidPassed) withdraws the call; W33 would have kept it
    (lot as { currentBid: number }).currentBid = v0.maxBidUsd! + 50;
    const passed = shadowValueOf(lot, roster, tbl, TODAY, NOW, ENGINE_FLAGS_CURRENT)!;
    assert.equal(passed.signal, null);
    assert.equal(passed.abstain, 'flag:bid-passed');
    assert.ok(passed.expectedHammerUsd! >= lot.currentBid!, 'and the hammer is floored at the bid, as it is served');
    const w33 = shadowValueOf(lot, roster, tbl, TODAY, NOW, ENGINE_FLAGS_W33)!;
    assert.equal(w33.signal!.label, 'below comparable market');
    assert.equal(w33.engineVersion, '2026.11.29-w33', 'the row carries the version of the flags it was priced under');

    // the lot is the SERVED lot: its stamp and (absent) value are not the shadow's to move
    assert.equal((lot as unknown as { signal: unknown }).signal, stamp);
    assert.equal(stamp.label, 'Below Market');
    assert.equal((lot as { value?: unknown }).value, undefined);
    assert.equal(getEngineFlags(), before, 'the flags in force are restored');
  } finally { setCalibration(null); setEngineFlags(null); }
});

test('shadowValueOf: the candidate forms its own pool — a rule that changes pool membership shows in the shadow', () => {
  setCalibration(cal);
  try {
    // W33's shape rule lives in resolveComps (a count before a quoted name is a quantity): pricing the SERVED pool
    // under other flags could never show it — only re-forming the pool does
    const chairs = live('phillips-NY050326-34', 'Four "Captain" chairs', { artist: 'george-nakashima', category: 'design', formKey: 'chair', auctionHouse: 'Phillips', estLowUsd: 20000, estHighUsd: 30000 });
    const singles = [9000, 9500, 10000, 9800].map((p, i) => sold(`c${i}`, '"Captain" chairs', p, `2025-0${i + 1}-10`, { artist: 'george-nakashima', category: 'design', formKey: 'chair', auctionHouse: 'Phillips' }));
    const tbl2 = world(chairs, singles);
    const flagsOf = (f: EngineFlags) => shadowValueOf(chairs, singles, tbl2, TODAY, NOW, f);
    assert.ok(flagsOf(ENGINE_FLAGS_W24), 'W24: four chairs priced off single chairs');
    assert.equal(flagsOf(ENGINE_FLAGS_W33), null, 'W33: a set of four has no pool among singles — the shadow re-formed it');
    assert.equal(getEngineFlags(), ENGINE_FLAGS_CURRENT);
  } finally { setCalibration(null); setEngineFlags(null); }
});
