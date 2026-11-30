/**
 * W34 (2026.11.30-w34) — four rules, each its own EngineFlags switch (served with W35's two since 2026.11.30-w35):
 *   lowConfGap    a 'below' read at low confidence needs the comps ≥ 2× the house-adjusted ask
 *   watchRefConf  a watch with no reference never claims 'high' confidence
 *   formClasses2  the object-class boundary reads artwork / cel / currency / more record formats
 *   bidPassed     a live bid at or over the engine's own max bid withdraws the 'below' read
 * and one measured beside them, left out of W34 and promoted in W35 (with premiumMarginal — night-premiums.test.ts):
 *   flagMinEst    an estimate under $200 carries no 'below' read
 *
 * For each: W33 still replays as it was with the flag off (same bytes), the flag on does what it says, and — for the
 * one that acts where a bid meets the value (bidPassed) — the four "one number" readers agree on the real live book
 * and on a book whose bids moved after the stamp (the client's intraday overlay).
 * Titles and prices are real rows from the Nov 29 book and its comp evidence, trimmed to the fields the readers use.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
import path from 'path';
import {
  setEngineFlags, setCalibration, setTimeIndex, estimateValueEx, floorAtBid, bidPassedOf,
  ENGINE_FLAGS_CURRENT, ENGINE_FLAGS_CANDIDATE, ENGINE_FLAGS_W33, ENGINE_FLAGS_W34, ENGINE_FLAGS_W35, ENGINE_VERSION, CANDIDATE_FLAG_KEYS, LOW_CONF_GAP, FLAG_MIN_EST,
  type Comp, type EngineCalibration, type EngineFlags, type ValueResult, type TimeIndex,
} from '../value';
import { objectClassesOf, compBoundaryFault, FORM_RULES_2 } from '../comp-purity';
import { engineFlagOf } from '../comps';
import { isFlagged } from '../flags';
import { lotFace } from '../lot-face';
import { prepareEagerLots, type CloseBoardJson } from '../eager-book';
import { liveSignalOf } from '../lot-face';
import { countFlagged } from '../flags';
import { buildIdf, type Match } from '../similarity';
import type { AuctionLot } from '../../types';

const W34 = ['lowConfGap', 'flagMinEst', 'watchRefConf', 'formClasses2', 'bidPassed'] as const;
/** the four promoted as W34; flagMinEst followed in W35 */
const SERVED = ['lowConfGap', 'watchRefConf', 'formClasses2', 'bidPassed'] as const;
type W34Key = typeof W34[number];
/** the engine before W34 — every "off" below is this replay, every "on" is it plus one rule */
const BEFORE = ENGINE_FLAGS_W33;
const only = (k: W34Key): EngineFlags => ({ ...BEFORE, [k]: true, version: `t+${k}` });
const allOff: EngineFlags = { ...BEFORE, lowConfGap: false, flagMinEst: false, watchRefConf: false, formClasses2: false, bidPassed: false };

const M = (cosine: number): Match => ({ score: Math.round(cosine * 100), cosine, cls: 'similar', reasons: [] });
const C = (lot: Record<string, unknown>, usd: number, saleDate: string, cos = 0.9): Comp => ({ id: String(lot.id), match: M(cos), realizedUsd: usd, saleDate, lot: lot as unknown as AuctionLot });
const tbl = buildIdf([]);
const cal: EngineCalibration = {
  edges: [0.6, 0.9, 1.3, 2.0, 10],
  beatRate: { global: [40, 40, 45, 63, 70, 70] },
  band: { high: { lo: 0.7, hi: 1.5 }, medium: { lo: 0.6, hi: 1.8 }, low: { lo: 0.5, hi: 2.5 } },
  marketBySlug: { 'entertainment-memorabilia': 'culture', rolex: 'watches' },
};
const run = (flags: EngineFlags | null, t: object, comps: Comp[]) => {
  setCalibration(cal); setEngineFlags(flags);
  try { return estimateValueEx({ status: 'upcoming', saleDate: '2026-12-10', ...t } as unknown as AuctionLot, comps, tbl); }
  finally { setCalibration(null); setEngineFlags(null); }
};
/** everything but the version stamp */
const body = (v: ValueResult | null) => { const { engineVersion: _v, ...rest } = (v || {}) as ValueResult; return rest; };

const rr = (id: string, title: string, extra: object = {}) => ({ id, artist: 'entertainment-memorabilia', category: 'object', auctionHouse: 'RR Auction', title, ...extra });
const FROST = rr('rrauction-755-351997307550530', 'Robert Frost Signature', { estLowUsd: 400 });
const frostComps = (usd: number[], n = usd.length) => usd.slice(0, n).map((p, i) => C(rr(`rr-frost-${i}`, 'Robert Frost Signature'), p, `202${3 + (i % 3)}-0${1 + i}-15`));

