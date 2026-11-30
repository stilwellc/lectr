/**
 * app/lib/premiums.ts — the tier-threshold sweep (Nov 29 2026 audit, item 13).
 *
 * A tiered buyer's premium is MARGINAL: rate 1 on the hammer up to the first
 * threshold, rate 2 on the part above it, and so on. So the premium-inclusive
 * price must rise with the hammer, must not jump at a threshold, and
 * hammer → all-in → hammer must come back to the same hammer.
 *
 * WHAT THE SWEEP FOUND
 *   - the ERA-DATED schedules (DATED_TIERED_PREMIUMS: Christie's, Sotheby's,
 *     every era × sale currency) hold all three properties — tests 1–3;
 *   - the UNDATED table (TIERED: Phillips and Bonhams always; Christie's and
 *     Sotheby's when a lot has no saleDate) charges the WHOLE hammer at the
 *     rate of the band it lands in. One dollar over $1M the all-in price DROPS
 *     $50k–$80k, and all-in → hammer reads the band off the all-in figure, so
 *     a $900k hammer comes back as $937k–$960k. The last test states the
 *     properties for that table.
 *   (Nov 30 2026) THE FIX IS AN ENGINE RULE, EngineFlags.premiumMarginal — a candidate first, SERVED since W35
 *     (engine-candidate run 46445597020: neutral on the holdout). With the flag on the undated table is read
 *     through allInFromHammer / hammerFromAllIn (same published rates and thresholds) and holds all three
 *     properties; with it off (every flag set before W35) the whole-hammer table replays as it was.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DATED_TIERED_PREMIUMS, DATED_PREMIUMS, tieredScheduleAt, allInFromHammer, hammerFromAllIn,
  houseAllInFactorAt, houseHammerFromAllInAt, houseAllInFactor, lotAllInFactor, lotHammerFromAllIn,
  setPremiumRules, undatedTieredSchedule, PREMIUM_MARGINAL_DEFAULT, inferHammerUsd, maxHammerFor,
} from '../../app/lib/premiums';
import { setEngineFlags, ENGINE_FLAGS_CURRENT, ENGINE_FLAGS_CANDIDATE, ENGINE_FLAGS_W34, CANDIDATE_FLAG_KEYS } from '../../app/lib/value';

const CENT = 0.01;
/** hammers around a threshold: well below, a dollar below, a cent either side, on it, a dollar above, well above */
const around = (t: number) => [t * 0.5, t - 1_000, t - 1, t - CENT, t, t + CENT, t + 1, t + 1_000, t * 1.5];

type Sched = { house: string; from: string; cur: string; rates: number[]; ceilings: number[] };
const datedSchedules = (): Sched[] => {
  const out: Sched[] = [];
  for (const house of Object.keys(DATED_TIERED_PREMIUMS)) for (const era of DATED_TIERED_PREMIUMS[house]) for (const cur of Object.keys(era.ceilings)) {
    const s = tieredScheduleAt(house, era.from, cur);
    assert.ok(s, `${house} ${era.from} ${cur}`);
    out.push({ house, from: era.from, cur, ...s! });
  }
  return out;
};

test('every dated tiered schedule is well-formed: one more rate than thresholds, thresholds ascending, rates descending and published-size', () => {
  const all = datedSchedules();
  assert.ok(all.length >= 150, `${all.length} house × era × currency schedules`);
  for (const s of all) {
    const tag = `${s.house} ${s.from} ${s.cur}`;
    assert.equal(s.rates.length, s.ceilings.length + 1, tag);
    for (let i = 1; i < s.ceilings.length; i++) assert.ok(s.ceilings[i] > s.ceilings[i - 1], `${tag}: thresholds ascend`);
    for (let i = 1; i < s.rates.length; i++) assert.ok(s.rates[i] < s.rates[i - 1], `${tag}: the rate falls with each band`);
    for (const r of s.rates) assert.ok(r >= 0.09 && r <= 0.30, `${tag}: rate ${r}`);
  }
});

