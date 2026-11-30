/**
 * Nov 30 2026 — five data faults the UI passes reported, each fixed where the number is emitted:
 *   a  sell-through: a quarter read 0% when the only unsold rows were a non-reporting house's strays
 *   b  a repeat-sale read did not say which two periods it is measured between (Rolex Daytona: +67% header, a chart
 *      of "the last 21 points" ending at +114%)
 *   c  published row titles were cut mid-word at a fixed length
 *   d  a sub-market's top-result row carried no lot id
 *   e  a material sub-market (design-material:walnut) could match no live lot
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMarketSeries } from '../../app/lib/indices';
import { buildRepeatSaleIndex } from '../repeat-sales';
import { tryRepeatSale, buildDrillRows, buildSubMarkets } from '../sub-markets';
import { cutTitle } from '../lib/title-cut';
import { drillSlugFor, drillSlugsFor, lotInDrill } from '../../app/lib/submarkets';
import type { AuctionLot } from '../../app/types';

const lot = (o: Record<string, unknown>) => o as unknown as AuctionLot;

/* ── a · sell-through ─────────────────────────────────────────────────── */
const sale = (house: string, date: string, sold: number, unsold: number, artist = 'entertainment-memorabilia'): AuctionLot[] => [
  ...Array.from({ length: sold }, (_, i) => lot({ id: `${house}-${date}-s${i}`, artist, auctionHouse: house, saleDate: date, status: 'sold', realizedUsd: 1000 + i, priceUsd: 1000 + i })),
  ...Array.from({ length: unsold }, (_, i) => lot({ id: `${house}-${date}-u${i}`, artist, auctionHouse: house, saleDate: date, status: 'bought_in', realizedUsd: null, priceUsd: null })),
];
const stOf = (lots: AuctionLot[]) => Object.fromEntries(buildMarketSeries(lots, 'culture').sellThrough.map(p => [p.period, p]));

test('sell-through: a house-quarter under the reporting bar is out of the rate on BOTH sides — no "0% of 41"', () => {
  // culture 2016 Q2 as served: RR Auction 2,074 sold and 41 unsold (1.9%, under the 3% bar) and no other house
  const st = stOf([...sale('RR Auction', '2016-05-12', 2074, 41), ...sale("Christie's", '2016-08-20', 60, 30)]);
  assert.equal(st['2016 Q2'] ?? st['2016-Q2'], undefined, 'no reporting house that quarter: no point, not a zero');
  const q3 = st['2016 Q3'] ?? st['2016-Q3'];
  assert.deepEqual({ value: q3.value, n: q3.n }, { value: 67, n: 90 });
});

test('sell-through: strays from a non-reporting house do not dilute the houses that do report', () => {
  const st = stOf([...sale('RR Auction', '2019-02-10', 500, 8), ...sale('Bonhams', '2019-02-20', 30, 10)]);
  const p = Object.values(st)[0];
  // Bonhams 30 of 40; RR's 8 unsold (1.6%) used to be counted against RR's uncounted 500 sold: 30 of 48 = 63%
  assert.deepEqual({ value: p.value, n: p.n }, { value: 75, n: 40 });
});

test('sell-through: no series point is a zero without a sale that really sold nothing; every point has n ≥ 6', () => {
  const lots = [
    ...sale('RR Auction', '2020-02-10', 900, 12), ...sale('Goldin', '2020-05-10', 400, 0), ...sale('Wright', '2020-08-10', 0, 9, 'george-nakashima'),
    ...sale('Phillips', '2020-11-10', 45, 15), ...sale('Lelands', '2021-02-10', 300, 5),
  ];
  const pts = buildMarketSeries(lots, 'x').sellThrough;
  assert.deepEqual(pts.map(p => [p.value, p.n]), [[0, 9], [75, 60]], 'Q1 (strays), Q2 (sold-only house) and 2021 Q1 (5 of 305) have no point; the all-passed Wright sale is a true 0');
  for (const p of pts) assert.ok(p.n >= 6);
});