test('W35 is the served engine: W34\'s four rules plus flagMinEst and premiumMarginal; nothing is pending; W34 and W33 still replay', () => {
  assert.equal(ENGINE_VERSION, '2026.11.30-w35');
  assert.equal(ENGINE_FLAGS_CURRENT, ENGINE_FLAGS_W35);
  assert.equal(ENGINE_FLAGS_W34.version, '2026.11.30-w34');
  assert.equal(ENGINE_FLAGS_W33.version, '2026.11.29-w33');
  for (const k of W34) {
    assert.ok(!ENGINE_FLAGS_W33[k], `${k} was not in W33`);
    assert.ok(CANDIDATE_FLAG_KEYS.some(v => v.key === k), `${k} stays listed for the harness`);
  }
  for (const k of SERVED) { assert.equal(ENGINE_FLAGS_W34[k], true, `${k} is in W34`); assert.equal(ENGINE_FLAGS_CURRENT[k], true, `${k} is served`); }
  assert.ok(!ENGINE_FLAGS_W34.flagMinEst && !ENGINE_FLAGS_W34.premiumMarginal, 'W34 replays without the two W35 rules');
  // W35 is W34 plus exactly the two (engine-candidate run 46445597020)
  const { version: _v5, ...w35 } = ENGINE_FLAGS_W35; const { version: _v4, ...w34b } = ENGINE_FLAGS_W34;
  assert.deepEqual(Object.keys(w35).filter(k => !(k in w34b)).sort(), ['flagMinEst', 'premiumMarginal']);
  assert.equal(ENGINE_FLAGS_W35.flagMinEst, true); assert.equal(ENGINE_FLAGS_W35.premiumMarginal, true); assert.equal(FLAG_MIN_EST.usd, 200);
  for (const k of Object.keys(w34b) as (keyof typeof w34b)[]) assert.deepEqual(w35[k], w34b[k], `W35 changed a W34 flag: ${k}`);
  // W34 is W33 plus exactly the four
  const { version: _w, ...w34 } = ENGINE_FLAGS_W34; const { version: _x, ...w33 } = ENGINE_FLAGS_W33;
  assert.deepEqual(Object.keys(w34).filter(k => !(k in w33)).sort(), [...SERVED].sort());
  for (const k of Object.keys(w33) as (keyof typeof w33)[]) assert.deepEqual(w34[k], w33[k], `W34 changed a W33 flag: ${k}`);
  // nothing is pending: the candidate is the served engine under its own version
  assert.equal(ENGINE_FLAGS_CANDIDATE.version, '2026.11.30-w35+cand');
  const { version: _a, ...cand } = ENGINE_FLAGS_CANDIDATE; const { version: _b, ...cur } = ENGINE_FLAGS_CURRENT;
  assert.deepEqual(Object.keys(cand).filter(k => !(k in cur)), []);
  assert.ok(CANDIDATE_FLAG_KEYS.some(v => v.key === 'premiumMarginal'));
  for (const k of Object.keys(cur) as (keyof typeof cur)[]) assert.deepEqual(cand[k], cur[k], `the candidate changed a served flag: ${k}`);
  assert.equal(CANDIDATE_FLAG_KEYS.find(v => v.key === 'bidPassed')!.publishOnly, true);
  assert.equal(CANDIDATE_FLAG_KEYS.find(v => v.key === 'formClasses2')!.pool, true);
});

/* ── A · lowConfGap ───────────────────────────────────────────────────── */
test('lowConfGap: a low-confidence read at 1.6× is withdrawn; at 2.4×, or at medium confidence, it stands; the value never moves', () => {
  // three comps → 'low'; all-in $800 = hammer $640 on a $400+ ask = 1.6×
  const thin = frostComps([800, 800, 820]);
  const off = run(BEFORE, FROST, thin).value!;
  assert.equal(off.confidence, 'low');
  assert.ok(off.flagRatio! >= 1.3 && off.flagRatio! < LOW_CONF_GAP.fr, `fr ${off.flagRatio}`);
  assert.equal(off.signal!.label, 'below comparable market');
  const on = run(only('lowConfGap'), FROST, thin).value!;
  assert.equal(on.signal, null);
  assert.equal(on.abstain, 'flag:thin-gap');
  for (const k of ['compValueUsd', 'low', 'high', 'expectedHammerUsd', 'maxBidUsd', 'bandLowUsd', 'bandHighUsd', 'flagRatio', 'compRatio', 'confidence', 'compMedianUsd'] as const) assert.equal(on[k], off[k], k);
  assert.equal(engineFlagOf({ ...FROST, value: on } as unknown as AuctionLot), null);
  // the same thin pool with the comps at 2.4×: the gap is the evidence
  const wide = frostComps([1200, 1200, 1230]);
  const onWide = run(only('lowConfGap'), FROST, wide).value!;
  assert.equal(onWide.confidence, 'low');
  assert.ok(onWide.flagRatio! >= LOW_CONF_GAP.fr);
  assert.equal(onWide.signal!.label, 'below comparable market');
  // five tight comps → 'medium': a 1.6× gap on a seated pool still flags
  const seated = frostComps([800, 800, 820, 790, 810]);
  const onSeated = run(only('lowConfGap'), FROST, seated).value!;
  assert.notEqual(onSeated.confidence, 'low');
  assert.equal(onSeated.signal!.label, 'below comparable market');
  // a range is read the same way (LOW_CONF_GAP.band)
  const band = { ...FROST, estLowUsd: 300, estHighUsd: 500 };
  assert.equal(run(BEFORE, band, thin).value!.signal!.label, 'below comparable market');
  assert.equal(run(only('lowConfGap'), band, thin).value!.abstain, 'flag:thin-gap');
  // an 'above' read is not this rule's business
  const under = frostComps([200, 205, 210]);
  assert.equal(run(only('lowConfGap'), FROST, under).value!.signal!.label, run(BEFORE, FROST, under).value!.signal!.label);
});

