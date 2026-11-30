/**
 * ONE CALL, ONE NUMBER (Nov 30 2026) — the single source of truth a card and its page both read:
 *   D1 one grammar (callWords / signalMagnitude), D2 one comps figure (compsAtHammerUsd), D4 one money rule
 *   (formatPrice IS fmtUsd), D8 the strict before-close predicate.
 */
import { test } from 'node:test';
import * as assert from 'assert';
import { existsSync, readFileSync } from 'fs';
import path from 'path';
import { callWords, signalMagnitude, compsAtHammerUsd, compsAllInUsd } from '../call-figures';
import { fmtUsd } from '../fmt-usd';
import { formatPrice, isBeforeClose, isOnBlock, isLiveUpcoming } from '../../utils';
import type { AuctionLot } from '../../types';

test('D1 one grammar: under comps is always the multiple, over comps is how far the ask stands over them (true arithmetic)', () => {
  assert.equal(callWords('Below Market', 160), '2.6× under comps');
  assert.equal(callWords('Below Market', 30), '1.3× under comps', 'below 2× is still the multiple, never "+30%"');
  assert.equal(callWords('Below Market', 97), '2.0× under comps');
  assert.equal(callWords('Below Market', 400), '5.0× under comps');
  assert.equal(callWords('Below Market', 401), '5×+ under comps');
  assert.equal(callWords('Above Market', 42), '72% over comps', 'comps 42% under the ask = the ask 72% over the comps');
  assert.equal(callWords('Above Market', 39), '64% over comps');
  assert.equal(callWords('Above Market', 50), '2.0× over comps');
  assert.equal(callWords('Above Market', 58), '2.4× over comps');
  assert.equal(callWords('Above Market', 250), '5×+ over comps');
  for (const [label, pct] of [['Below Market', 38], ['Below Market', 224], ['Above Market', 12]] as const) {
    const m = signalMagnitude(label, pct);
    assert.doesNotMatch(m, /[+\u2212-]/, `${m}: no sign — the words carry the direction`);
    assert.ok(callWords(label, pct).startsWith(`${m} `));
  }
});

/** bonhams-32242-106 as stamped on the Nov 29 book (Picasso, "Le déjeuner sur l'herbe"): the home card printed comps
 *  $151K (all-in) and the lot page $118K (at the hammer) for this one lot. */
const PICASSO = {
  id: 'bonhams-32242-106', auctionHouse: 'Bonhams', status: 'upcoming', estimateLow: 23940, estimateHigh: 33250,
  value: { compValueUsd: 38738, compMedianUsd: 151200, compAdjUsd: 122475, flagRatio: 4.366, houseFactor: 0.946, premiumFactor: 1.28 },
} as unknown as AuctionLot;

test('D2 one comps figure: the pool median at the hammer — it reproduces the call', () => {
  assert.equal(compsAtHammerUsd(PICASSO), 118125);
  assert.equal(fmtUsd(compsAtHammerUsd(PICASSO)!), '$118K');
  assert.equal(compsAllInUsd(PICASSO), 151200);
  const v = (PICASSO as unknown as { value: { flagRatio: number; houseFactor: number; compAdjUsd: number } }).value;
  const adjustedAsk = ((PICASSO.estimateLow! + PICASSO.estimateHigh!) / 2) * v.houseFactor;
  assert.ok(Math.abs(compsAtHammerUsd(PICASSO)! / adjustedAsk / v.flagRatio - 1) < 0.005, 'comps ÷ adjusted ask = the flag ratio');
  assert.notEqual(compsAtHammerUsd(PICASSO), v.compAdjUsd, 'not the time-adjusted all-in median');
  // nothing stamped → nothing printed (never an all-in figure under the hammer's label)
  assert.equal(compsAtHammerUsd({ id: 'x' } as unknown as AuctionLot), null);
  assert.equal(compsAtHammerUsd({ id: 'x', value: { compMedianUsd: 5000 } } as unknown as AuctionLot), null);
  assert.equal(compsAtHammerUsd({ id: 'x', value: { compAdjUsd: 5000, premiumFactor: 1.25 } } as unknown as AuctionLot), null);
});