test('dated tiered schedules: the premium-inclusive price rises with the hammer and is continuous at every threshold (within a cent)', () => {
  let points = 0;
  for (const s of datedSchedules()) {
    const tag = `${s.house} ${s.from} ${s.cur}`;
    for (const t of s.ceilings) {
      const hs = around(t);
      const prices = hs.map(h => allInFromHammer(h, s));
      for (let i = 1; i < hs.length; i++) assert.ok(prices[i] > prices[i - 1], `${tag}: all-in falls between hammer ${hs[i - 1]} and ${hs[i]}`);
      // a cent of hammer either side of the threshold moves the price by a cent and its premium — never a jump
      const below = allInFromHammer(t - CENT, s), at = allInFromHammer(t, s), above = allInFromHammer(t + CENT, s);
      assert.ok(at - below < 2 * CENT && above - at < 2 * CENT, `${tag}: jump at ${t} (${at - below}, ${above - at})`);
      // marginal, by hand: nothing changes for the hammer below the threshold
      const i = s.ceilings.indexOf(t);
      assert.ok(Math.abs((allInFromHammer(t + 1_000, s) - at) - 1_000 * (1 + s.rates[i + 1])) < 1e-6, `${tag}: the part above ${t} is charged at the next rate only`);
      // the blended factor the engine reads agrees with the price
      for (const h of hs) {
        assert.ok(Math.abs(houseAllInFactorAt(s.house, h, s.from, s.cur) * h - allInFromHammer(h, s)) < CENT / 2, `${tag}: factor × hammer at ${h}`);
        points++;
      }
    }
  }
  assert.ok(points > 2_000);
});

test('dated tiered schedules: hammer → all-in → hammer and all-in → hammer → all-in round-trip within a cent, both sides of every threshold', () => {
  for (const s of datedSchedules()) {
    const tag = `${s.house} ${s.from} ${s.cur}`;
    for (const t of s.ceilings) for (const h of around(t)) {
      const price = allInFromHammer(h, s);
      assert.ok(Math.abs(hammerFromAllIn(price, s) - h) < CENT, `${tag}: ${h} → ${price} → ${hammerFromAllIn(price, s)}`);
      assert.ok(Math.abs(houseHammerFromAllInAt(s.house, price, s.from, s.cur) - h) < CENT, `${tag}: house inverse at ${h}`);
      // from the price side: a price a cent either side of the threshold's price
      for (const p of [price - CENT, price + CENT]) assert.ok(Math.abs(allInFromHammer(hammerFromAllIn(p, s), s) - p) < CENT, `${tag}: price ${p}`);
    }
    // the inverse is monotonic too
    const t0 = s.ceilings[0], p0 = allInFromHammer(t0, s);
    assert.ok(hammerFromAllIn(p0 - 1, s) < hammerFromAllIn(p0, s) && hammerFromAllIn(p0, s) < hammerFromAllIn(p0 + 1, s), tag);
  }
});

test('a dated USD lot at the tiered houses is continuous through the engine entry points (lotAllInFactor / lotHammerFromAllIn)', () => {
  for (const house of Object.keys(DATED_TIERED_PREMIUMS)) for (const saleDate of ['2019-06-01', '2024-06-01', '2026-11-29']) {
    const s = tieredScheduleAt(house, saleDate, 'USD')!;
    const lot = { auctionHouse: house, saleDate };
    for (const t of s.ceilings) {
      let prev = 0;
      for (const h of around(t)) {
        const price = lotAllInFactor(lot, h) * h;
        assert.ok(price > prev, `${house} ${saleDate}: all-in falls at hammer ${h}`);
        assert.ok(Math.abs(lotHammerFromAllIn(lot, price) - h) < CENT, `${house} ${saleDate}: round trip at ${h}`);
        prev = price;
      }
    }
  }
});

test('flat and era-dated flat houses have no threshold: one factor at every hammer, exact inverse', () => {
  for (const house of ['Goldin', 'REA', 'Wright', 'Rago', 'LAMA', 'RR Auction', 'Bruun Rasmussen', 'NFL Auction', 'Some New House']) {
    for (const saleDate of [undefined, '2010-06-01', '2026-11-29']) {
      const lot = { auctionHouse: house, saleDate };
      const f = lotAllInFactor(lot, 100);
      for (const h of [999_999, 1_000_000, 1_000_001, 4_500_001, 6_000_001]) {
        assert.equal(lotAllInFactor(lot, h), f, `${house} ${saleDate}: factor at ${h}`);
        assert.ok(Math.abs(lotHammerFromAllIn(lot, h * f) - h) < CENT, `${house} ${saleDate}: round trip at ${h}`);
      }
    }
  }
  for (const house of Object.keys(DATED_PREMIUMS)) for (const [, f] of DATED_PREMIUMS[house]) assert.ok(f >= 1.15 && f <= 1.28, `${house} ${f}`);
});