test('lowConfGap reads the PUBLISHED confidence: a medium pool demoted to low by a thin estimate carry does not keep a flag under 2×', () => {
  // five tight comps → 'medium' at 1.6×. Under a flag set with estCarry (W32, replay only) a sale read after its
  // quarter on a thin index is published one notch down — 'low' — and the gap rule must see that
  const seated = frostComps([800, 800, 820, 790, 810]);
  const settled = { ...FROST, status: 'sold', saleDate: '2024-11-10' };
  const flat = Object.fromEntries(['2023Q1', '2023Q2', '2024Q1', '2024Q2', '2024Q4', '2025Q1', '2026Q1', '2026Q2'].map(q => [q, 1]));
  const thinIndex = (n: number): TimeIndex => ({ asOf: '2026-07-01', marketBySlug: { 'entertainment-memorabilia': 'culture' }, levels: { culture: flat }, lastQ: { culture: '2026Q2' }, n: { culture: Object.fromEntries(Object.keys(flat).map(q => [q, n])) } });
  const withCarry: EngineFlags = { ...ENGINE_FLAGS_CURRENT, estCarry: true, version: 't+carry' };
  const at = (flags: EngineFlags | null, n: number) => { setTimeIndex(thinIndex(n)); try { return run(flags, settled, seated).value!; } finally { setTimeIndex(null); } };
  // a seated index: no demotion, the flag stands
  const ok = at(withCarry, 400);
  assert.equal(ok.confidence, 'medium');
  assert.equal(ok.signal!.label, 'below comparable market');
  // a thin index: published 'low' at a gap under 2× → withdrawn (it used to keep the flag and be stamped 'low')
  const thin = at(withCarry, 3);
  assert.equal(thin.estCarry!.thin, true);
  assert.equal(thin.confidence, 'low');
  assert.ok(thin.flagRatio! < LOW_CONF_GAP.fr);
  assert.equal(thin.signal, null);
  assert.equal(thin.abstain, 'flag:thin-gap');
  // the served engine carries nothing: same lot, same thin index, the flag and the tier are untouched
  const served = at(null, 3);
  assert.equal(served.estCarry, undefined);
  assert.equal(served.confidence, 'medium');
  assert.equal(served.signal!.label, 'below comparable market');
  assert.ok(!ENGINE_FLAGS_CURRENT.estCarry && !ENGINE_FLAGS_CANDIDATE.estCarry, 'estCarry is in no served or candidate set — the fix moves no served lot');
});

/* ── B · flagMinEst ───────────────────────────────────────────────────── */
test('flagMinEst: a "$100+" lot carries no below read; "$200+" does', () => {
  const comps = (p: number) => [0, 1, 2, 3, 4].map(i => C(rr(`rr-fetchit-${i}`, 'Stepin Fetchit Signed Photograph'), p + i * 5, `202${2 + (i % 4)}-07-12`));
  const T100 = rr('rrauction-755-351657607550706', 'Stepin Fetchit Signed Photograph', { estLowUsd: 100 });
  const off = run(BEFORE, T100, comps(300)).value!;
  assert.equal(off.signal!.label, 'below comparable market');
  const on = run(only('flagMinEst'), T100, comps(300)).value!;
  assert.equal(on.signal, null);
  assert.equal(on.abstain, 'flag:small');
  assert.equal(on.compValueUsd, off.compValueUsd);
  assert.equal(on.expectedHammerUsd, off.expectedHammerUsd);
  const T200 = { ...T100, estLowUsd: FLAG_MIN_EST.usd };
  assert.equal(run(only('flagMinEst'), T200, comps(600)).value!.signal!.label, 'below comparable market');
});

/* ── C · watchRefConf ─────────────────────────────────────────────────── */
test('watchRefConf: a watch with no reference tops out at medium; one with a reference keeps high; the call is untouched', () => {
  const w = (id: string, extra: object = {}) => ({ id, artist: 'rolex', category: 'watch', auctionHouse: 'Phillips', title: 'Rolex Submariner stainless steel wristwatch', ...extra });
  const comps = [15000, 15200, 14900, 15100, 15300, 14800, 15050].map((p, i) => C(w(`phillips-w-${i}`), p, `202${4 + (i % 3)}-05-1${i}`));
  const noRef = w('phillips-HK080126-900', { estLowUsd: 8000, estHighUsd: 12000 });
  const off = run(BEFORE, noRef, comps).value!;
  assert.equal(off.confidence, 'high');
  const on = run(only('watchRefConf'), noRef, comps).value!;
  assert.equal(on.confidence, 'medium');
  assert.equal(on.flagRatio, off.flagRatio, 'the directional statistic is the same');
  assert.deepEqual(on.poolIds, off.poolIds);
  const withRef = { ...noRef, reference: '16610' };
  assert.equal(run(only('watchRefConf'), withRef, comps).value!.confidence, 'high');
  // not a watch: nothing to do with it
  assert.equal(run(only('watchRefConf'), FROST, frostComps([800, 800, 820, 790, 810, 805, 795])).value!.confidence,
    run(BEFORE, FROST, frostComps([800, 800, 820, 790, 810, 805, 795])).value!.confidence);
});

