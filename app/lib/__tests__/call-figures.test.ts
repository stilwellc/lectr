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

test('D1 one grammar: under comps is always the multiple, over comps an unsigned percent', () => {
  assert.equal(callWords('Below Market', 160), '2.6× under comps');
  assert.equal(callWords('Below Market', 30), '1.3× under comps', 'below 2× is still the multiple, never "+30%"');
  assert.equal(callWords('Below Market', 97), '2.0× under comps');
  assert.equal(callWords('Below Market', 400), '5.0× under comps');
  assert.equal(callWords('Below Market', 401), '5×+ under comps');
  assert.equal(callWords('Above Market', 42), '42% over comps');
  assert.equal(callWords('Above Market', 250), '99% over comps');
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