/* ── b · the basis of a repeat-sale change ────────────────────────────── */
function rng(seed: number) {
  let a = seed >>> 0;
  const u = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const n = () => Math.sqrt(-2 * Math.log(u() + 1e-12)) * Math.cos(2 * Math.PI * u());
  return { u, n };
}
/** `nq` quarters ending on the quarter of `now` (which is partial), +3% a quarter, the same objects resold */
function watchMarket(now: Date, nq = 26, nObj = 2500): AuctionLot[] {
  const R = rng(11);
  const qs: { y: number; q: number }[] = [];
  let y = now.getUTCFullYear(), q = Math.floor(now.getUTCMonth() / 3) + 1;
  for (let i = 0; i < nq; i++) { qs.unshift({ y, q }); if (--q === 0) { q = 4; y--; } }
  const out: AuctionLot[] = [];
  for (let o = 0; o < nObj; o++) {
    const base = 8000 * Math.exp(0.5 * R.n());
    const picks = new Set<number>(); while (picks.size < 3) picks.add(Math.floor(R.u() * nq));
    for (const qi of Array.from(picks)) {
      const last = qi === nq - 1;
      // the current quarter is partial: its sales fall in the days already past, and it prints hot
      const month = (qs[qi].q - 1) * 3 + (last ? 1 : 2), day = last ? 1 : 1 + Math.floor(R.u() * 27);
      const price = base * Math.exp(0.03 * qi) * (last ? 1.5 : 1) * Math.exp(0.06 * R.n());
      out.push(lot({ id: `w${o}-${qi}`, artist: 'rolex', title: `Daytona ref ${116500 + o}`, reference: String(116500 + o), status: 'sold', priceUsd: price, realizedUsd: price, auctionHouse: 'Phillips', saleDate: `${qs[qi].y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}` }));
    }
  }
  return out;
}

test('a published repeat-sale horizon names its two periods, and the change IS the series between them', () => {
  const now = new Date('2026-11-30T00:00:00Z');
  const r = buildRepeatSaleIndex(watchMarket(now), l => `${l.artist}|${l.reference}`, { now });
  const published = Object.entries(r.horizons).filter(([, h]) => h.publishable);
  assert.ok(published.length >= 1, 'a horizon publishes on a steady market');
  const level = Object.fromEntries(r.series.map(p => [p.period, p.value]));
  for (const [lbl, h] of published) {
    assert.ok(h.start && h.end, `${lbl} carries start / end`);
    assert.ok(Math.abs(100 * (level[h.end!] / level[h.start!] - 1) - h.changePct!) < 0.05, `${lbl}: ${h.changePct} is series[${h.end}] / series[${h.start}]`);
    assert.ok(h.end! < '2026-Q4', `${lbl} never ends on the partial current quarter`);
  }
  for (const h of Object.values(r.horizons)) if (!h.publishable) assert.equal(h.start, undefined, 'an unpublished horizon claims no basis');
  assert.equal(r.series[r.series.length - 1].period, '2026-Q4', 'the series itself runs through the partial quarter');
});