// ── the open finding ─────────────────────────────────────────────────────────
// Undated TIERED table: thresholds where the band changes, per house.
const UNDATED: Record<string, number[]> = { "Sotheby's": [1_000_000, 4_500_000], "Christie's": [1_000_000, 6_000_000], Phillips: [1_000_000, 4_500_000], Bonhams: [1_000_000] };

test('the undated table really has these thresholds (so the todo below sweeps the right places)', () => {
  for (const house of Object.keys(UNDATED)) for (const t of UNDATED[house]) {
    assert.notEqual(houseAllInFactor(house, t - 1), houseAllInFactor(house, t + 1_000_000), `${house}: the rate changes somewhere above ${t}`);
  }
});

/** the todo's sweep: every problem with the undated table at its thresholds, under the premium rules in force */
function undatedProblems(): string[] {
  const problems: string[] = [];
  for (const house of Object.keys(UNDATED)) {
    const lot = { auctionHouse: house };
    const price = (h: number) => lotAllInFactor(lot, h) * h;
    for (const t of UNDATED[house]) {
      const hs = around(t);
      for (let i = 1; i < hs.length; i++) if (!(price(hs[i]) > price(hs[i - 1]))) problems.push(`${house}: all-in falls from ${price(hs[i - 1]).toFixed(2)} to ${price(hs[i]).toFixed(2)} between hammer ${hs[i - 1]} and ${hs[i]}`);
      if (Math.abs(price(t + CENT) - price(t)) > 2 * CENT) problems.push(`${house}: jump of ${(price(t + CENT) - price(t)).toFixed(2)} at ${t}`);
      for (const h of hs) {
        const back = lotHammerFromAllIn(lot, price(h));
        if (Math.abs(back - h) > CENT) problems.push(`${house}: hammer ${h} → all-in ${price(h).toFixed(2)} → hammer ${back.toFixed(2)}`);
      }
    }
  }
  return problems;
}

test('UNDATED tiered table with premiumMarginal OFF (the replay baseline, every flag set before W35): the cliff is what those engines priced with', () => {
  setPremiumRules({ marginal: false });
  try {
    const problems = undatedProblems();
    assert.ok(problems.some(p => /all-in falls/.test(p)) && problems.some(p => /→ hammer/.test(p)));
    const sothebys = (h: number) => lotAllInFactor({ auctionHouse: "Sotheby's" }, h) * h;
    assert.ok(sothebys(1_000_000) - sothebys(1_000_001) > 59_000, 'a dollar past $1M the all-in drops ~$60k');
  } finally { setPremiumRules(null); }
});

test('UNDATED tiered table AS SERVED (W35, the module default): monotonic, continuous, round-trip — no switch needed', () => {
  setPremiumRules(null); setEngineFlags(null);
  assert.deepEqual(undatedProblems(), []);
});

