/**
 * restamp-sim.ts — THE BOOK AS THE SERVED ENGINE WOULD RE-STAMP IT, without the corpus (Nov 30 2026, W35).
 *
 * The nightly's pre-publish gate runs the data-backed tests on a book stamped by the engine being shipped; the local
 * book was stamped by the one before. This applies the served flag set's STAMP-LEVEL rules to every valued lot of
 * public/data/ray/upcoming.json and writes the result to --out (a copy of the ray directory: upcoming.json rewritten,
 * every other file linked), so the invariant tests can be run against it:
 *   lowConfGap / flagMinEst   the 'below' reads those rules withdraw (signal = null, abstain as the engine stamps it)
 *   bidPassed                 floorAtBid under the served flags
 *   premiumMarginal           a lot on the undated tiered table whose stamp was made under the whole-hammer rule:
 *                             the hammer fields (buyerFields) and the flag / comp ratios re-read through the served
 *                             inverse
 * then engineVersion and lot.signal = engineFlagOf(lot), as build-market stamps them. Pools are NOT re-formed (that
 * needs the corpus): a pool rule's effect is not in this book. Writes nothing under the repo.
 *
 * Run: npx tsx scripts/oneoff/qa/restamp-sim.ts --out /tmp/ray-w35
 *      then point public/data at the parent of --out's `ray` and run CI_REQUIRE_DATA=1 npm test
 */
import * as fs from 'fs';
import * as path from 'path';
import type { AuctionLot } from '../../../app/types';
import { ENGINE_FLAGS_CURRENT, FLAG_MIN_EST, LOW_CONF_GAP, buyerFields, floorAtBid, setEngineFlags, estKindOf, type ValueResult } from '../../../app/lib/value';
import { engineFlagOf } from '../../../app/lib/comps';
import { stampIsMarginal, stampHammerFromAllIn, lotHammerFromAllIn, undatedTieredSchedule, DATED_TIERED_PREMIUMS } from '../../../app/lib/premiums';

const arg = (n: string): string | null => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] ?? null : null; };
const OUT = arg('out'); if (!OUT) throw new Error('--out <dir> (outside the repo)');
const SRC = path.join(process.cwd(), 'public', 'data', 'ray');
const F = ENGINE_FLAGS_CURRENT;
setEngineFlags(null);

const book = JSON.parse(fs.readFileSync(path.join(SRC, 'upcoming.json'), 'utf8')) as { generatedAt: string; lots: AuctionLot[] };
const now = Date.parse(book.generatedAt) || Date.now();
type V = ValueResult & { abstain?: string | null };
const estMid = (l: AuctionLot) => { const lo = (l as { estLowUsd?: number }).estLowUsd || l.estimateLow || 0, hi = (l as { estHighUsd?: number }).estHighUsd || l.estimateHigh || 0; return lo && hi ? (lo + hi) / 2 : lo || hi; };
const isBelow = (v: V) => !!v.signal && v.signal.label.startsWith('below');
const flagged = (ls: AuctionLot[]) => ls.filter(l => l.signal && l.signal.label === 'Below Market').length;
const tally: Record<string, number> = { valued: 0, small: 0, thinGap: 0, bidPassed: 0, premium: 0 };
const moved: string[] = [];
const before = flagged(book.lots);