/* ── D · formClasses2 ─────────────────────────────────────────────────── */
test('formClasses2: the class table reads artwork, cels, currency and record formats — only when the flag set asks', () => {
  const cls = (t: string) => Array.from(objectClassesOf(t)).sort().join(',');
  const fault = (a: string, b: string) => compBoundaryFault(rr('a', a) as never, rr('b', b) as never, { ext: true });
  try {
    // W33: none of these pairs was a boundary
    setEngineFlags(BEFORE);
    assert.equal(cls('Edie Sedgwick Original Horse Sketch (1961)'), '');
    assert.equal(cls('Edie Sedgwick Original Self Portrait Painting (1965)'), 'photo', 'W33: a painted portrait read as a photograph');
    assert.equal(fault('Edie Sedgwick Original Photograph', 'Edie Sedgwick Original Horse Sketch (1961)'), null);
    assert.equal(fault('Donald Trump Signed $2 Dollar Bill', 'Donald Trump Signed Photograph'), null);
    setEngineFlags(only('formClasses2'));
    assert.equal(cls('Edie Sedgwick Original Horse Sketch (1961)'), 'artwork');
    assert.equal(cls('Edie Sedgwick Original Self Portrait Painting (1965)'), 'artwork');
    assert.equal(cls('Edie Sedgwick Original Photograph'), 'photo');
    assert.equal(cls('Timothy Q. Mouse production cel from Dumbo'), 'cel');
    assert.equal(cls('Timothy Q. Mouse production drawing from Dumbo Production Drawing'), 'artwork');
    assert.equal(cls('Donald Trump Signed $2 Dollar Bill'), 'currency');
    assert.equal(cls('Andy Warhol Signed Print'), '', 'the art-print class is measured and off');
    assert.equal(cls("Beatles: Paul McCartney Signed 'Magical Mystery Tour' EP"), 'record');
    assert.equal(cls('Star Wars Ep. IV one sheet'), '', '"Ep." is an episode');
    assert.equal(fault('Edie Sedgwick Original Photograph', 'Edie Sedgwick Original Horse Sketch (1961)'), 'object');
    assert.equal(fault('Edie Sedgwick Original Photograph', 'Edie Sedgwick Original Self Portrait Painting (1965)'), 'object');
    assert.equal(fault('Timothy Q. Mouse production cel from Dumbo', 'Timothy Mouse production drawing from Dumbo'), 'object');
    assert.equal(fault('Donald Trump Signed $2 Dollar Bill', 'Donald Trump Signed Photograph'), 'object');
    // measured and OFF (FORM_RULES_2.artprint): a signed print and a signed photograph price alike
    assert.equal(fault('Apollo 11 Crew-Signed Photograph', 'Apollo 11 Crew-Signed Print'), null);
    assert.equal(FORM_RULES_2.artprint, 0);
    try { FORM_RULES_2.artprint = 1; assert.equal(fault('Apollo 11 Crew-Signed Photograph', 'Apollo 11 Crew-Signed Print'), 'object', 'the switch the harness sweeps'); } finally { FORM_RULES_2.artprint = 0; }
    assert.equal(fault('Led Zeppelin: Jimmy Page Signature', 'Led Zeppelin: Jimmy Page Signed DVD'), 'object');
    // the same form stays; a title naming both forms shares one; a title the table cannot read excludes nothing
    assert.equal(fault('Donald Trump Signed $2 Dollar Bill', 'Donald Trump Signed Uncut $2 Dollar Bills - PSA MINT 9'), null);
    assert.equal(fault('Peter Benchley Signed Original Sketch - \'Jaws\'', 'Peter Benchley Typed Letter Signed with Shark Sketch'), null);
    assert.equal(fault('Timothy Q. Mouse production cel from Dumbo', 'Dumbo and Timothy Q. Mouse production cel from Dumbo'), null);
    assert.equal(fault('Led Zeppelin: Jimmy Page Signature', 'Led Zeppelin: Jimmy Page Signed Set List'), null);
    assert.equal(fault('Apollo 11 Crew-Signed Photograph', 'Apollo 11 Crew-Signed Photograph'), null);
  } finally { setEngineFlags(null); }
  assert.equal(cls('Edie Sedgwick Original Horse Sketch (1961)'), 'artwork', 'back on the served table (W34 reads it)');
});