test('tryRepeatSale emits index.from / index.to in the series\' own labels; cutting the series there reproduces the header, "the last N points" does not', () => {
  const read = tryRepeatSale(watchMarket(new Date()), 'watches');
  assert.ok(read?.index, 'the read publishes');
  const { index, indexSeries } = read!;
  assert.ok(index!.from && index!.to);
  assert.match(index!.from!, /^\d{4} Q[1-4]$/); assert.match(index!.to!, /^\d{4} Q[1-4]$/);
  const at = (p: string) => indexSeries!.find(x => x.period === p);
  assert.ok(at(index!.from!) && at(index!.to!), 'both basis periods are points of the emitted series');
  assert.ok(Math.abs(100 * (at(index!.to!)!.value / at(index!.from!)!.value - 1) - index!.changePct) < 0.05);
  // the fault: a window counted in points runs past `to` onto the partial quarter and ends somewhere else
  const lastPt = indexSeries![indexSeries!.length - 1];
  assert.ok(lastPt.period > index!.to!, 'the series runs past the read\'s end');
  assert.ok(Math.abs(100 * (lastPt.value / at(index!.from!)!.value - 1) - index!.changePct) > 5, 'ending on the last point is a different number');
  // years in the horizon label = the distance between the two periods
  const yrs = parseInt(index!.horizon, 10);
  assert.equal(parseInt(index!.to!, 10) - parseInt(index!.from!, 10), yrs);
  assert.equal(index!.to!.slice(-2), index!.from!.slice(-2));
});

/* ── c · titles cut at a word ─────────────────────────────────────────── */
test('cutTitle: untouched at or under the limit; over it, a whole word and an ellipsis, never longer than the limit', () => {
  const t = 'Rolex. A fine and rare stainless steel automatic wristwatch with engine-turned guilloché dial and bracelet';
  assert.equal(cutTitle('Day-Date', 80), 'Day-Date');
  assert.equal(cutTitle(t.slice(0, 80), 80), t.slice(0, 80), 'exactly the limit is not a cut');
  const c = cutTitle(t, 80);
  assert.equal(c, 'Rolex. A fine and rare stainless steel automatic wristwatch with engine-turned…');
  assert.ok(c.length <= 80);
  // the old cut: mid-word, unmarked
  assert.equal(t.slice(0, 80), 'Rolex. A fine and rare stainless steel automatic wristwatch with engine-turned g');
  // a cut that lands exactly between two words keeps the whole head
  assert.equal(cutTitle('alpha beta gamma delta', 11), 'alpha beta…');
  assert.equal(cutTitle('alpha beta, gamma delta', 12), 'alpha beta…', 'trailing punctuation goes');
  // one long token: cut hard, still marked
  assert.equal(cutTitle('Supercalifragilisticexpialidocious', 10), 'Supercali…');
  assert.equal(cutTitle(null, 10), ''); assert.equal(cutTitle('  a   b  ', 10), 'a b');
  for (const max of [20, 44, 60, 79, 80, 90]) for (let n = 1; n < t.length; n += 7) {
    const x = cutTitle(t.slice(0, n), max);
    assert.ok(x.length <= max);
    if (n > max) { assert.ok(x.endsWith('…')); assert.ok(t.startsWith(x.slice(0, -1))); assert.ok(/[\s]/.test(t[x.length - 1]) || !/\s/.test(t.slice(0, max)), `"${x}" ends at a word`); }
  }
});

/* ── d · the top result carries its lot id ────────────────────────────── */
const daytonas = (n: number): AuctionLot[] => Array.from({ length: n }, (_, i) => lot({
  id: `phillips-day-${i}`, artist: 'rolex', subCat: 'wristwatches', drill: 'daytona', title: `Cosmograph Daytona, reference ${6239 + (i % 9)}`,
  status: 'sold', priceUsd: 20_000 + i * 10, realizedUsd: 20_000 + i * 10, saleDate: `202${4 + (i % 2)}-0${1 + (i % 9)}-15`, auctionHouse: 'Phillips',
}));

test('a drill row\'s record names its lot: id beside price, title, date and house', () => {
  const lots = daytonas(320);
  lots[77] = lot({ ...lots[77], priceUsd: 17_752_500, realizedUsd: 17_752_500, title: "Rolex 'Paul Newman' Daytona, reference 6239", id: 'phillips-NY080117-8' });
  const row = buildDrillRows(lots).watches.find(r => r.slug === 'rolex:daytona')!;
  assert.deepEqual(row.record, { usd: 17_752_500, title: "Rolex 'Paul Newman' Daytona, reference 6239", date: lots[77].saleDate, house: 'Phillips', id: 'phillips-NY080117-8' });
});