test('UNDATED tiered table under EngineFlags.premiumMarginal (Phillips, Bonhams, undated Christie\'s / Sotheby\'s): monotonic, continuous at each threshold, round-trip inverse', () => {
  setPremiumRules({ marginal: true });
  try {
    assert.deepEqual(undatedProblems(), []);
    for (const house of Object.keys(UNDATED)) {
      const s = undatedTieredSchedule(house)!;
      assert.deepEqual(s.ceilings, UNDATED[house], `${house}: the same published thresholds`);
      assert.equal(s.rates.length, s.ceilings.length + 1);
      const lot = { auctionHouse: house };
      // the part above a threshold is charged at the next rate only
      s.ceilings.forEach((t, i) => {
        const price = (h: number) => lotAllInFactor(lot, h) * h;
        assert.ok(Math.abs((price(t + 1_000) - price(t)) - 1_000 * (1 + s.rates[i + 1])) < 1e-6, `${house}: marginal above ${t}`);
      });
      // the sentinel's entry point (a date with no dated schedule for the house / currency) inverts the same way
      for (const h of [900_000, 1_000_001, 3_000_000, 7_000_000]) {
        const p = allInFromHammer(h, s);
        if (house === 'Phillips' || house === 'Bonhams') assert.ok(Math.abs(houseHammerFromAllInAt(house, p, '2026-06-01') - h) < CENT, `${house}: dated entry at ${h}`);
        assert.ok(Math.abs(inferHammerUsd({ auctionHouse: house, realizedUsd: p }) - h) < CENT, `${house}: inferHammerUsd at ${h}`);
        assert.equal(maxHammerFor(p + CENT, lot), h, `${house}: max bid for an all-in of ${p}`);
      }
    }
  } finally { setPremiumRules(null); }
});

test('premiumMarginal changes NOTHING at or under the first threshold, for a flat house, a stamped premium or a dated Christie\'s / Sotheby\'s lot', () => {
  const lots = [
    { auctionHouse: 'Phillips' }, { auctionHouse: 'Bonhams' }, { auctionHouse: "Christie's" }, { auctionHouse: "Sotheby's" },
    { auctionHouse: 'Goldin' }, { auctionHouse: 'REA', saleDate: '2026-11-01' }, { auctionHouse: 'Wright', saleDate: '2026-11-01' }, { auctionHouse: null },
  ];
  const big = [
    { auctionHouse: "Christie's", saleDate: '2026-11-01' }, { auctionHouse: "Sotheby's", saleDate: '2019-06-01' },
    { auctionHouse: 'Phillips', buyerPremiumPct: 26 }, { auctionHouse: 'Goldin' }, { auctionHouse: 'Some New House' },
  ];
  const read = () => [
    ...lots.flatMap(l => [0, 50, 4_999.5, 250_000, 999_999, 1_000_000].flatMap(h => [lotAllInFactor(l, h), lotHammerFromAllIn(l, h), maxHammerFor(h, l), houseAllInFactor(l.auctionHouse, h)])),
    ...big.flatMap(l => [500, 1_000_001, 5_000_000, 20_000_000].flatMap(h => [lotAllInFactor(l, h), lotHammerFromAllIn(l, h), inferHammerUsd({ ...l, realizedUsd: h })])),
  ];
  setPremiumRules({ marginal: false });
  const wholeHammer = read();
  setPremiumRules({ marginal: true });
  try { assert.deepEqual(read(), wholeHammer); } finally { setPremiumRules(null); }
});

test('the engine flag switches the premium rule, and the served set and the module default agree (W35: both on)', () => {
  assert.equal(!!ENGINE_FLAGS_CURRENT.premiumMarginal, PREMIUM_MARGINAL_DEFAULT, 'the flag in CURRENT and PREMIUM_MARGINAL_DEFAULT move together (UI modules read premiums without the engine)');
  assert.equal(PREMIUM_MARGINAL_DEFAULT, true);
  const phillips2m = () => lotAllInFactor({ auctionHouse: 'Phillips' }, 2_000_000) * 2_000_000;
  try {
    setEngineFlags(null);
    assert.equal(Math.round(phillips2m()), 1_270_000 + 1_210_000, 'served: 27% on the first $1M, 21% on the second');
    setEngineFlags({ ...ENGINE_FLAGS_CURRENT, premiumMarginal: false });
    assert.equal(Math.round(phillips2m()), 2_420_000, 'whole-hammer 21%');
    setEngineFlags(ENGINE_FLAGS_W34);
    assert.equal(Math.round(phillips2m()), 2_420_000, 'W34 replays its own table');
  } finally { setEngineFlags(null); }
  assert.equal(Math.round(phillips2m()), 1_270_000 + 1_210_000);
  assert.ok(CANDIDATE_FLAG_KEYS.some(k => k.key === 'premiumMarginal'), 'stays listed for the harness');
  assert.deepEqual({ ...ENGINE_FLAGS_CANDIDATE, version: '' }, { ...ENGINE_FLAGS_CURRENT, version: '' }, 'nothing pending');
});