test('formClasses2 in the engine: the photograph\'s pool loses the sketches and paintings and keeps the photographs', () => {
  const T = rr('rrauction-756-350661807568401', 'Edie Sedgwick Original Photograph', { estLowUsd: 1000 });
  const photo = (i: number, p: number) => C(rr(`rr-sedgwick-photo-${i}`, 'Edie Sedgwick Original Photograph'), p, '2022-11-17', 0.95);
  const comps = [photo(1, 2625), photo(2, 2400), photo(3, 2900),
    C(rr('rr-sketch', 'Edie Sedgwick Original Horse Sketch (1961)'), 30000, '2022-11-17', 0.8),
    C(rr('rr-paint', 'Edie Sedgwick Original Self Portrait Painting (1965)'), 52500, '2022-11-17', 0.8),
    C(rr('rr-pad', "Edie Sedgwick's Original Sketch Pad (1970)"), 37564, '2022-11-17', 0.8)];
  const off = run(BEFORE, T, comps).value!;
  assert.equal(off.poolIds.length, 6, 'W33: the sketches priced the photograph');
  const on = run(only('formClasses2'), T, comps).value!;
  assert.deepEqual([...on.poolIds].sort(), ['rr-sedgwick-photo-1', 'rr-sedgwick-photo-2', 'rr-sedgwick-photo-3']);
  assert.ok(on.compMedianUsd! < 3000 && off.compMedianUsd! > on.compMedianUsd!);
});

/* ── E · bidPassed ────────────────────────────────────────────────────── */
// rrauction-755-350858507550415, Nov 29 2026: Andy Warhol Signed $1 Dollar Bill — flagged 2.65× under comps with
// the bid at $750 and the engine's own walk-away at $527
const warholValue = (): ValueResult => ({
  poolIds: ['a', 'b', 'c'], n: 107, compValueUsd: 938, low: 938, high: 1700, compRatio: 2.9, flagRatio: 2.651, houseFactor: 1.095,
  signal: { label: 'below comparable market', strength: 'strong', beatRatePct: 58 }, estimateUsd: null, vsBid: null,
  confidence: 'low', exact: null, compMedianUsd: 1815, expectedHammerUsd: 750, bandLowUsd: 750, bandHighUsd: 1360, maxBidUsd: 527, premiumFactor: 1.25, bidFloor: 750,
});
const WARHOL = { id: 'rrauction-755-350858507550415', auctionHouse: 'RR Auction', currentBid: 750, saleDate: '2026-12-10', saleDateTime: '2026-12-11T00:00:00Z' };
const NOW = Date.parse('2026-11-30T01:22:24Z');

test('bidPassed: off, the floor returns what it always did; on, a bid at or past the walk-away withdraws the below read — value and stamp together', () => {
  const v = warholValue();
  try {
    setEngineFlags(BEFORE);
    assert.equal(floorAtBid(v, WARHOL, NOW), v, 'W33: the same object back');
    assert.equal(bidPassedOf(v, WARHOL), v);
    setEngineFlags(only('bidPassed'));
    const lot = { ...WARHOL, signal: { label: 'Below Market', pct: 165 } as { label: string; pct: number } | null };
    const f = floorAtBid(v, lot, NOW);
    assert.equal(f.signal, null);
    assert.equal(f.abstain, 'flag:bid-passed');
    assert.equal(lot.signal, null, 'a lot that already wears the build stamp loses it with the value');
    for (const k of ['compValueUsd', 'expectedHammerUsd', 'maxBidUsd', 'bandLowUsd', 'bandHighUsd', 'flagRatio', 'compMedianUsd'] as const) assert.equal(f[k], v[k], k);
    assert.equal(v.signal!.label, 'below comparable market', 'the input value is not mutated');
    assert.equal(engineFlagOf({ ...WARHOL, value: f } as unknown as AuctionLot), null);
    // under the walk-away: still a flag
    const early = { ...WARHOL, currentBid: 400 };
    const g = floorAtBid({ ...warholValue(), expectedHammerUsd: 750, bandLowUsd: 420, bidFloor: undefined }, early, NOW);
    assert.equal(g.signal!.label, 'below comparable market');
    // exactly at it: the next bid is over — withdrawn
    assert.equal(floorAtBid(warholValue(), { ...WARHOL, currentBid: 527 }, NOW).signal, null);
    // no bid, an 'above' read, an 'at' read: untouched
    const nobid = warholValue();
    assert.equal(floorAtBid(nobid, { ...WARHOL, currentBid: 0 }, NOW), nobid);
    const above = { ...warholValue(), signal: { label: 'above comparable market' as const, strength: 'moderate' as const, beatRatePct: 30 } };
    assert.equal(floorAtBid(above, WARHOL, NOW).signal!.label, 'above comparable market');
    const aboveStamp = { ...WARHOL, signal: { label: 'Above Market' } as { label: string } | null };
    floorAtBid(above, aboveStamp, NOW);
    assert.notEqual(aboveStamp.signal, null, 'only a Below Market stamp is withdrawn');
  } finally { setEngineFlags(null); }
});