test('a maker row\'s record takes its id (and whole title) from the pool lot that is the stats record; a record the pool does not hold has none', () => {
  const lots = daytonas(40);
  const long = 'Rolex. An exceptionally fine, rare and highly important stainless steel chronograph wristwatch';
  lots[5] = lot({ ...lots[5], priceUsd: 900_000, realizedUsd: 900_000, title: long, saleDate: '2025-05-10', id: 'phillips-rec' });
  const stats = { rolex: { recordPrice: 900_000, recordTitle: cutTitle(long, 60), recordDate: '2025-05-10', recordHouse: 'Phillips' } };
  const row = Object.values(buildSubMarkets(lots, stats, {})).flat().find(r => r.slug === 'rolex')!;
  assert.deepEqual(row.record, { usd: 900_000, title: long, date: '2025-05-10', house: 'Phillips', id: 'phillips-rec' });
  // the record is older than the pool: stats' own words, no id (a wrong link is worse than none)
  const carried = { rolex: { recordPrice: 5_000_000, recordTitle: 'An earlier record', recordDate: '2017-10-26', recordHouse: 'Phillips' } };
  const row2 = Object.values(buildSubMarkets(lots, carried, {})).flat().find(r => r.slug === 'rolex')!;
  assert.deepEqual(row2.record, { usd: 5_000_000, title: 'An earlier record', date: '2017-10-26', house: 'Phillips' });
  // same price on another day is not the record lot
  const otherDay = { rolex: { recordPrice: 900_000, recordTitle: 'x', recordDate: '2019-01-01', recordHouse: 'Phillips' } };
  assert.equal(Object.values(buildSubMarkets(lots, otherDay, {})).flat().find(r => r.slug === 'rolex')!.record!.id, undefined);
});

/* ── e · a lot belongs to every drill row the build files it under ────── */
test('drillSlugsFor mirrors buildDrillRows: a walnut table is on design:tables AND design-material:walnut', () => {
  const walnut = lot({ artist: 'george-nakashima', subCat: 'tables', drill: 'walnut' });
  assert.deepEqual(drillSlugFor(walnut), { vertical: 'design', slug: 'design:tables' }, 'the home row is unchanged');
  assert.deepEqual(drillSlugsFor(walnut), ['design:tables', 'design-material:walnut']);
  assert.ok(lotInDrill(walnut, 'design-material:walnut') && lotInDrill(walnut, 'design:tables') && !lotInDrill(walnut, 'design-material:teak'));
  assert.deepEqual(drillSlugsFor(lot({ artist: 'george-nakashima', subCat: 'tables', drill: null })), ['design:tables']);
  // the same second cut exists for a culture lot with a domain (home culture:<domain>, also culture-kind:<kind>)
  assert.deepEqual(drillSlugsFor(lot({ artist: 'entertainment-memorabilia', subCat: 'autographs', drill: 'music' })), ['culture:music', 'culture-kind:autographs']);
  assert.deepEqual(drillSlugsFor(lot({ artist: 'rolex', subCat: 'wristwatches', drill: 'daytona' })), ['rolex:daytona']);
  assert.deepEqual(drillSlugsFor(lot({ artist: 'rolex', subCat: null, drill: null })), []);
  // and it agrees with what the build emits for the same lots
  const lots = Array.from({ length: 310 }, (_, i) => lot({ id: `n${i}`, artist: 'george-nakashima', subCat: 'tables', drill: 'walnut', title: 'Conoid table', status: 'sold', priceUsd: 9000 + i, realizedUsd: 9000 + i, saleDate: '2025-03-10', auctionHouse: 'Wright' }));
  const emitted = buildDrillRows(lots).design.map(r => r.slug).sort();
  assert.deepEqual(emitted, drillSlugsFor(lots[0]).slice().sort());
});
