/**
 * W34 (Nov 29 2026) — five rules, each its own EngineFlags switch, none served:
 *   lowConfGap    a 'below' read at low confidence needs the comps ≥ 2× the house-adjusted ask
 *   flagMinEst    an estimate under $200 carries no 'below' read   (measured by itself; NOT in the candidate)
 *   watchRefConf  a watch with no reference never claims 'high' confidence
 *   formClasses2  the object-class boundary reads artwork / cel / currency / more record formats
 *   bidPassed     a live bid at or over the engine's own max bid withdraws the 'below' read
 *
 * For each: the served engine is unchanged with the flag off (same bytes), the flag on does what it says, and — for
 * the one that acts at publish (bidPassed) — the four "one number" readers still agree on the real live book.
 * Titles and prices are real rows from the Nov 29 book and its comp evidence, trimmed to the fields the readers use.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
import path from 'path';
import {
  setEngineFlags, setCalibration, estimateValueEx, floorAtBid, bidPassedOf,
  ENGINE_FLAGS_CURRENT, ENGINE_FLAGS_CANDIDATE, ENGINE_FLAGS_W33, ENGINE_VERSION, CANDIDATE_FLAG_KEYS, LOW_CONF_GAP, FLAG_MIN_EST,
  type Comp, type EngineCalibration, type EngineFlags, type ValueResult,
} from '../value';
import { objectClassesOf, compBoundaryFault, FORM_RULES_2 } from '../comp-purity';
import { engineFlagOf } from '../comps';
import { isFlagged } from '../flags';
import { lotFace } from '../lot-face';
import { buildIdf, type Match } from '../similarity';
import type { AuctionLot } from '../../types';

const W34 = ['lowConfGap', 'flagMinEst', 'watchRefConf', 'formClasses2', 'bidPassed'] as const;
/** the four the candidate carries; flagMinEst is weighed alone and left out (its removed flags were not worse) */
const IN_CANDIDATE = ['lowConfGap', 'watchRefConf', 'formClasses2', 'bidPassed'] as const;
type W34Key = typeof W34[number];
const only = (k: W34Key): EngineFlags => ({ ...ENGINE_FLAGS_CURRENT, [k]: true, version: `t+${k}` });
const allOff: EngineFlags = { ...ENGINE_FLAGS_CURRENT, lowConfGap: false, flagMinEst: false, watchRefConf: false, formClasses2: false, bidPassed: false };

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

test('W34: the served engine carries none of the five; the candidate carries four; all five are measured one at a time', () => {
  assert.equal(ENGINE_VERSION, '2026.11.29-w33');
  assert.equal(ENGINE_FLAGS_CURRENT, ENGINE_FLAGS_W33);
  for (const k of W34) {
    assert.ok(!ENGINE_FLAGS_CURRENT[k], `${k} must not be served`);
    assert.ok(CANDIDATE_FLAG_KEYS.some(v => v.key === k), `${k} is measured by itself`);
  }
  for (const k of IN_CANDIDATE) assert.equal(ENGINE_FLAGS_CANDIDATE[k], true, `${k} is in the candidate`);
  assert.ok(!ENGINE_FLAGS_CANDIDATE.flagMinEst, 'flagMinEst is measured, not proposed');
  assert.notEqual(ENGINE_FLAGS_CANDIDATE.version, ENGINE_FLAGS_CURRENT.version);
  // the candidate is the served engine plus exactly these four
  const { version: _a, ...cand } = ENGINE_FLAGS_CANDIDATE; const { version: _b, ...cur } = ENGINE_FLAGS_CURRENT;
  assert.deepEqual(Object.keys(cand).filter(k => !(k in cur)).sort(), [...IN_CANDIDATE].sort());
  for (const k of Object.keys(cur) as (keyof typeof cur)[]) assert.deepEqual(cand[k], cur[k], `the candidate changed a served flag: ${k}`);
  assert.equal(CANDIDATE_FLAG_KEYS.find(v => v.key === 'bidPassed')!.publishOnly, true);
  assert.equal(CANDIDATE_FLAG_KEYS.find(v => v.key === 'formClasses2')!.pool, true);
});