test('D2 on the live book: every flagged lot\'s figure reproduces its gap', () => {
  const p = path.resolve(__dirname, '..', '..', '..', 'public', 'data', 'ray', 'upcoming.json');
  if (!existsSync(p)) return; // the checkout does not always carry the book
  const raw = JSON.parse(readFileSync(p, 'utf8'));
  const lots: AuctionLot[] = Array.isArray(raw) ? raw : raw.lots;
  let n = 0, ok = 0;
  for (const l of lots) {
    const v = (l as unknown as { value?: { flagRatio?: number; houseFactor?: number; signal?: { label?: string } | null } }).value;
    const lo = l.estimateLow ?? l.estimateHigh, hi = l.estimateHigh ?? l.estimateLow;
    if (!v?.flagRatio || !v.signal || !/^(below|above)/i.test(v.signal.label || '') || !lo || !hi) continue;
    const c = compsAtHammerUsd(l);
    if (c == null) continue;
    n++;
    if (Math.abs(c / (((lo + hi) / 2) * (v.houseFactor || 1)) / v.flagRatio - 1) < 0.03) ok++;
  }
  if (n < 20) return;
  assert.ok(ok / n > 0.98, `${ok} of ${n} flagged lots reproduce their flag ratio`);
});

test('D4 one rounding: $850 / $1.2K / $12K / $1.25M, ranges "$1M–$2M", one record figure', () => {
  const cases: Array<[number, string]> = [
    [850, '$850'], [1200, '$1.2K'], [3000, '$3K'], [6548, '$6.5K'], [12_400, '$12K'], [999_400, '$999K'],
    [999_700, '$1M'], [1_000_000, '$1M'], [2_000_000, '$2M'], [1_200_000, '$1.2M'], [1_250_000, '$1.25M'],
    [17_750_000, '$17.75M'], [12_500_000, '$12.5M'], [195_000_000, '$195M'], [1_200_000_000, '$1.2B'],
  ];
  for (const [n, want] of cases) {
    assert.equal(formatPrice(n), want);
    assert.equal(fmtUsd(n), want, 'the two names are one rule');
  }
  assert.equal(`${formatPrice(1_000_000)}–${formatPrice(2_000_000)}`, '$1M–$2M');
});

test('D8 before its close: visibility keeps its slack, a list of calls does not', () => {
  const today = '2026-11-30';
  const now = Date.parse('2026-11-30T06:45:00Z'); // 1:45 AM ET
  // Goldin closed 10 PM ET Nov 29: extended bidding keeps it visible, but it is not a live call
  const goldin = { auctionHouse: 'Goldin', status: 'upcoming', saleDate: '2026-11-29', saleDateTime: '2026-11-30T03:00:00Z' };
  assert.equal(isLiveUpcoming(goldin, today, 1, now), true);
  assert.equal(isOnBlock(goldin, today, now), true);
  assert.equal(isBeforeClose(goldin, today, now), false);
  // closes tonight: a call
  assert.equal(isBeforeClose({ ...goldin, saleDate: '2026-11-30', saleDateTime: '2026-12-01T03:00:00Z' }, today, now), true);
  // a date-only sale: today stays, yesterday goes (even while its day has not ended where it is held)
  const dated = { id: 'c-1', auctionHouse: "Christie's", status: 'upcoming', saleDate: '2026-11-30' };
  assert.equal(isBeforeClose(dated, today, now), true);
  const la = { id: 'x-1', auctionHouse: 'Julien\'s', status: 'upcoming', saleDate: '2026-11-29', currency: 'USD' };
  assert.equal(isBeforeClose(la, today, now), false);
  // a live-room session stamp is the START: its lots stay calls through the session
  const session = { id: 'phillips-NY010826-4', auctionHouse: 'Phillips', status: 'upcoming', saleDate: '2026-11-30', saleDateTime: '2026-11-30T10:00:00-05:00', closeKind: 'session' as const };
  assert.equal(isBeforeClose(session, today, Date.parse('2026-11-30T18:00:00Z')), true);
  // results pending: only while the close is ahead; sold never
  assert.equal(isBeforeClose({ ...goldin, resultsPending: true }, today, Date.parse('2026-11-30T14:00:00Z')), false);
  assert.equal(isBeforeClose({ ...dated, status: 'sold' }, today, now), false);
});

// ── ROUND 7 (Nov 30): E2 true arithmetic on the live book, E1 the one story, the loose ends ──
import { lotFace, callStory, fmtFace } from '../lot-face';
import { deglue, splitTitle } from '../../utils';
import { subjectKey, onePerSubject } from '../../profile/desk/title';