/* ── flags off = W33, to the byte; the served engine = W33 + the four ──── */
test('with the five flags off (absent or false) every fixture prices exactly as W33 did; the served engine is W33 plus the four rules', () => {
  const sedgwick = rr('rrauction-756-350661807568401', 'Edie Sedgwick Original Photograph', { estLowUsd: 1000 });
  const sComps = [1, 2, 3].map(i => C(rr(`p${i}`, 'Edie Sedgwick Original Photograph'), 2500 + i * 100, '2022-11-17', 0.95))
    .concat([C(rr('sk', 'Edie Sedgwick Original Horse Sketch (1961)'), 30000, '2022-11-17', 0.8)]);
  const watch = { id: 'w', artist: 'rolex', category: 'watch', auctionHouse: 'Phillips', title: 'Rolex Submariner stainless steel wristwatch', estLowUsd: 8000, estHighUsd: 12000 };
  const wComps = [15000, 15200, 14900, 15100, 15300, 14800].map((p, i) => C({ ...watch, id: `w${i}`, estLowUsd: undefined, estHighUsd: undefined }, p, `2025-05-1${i}`));
  const cases: [object, Comp[]][] = [
    [FROST, frostComps([800, 800, 820])], [FROST, frostComps([1200, 1200, 1230])],
    [{ ...FROST, estLowUsd: 100 }, frostComps([300, 310, 305, 300, 295])], [sedgwick, sComps], [watch, wComps],
  ];
  const four: EngineFlags = { ...BEFORE, lowConfGap: true, watchRefConf: true, formClasses2: true, bidPassed: true, version: ENGINE_FLAGS_W34.version };
  let moved = 0, smallGone = 0;
  for (const [t, comps] of cases) {
    const before = run(BEFORE, t, comps);
    assert.deepEqual(run(allOff, t, comps), before);
    // W34 is W33 with the four switched on — nothing else; the served engine (flags = null) is W35
    const served = run(ENGINE_FLAGS_W34, t, comps);
    assert.deepEqual(served, run(four, t, comps));
    assert.equal(served.value!.engineVersion, '2026.11.30-w34');
    const now = run(null, t, comps);
    assert.deepEqual(now, run(ENGINE_FLAGS_W35, t, comps));
    assert.equal(now.value!.engineVersion, '2026.11.30-w35');
    // W35 over W34 on these fixtures (none over $1M): the same value, and only a 'below' read on an ask under $200 goes
    const small = ((t as { estLowUsd?: number }).estLowUsd || 0) < FLAG_MIN_EST.usd;
    if (small && served.value!.signal?.label === 'below comparable market') { assert.equal(now.value!.signal, null); assert.equal(now.value!.abstain, 'flag:small'); smallGone++; }
    else assert.deepEqual(body(now.value), body(served.value));
    assert.equal(now.value!.compValueUsd, served.value!.compValueUsd);
    if (JSON.stringify(body(served.value)) !== JSON.stringify(body(before.value))) {
      moved++;
      const c = served.value!, s0 = before.value!;
      assert.ok((s0.signal !== null && c.signal === null) || c.confidence !== s0.confidence || c.poolIds.length !== s0.poolIds.length, 'W34 moved a value none of its rules explains');
    }
  }
  assert.ok(moved >= 3, `the fixtures exercise the promoted rules (${moved} moved)`);
  assert.ok(smallGone >= 1, 'a fixture exercises the W35 small-ask rule');
  const v = warholValue();
  setEngineFlags(allOff);
  try { assert.equal(floorAtBid(v, WARHOL, NOW), v); } finally { setEngineFlags(null); }
});

/* ── the one-number invariant on the real book, flag on ───────────────── */
function liveBook(): { lots: AuctionLot[]; now: number } | null {
  try {
    const j = JSON.parse(readFileSync(path.resolve(__dirname, '..', '..', '..', 'public/data/ray/upcoming.json'), 'utf8')) as { generatedAt: string; lots: AuctionLot[] };
    return { lots: j.lots.filter(l => l.status === 'upcoming'), now: Date.parse(j.generatedAt) };
  } catch { return null; }
}
type Served = AuctionLot & { value?: (ValueResult & { abstain?: string }) | null; signal?: { label?: string } | null };