/* ── A · lowConfGap ───────────────────────────────────────────────────── */
test('lowConfGap: a low-confidence read at 1.6× is withdrawn; at 2.4×, or at medium confidence, it stands; the value never moves', () => {
  // three comps → 'low'; all-in $800 = hammer $640 on a $400+ ask = 1.6×
  const thin = frostComps([800, 800, 820]);
  const off = run(null, FROST, thin).value!;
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
  assert.equal(run(null, band, thin).value!.signal!.label, 'below comparable market');
  assert.equal(run(only('lowConfGap'), band, thin).value!.abstain, 'flag:thin-gap');
  // an 'above' read is not this rule's business
  const under = frostComps([200, 205, 210]);
  assert.equal(run(only('lowConfGap'), FROST, under).value!.signal!.label, run(null, FROST, under).value!.signal!.label);
});

/* ── B · flagMinEst ───────────────────────────────────────────────────── */
test('flagMinEst: a "$100+" lot carries no below read; "$200+" does', () => {
  const comps = (p: number) => [0, 1, 2, 3, 4].map(i => C(rr(`rr-fetchit-${i}`, 'Stepin Fetchit Signed Photograph'), p + i * 5, `202${2 + (i % 4)}-07-12`));
  const T100 = rr('rrauction-755-351657607550706', 'Stepin Fetchit Signed Photograph', { estLowUsd: 100 });
  const off = run(null, T100, comps(300)).value!;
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
  const off = run(null, noRef, comps).value!;
  assert.equal(off.confidence, 'high');
  const on = run(only('watchRefConf'), noRef, comps).value!;
  assert.equal(on.confidence, 'medium');
  assert.equal(on.flagRatio, off.flagRatio, 'the directional statistic is the same');
  assert.deepEqual(on.poolIds, off.poolIds);
  const withRef = { ...noRef, reference: '16610' };
  assert.equal(run(only('watchRefConf'), withRef, comps).value!.confidence, 'high');
  // not a watch: nothing to do with it
  assert.equal(run(only('watchRefConf'), FROST, frostComps([800, 800, 820, 790, 810, 805, 795])).value!.confidence,
    run(null, FROST, frostComps([800, 800, 820, 790, 810, 805, 795])).value!.confidence);
});