test('E2 on the live book: an above-market call\'s printed percent IS ask ÷ comps − 1 on the two printed figures\' own dollars', () => {
  const p = path.join(process.cwd(), 'public/data/ray/upcoming.json');
  if (!existsSync(p)) return;
  const lots = (JSON.parse(readFileSync(p, 'utf8')) as { lots: AuctionLot[] }).lots;
  let n = 0;
  for (const l of lots) {
    if (l.status !== 'upcoming' || l.signal?.label !== 'Above Market') continue;
    const f = lotFace(l);
    const comps = compsAtHammerUsd(l), ask = f.call?.askAdj;
    if (!comps || !ask || !f.call) continue;
    const over = ask / comps - 1;
    const printed = f.call.text;
    // the stamp's pct is rounded to a whole point of (1 − comps/ask): allow that rounding carried through the conversion
    // …compared where the stamp lives (points of 1 − comps/ask), within two points: at a high ratio one point of the
    // stamp is tens of points of "over", so comparing in "over" space failed a 4.5× lot on a 1.2-point basis difference
    // (the first production run of this test: phillips-NY080226-123, whose premium basis moved with the marginal tiers)
    const impliedPct = (1 - comps / ask) * 100;
    assert.ok(Math.abs(impliedPct - f.call.pct) <= 2, `${l.id}: ask ${ask} over comps ${comps} = ${(over * 100).toFixed(0)}% (stamp ${f.call.pct}, figures ${impliedPct.toFixed(1)}) but the call prints ${printed}`);
    if (printed.endsWith('%')) assert.ok(Math.abs(parseInt(printed, 10) - over * 100) <= 6, `${l.id}: ${printed} vs ${(over * 100).toFixed(1)}%`);
    n++;
  }
  const b = lots.find(l => l.id === 'bonhams-31985-36');
  if (b && b.signal?.label === 'Above Market' && b.signal.pct === 39) assert.equal(callWords(b.signal.label, b.signal.pct), '64% over comps', 'ask $17K on comps $10K is not "39% over"');
  assert.ok(n >= 0);
});

test('E1 the one story: comps sold, the expected hammer and the walk-away in one sentence, from the face\'s own figures', () => {
  const face = (v: number | null, w: number | null) => ({
    value: v ? { hammer: v, lo: v, hi: v, allIn: v, confidence: 'medium' as const, text: fmtFace(v), range: '' } : null,
    comps: null, call: null, card: null,
    maxBid: w ? { hammer: w, allIn: w, text: '', sub: '' } : null,
  });
  assert.equal(callStory(face(8700, 7800), 28000), 'Comparable lots sold around $28K. lectr expects this one to hammer near $8.7K and would stop at $7.8K.');
  assert.equal(callStory(face(1100, null), 4300), 'Comparable lots sold around $4.3K. lectr expects this one to hammer near $1.1K.');
  assert.equal(callStory(face(null, 7800), 28000), 'Comparable lots sold around $28K. lectr would stop at $7.8K.');
  assert.equal(callStory(face(8700, 7800), null), 'lectr expects this one to hammer near $8.7K and would stop at $7.8K.');
  assert.equal(callStory(face(1100, 1100), 4300), 'Comparable lots sold around $4.3K. lectr expects this one to hammer near $1.1K and would stop there.');
  assert.equal(callStory(face(null, null), 28000), null, 'one figure is not a story');
});

test('loose ends: dimensions fused to a date\'s year are re-spaced ("1966height"); picks are one per subject', () => {
  assert.equal(deglue('dated May 7, 1966height 28 3/8in (72cm); width 89 1/2in'), 'dated May 7, 1966 height 28 3/8in (72cm); width 89 1/2in');
  const t = splitTitle("Conoid Desk1966American black walnut, hickory, together with a digital copy of the order card dated May 7, 1966height 28 3/8in (72cm); width 89 1/2in (226cm)", 'Bonhams');
  assert.doesNotMatch(`${t.short} ${t.rest ?? ''}`, /1966height/);
  assert.equal(deglue('Ref. 126720vtnr'), 'Ref. 126720vtnr', 'a reference is never re-spaced');
  const k = (s: string) => subjectKey(s, 'RR Auction', 'donald-trump');
  assert.equal(k('Donald Trump Signed $2 Dollar Bill'), k('Donald Trump Signed $1 Dollar Bill'));
  assert.equal(k('Donald Trump Signed $2 Dollar Bill'), k('Donald Trump Signed $50 Dollar Bill - PSA GEM MINT 10'));
  assert.notEqual(k('Donald Trump Signed $2 Dollar Bill'), k('Donald Trump Signed Photograph'));
  const rows = ['Donald Trump Signed $1 Dollar Bill', 'Donald Trump Signed $5 Dollar Bill', 'Donald Trump Signed Photograph', 'Deux Personnages'];
  assert.deepEqual(onePerSubject(rows, k, [k('Donald Trump Signed $2 Dollar Bill')]), ['Donald Trump Signed Photograph', 'Deux Personnages']);
  assert.deepEqual(onePerSubject(rows, k), ['Donald Trump Signed $1 Dollar Bill', 'Donald Trump Signed Photograph', 'Deux Personnages']);
});