test('live book: re-floored under the served engine, the stamp, engineFlagOf, value.signal, isFlagged and the face agree on every lot', (t) => {
  const book = liveBook();
  if (!book) {
    assert.ok(process.env.CI_REQUIRE_DATA !== '1', 'CI_REQUIRE_DATA=1 but public/data/ray/upcoming.json is not there');
    t.skip('no served data in this checkout');
    return;
  }
  const reflooor = (flags: EngineFlags | null) => {
    setEngineFlags(flags);
    try {
      // the publish path on a copy of each lot: floor the value at the bid, then stamp the signal off it
      // (build-upcoming: lot.signal = engineFlagOf(lot)); a lot the floor does not touch keeps its served stamp
      return book.lots.map((l) => {
        const lw = { ...(l as Served) };
        if (lw.value && (lw.currentBid || 0) > 0) {
          const f = floorAtBid(lw.value, lw, book.now);
          if (f !== lw.value) { lw.value = f; lw.signal = engineFlagOf(lw as AuctionLot); }
        }
        return lw;
      });
    } finally { setEngineFlags(null); }
  };
  const count = (ls: Served[]) => ls.filter(l => isFlagged(l)).length;
  const served = count(book.lots as Served[]);

  // a book stamped before W34 carries flags the walk-away rule withdraws; one stamped by W34 carries none, so the
  // W33 replay leaves every stamp as it is on either
  const off = reflooor(BEFORE);
  for (let i = 0; i < off.length; i++) assert.deepEqual(off[i].signal ?? null, (book.lots[i] as Served).signal ?? null, `${off[i].id}: the W33 replay changed a stamp`);
  assert.equal(count(off), served);

  // the served engine: one number, four readers
  const on = reflooor(null);
  const stampedFlagged = new Set(book.lots.filter(l => isFlagged(l)).map(l => l.id));
  let withdrawn = 0;
  for (const l of on) {
    const eng = engineFlagOf(l as AuctionLot);
    assert.deepEqual(l.signal ?? null, eng, `${l.id}: stamped signal ≠ engine flag`);
    const below = eng?.label === 'Below Market';
    assert.equal(isFlagged(l), below, `${l.id}: isFlagged`);
    assert.equal(!!l.value?.signal && l.value.signal.label === 'below comparable market' && !!eng, below, `${l.id}: value.signal`);
    const f = lotFace(l as AuctionLot);
    assert.equal(!!f.call, !!eng, `${l.id}: the face prints a call the engine does not make`);
    if (l.value?.abstain === 'flag:bid-passed') {
      // only a flag this re-floor took down counts against `served`: on a book the W34 build already stamped, a
      // bid-passed lot was never in `served` to begin with (the gate runs on exactly that book)
      if (stampedFlagged.has(l.id)) withdrawn++;
      assert.ok((l.currentBid || 0) >= l.value.maxBidUsd!, `${l.id}: withdrawn under the walk-away`);
      assert.equal(eng, null);
    } else if (below && (l.currentBid || 0) > 0 && typeof l.value?.maxBidUsd === 'number') {
      assert.ok(l.currentBid! < l.value.maxBidUsd, `${l.id}: flagged with the bid past the walk-away`);
    }
  }
  assert.equal(count(on), served - withdrawn);
  assert.ok(withdrawn <= served);
  t.diagnostic(`bidPassed on the live book: ${served} flags stamped, ${withdrawn} with the bid at or past the walk-away, ${served - withdrawn} left`);
});

/* ── the client: a bid that moves AFTER the stamp ─────────────────────── */
/** the four readers of one lot's call, and the face */
const readers = (l: Served) => ({
  stamp: !!l.signal && l.signal.label === 'Below Market',
  engine: engineFlagOf(l as AuctionLot)?.label === 'Below Market',
  value: !!l.value?.signal && l.value.signal.label === 'below comparable market',
  isFlagged: isFlagged(l),
  live: liveSignalOf(l as AuctionLot)?.label === 'Below Market',
  face: !!lotFace(l as AuctionLot).call,
});
// rrauction-755-351997307550530 as stamped on the Nov 29 book: flagged, bid $220 under a $404 walk-away
const stampedFrost = (): Served => ({
  id: 'rrauction-755-351997307550530', status: 'upcoming', auctionHouse: 'RR Auction', artist: 'entertainment-memorabilia', category: 'object',
  title: 'Robert Frost Signature', saleDate: '2026-12-10', saleDateTime: '2026-12-11T00:00:00Z', estimateLow: 400, estimateHigh: null, estLowUsd: 400,
  currentBid: 220, bidCount: 4,
  signal: { label: 'Below Market', pct: 318, basis: 18, med: 2289, kind: 'form', form: 'unknown', confidence: 'low' },
  value: {
    poolIds: ['a', 'b', 'c'], n: 18, compValueUsd: 583, low: 583, high: 1200, compRatio: 4.58, flagRatio: 4.18, houseFactor: 1.095,
    signal: { label: 'below comparable market', strength: 'moderate', beatRatePct: 58 }, estimateUsd: null, vsBid: null, confidence: 'low', exact: null,
    compMedianUsd: 2289, expectedHammerUsd: 466, bandLowUsd: 300, bandHighUsd: 960, maxBidUsd: 404, premiumFactor: 1.25, engineVersion: '2026.11.30-w34',
  },
} as unknown as Served);

