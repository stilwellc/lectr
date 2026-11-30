/**
 * The card grade ladder's rungs (scripts/lib/card-rungs.ts).
 *
 * Run: RAY_SKIP_MAIN=1 node --import tsx --test scripts/__tests__/night-card-rungs.test.ts
 *
 * WHY (Nov 29 2026 audit): the lot page printed "12 sales" for the card's
 * own record and "14 sales" on the same card's own rung of the grade ladder.
 * The record is the EXACT pool (card + grade company + grade + qualifier +
 * tier, after the same-object veto); the rung was keyed on company + number
 * only, so a PSA 8 (OC) or a BGS 10 Black Label sat in the plain rung. A rung
 * is now one grade as the pricer keys it, and the lot's own rung IS its exact
 * pool — one pool, one count.
 */
import { test } from 'node:test';
import * as assert from 'assert';
import { parseCard } from '../../app/lib/cards';
import { ladderRungs } from '../lib/card-rungs';

const NOW = Date.parse('2026-11-29T00:00:00Z');
let seq = 0;
const sale = (title: string, usd: number, d = '2026-06-01') => ({ id: `s${++seq}`, title, saleDate: d, realizedUsd: usd, _card: parseCard(title) });
const J8 = '1986 Fleer #57 Michael Jordan Rookie Card - PSA NM-MT 8';
const J8OC = '1986 Fleer #57 Michael Jordan Rookie Card - PSA NM-MT 8 (OC)';
const J9 = '1986 Fleer #57 Michael Jordan Rookie Card - PSA MINT 9';

const plain8 = Array.from({ length: 12 }, (_, i) => sale(J8, 9000 + i * 100));
const oc8 = [sale(J8OC, 4000), sale(J8OC, 4200)];
const nine = [sale(J9, 30000), sale(J9, 32000), sale(J9, 34000)];
const ladder = [...plain8, ...oc8, ...nine];

test('the lot\'s own rung is its exact pool: the same count and the same median the card record prints', () => {
  const own = parseCard(J8);
  const rungs = ladderRungs(ladder, plain8, own, NOW);
  const r8 = rungs.find(r => r.g === 'PSA 8')!;
  assert.equal(r8.n, 12);                                   // was 14: the two (OC) sales rode the plain rung
  const sorted = plain8.map(s => s.realizedUsd).sort((a, b) => a - b);
  assert.equal(r8.med, Math.round((sorted[5] + sorted[6]) / 2));
  assert.equal(r8.rn, 12);
  assert.deepEqual(rungs.map(r => r.g), ['PSA 8', 'PSA 9']);
});

test('a qualified lot\'s own rung is the qualified pool, not the plain grade', () => {
  const rungs = ladderRungs(ladder, oc8, parseCard(J8OC), NOW);
  const r8 = rungs.find(r => r.g === 'PSA 8')!;
  assert.equal(r8.n, 2);
  assert.equal(r8.med, 4100);
});

test('seen from another grade, a rung is the plain grade only — the same pool that grade\'s own page counts', () => {
  const rungs = ladderRungs(ladder, nine, parseCard(J9), NOW);
  assert.equal(rungs.find(r => r.g === 'PSA 8')!.n, 12);
  assert.equal(rungs.find(r => r.g === 'PSA 9')!.n, 3);
});

test('a sale the same-object veto dropped from the exact pool is not counted on the own rung either', () => {
  const kept = plain8.slice(0, 10);
  const rungs = ladderRungs(ladder, kept, parseCard(J8), NOW);
  assert.equal(rungs.find(r => r.g === 'PSA 8')!.n, 10);
});

test('a rung needs two sales; an ungraded lot has no own rung; rungs sort by grade number', () => {
  const one9 = [...plain8, nine[0]];
  assert.deepEqual(ladderRungs(one9, plain8, parseCard(J8), NOW).map(r => r.g), ['PSA 8']);
  const raw = parseCard('1986 Fleer #57 Michael Jordan Rookie Card');
  assert.deepEqual(ladderRungs(ladder, [], raw, NOW).map(r => `${r.g}:${r.n}`), ['PSA 8:12', 'PSA 9:3']);
  // own exact pool of one: no rung for it (a rung is ≥ 2), and no borrowed count from the qualified sales
  assert.deepEqual(ladderRungs(ladder, [plain8[0]], parseCard(J8), NOW).map(r => r.g), ['PSA 9']);
});

test('the rung carries the trailing-year record and the years on file, as before', () => {
  const old = [sale(J9, 20000, '2021-03-01'), sale(J9, 22000, '2022-03-01'), sale(J9, 30000, '2026-06-01')];
  const r = ladderRungs([...plain8, ...old], plain8, parseCard(J8), NOW).find(x => x.g === 'PSA 9')!;
  assert.equal(r.n, 3);
  assert.equal(r.rn, 1);
  assert.equal(r.rmed, 30000);
  assert.equal(r.y0, 2021);
  assert.equal(r.y1, 2026);
});