for (const lot of book.lots) {
  let v = lot.value as V | null | undefined;
  if (!v) continue;
  tally.valued++;
  const from = v.engineVersion;
  // premiumMarginal: only a lot that reads the undated tiered table, stamped under the other rule
  const undated = !!undatedTieredSchedule(lot.auctionHouse) && !(lot.saleDate && DATED_TIERED_PREMIUMS[lot.auctionHouse]) && !((lot.buyerPremiumPct || 0) > 0);
  // (the two rules agree on every amount at or under the first threshold: a stamp with none over it is left alone)
  const over = Math.max(v.compValueUsd || 0, v.high || 0, v.compMedianUsd || 0) > (undatedTieredSchedule(lot.auctionHouse)?.ceilings[0] ?? Infinity);
  if (F.premiumMarginal && undated && over && !stampIsMarginal(from)) {
    const hOld = (x: number) => stampHammerFromAllIn(from, lot, x), hNew = (x: number) => lotHammerFromAllIn(lot, x);
    const med = v.compMedianUsd || 0;
    const k = med > 0 && hOld(med) > 0 ? hNew(med) / hOld(med) : 1;
    // the max bid's all-in under the rule that stamped it (one factor for every figure of the stamp)
    const mbAllIn = v.maxBidUsd && v.premiumFactor ? v.maxBidUsd * v.premiumFactor : null;
    const bf = buyerFields(lot, v.compValueUsd, v.low, v.high, mbAllIn);
    const next = { ...v, ...bf, ...(v.flagRatio != null ? { flagRatio: Math.round(v.flagRatio * k * 1000) / 1000 } : {}), ...(v.compRatio != null ? { compRatio: v.compRatio * k } : {}) } as V;
    if (next.expectedHammerUsd !== v.expectedHammerUsd || next.flagRatio !== v.flagRatio || next.maxBidUsd !== v.maxBidUsd) {
      tally.premium++;
      moved.push(`${lot.id}: hammer ${v.expectedHammerUsd} → ${next.expectedHammerUsd} · max bid ${v.maxBidUsd} → ${next.maxBidUsd} · factor ${v.premiumFactor} → ${next.premiumFactor} · ratio ${v.flagRatio} → ${next.flagRatio}`);
    }
    v = next;
  }
  if (isBelow(v)) {
    const kind = estKindOf((lot as { estLowUsd?: number }).estLowUsd ?? lot.estimateLow, (lot as { estHighUsd?: number }).estHighUsd ?? lot.estimateHigh);
    if (F.flagMinEst && estMid(lot) > 0 && estMid(lot) < FLAG_MIN_EST.usd) { v = { ...v, signal: null, abstain: 'flag:small' } as V; tally.small++; }
    else if (F.lowConfGap && v.confidence === 'low' && (v.flagRatio ?? 99) < LOW_CONF_GAP.fr && (kind === 'p' ? LOW_CONF_GAP.point : LOW_CONF_GAP.band)) { v = { ...v, signal: null, abstain: 'flag:thin-gap' } as V; tally.thinGap++; }
  }
  v = { ...v, engineVersion: F.version } as V;
  lot.value = v as AuctionLot['value'];
  const wasBelow = isBelow(v);
  const floored = floorAtBid(v as ValueResult, lot, now) as V;
  if (wasBelow && !isBelow(floored)) tally.bidPassed++;
  lot.value = floored as AuctionLot['value'];
  // the build's stamp: the engine's flag, or null (never absent — a slice with an unstamped lot is dropped)
  (lot as { signal?: unknown }).signal = engineFlagOf(lot);
}

fs.mkdirSync(path.join(OUT, 'ray'), { recursive: true });
for (const name of fs.readdirSync(SRC)) {
  const to = path.join(OUT, 'ray', name);
  try { fs.rmSync(to, { recursive: true, force: true }); } catch { /* first run */ }
  if (name === 'upcoming.json') fs.writeFileSync(to, JSON.stringify(book));
  else fs.symlinkSync(fs.realpathSync(path.join(SRC, name)), to);
}
console.log(`[restamp] ${book.lots.length} lots · ${tally.valued} valued · engine ${F.version}`);
console.log(`[restamp] below flags ${before} → ${flagged(book.lots)} (small asks −${tally.small} · thin gap −${tally.thinGap} · bid passed −${tally.bidPassed})`);
console.log(`[restamp] premium figures moved on ${tally.premium} lot(s)`);
for (const m of moved) console.log(`  ${m}`);
console.log(`[restamp] wrote ${path.join(OUT, 'ray')}`);