test('client intraday: a bid past the walk-away on a stamped flagged lot — lot.signal, engineFlagOf, value.signal and isFlagged all drop it', () => {
  const UP = '2026-11-30T01:22:24.518Z';
  const board = (b: number): CloseBoardJson => ({ generatedAt: '2026-11-30T15:00:00.000Z', bids: { 'rrauction-755-351997307550530': { b, n: 9 } } });
  // before any overlay: flagged, by every reader
  const lot0 = stampedFrost();
  assert.deepEqual(readers(lot0), { stamp: true, engine: true, value: true, isFlagged: true, live: true, face: true });

  // a higher bid still UNDER the walk-away: the bid moves, the flag stands, by every reader
  const under = stampedFrost();
  prepareEagerLots([under as AuctionLot], board(380), UP);
  assert.equal(under.currentBid, 380);
  assert.deepEqual(readers(under), { stamp: true, engine: true, value: true, isFlagged: true, live: true, face: true });

  // the bid passes the walk-away ($404): no reader still flags it
  for (const bid of [404, 450, 2500]) {
    const lot = stampedFrost();
    prepareEagerLots([lot as AuctionLot], board(bid), UP);
    assert.equal(lot.currentBid, bid);
    assert.equal(lot.signal, null, `bid ${bid}: the stamp is withdrawn (a stamped null is an abstention)`);
    assert.equal(lot.value!.signal, null, `bid ${bid}: value.signal`);
    assert.equal(lot.value!.abstain, 'flag:bid-passed');
    assert.equal(engineFlagOf(lot as AuctionLot), null, `bid ${bid}: engineFlagOf`);
    assert.equal(isFlagged(lot), false, `bid ${bid}: isFlagged`);
    assert.deepEqual(readers(lot), { stamp: false, engine: false, value: false, isFlagged: false, live: false, face: false });
    assert.equal(countFlagged([lot]), 0);
    // the value itself is still printed, and the walk-away is still the comps'
    assert.equal(lot.value!.maxBidUsd, 404);
    assert.ok(lotFace(lot as AuctionLot).value, 'the lectr value stays on the lot');
    // a second pass over the same rows (the first-screen payload, then the whole book) changes nothing
    prepareEagerLots([lot as AuctionLot], board(bid), UP);
    assert.deepEqual(readers(lot), { stamp: false, engine: false, value: false, isFlagged: false, live: false, face: false });
  }

  // an 'Above Market' stamp is not this rule's: a bid over the walk-away leaves it
  const above = stampedFrost();
  (above as { signal: unknown }).signal = { label: 'Above Market', pct: 30, basis: 18, med: 300, kind: 'form', form: 'unknown', confidence: 'low' };
  above.value = { ...above.value!, compRatio: 0.7, flagRatio: 0.7, signal: { label: 'above comparable market', strength: 'moderate', beatRatePct: 30 } };
  prepareEagerLots([above as AuctionLot], board(450), UP);
  assert.equal(above.signal!.label, 'Above Market');
  assert.equal(engineFlagOf(above as AuctionLot)!.label, 'Above Market');
});

test('live book + an intraday board that moves every flagged bid past its walk-away: the readers agree lot for lot, and no flag is left with the room past it', (t) => {
  const book = liveBook();
  if (!book) {
    assert.ok(process.env.CI_REQUIRE_DATA !== '1', 'CI_REQUIRE_DATA=1 but public/data/ray/upcoming.json is not there');
    t.skip('no served data in this checkout');
    return;
  }
  const lots = book.lots.map(l => ({ ...(l as Served), signal: (l as Served).signal ? { ...(l as Served).signal } : (l as Served).signal, value: (l as Served).value ? { ...(l as Served).value! } : (l as Served).value })) as Served[];
  const flagged = lots.filter(l => isFlagged(l) && typeof l.value?.maxBidUsd === 'number' && l.value.maxBidUsd > 0);
  assert.ok(flagged.length > 10, `flagged ${flagged.length}`);
  // every other flagged lot gets a bid over its walk-away; the rest a bid that stays under it (when there is room)
  const bids: NonNullable<CloseBoardJson['bids']> = {};
  const pushed = new Set<string>(), held = new Set<string>();
  flagged.forEach((l, i) => {
    const mb = l.value!.maxBidUsd!, cur = l.currentBid || 0;
    if (i % 2 === 0) { bids[String(l.id)] = { b: Math.max(cur, mb) + 1, n: (l.bidCount || 0) + 1 }; pushed.add(String(l.id)); }
    else if (cur + 1 < mb) { bids[String(l.id)] = { b: cur + 1, n: (l.bidCount || 0) + 1 }; held.add(String(l.id)); }
  });
  const before = countFlagged(lots);
  prepareEagerLots(lots as AuctionLot[], { generatedAt: new Date(book.now + 3_600_000).toISOString(), bids }, new Date(book.now).toISOString());
  for (const l of lots) {
    const r = readers(l);
    assert.ok(r.stamp === r.engine && r.engine === r.isFlagged && r.isFlagged === r.live, `${l.id}: the readers disagree ${JSON.stringify(r)}`);
    if (r.stamp) assert.equal(r.value, true, `${l.id}: stamped without a value signal`);
    assert.deepEqual(l.signal ?? null, engineFlagOf(l as AuctionLot), `${l.id}: stamp ≠ engine flag`);
    assert.equal(!!lotFace(l as AuctionLot).call, !!engineFlagOf(l as AuctionLot), `${l.id}: face`);
    if (pushed.has(String(l.id))) assert.equal(r.isFlagged, false, `${l.id}: still flagged with the bid past the walk-away`);
    if (held.has(String(l.id))) assert.equal(r.isFlagged, true, `${l.id}: a bid under the walk-away withdrew the flag`);
  }
  assert.equal(countFlagged(lots), before - pushed.size);
  t.diagnostic(`intraday: ${before} flags, ${pushed.size} bids moved past the walk-away, ${held.size} moved under it, ${countFlagged(lots)} left`);
});