/* ── D · formClasses2 ─────────────────────────────────────────────────── */
test('formClasses2: the class table reads artwork, cels, currency and record formats — only when the flag set asks', () => {
  const cls = (t: string) => Array.from(objectClassesOf(t)).sort().join(',');
  const fault = (a: string, b: string) => compBoundaryFault(rr('a', a) as never, rr('b', b) as never, { ext: true });
  // served: none of these pairs is a boundary
  assert.equal(cls('Edie Sedgwick Original Horse Sketch (1961)'), '');
  assert.equal(cls('Edie Sedgwick Original Self Portrait Painting (1965)'), 'photo', 'served: a painted portrait reads as a photograph');
  assert.equal(fault('Edie Sedgwick Original Photograph', 'Edie Sedgwick Original Horse Sketch (1961)'), null);
  assert.equal(fault('Donald Trump Signed $2 Dollar Bill', 'Donald Trump Signed Photograph'), null);
  try {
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
  assert.equal(cls('Edie Sedgwick Original Horse Sketch (1961)'), '', 'back on the served table');
});

test('formClasses2 in the engine: the photograph\'s pool loses the sketches and paintings and keeps the photographs', () => {
  const T = rr('rrauction-756-350661807568401', 'Edie Sedgwick Original Photograph', { estLowUsd: 1000 });
  const photo = (i: number, p: number) => C(rr(`rr-sedgwick-photo-${i}`, 'Edie Sedgwick Original Photograph'), p, '2022-11-17', 0.95);
  const comps = [photo(1, 2625), photo(2, 2400), photo(3, 2900),
    C(rr('rr-sketch', 'Edie Sedgwick Original Horse Sketch (1961)'), 30000, '2022-11-17', 0.8),
    C(rr('rr-paint', 'Edie Sedgwick Original Self Portrait Painting (1965)'), 52500, '2022-11-17', 0.8),
    C(rr('rr-pad', "Edie Sedgwick's Original Sketch Pad (1970)"), 37564, '2022-11-17', 0.8)];
  const off = run(null, T, comps).value!;
  assert.equal(off.poolIds.length, 6, 'served: the sketches price the photograph');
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
  setEngineFlags(null);
  assert.equal(floorAtBid(v, WARHOL, NOW), v, 'served: the same object back');
  assert.equal(bidPassedOf(v, WARHOL), v);
  try {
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

/* ── flags off = the served engine, to the byte ───────────────────────── */
test('with the five flags off (absent or false) every fixture prices exactly as the served engine does', () => {
  const sedgwick = rr('rrauction-756-350661807568401', 'Edie Sedgwick Original Photograph', { estLowUsd: 1000 });
  const sComps = [1, 2, 3].map(i => C(rr(`p${i}`, 'Edie Sedgwick Original Photograph'), 2500 + i * 100, '2022-11-17', 0.95))
    .concat([C(rr('sk', 'Edie Sedgwick Original Horse Sketch (1961)'), 30000, '2022-11-17', 0.8)]);
  const watch = { id: 'w', artist: 'rolex', category: 'watch', auctionHouse: 'Phillips', title: 'Rolex Submariner stainless steel wristwatch', estLowUsd: 8000, estHighUsd: 12000 };
  const wComps = [15000, 15200, 14900, 15100, 15300, 14800].map((p, i) => C({ ...watch, id: `w${i}`, estLowUsd: undefined, estHighUsd: undefined }, p, `2025-05-1${i}`));
  const cases: [object, Comp[]][] = [
    [FROST, frostComps([800, 800, 820])], [FROST, frostComps([1200, 1200, 1230])],
    [{ ...FROST, estLowUsd: 100 }, frostComps([300, 310, 305, 300, 295])], [sedgwick, sComps], [watch, wComps],
  ];
  for (const [t, comps] of cases) {
    const served = run(null, t, comps);
    assert.deepEqual(run(allOff, t, comps), served);
    assert.deepEqual(run(ENGINE_FLAGS_W33, t, comps), served);
    // and the candidate differs only where a rule fires — never in the version-free body of an untouched lot
    const cand = run(ENGINE_FLAGS_CANDIDATE, t, comps);
    if (JSON.stringify(body(cand.value)) !== JSON.stringify(body(served.value))) {
      const c = cand.value!, s = served.value!;
      const moved = c.signal !== s.signal && c.signal === null || c.confidence !== s.confidence || c.poolIds.length !== s.poolIds.length;
      assert.ok(moved, 'the candidate moved a value none of its rules explains');
    }
  }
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

test('live book: with bidPassed ON, the stamp, engineFlagOf, value.signal, isFlagged and the face agree on every lot', (t) => {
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

  // OFF: the served stamps stand, lot for lot
  const off = reflooor(null);
  for (let i = 0; i < off.length; i++) assert.deepEqual(off[i].signal ?? null, (book.lots[i] as Served).signal ?? null, `${off[i].id}: the served engine changed a stamp`);
  assert.equal(count(off), served);

  // ON: one number, four readers
  const on = reflooor(only('bidPassed'));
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
      withdrawn++;
      assert.ok((l.currentBid || 0) >= l.value.maxBidUsd!, `${l.id}: withdrawn under the walk-away`);
      assert.equal(eng, null);
    } else if (below && (l.currentBid || 0) > 0 && typeof l.value?.maxBidUsd === 'number') {
      assert.ok(l.currentBid! < l.value.maxBidUsd, `${l.id}: flagged with the bid past the walk-away`);
    }
  }
  assert.equal(count(on), served - withdrawn);
  assert.ok(withdrawn <= served);
  t.diagnostic(`bidPassed on the live book: ${served} flags served, ${withdrawn} withdrawn, ${served - withdrawn} left`);
});
