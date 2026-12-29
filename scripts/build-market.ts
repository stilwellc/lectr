/**
 * build-market.ts — the engine's build pass. Runs the value + index engines
 * over the full corpus and emits:
 *   - data/corpus/*.json.gz          : stamps `value` on upcoming lots +
 *                                       `repeatSaleGroupId` on physical groups
 *   - public/data/ray/market.json    : the market dashboards (per-market series)
 *   - public/data/ray/upcoming.json  : re-stamps upcoming lots' `value` for the
 *                                       eager client payload (via build-upcoming)
 *
 * Deterministic, build-time only. The client ships precomputed results.
 *
 * Run: npx tsx scripts/build-market.ts   (after a crawl / migrate)
 */
import * as fs from 'fs';
import { hasConditionFlag } from '../app/lib/condition';
import * as path from 'path';
import type { AuctionLot } from '../app/types';
import { ARTISTS, ARTIST_LABEL } from '../app/constants';
import { buildIdf, buildVectors, type IdfTable } from '../app/lib/similarity';
import { groupRepeatSales, repeatSaleEligible, withVectors } from './lib/repeat-sale';
import { buildMakerIndicesParallel } from './lib/maker-pool';
import { buildCompCandidateIndex, compCandidates, type CompCandidateIndex, resolveComps, estimateValueEx, setCalibration, setTimeIndex, setHouseBias, setEngineFlags, getEngineFlags, noEstGateOf, buyerFields, vsBidRead, floorAtBid, pullTowardBid, isNewReleaseCard, vsBidLive, VSBID_WINDOW_DAYS, quantile, knownKey, compAllInUsd, ENGINE_VERSION, ENGINE_FLAGS_CANDIDATE, CARD_THIN, type ValueResult, type AbstainReason, type EngineFlags } from '../app/lib/value';
import { fitCardCalibration, cardGate, CARD_GATE, CARD_BAND_WIDE_Q, type CardResidual, type CardCalibration } from '../app/lib/cards-gate';
import { inferHammerUsd } from '../app/lib/premiums';
import { playerRowTag } from '../app/lib/player-rows';
import { pokemonKey } from './sub-markets';
import { mergeCardExtract, pokemonKeyFromExtract, llmConditionFlag, sameObjectFilter, flushExtractQueue } from './lib/extract/apply';
import { buildMarketSeries, buildTimeIndex, buildHouseBias, type MarketSeries } from '../app/lib/indices';
import { median as statsMedian, weightedMedian } from '../app/lib/stats';
import { isCompExcluded } from '../app/lib/comps';
import { enginePoolOf } from '../app/lib/engine-pool';
import { fitCloseCurve } from './build-market-curve';
import { appendValueTape } from './build-market-tape';
import { buildHedonicIndex, buildComposite, type HedonicResult, type MakerIndexResult, type CompositeInput } from './hedonic-index';
import { buildSubMarkets, buildDrillRows, buildVerticalRepeatSale } from './sub-markets';
import { cutTitle } from './lib/title-cut';
/** refs.json / players.json row titles: a whole-word cut that stays UNDER the 80 the client treats as "the build
 *  truncated this" (RefPage closes any 80-character title again) */
const REF_TITLE_MAX = 79;
import { fitGradeLadder } from './lib/grade-ladder';
import { markPhase } from './lib/mem-trace';
import { servedLastCrawl } from './lib/served-stamp';
import { taxonOf } from '../app/lib/taxonomy';
import { refLineOf } from '../app/lib/watch-ref';
import { sportOf, overEstimatePct } from '../app/utils';
import { sportLabelOfDrill } from '../app/lib/submarkets';
import type { MarketAnalytics } from '../app/types';
import { CARD_WINDOW_Y, CARD_SINGLE_Y, CARD_HL_Y, cardRecordStamp } from '../app/lib/card-record';
import { ladderRungs } from './lib/card-rungs';
import { settledScopeOf, settledCut, settledTargets, settledValueOf, gradeSettled, cohortRatios, snapshotSettled, settledOrder, carrySettled, loadSettledReads, saveSettledReads, mergeSettledReads, type SettledScope } from './lib/settled-appraisal';
import { eraFromYears, cardYear } from '../app/lib/player-era';

// Build-time distribution aggregates over the FULL corpus for a market's lots,
// so the analytics charts (Top sales, Price distribution, Sport/Category
// breakdown) read the true 433k-sold picture instead of iterating the ~38k
// slim/sample client payload (which garbles the sports/cards vertical).
const PRICE_RANGES: [string, number, number][] = [
  ['$0–1K', 0, 1_000], ['$1K–5K', 1_000, 5_000], ['$5K–25K', 5_000, 25_000],
  ['$25K–100K', 25_000, 100_000], ['$100K–500K', 100_000, 500_000], ['$500K+', 500_000, Infinity],
];
function marketAnalytics(lots: AuctionLot[]): MarketAnalytics {
  const sold = lots.filter(l => l.status === 'sold' && (l.priceUsd || 0) > 0);
  const topSales = sold.slice().sort((a, b) => (b.priceUsd || 0) - (a.priceUsd || 0)).slice(0, 20).map(l => ({
    id: String(l.id), artist: l.artist, title: l.title || '', priceUsd: l.priceUsd || 0,
    url: l.url || '', auctionHouse: l.auctionHouse || '', saleDate: l.saleDate || '',
    sport: (l as AuctionLot & { sport?: string }).sport ?? null, overEst: overEstimatePct(l),
  }));
  const priceBuckets = PRICE_RANGES.map(([label, min, max]) => {
    const m = sold.filter(l => l.priceUsd! >= min && l.priceUsd! < max);
    return { label, count: m.length, totalValue: m.reduce((s, l) => s + (l.priceUsd || 0), 0) };
  });
  const sMap: Record<string, { count: number; totalValue: number }> = {};
  for (const l of sold) {
    const sp = (l as AuctionLot & { sport?: string }).sport ?? 'Other';
    (sMap[sp] || (sMap[sp] = { count: 0, totalValue: 0 })).count++;
    sMap[sp].totalValue += l.priceUsd || 0;
  }
  const sportBreakdown = Object.entries(sMap).map(([sport, d]) => ({ sport, ...d })).sort((a, b) => b.totalValue - a.totalValue);
  const cMap: Record<string, { revenue: number; count: number; soldCount: number }> = {};
  for (const l of lots) {
    const cat = l.category || 'unknown';
    (cMap[cat] || (cMap[cat] = { revenue: 0, count: 0, soldCount: 0 })).count++;
    if (l.status === 'sold' && (l.priceUsd || 0) > 0) { cMap[cat].revenue += l.priceUsd || 0; cMap[cat].soldCount++; }
  }
  const categoryBreakdown = Object.entries(cMap).filter(([c]) => c !== 'unknown')
    .map(([categoryKey, d]) => ({ categoryKey, ...d })).sort((a, b) => b.revenue - a.revenue);
  return { topSales, priceBuckets, sportBreakdown, categoryBreakdown };
}

const CORPUS = path.join(process.cwd(), 'data', 'corpus');
const SERVED = path.join(process.cwd(), 'public', 'data', 'ray');

// Derived from ARTISTS — the single source of truth for the roster. A private
// hardcoded copy here once dropped science-tech from every market-level
// aggregate (markets/hedonic/houseCal/seasonality) while the ARTISTS-driven
// maps (subMarkets, drills, stats) kept it — the two surfaces disagreed.
const MARKETS: Record<string, string[]> = {};
for (const a of ARTISTS) (MARKETS[a.market] ||= []).push(a.slug);
/** card tier recency (Sep 27): pools keep sales ≤ CARD_WINDOW_Y old; a lone
 *  exact sale counts only when ≤ CARD_SINGLE_Y; weights halve every CARD_HL_Y */
// (W17) CARD_WINDOW_Y / CARD_SINGLE_Y / CARD_HL_Y live in app/lib/card-record
// — one source with the page's "in the last year" labels
/** tier 2 (grade-adjusted) prices from rungs at most this many grades from the
 *  card's own (Oct 5 2026 — see the tier's note in priceCard) */
const CARD_GA_MAX_STEP = 0.5;
/** Card tiers that never publish, whatever their gate cell reads (Oct 5 2026).
 *  grade-adj: the neighbour-rung pricer clears the bar on its point-in-time
 *  record (trailing 365d: medium 48.5%, low 46.5% within ±30%) but NOT on the
 *  live forward test — the Sep 14 book re-served, graded on sales to Oct 5:
 *  the 86 values the gate would have published landed 35.7% (medium, n28) /
 *  39.7% (low, n58) within ±30%, bias 0.75–0.89 (the tier's 120-day bias
 *  correction, ×1.146, pushed them high). It keeps abstaining until its own
 *  forward record (value tape) clears the bar; the record keeps scoring it. */
const CARD_TIER_HOLD = new Set<string>(['grade-adj']);
const MARKET_BY_SLUG: Record<string, string> = {};
for (const [mkt, slugs] of Object.entries(MARKETS)) for (const s of slugs) MARKET_BY_SLUG[s] = mkt;

/** Options for the build (defaults = the production nightly). `evalOnly` +
 *  `lots` + `nowMs` are the point-in-time evaluation seam: value a supplied
 *  corpus as of a past day and return it WITHOUT writing any artifact
 *  (scripts/oneoff/qa harnesses re-score the live snapshots through this). */
export interface MarketBuildOpts {
  lots?: AuctionLot[];
  nowMs?: number;
  evalOnly?: boolean;
  /** calibration block to load instead of served backtest.json */
  calibration?: Record<string, unknown> | null;
  /** evalOnly: value only these upcoming lot ids (the scored targets) */
  onlyIds?: Set<string>;
  /** ablation: skip the comp time-adjustment */
  noTimeAdjust?: boolean;
  /** (W31) THE SETTLED APPRAISAL pass over the served sold rows
   *  (scripts/lib/settled-appraisal): undefined = the nightly's env scope
   *  (RAY_SETTLED_MONTHS / RAY_SETTLED_BUDGET_S; disabled under evalOnly),
   *  null = off, a scope = run it (the measurement harness) */
  settled?: SettledScope | null;
}

function readGz(f: string): AuctionLot[] {
  // buffer-safe NDJSON read — the sold-archive exceeds V8's max string length
  const { readGzRows } = require('./corpus-io');
  return readGzRows(path.join(CORPUS, f + '.gz')) as AuctionLot[];
}

/** THE CANDIDATE'S VALUE AS IT WOULD BE SERVED (Nov 30 2026) — the shadow row of the value tape. The shadow used to
 *  price the SERVED engine's comps under the candidate's flags and stop there, so a candidate rule that changes what
 *  may sit in a pool (W33 lot shape, W34 formClasses2) or that acts where a live bid meets the value (W34 bidPassed)
 *  never showed on the tape. Now the candidate forms its own pool from the same admissible roster and its value goes
 *  through the publish path's bid steps (pullTowardBid, floorAtBid). The lot is never touched: the bid steps read a
 *  detached copy of its bid fields (floorAtBid withdraws a stamped signal from the object it is handed). The engine
 *  flags in force are restored on the way out. */
export function shadowValueOf(
  lot: AuctionLot & { _v?: Record<string, number> }, admitted: (AuctionLot & { _v?: Record<string, number> })[], tbl: IdfTable,
  today: string, nowMs: number, flags: EngineFlags = ENGINE_FLAGS_CANDIDATE,
): ValueResult | null {
  const served = getEngineFlags();
  setEngineFlags(flags);
  try {
    const sv = estimateValueEx(lot, resolveComps(lot, admitted, tbl, today), tbl).value;
    if (!sv) return null;
    const lw = lot as AuctionLot & { saleDateTime?: string | null; buyerPremiumPct?: number | null };
    if (!((lw.currentBid || 0) > 0)) return sv;
    const bidLot = { currentBid: lw.currentBid, auctionHouse: lw.auctionHouse, buyerPremiumPct: lw.buyerPremiumPct, saleDate: lw.saleDate, saleDateTime: lw.saleDateTime };
    return floorAtBid(pullTowardBid(sv, bidLot), bidLot, nowMs);
  } finally { setEngineFlags(served); }
}
/** (Oct 6 2026, wave 3) The served backtest summary whose calibration is on
 *  the ENGINE's basis (backtest-core.engineBasis): `bt` itself when its
 *  calibration.basis matches (a legacy calibration carries none = all-in);
 *  else the calibration re-fit from the backtest state with the hammer fields
 *  rehydrated from `lots`; else `{ calibration: null }` (uncalibrated) —
 *  never a wrong-basis one. */
export function calibrationOnEngineBasis<T extends { calibration?: Record<string, unknown> | null; engineVersion?: string; generatedAt?: string }>(
  bt: T, lots: AuctionLot[], stateFile?: string,
): T | { calibration: Record<string, unknown> | null; generatedAt: string; engineVersion: string } {
  const core = require('./backtest-core') as typeof import('./backtest-core');
  const want = core.engineBasis();
  const have = bt?.calibration ? ((bt.calibration as { basis?: string }).basis || 'all-in') : null;
  if (!bt?.calibration || have === want) return bt;
  console.warn(`[market] calibration REFUSED: basis ${have} ≠ engine basis ${want} (engine ${bt.engineVersion || 'legacy'}, generatedAt ${bt.generatedAt}) — re-fitting from the backtest state`);
  try {
    const bb = require('./build-backtest') as typeof import('./build-backtest');
    const st = bb.readStateFile(stateFile || bb.STATE_FILE);
    if (st) {
      core.rehydrateFromCorpus(st, lots as never, m => console.log(m));
      const out = core.summarizeState(st, new Date().toISOString().slice(0, 10));
      if (out.calibration.basis === want) {
        console.log(`[market] calibration re-fit on the ${want} basis from the backtest state (${out.calibration.n} rows)`);
        return { calibration: out.calibration as unknown as Record<string, unknown>, generatedAt: `state-refit ${out.generatedAt}`, engineVersion: out.engineVersion };
      }
      console.warn(`[market] state re-fit is still on ${out.calibration.basis} — running uncalibrated`);
    } else console.warn('[market] no backtest state to re-fit from — running uncalibrated');
  } catch (e) { console.warn('[market] calibration re-fit failed — running uncalibrated:', (e as Error).message); }
  return { calibration: null, generatedAt: 'refused', engineVersion: 'none' };
}

async function runMarketEngine(opts: MarketBuildOpts): Promise<AuctionLot[]> {
  const t0 = Date.now();
  // the valuation clock — Date.now() for the nightly; a past day for the
  // point-in-time evaluation seam (every window/decay below reads NOW_MS)
  const NOW_MS = opts.nowMs ?? Date.now();
  const TODAY = new Date(NOW_MS).toISOString().slice(0, 10);
  // (W31) the settled-appraisal scope: the harness passes one; the nightly
  // reads the env; the point-in-time eval seam never runs it
  const SETTLED: SettledScope | null = opts.settled !== undefined ? opts.settled : (opts.evalOnly ? null : settledScopeOf(process.env));
  let all: AuctionLot[];
  if (opts.lots) all = opts.lots;
  else {
    console.log('[market] reading corpus…');
    const lots = readGz('lots.json');
    const archive = readGz('sold-archive.json');
    all = lots.concat(archive);
  }

  // ── corpus-hygiene normalization (idempotent) ──
  // Fix defects already baked into the corpus BEFORE any market/hedonic/stats is
  // built: null mis-parsed future years, reroute blue-chip-art / watch lots that
  // were swept into the science slugs, and back-fill missing watch references.
  // Runs here so a standalone build-market applies them too; the nightly runs the
  // same pass in assemble.ts (which persists the fixes into the corpus gz).
  const { normalizeCorpus } = require('./lib/corpus-normalize');
  normalizeCorpus(all, { now: new Date(NOW_MS) });
  // (W16, Oct 11 2026) THE LOT-ID ALIAS MAP — every id a collapsed lot was
  // also carried under (normalize stamps `idAliases` on the one row it keeps:
  // Christie's object-id twins) → the canonical id. Read by the /lot route,
  // and by sync-lots-db (stale twin rows leave the Supabase table).
  if (!opts.evalOnly) {
    const { aliasMapOf } = require('./lib/id-aliases') as typeof import('./lib/id-aliases');
    const aliases = aliasMapOf(all as never);
    fs.mkdirSync(SERVED, { recursive: true });
    fs.writeFileSync(path.join(SERVED, 'id-aliases.json'), JSON.stringify({ generatedAt: new Date(NOW_MS).toISOString().slice(0, 10), aliases }));
    console.log(`[market] id-aliases.json: ${Object.keys(aliases).length} alias ids`);
  }

  // load the auto-calibration the previous backtest emitted (per-market
  // beatRate relevel + conformal band multipliers) — displayed figures only,
  // never the signal label, so there is no feedback loop into the record.
  try {
    let bt = opts.calibration !== undefined
      ? { calibration: opts.calibration, generatedAt: 'supplied', engineVersion: 'supplied' }
      : JSON.parse(fs.readFileSync(path.join(SERVED, 'backtest.json'), 'utf8'));
    // (Oct 6, wave 3) THE BASIS GATE: odds fit on the all-in realized must
    // never be read at the hammer engine's thresholds. A served calibration
    // whose basis is not the engine's (a legacy one carries none = all-in) is
    // refused; the newest correct one is re-fit from the backtest state with
    // the hammer fields rehydrated from this corpus (no replay). Nothing
    // correct → uncalibrated, never the wrong-basis odds.
    if (opts.calibration === undefined) bt = calibrationOnEngineBasis(bt, all);
    const cal = bt.calibration as (Record<string, unknown> & { beatRate?: { global?: unknown }; n?: number; bandByMarket?: object; blend?: { w?: Record<string, number> }; bias?: object; valueBand?: object }) | null;
    if (cal?.beatRate?.global) {
      // carries beatRate + band + bandByMarket + mdape (P1-2/P2) + the Sep 27
      // published-value layer (blend / bias / valueBand) — the engine reads
      // per-market bands, demotes tiers whose MdAPE runs hot, blends estimate
      // lots and bias-corrects no-estimate lots
      setCalibration({ ...(cal as unknown as import('../app/lib/value').EngineCalibration), marketBySlug: MARKET_BY_SLUG });
      console.log(`[market] calibration loaded (n=${cal.n}, generatedAt ${bt.generatedAt}, engine ${bt.engineVersion || 'legacy'}, per-market bands: ${Object.keys(cal.bandByMarket || {}).join(',') || 'none'}, blend: ${cal.blend ? JSON.stringify(cal.blend.w) : 'uncalibrated'}, no-estimate bias: ${cal.bias ? Object.keys(cal.bias).join(',') || 'none' : 'none'}, value bands: ${cal.valueBand ? 'yes' : 'legacy'})`);
    } else setCalibration(null);
  } catch { setCalibration(null); /* no backtest yet — hardcoded fallbacks apply */ }

  // (Nov 29 2026) last night's settled reads, taken BEFORE the clear below: a
  // row tonight's pass does not reach (budget hit, or the pass threw) keeps
  // its last read instead of shipping with none, and the pass reads the
  // stalest rows first (lib/settled-appraisal: snapshotSettled / settledOrder
  // / carrySettled). References only — no value object is copied.
  const priorSettled = SETTLED ? snapshotSettled(all as never) : new Map<string, never>();
  // (Dec 29 2026) …and from their own file: a corpus rebuilt from the crawl
  // segments carries no stamps (lib/settled-appraisal: THE READS FILE)
  if (SETTLED && !opts.evalOnly) {
    try {
      mergeSettledReads(priorSettled as never, loadSettledReads());
      console.log(`[market] settled reads: ${priorSettled.size} prior reads loaded`);
    } catch (e) { console.log(`::warning title=settled reads unreadable::${(e as Error).message} — tonight's pass starts without last night's reads`); }
  }
  // clear any prior stamps so a re-run is idempotent (never inherits a looser
  // pass's groups)
  for (const l of all) { const t = l as AuctionLot & { repeatSaleGroupId?: unknown; value?: unknown; abstain?: unknown }; delete t.repeatSaleGroupId; delete t.value; delete t.abstain; }
  // (W31) last night's settled stamps too — cleared to undefined (never
  // `delete`d: a deleted key drops the row to V8 dictionary mode, and ~70k
  // sold rows carry one). JSON.stringify and slimForClient skip undefined.
  for (const l of all) { const t = l as AuctionLot & { valueAsOf?: unknown; settledReadOn?: unknown }; if (t.valueAsOf !== undefined) t.valueAsOf = undefined; if (t.settledReadOn !== undefined) t.settledReadOn = undefined; }

  // COVERAGE FLOOR baseline (P1-8): the prior build's valued-upcoming counts,
  // read BEFORE market.json is overwritten below.
  let prevCoverage: { valuedUpcoming?: number; upcoming?: number } | null = null;
  try { prevCoverage = JSON.parse(fs.readFileSync(path.join(SERVED, 'market.json'), 'utf8')).coverage || null; } catch { /* first build */ }

  // Sport cards are a DATA asset, not an engine-valued vertical: 348k of them
  // would make the valuation pool (per live lot) and the repeat-sale grouping
  // explode, and a mass-produced card is not a unique object (title similarity
  // would falsely group different copies). They stay in the CORPUS (written
  // below) but never enter the engine — no value, no comps, no repeat-sale.
  //
  // The Sotheby's Algolia discovery backfill (source:'sothebys-algolia', ~370k
  // net-new sold lots) rides the SAME exclusion for the SAME reason: the memory
  // notes flag repeat-sale + per-lot valuation as ~96% of build time, exploding
  // with pool size, and these lots carry only THIN metadata (title/fullText —
  // no dimensions/reference/edition) so they'd add enormous cost with weak
  // physical-match signal. Like cards, they stay in `all` (so they feed
  // stats.json / market series / records / the sold archive) but never enter
  // the engine pool — no value, no comps, no repeat-sale grouping.
  // Pokémon (the culture TCG slug) rides the SAME exclusion: mass-produced
  // cards, 40k+ sold rows — data asset, never engine-valued.
  const CARDS = 'sports-cards';
  const POKEMON = 'pokemon';
  // graded-cards (the expansion houses' 165k card rows) rides the same
  // exclusion: mass-produced, now tokenized by the audit heal — without this
  // it would enter the O(pool²) passes the moment titleTokens exist.
  const EXP_CARDS = 'graded-cards';
  const engineAll = all.filter(l =>
    l.artist !== CARDS &&
    l.artist !== POKEMON &&
    l.artist !== EXP_CARDS &&
    (l as AuctionLot & { source?: string }).source !== 'sothebys-algolia');

  // compExclude (data contract): junk prices / duplicate listings never comp
  const sold = engineAll.filter(l => l.status === 'sold' && (l.realizedUsd || 0) > 0 && l.saleDate && l.titleTokens && l.titleTokens.length && !isCompExcluded(l));
  const tbl = buildIdf(sold);
  // THE TIME INDEX (Sep 27): each comp is carried to today by its market's
  // point-in-time cohort index before the median (value.timeFactor) — built
  // from sales known before today only, so the live book and the backtest
  // replay adjust comps by the same construction.
  setTimeIndex(opts.noTimeAdjust ? null : buildTimeIndex(all, MARKET_BY_SLUG, TODAY));
  // THE HOUSE-BIAS INDEX (Oct 3): each house × market's estimate habit, from
  // the engine population's sales known before today — the Flags read comps
  // against the house-adjusted estimate (value.houseFactorOf); built the same
  // way the backtest replay builds it per quarter
  setHouseBias(buildHouseBias(engineAll, MARKET_BY_SLUG, TODAY));
  // SHADOW (RAY_ENGINE_CANDIDATE=1): the candidate engine valued alongside the
  // served one — its values go ONLY to the value tape (shadow rows, the
  // candidate's version), never onto a lot
  const SHADOW = process.env.RAY_ENGINE_CANDIDATE === '1';
  const shadowValues = new Map<string, { compValueUsd: number; low: number; high: number; confidence: string; basis?: string; signal?: { label: string } | null; expectedHammerUsd?: number; maxBidUsd?: number }>();
  buildVectors(engineAll, tbl);    // attach _v to every engine lot (upcoming need it too)
  const soldSorted = sold.slice().sort((a, b) => a.saleDate < b.saleDate ? -1 : 1);
  const soldPos = new Map(soldSorted.map((l, i) => [l.id, i]));
  console.log(`[market] ${all.length} lots · ${sold.length} priced sold · vocab ${Object.keys(tbl.df).length}`);

  // bucket the FULL corpus by artist ONCE (order preserved from `all`) so the
  // per-SLUG series below (maker indices, per-maker mini-series, the corpus-only
  // stats rows) read their lots in O(1) instead of rescanning all ~507k lots per
  // maker (~40 makers × 507k = ~20M ops). Map push preserves `all` order, so each
  // bucket is identical to the old single-slug `all.filter` output → every
  // downstream aggregate is byte-for-byte the same. Mirrors assemble.ts's
  // group-by pass. (The few MULTI-slug market filters keep their gated single
  // pass over `all` so a market's lots stay in `all`-ORDER — a stable price-sort
  // in marketAnalytics.topSales tie-breaks on it.)
  const allByArtist = new Map<string, AuctionLot[]>();
  for (const l of all) { const a = allByArtist.get(l.artist); if (a) a.push(l); else allByArtist.set(l.artist, [l]); }
  const lotsForSlug = (slug: string): AuctionLot[] => allByArtist.get(slug) || [];

  // pre-parse each lot's saleDate → numeric ms ONCE (transient `_saleMs`, deleted
  // before serialize below). The ttm windows in refs/players recompute
  // new Date(saleDate).getTime() per lot otherwise. Invalid/absent dates parse to
  // NaN — identical to the inline `new Date(l.saleDate!).getTime()` they replace
  // (NaN > cut is false either way), so the isNaN behaviour is preserved exactly.
  for (const l of all) (l as AuctionLot & { _saleMs?: number })._saleMs = new Date(l.saleDate as string).getTime();

  markPhase('market: idf + vectors');
  // ── 1 · value every UPCOMING lot (the live product) ──
  // bucket sold lots by maker ONCE (time-order preserved from soldSorted) so each
  // upcoming lot reads its same-maker pool in O(1) instead of rescanning all 36k.
  const soldByArtist = new Map<string, AuctionLot[]>();
  for (const s of soldSorted) (soldByArtist.get(s.artist) || soldByArtist.set(s.artist, []).get(s.artist)!).push(s);
  const upcoming = engineAll.filter(l => l.status === 'upcoming' && (!opts.onlyIds || opts.onlyIds.has(String(l.id))));
  let valued = 0;
  let noEstGated = 0;
  // artist-level sell-through (sold vs bought-in) — the bought-in shadow read
  const artistSellThrough = new Map<string, number>();
  {
    const acc = new Map<string, { sold: number; bi: number }>();
    for (const l of all) {
      if (l.status !== 'sold' && l.status !== 'bought_in') continue;
      const a = acc.get(l.artist) || { sold: 0, bi: 0 };
      if (l.status === 'sold') a.sold++; else a.bi++;
      acc.set(l.artist, a);
    }
    acc.forEach((a, k) => { if (a.sold + a.bi >= 50 && a.bi > 0) artistSellThrough.set(k, Math.round(100 * a.sold / (a.sold + a.bi))); });
  }
  const tVal = Date.now();
  // sports lots: restrict priors to comps sharing the extracted sport/entity —
  // measured on the Goldin holdout: coverage +44% relative with a paired
  // accuracy WIN (p≈0.003). Unrestricted fallback when the restriction can't
  // seat 3 priors. Sport-of is cached per comp id (regex battery is not free).
  const SPORTS_SET = new Set(MARKETS.sports);
  const sportCache = new Map<string, string | null>();
  const sportOfCached = (l: AuctionLot) => {
    let s = sportCache.get(l.id);
    if (s === undefined) { s = sportOf(l.title || ''); sportCache.set(l.id, s); }
    return s;
  };
  // PLAYER identity of a sports lot — a game-used object must comp SAME PLAYER
  // only, never merely same-sport. `entity` is only ~22% populated on game-used
  // lots and _pid/playerSlug isn't stamped until the §3 player pass (which runs
  // AFTER this valuation), so resolve it here: prefer an already-stamped id,
  // else the served playerSlug/entity, else parse the title (playerOf — the same
  // parser §3 uses). Cached per lot id (the title regex battery is not free).
  const { playerOf: playerOfTitle } = require('../app/lib/cards');
  const playerCache = new Map<string, string | null>();
  const playerSlugOf = (l: AuctionLot): string | null => {
    const cached = playerCache.get(l.id);
    if (cached !== undefined) return cached;
    const lw = l as { _pid?: string | null; playerSlug?: string | null; entity?: string | null };
    const p: string | null = lw._pid ?? lw.playerSlug ?? lw.entity ?? playerOfTitle(l.title || '', l.artist).playerSlug ?? null;
    playerCache.set(l.id, p);
    return p;
  };
  // GAME-USED COMP AXES (doctrine, Aug 2026): beyond same-player, a game-used
  // comp must share TEAM (when the lot names one), the specific GAME (when the
  // title names one — a specific-game item is only comparable to same-game
  // items), and USE CLASS — game-used/worn is never comped against game-issued.
  // Title-derived + cached; each axis only constrains when the lot itself
  // carries it (a team-less lot isn't filtered on team), and a thin/empty pool
  // just abstains (value=null) — never a looser fallback.
  const { guTeamOf, guUseClass, guGameKey } = require('./lib/corpus-normalize') as {
    guTeamOf: (t: string) => string | null;
    guUseClass: (t: string) => 'issued' | 'used';
    guGameKey: (t: string, y?: number | null) => string | null;
  };
  const teamCache = new Map<string, string | null>(), useCache = new Map<string, string>(), gameCache = new Map<string, string | null>();
  const teamOf = (l: AuctionLot) => { let v = teamCache.get(l.id); if (v === undefined) { v = guTeamOf(l.title || ''); teamCache.set(l.id, v); } return v; };
  const useOf = (l: AuctionLot) => { let v = useCache.get(l.id); if (v === undefined) { v = guUseClass(l.title || ''); useCache.set(l.id, v); } return v; };
  const gameOf = (l: AuctionLot) => { let v = gameCache.get(l.id); if (v === undefined) { v = guGameKey(l.title || '', (l as { sportYear?: number | null }).sportYear ?? null); gameCache.set(l.id, v); } return v; };
  // ── THE ROSTER TIER (Aug 30 2026, Collin: "cross player is great but it
  // has to be smart") — a per-player price factor over sold game-used, the
  // venue-factor grammar applied to rosters: factor = playerMedian /
  // commodityMedian (the median of player medians). Cross-player pooling
  // below uses it to (a) admit only tier-compatible comps and (b) scale a
  // comp's realized price into the subject's tier. Players under 2 sales
  // carry no factor (treated as commodity-band).
  const guFactor = new Map<string, number>();
  {
    const byPlayer = new Map<string, number[]>();
    for (const c of soldByArtist.get('game-used') || []) {
      const pp = playerSlugOf(c);
      const rv = (c as { realizedUsd?: number }).realizedUsd;
      if (!pp || !(rv! > 0)) continue;
      const arr = byPlayer.get(pp) || []; arr.push(rv!); byPlayer.set(pp, arr);
    }
    const meds: number[] = [];
    const med = (a: number[]) => statsMedian(a);
    const pm = new Map<string, number>();
    byPlayer.forEach((vals, pp) => { if (vals.length >= 2) { const m = med(vals); pm.set(pp, m); meds.push(m); } });
    const commodity = meds.length >= 8 ? med(meds) : null;
    if (commodity) pm.forEach((m, pp) => guFactor.set(pp, m / commodity));
    console.log(`[market] roster tier: ${guFactor.size} player factors (commodity median ${commodity ? '$' + Math.round(commodity) : 'n/a'})`);
  }
  const crossPooled = new Set<string>();

  // THE CANDIDATE INDEX over the STABLE pools (Oct 5 scale pass): each maker
  // roster, and each sports maker × player roster (memoized — the same
  // filter the loop ran per lot, so the same rows in the same order). Built
  // lazily on a pool's first lot; never mutated after. Ad-hoc per-lot pools
  // (game-used axes, cross-player) are scanned as before.
  const stablePools = new Set<AuctionLot[]>(soldByArtist.values());
  const compIx = new Map<AuctionLot[], CompCandidateIndex>();
  const playerPools = new Map<string, AuctionLot[]>();
  const playerPool = (artist: string, pid: string): AuctionLot[] => {
    const k = `${artist}\u0000${pid}`;
    let p = playerPools.get(k);
    if (!p) { p = (soldByArtist.get(artist) || []).filter(c => playerSlugOf(c) === pid); playerPools.set(k, p); stablePools.add(p); }
    return p;
  };
  const sportPools = new Map<string, AuctionLot[]>();
  const sportPool = (artist: string, sp: string): AuctionLot[] => {
    const k = `${artist}\u0000${sp}`;
    let p = sportPools.get(k);
    if (!p) { p = (soldByArtist.get(artist) || []).filter(c => sportOfCached(c) === sp); sportPools.set(k, p); stablePools.add(p); }
    return p;
  };
  const admissible = (lot: AuctionLot, pool: AuctionLot[]): AuctionLot[] => {
    if (pool.length < 32 || !stablePools.has(pool)) return pool;
    let ix = compIx.get(pool);
    if (!ix) { ix = buildCompCandidateIndex(pool); compIx.set(pool, ix); }
    const pos = compCandidates(ix, lot);
    return pos ? pos.map(i => pool[i]) : pool;
  };

  /** THE COMP POOL of a lot — the maker roster, or for a sports lot the
   *  same-player / game-used-axes / roster-tier pool (marks crossPooled).
   *  One function for the live book and the settled appraisal (W31): a
   *  hammered row reads exactly the pool it would read on the block. */
  const poolFor = (lot: AuctionLot): AuctionLot[] => {
    let pool = soldByArtist.get(lot.artist) || [];
    if (SPORTS_SET.has(lot.artist)) {
      const pid = playerSlugOf(lot);
      if (pid) {
        // KNOWN player → same-player pool ONLY. Use it even if thin (<3): an
        // honest thin same-player pool is correct, and if it comes up empty the
        // lot simply won't seat enough comps and estimateValue abstains
        // (value=null). Do NOT fall back to same-sport — that reintroduces the
        // cross-player bug.
        pool = playerPool(lot.artist, pid);
        if (lot.artist === 'game-used') {
          const use = useOf(lot), team = teamOf(lot), game = gameOf(lot);
          pool = pool.filter(c =>
            useOf(c) === use &&                       // never used↔issued
            (!team || teamOf(c) === team) &&          // same team when named
            gameOf(c) === game);                      // exact game match: a dated (specific-game) lot comps ONLY same-game; an undated lot (game=null) comps ONLY other undated
          // ROSTER-TIER CROSS-PLAYER: thin same-player pool + a named game
          // (or team) → admit OTHER players from the same game/team, but only
          // tier-compatibly. Subject with a known factor comps within ±1
          // octave, each comp's price scaled by subjF/compF; a no-history
          // subject is by definition not a star → commodity-band comps only,
          // unadjusted. Confidence caps at medium below.
          if (pool.length < 3 && (game || team)) {
            const subjF = guFactor.get(pid) ?? null;
            const cross: typeof pool = [];
            for (const c of soldByArtist.get('game-used') || []) {
              const cp = playerSlugOf(c);
              if (!cp || cp === pid) continue;
              if (useOf(c) !== use) continue;
              if (game ? gameOf(c) !== game : teamOf(c) !== team) continue;
              const rv = (c as { realizedUsd?: number }).realizedUsd;
              if (!(rv! > 0)) continue;
              const cf = guFactor.get(cp) ?? null;
              if (subjF != null) {
                if (cf == null || Math.abs(Math.log2(cf / subjF)) > 1) continue;
                cross.push({ ...c, realizedUsd: rv! * (subjF / cf) } as typeof pool[number]);
              } else {
                if (cf != null && cf > 2) continue;   // stars never comp a no-history subject
                cross.push(c);
              }
            }
            if (cross.length) { pool = pool.concat(cross); crossPooled.add(lot.id); }
          }
        }
      } else {
        // NO readable player (~19% the title parser can't read) → same-SPORT is
        // the best-available fallback, gated ≥3 as before.
        const sp = sportOfCached(lot);
        if (sp) {
          const restricted = sportPool(lot.artist, sp);
          if (restricted.length >= 3) pool = restricted;
        }
      }
    }
    return pool;
  };
  // THE NO-ESTIMATE PUBLISH GATE (Oct 3): an absolute (no-estimate) value
  // publishes only where its market × confidence record over the trailing
  // year clears the card bar (calibration.noEstGate — replayed out of
  // sample by the backtest); else it abstains with the cell's reason. The
  // record keeps scoring every value either way (the gate sits HERE, at
  // publish, never inside the engine).
  const gateNoEst = (lot: AuctionLot, val: ValueResult | null, flags: { noEstGate: boolean }): { pass: boolean; reason?: string } => {
    if (!val || !flags.noEstGate || val.compRatio != null) return { pass: true };
    const g = noEstGateOf(lot.artist, val.confidence);
    return g.pass ? { pass: true } : { pass: false, reason: g.reason || 'noest:uncalibrated' };
  };
  /** the hedonic read of one lot through the live path: its pool, its comps
   *  known before today, the engine, the publish gate — the value (with the
   *  sell-through / cross-player metadata) or the abstention reason */
  const hedonicValueOf = (lot: AuctionLot): { v: ValueResult | null; abstain: string; comps: ReturnType<typeof resolveComps>; gated: boolean } => {
    const pool = poolFor(lot);
    // priorTo=TODAY: only sales KNOWN before today (month/year-precision
    // dates count from the end of their period — value.knownKey).
    // THE CANDIDATE INDEX (Oct 5 scale pass): resolveComps is handed only the
    // pool members that can pass its admission gate, in pool order — the
    // comps are identical to the full scan (value.compCandidates), the cost
    // is O(candidates) instead of O(maker book) per lot.
    const comps = resolveComps(lot as AuctionLot & { _v?: Record<string, number> }, admissible(lot, pool) as (AuctionLot & { _v?: Record<string, number> })[], tbl, TODAY);
    const ex = estimateValueEx(lot as AuctionLot & { _v?: Record<string, number> }, comps, tbl);
    let v = ex.value;
    let abstain: AbstainReason | string | null = ex.abstain;
    let gated = false;
    {
      const g = gateNoEst(lot, v, getEngineFlags());
      if (!g.pass) { v = null; abstain = g.reason!; gated = true; }
    }
    if (v) {
      // BOUGHT-IN SHADOW (Aug 13 value audit): comp pools are sold-only, so
      // their medians carry survivorship. Attach the artist's contemporaneous
      // sell-through as flag METADATA (no suppression yet — measure first;
      // the failToSell receipt already shows flags don't chase no-sales).
      const st = artistSellThrough.get(lot.artist);
      if (st !== undefined) (v as ValueResult & { poolSellThroughPct?: number }).poolSellThroughPct = st;
      if (crossPooled.has(lot.id)) {
        const vv = v as ValueResult & { crossPlayer?: boolean; confidence?: string };
        vv.crossPlayer = true;                        // UI: name the basis honestly
        if (vv.confidence === 'high') vv.confidence = 'medium';
      }
    }
    return { v, abstain: abstain || (pool.length ? 'pool<3' : 'no-candidates'), comps, gated };
  };

  for (const lot of upcoming) {
    const { v, abstain, gated } = hedonicValueOf(lot);
    if (gated) noEstGated++;
    if (SHADOW) {
      // the candidate forms its own pool and takes the publish path's bid steps (shadowValueOf)
      const sv = shadowValueOf(lot as AuctionLot & { _v?: Record<string, number> }, admissible(lot, poolFor(lot)) as (AuctionLot & { _v?: Record<string, number> })[], tbl, TODAY, NOW_MS);
      if (sv && gateNoEst(lot, sv, ENGINE_FLAGS_CANDIDATE).pass) shadowValues.set(String(lot.id), sv);
    }
    const lotW = lot as AuctionLot & { value?: ValueResult | null; abstain?: AbstainReason | string };
    if (v) {
      delete lotW.abstain;
      lotW.value = v; valued++;
    }
    else {
      // ABSTAIN (P1-6): value null + the reason, served on the lot so a client
      // can tell "the engine looked and declined" from "never ran"
      lotW.value = null;
      lotW.abstain = abstain;
    }
  }
  console.log(`[market] valued ${valued}/${upcoming.length} upcoming lots (${noEstGated} no-estimate values withheld by the publish gate) · ${((Date.now() - tVal) / 1000).toFixed(0)}s`);
  {
    const reasons: Record<string, number> = {};
    for (const l of upcoming) { const a = (l as AuctionLot & { abstain?: string }).abstain; if (a) reasons[a] = (reasons[a] || 0) + 1; }
    console.log('[market] abstentions:', JSON.stringify(reasons));
  }

  // ── 1b · THE SETTLED APPRAISAL (W31, Oct 11 2026) — today's value of every
  // served SOLD row in scope, through the SAME path as the live book above:
  // the same pool (poolFor), the same comps known before today (the row is
  // never in its own pool — resolveComps skips its id; comps dated after its
  // sale are admitted), the same engine, gate and confidence rules. No call
  // rides it (settledValueOf: signal / vsBid null — there is no bid to make)
  // and the row names its clock: `valueAsOf` = TODAY. Newest sale first under
  // a wall-clock budget, so a slow night leaves the OLDEST rows unstamped.
  // ADVISORY: a failure here warns and the night ships without settled
  // values — it never holds back the book. scripts/lib/settled-appraisal.
  const settledStats: { scope: SettledScope; cut: string; targets: number; done: number; valued: number; abstained: number; gated: number; preGated: number; carried: number; seconds: number; budgetHit: boolean; heapMbBefore: number; heapMbAfter: number } | null = SETTLED ? (() => {
    const t1 = Date.now();
    const heapMb = () => Math.round(process.memoryUsage().heapUsed / 1048576);
    const heapMbBefore = heapMb();
    const cut = settledCut(TODAY, SETTLED.months);
    // engineAll: the engine-eligible rows (cards / Pokémon / the algolia
    // backfill never enter the hedonic engine — the card tiers read the
    // served card sample in §3). Every engine-eligible sold row is served
    // (main or archive tier), so the scope is "sold, priced, dated, in window".
    // newest sale first, then: never-read rows first, the stalest read next —
    // a budget hit cuts the rows read most recently, and those keep that read
    const targets = settledOrder(settledTargets(engineAll as (AuctionLot & { titleTokens?: string[] | null })[], cut), priorSettled);
    let done = 0, sValued = 0, sAbstained = 0, sGated = 0, sPreGated = 0, sCarried = 0, budgetHit = false;
    // THE GATE FIRST on a no-estimate row: the publish gate is a function of
    // maker × confidence only (noEstGateOf), so a maker whose cell fails at
    // EVERY confidence can never publish — the engine's answer is known
    // before it runs (measured Oct 11 2026: 72,415 of 299,648 rows valued
    // and then withheld, 0 no-estimate values published at any sale age).
    // Same stamp the live path would leave (value null + the cell's reason);
    // a row that would have abstained for a thinner reason carries the gate's.
    const noEstCellClosed = new Map<string, string | null>();
    const preGateReason = (lot: AuctionLot): string | null => {
      if (!getEngineFlags().noEstGate || (lot.estLowUsd || 0) > 0 || (lot.estHighUsd || 0) > 0) return null;
      let r = noEstCellClosed.get(lot.artist);
      if (r === undefined) {
        const cells = (['high', 'medium', 'low'] as const).map(c => noEstGateOf(lot.artist, c));
        r = cells.every(g => !g.pass) ? (cells[1].reason || cells[0].reason || 'noest:uncalibrated') : null;
        noEstCellClosed.set(lot.artist, r);
      }
      return r;
    };
    try {
      for (const lot of targets) {
        if ((done & 127) === 0 && Date.now() - t1 > SETTLED.budgetMs) { budgetHit = true; break; }
        done++;
        const pre = preGateReason(lot);
        if (pre) {
          const lotW = lot as AuctionLot & { value?: ValueResult | null; abstain?: string; settledReadOn?: string };
          lotW.value = null; lotW.abstain = pre; lotW.settledReadOn = TODAY; sAbstained++; sGated++; sPreGated++;
          continue;
        }
        const { v, abstain, gated } = hedonicValueOf(lot);
        const lotW = lot as AuctionLot & { value?: ValueResult | null; abstain?: string; valueAsOf?: string; settledReadOn?: string };
        lotW.settledReadOn = TODAY;
        if (v) {
          lotW.value = settledValueOf(v); lotW.valueAsOf = TODAY; sValued++;
          if (lotW.abstain !== undefined) lotW.abstain = undefined;
        } else {
          lotW.value = null; lotW.abstain = abstain; sAbstained++;
          if (gated) sGated++;
        }
      }
    } catch (e) {
      console.log(`::warning title=settled appraisals failed::${(e as Error).message} — ${sValued} rows stamped before the failure; the night ships without the rest`);
    }
    // the rows the pass did not reach (past the budget, or after a failure —
    // the row it failed ON is at done-1 with nothing stamped) keep last
    // night's read, each under its own valueAsOf
    for (let i = Math.max(0, done - 1); i < targets.length; i++) {
      if (carrySettled(targets[i] as never, priorSettled.get(String(targets[i].id)), TODAY)) sCarried++;
    }
    const seconds = Math.round((Date.now() - t1) / 1000);
    console.log(`[market] settled appraisals (W31): ${sValued} valued · ${sAbstained} abstained (${sGated} by the no-estimate gate, ${sPreGated} of them before the engine ran) · ${done}/${targets.length} served sold rows since ${cut}${sCarried ? ` · ${sCarried} unreached rows keep their last read` : ''}${SETTLED.months == null ? ' (every row)' : ` (${SETTLED.months} months)`} · ${seconds}s${budgetHit ? ` · BUDGET ${Math.round(SETTLED.budgetMs / 1000)}s HIT` : ''} · heap ${heapMbBefore}→${heapMb()}MB`);
    if (budgetHit) console.log(`::warning title=settled appraisals budget::${Math.round(SETTLED.budgetMs / 1000)}s budget hit after ${done} of ${targets.length} rows (never-read, then stalest first) — ${sCarried} of the ${targets.length - done} unreached rows keep their last read, ${targets.length - done - sCarried} carry no appraisal tonight`);
    return { scope: SETTLED, cut, targets: targets.length, done, valued: sValued, abstained: sAbstained, gated: sGated, preGated: sPreGated, carried: sCarried, seconds, budgetHit, heapMbBefore, heapMbAfter: heapMb() };
  })() : null;
  // the candidate indices + memoized player/sport rosters are valuation-only
  compIx.clear(); playerPools.clear(); sportPools.clear(); stablePools.clear();

  // ── COMP EVIDENCE (Aug 14): the certificate must show its pool. Engine
  // pools draw on the corpus-only tier that never ships to the client, so the
  // modal could print "8 sales" in the header and then resolve none of them —
  // a self-contradiction under a trust product. Ship the rows themselves for
  // every signal-carrying lot; the comps modal lazy-fetches this file.
  if (!opts.evalOnly) {
    // (Nov 29) a row prints the price the engine COUNTED: resolveComps prices
    // every comp with compAllInUsd, so a hammer-basis row (Julien's, the struts
    // houses) must ship grossed to all-in too. Shipping the raw hammer put a
    // comps median on the page that matched none of the sales listed under it
    // ($1,120 over rows of $896 / $1,004 / $2,509) and no row was marked as it.
    const evidencePriceUsd = (s: AuctionLot): number =>
      compAllInUsd(s as Parameters<typeof compAllInUsd>[0]) || s.priceUsd || 0;
    const soldByIdEv = new Map<string, AuctionLot>();
    for (const g of Array.from(soldByArtist.values())) for (const s of g) soldByIdEv.set(String(s.id), s);
    const byLot: Record<string, { i: string; t: string; h: string; d: string; p: number }[]> = {};
    let evLots = 0;
    for (const lot of upcoming) {
      const v = (lot as AuctionLot & { value?: ValueResult | null }).value;
      // (r7) every lot the engine VALUED ships its pool's rows (app/lib/
      // engine-pool) — at-market and held-back values too, not only calls
      if (!v || (!(v.signal && !v.signal.label.startsWith('at')) && !enginePoolOf(v as Parameters<typeof enginePoolOf>[0]))) continue;
      const rows = (v.poolIds || [])
        .map(id => soldByIdEv.get(String(id)))
        .filter((s): s is AuctionLot => !!s && evidencePriceUsd(s) > 0)
        .slice(0, 10)
        .map(s => ({
          i: String(s.id), t: cutTitle(s.title, 90), h: String(s.auctionHouse || ''),
          d: String(s.saleDate || '').slice(0, 10),
          p: Math.round(evidencePriceUsd(s)),
        }));
      if (rows.length) { byLot[String(lot.id)] = rows; evLots++; }
    }
    fs.mkdirSync(SERVED, { recursive: true });
    fs.writeFileSync(path.join(SERVED, 'comp-evidence.json'), JSON.stringify({ generatedAt: new Date().toISOString().slice(0, 10), byLot }));
    console.log(`[market] comp evidence: ${evLots} signal lots → comp-evidence.json`);
  }

  markPhase('market: upcoming valued');
  // ── 2 · repeat-sale groups: physical matches among SOLD lots ──
  // Extracted to scripts/lib/repeat-sale.ts (Sep 10 2026) so the grouping can be
  // validated offline (scripts/oneoff/qa/repeat-sale-equiv.ts) and so the eligibility
  // hoist that took it from ~28min to seconds is provably result-identical.
  if (!opts.evalOnly) {
    // The Sotheby's Algolia backfill stays OUT of the engine pool (above, ~:204)
    // but joins the repeat-sale grouping (Oct 2026 identity fix): it is 29% of
    // sold USD and carries the case numbers that tie Sotheby's resales to the
    // same watch at Christie's/Bonhams. Only rows that can ever pair enter
    // (repeatSaleEligible), as vector-carrying COPIES — the IDF table, the
    // engine pool and the persisted rows are untouched; the group id lands on
    // the corpus row through the targets list.
    const algoliaSold = all.filter(l => (l as AuctionLot & { source?: string }).source === 'sothebys-algolia'
      && l.status === 'sold' && (l.realizedUsd || 0) > 0 && l.saleDate && l.titleTokens && l.titleTokens.length
      && !isCompExcluded(l) && repeatSaleEligible(l));
    const rsPool = algoliaSold.length
      ? soldSorted.concat(algoliaSold.map(l => withVectors(l, tbl))).sort((a, b) => a.saleDate < b.saleDate ? -1 : a.saleDate > b.saleDate ? 1 : 0)
      : soldSorted;
    const rs = groupRepeatSales(rsPool, algoliaSold.length ? engineAll.concat(algoliaSold) : engineAll, tbl);
    console.log(`[market] repeat-sale: ${rs.physPairs} physical pairs → ${rs.physGroups} groups · ${rs.seconds}s (${rs.eligible}/${soldSorted.length} eligible, ${rs.candidatePairs} pairs scored)`);
  }

  // the IDF vectors' last reader was the repeat-sale grouping above (they feed
  // only value.resolveComps / similarity, §1–§2): release them now (~0.6GB)
  // rather than carrying them through the series/hedonic peak. Cleared, not
  // deleted (see the persist note); no output serializes them.
  for (const l of engineAll) { const t = l as AuctionLot & { _v?: unknown }; if (t._v !== undefined) t._v = undefined; }
  markPhase('market: repeat-sale');
  // ── 3 · market series (the dashboards) ──
  // Series run over `all` (INCLUDING cards): the analytics are O(n) aggregation,
  // not the O(pool) valuation/repeat-sale cards were held out of. So the sports
  // vertical's volume/depth/index reflect the ~300k card market, and card lots
  // count in every dashboard — while cards still carry no per-lot value/comps.
  const markets: Record<string, MarketSeries> = {};
  // hedonic = the statistically-defensible replacement index (added ALONGSIDE
  // the legacy cohort index, which other code still reads). Log-price hedonic
  // regression with robust IRLS + honest gating. See scripts/hedonic-index.ts.
  const hedonic: Record<string, HedonicResult> = {};

  // ── 3-hedonic-a · per-MAKER hedonic index (bottom-up components) ──
  // One hedonic per roster maker over THAT maker's lots (maker dummy dropped;
  // within-maker drivers refModel/form/size/year/house carry the mix). Engine-
  // excluded verticals (sports-cards, sothebys-algolia backfill) never enter a
  // component index — they can't be held like-for-like. These are the building
  // blocks the market composites are assembled from.
  const HEDONIC_EXCLUDE = (l: AuctionLot) => l.artist === 'sports-cards'
    || (l as AuctionLot & { source?: string }).source === 'sothebys-algolia';
  const rosterSlugs = Array.from(new Set(Object.values(MARKETS).flat()));
  const makerIndex: Record<string, MakerIndexResult> = {};
  const makerRealized: Record<string, number> = {};
  const makerLotsBySlug = new Map<string, AuctionLot[]>();
  for (const slug of rosterSlugs) {
    const ls = lotsForSlug(slug).filter(l => !HEDONIC_EXCLUDE(l));
    makerLotsBySlug.set(slug, ls);
    makerRealized[slug] = ls.reduce((s, l) => s + (l.status === 'sold' ? (l.realizedUsd || 0) : 0), 0);
  }
  // Sep 10 2026: the 54 per-maker indices are independent pure computations
  // (~1,700s sequential on the Aug 25 nightly — 40% of assemble). They now run
  // across a worker pool (scripts/lib/maker-pool.ts); results and their shape
  // are identical to the sequential loop (scripts/oneoff/qa/maker-pool-equiv.ts).
  if (!opts.evalOnly) {
    const pool = await buildMakerIndicesParallel(makerLotsBySlug);
    markPhase('market: maker pool');
    Object.assign(makerIndex, pool.makerIndex);
    for (const slug of rosterSlugs) {
      const h1 = makerIndex[slug].horizons['1Y'];
      const anyPub = Object.values(makerIndex[slug].horizons).some(h => h.publishable);
      if (anyPub) console.log(`[market] maker ${slug.padEnd(18)} lastComplete=${makerIndex[slug].lastCompleteQuarter} 1Y=${h1.publishable ? `${h1.changePct!.toFixed(1)}% [${h1.ciLoPct!.toFixed(1)},${h1.ciHiPct!.toFixed(1)}]` : `(3Y/5Y only)`} cov=${makerIndex[slug].coverageMakerLots}`);
    }
    console.log(`[market] maker indices: ${Object.keys(makerIndex).length} built in ${pool.seconds}s on ${pool.workers} workers, ${Object.values(makerIndex).filter(mi => Object.values(mi.horizons).some(h => h.publishable)).length} with ≥1 publishable horizon`);
  }

  // helper: build a market's composite from its component maker indices
  const compositeFor = (slugs: string[]): CompositeInput[] =>
    slugs.map(slug => ({ slug, index: makerIndex[slug], realized: makerRealized[slug] || 0 }));

  if (!opts.evalOnly) {
  for (const m in MARKETS) {
    const set = new Set(MARKETS[m]);
    const mLots = all.filter(l => set.has(l.artist));
    markets[m] = buildMarketSeries(mLots, m);
    markets[m].analytics = marketAnalytics(mLots);
    // the MARKET hedonic reads the same population as its component maker
    // indices: the Sotheby's Algolia backfill (thin metadata, its own price
    // level) and the card mega-slug never enter (Oct 2026 — with them in, art
    // 1Y read −28% off a backfill-heavy 2025-Q3 endpoint)
    hedonic[m] = buildHedonicIndex(mLots.filter(l => !HEDONIC_EXCLUDE(l)));
    hedonic[m].composite = buildComposite(compositeFor(MARKETS[m]), MARKETS[m].length);
    const idxLen = markets[m].index.length;
    const h1 = hedonic[m].horizons['1Y'];
    const cmp = hedonic[m].composite!;
    console.log(`[market] ${m.padEnd(8)} index ${idxLen}pts · sellThrough ${markets[m].sellThrough.length}pts · houseAcc ${markets[m].houseAccuracy.length}pts · n${markets[m].n}`);
    console.log(`[market] ${m.padEnd(8)} hedonic: lastComplete=${hedonic[m].lastCompleteQuarter} 1Y=${h1.publishable ? `${h1.changePct!.toFixed(1)}% [${h1.ciLoPct!.toFixed(1)},${h1.ciHiPct!.toFixed(1)}] n${h1.nStart}/${h1.nEnd}` : `NOT-PUB (${h1.reason})`}`);
    console.log(`[market] ${m.padEnd(8)} composite: pub=${cmp.publishable} components=${cmp.components.filter(c => c.publishable).length} 1Y=${cmp.horizons['1Y'].publishable ? `${cmp.horizons['1Y'].changePct!.toFixed(1)}% [${cmp.horizons['1Y'].ciLoPct!.toFixed(1)},${cmp.horizons['1Y'].ciHiPct!.toFixed(1)}]` : `NOT-PUB (${cmp.reason || cmp.horizons['1Y'].reason})`}`);
  }
  // the aggregate 'all' market — every tracked maker/slug
  const allSlugs = new Set(rosterSlugs);
  const allMarketLots = all.filter(l => allSlugs.has(l.artist));
  markets.all = buildMarketSeries(allMarketLots, 'the market');
  markets.all.analytics = marketAnalytics(allMarketLots);
  hedonic.all = buildHedonicIndex(allMarketLots.filter(l => !HEDONIC_EXCLUDE(l)));
  hedonic.all.composite = buildComposite(compositeFor(rosterSlugs), rosterSlugs.length);
  const hAll1 = hedonic.all.horizons['1Y'];
  const cmpAll = hedonic.all.composite!;
  console.log(`[market] all      index ${markets.all.index.length}pts · n${markets.all.n}`);
  console.log(`[market] all      hedonic: lastComplete=${hedonic.all.lastCompleteQuarter} 1Y=${hAll1.publishable ? `${hAll1.changePct!.toFixed(1)}%` : `NOT-PUB (${hAll1.reason})`}`);
  console.log(`[market] all      composite: pub=${cmpAll.publishable} components=${cmpAll.components.filter(c => c.publishable).length} 1Y=${cmpAll.horizons['1Y'].publishable ? `${cmpAll.horizons['1Y'].changePct!.toFixed(1)}% [${cmpAll.horizons['1Y'].ciLoPct!.toFixed(1)},${cmpAll.horizons['1Y'].ciHiPct!.toFixed(1)}]` : `NOT-PUB (${cmpAll.reason || cmpAll.horizons['1Y'].reason})`}`);
  } // !evalOnly — the market series / hedonic / composite pass

  markPhase('market: maker indices + series');
  // per-maker mini-series for the big names (drill-down)
  const makers: Record<string, MarketSeries> = {};
  const makerCounts = new Map<string, number>();
  sold.forEach(l => makerCounts.set(l.artist, (makerCounts.get(l.artist) || 0) + 1));
  for (const [slug, n] of Array.from(makerCounts.entries())) {
    if (n < 120) continue;
    makers[slug] = buildMarketSeries(lotsForSlug(slug), slug);
  }
  // sports-cards is engine-excluded so it never enters `sold`/makerCounts —
  // build its maker series explicitly over the FULL card corpus, or the
  // /sports-cards analytics reads "insufficient data" against 288k real sales.
  makers['sports-cards'] = buildMarketSeries(lotsForSlug('sports-cards'), 'sports-cards');
  console.log(`[market] makers series: ${Object.keys(makers).length} (sports-cards n=${makers['sports-cards'].n})`);

  // ── 3b · house calibration: per house×market estimate honesty ──
  // Dual-basis doctrine: estimates are hammer-basis, realized is premium-
  // inclusive — so the honest "does this house's estimate hold" read is
  // HAMMER vs estimate-mid (hammerUsd when published, else realized ÷ the
  // per-house premium schedule — premiums.inferHammerUsd, the ONE inference).
  // stats.median (THE median; NaN on empty — every caller here passes ≥1 value)
  const median = (a: number[]): number => statsMedian(a);
  const marketOfSlug = new Map<string, string>();
  for (const [mkt, slugs] of Object.entries(MARKETS)) for (const s of slugs) marketOfSlug.set(s, mkt);
  type HouseCell = { n: number; hammerMedPct: number; allInMedPct: number };
  const houseObs = new Map<string, { h: number[]; a: number[] }>();
  for (const l of sold) {
    const mkt = marketOfSlug.get(l.artist);
    const lo = (l as AuctionLot & { estLowUsd?: number }).estLowUsd || 0;
    const hi = (l as AuctionLot & { estHighUsd?: number }).estHighUsd || 0;
    if (!mkt || !l.auctionHouse || !(lo > 0 && hi > 0)) continue;
    const mid = (lo + hi) / 2;
    const hammer = inferHammerUsd(l as AuctionLot & { hammerUsd?: number | null; realizedUsd?: number });
    if (!(hammer > 0)) continue;
    for (const key of [`${l.auctionHouse}|${mkt}`, `${l.auctionHouse}|all`]) {
      const o = houseObs.get(key) || houseObs.set(key, { h: [], a: [] }).get(key)!;
      o.h.push(100 * (hammer / mid - 1));
      o.a.push(100 * (l.realizedUsd! / mid - 1));
    }
  }
  const houseCal: Record<string, Record<string, HouseCell>> = {};
  for (const [key, o] of Array.from(houseObs.entries())) {
    if (o.h.length < 40) continue; // statistical floor — never cite thin cells
    const [house, mkt] = key.split('|');
    (houseCal[house] ||= {})[mkt] = {
      n: o.h.length,
      hammerMedPct: Math.round(median(o.h)),
      allInMedPct: Math.round(median(o.a)),
    };
  }

  // ── 3c · seasonality: calendar-month performance + sell-through per market ──
  // The month a lot hammers is a real lever (marquee seasons vs summer lulls);
  // now credible with per-market n in the thousands. UI gates on n.
  type MonthCell = { n: number; hammerMedPct: number; allInMedPct: number; sellThroughPct: number | null };
  const seasonality: Record<string, MonthCell[]> = {};
  const estOk = (l: AuctionLot) => ((l as AuctionLot & { estLowUsd?: number }).estLowUsd || 0) > 0 && ((l as AuctionLot & { estHighUsd?: number }).estHighUsd || 0) > 0;
  const boughtIn = all.filter(l => l.status === 'bought_in' && l.saleDate && estOk(l));
  for (const mkt of Object.keys(MARKETS).concat('all')) {
    const slugSet = mkt === 'all' ? new Set(Object.values(MARKETS).flat()) : new Set(MARKETS[mkt]);
    const cells: MonthCell[] = [];
    for (let m = 1; m <= 12; m++) {
      const inMonth = (l: AuctionLot) => slugSet.has(l.artist) && l.saleDate && +l.saleDate.slice(5, 7) === m;
      const s = sold.filter(l => inMonth(l) && estOk(l));
      const bi = boughtIn.filter(inMonth).length;
      if (s.length < 30) { cells.push({ n: s.length, hammerMedPct: 0, allInMedPct: 0, sellThroughPct: null }); continue; }
      const mids = s.map(l => (((l as AuctionLot & { estLowUsd?: number }).estLowUsd || 0) + ((l as AuctionLot & { estHighUsd?: number }).estHighUsd || 0)) / 2);
      cells.push({
        n: s.length,
        hammerMedPct: Math.round(median(s.map((l, i) => 100 * (inferHammerUsd(l as AuctionLot & { hammerUsd?: number | null; realizedUsd?: number }) / mids[i] - 1)))),
        allInMedPct: Math.round(median(s.map((l, i) => 100 * (l.realizedUsd! / mids[i] - 1)))),
        sellThroughPct: (s.length + bi) >= 50 ? Math.round(100 * s.length / (s.length + bi)) : null,
      });
    }
    seasonality[mkt] = cells;
  }

  // ── 3d · watch reference aggregates → refs.json (the /ref pages) ──
  const tRef = Date.now();
  const WATCH_SET = new Set(MARKETS.watches);
  const byRef = new Map<string, AuctionLot[]>();
  for (const l of sold) {
    const r = (l as AuctionLot & { reference?: string | null }).reference;
    if (!WATCH_SET.has(l.artist) || !r) continue;
    const k = `${l.artist}:${r}`;
    (byRef.get(k) || byRef.set(k, []).get(k)!).push(l);
  }
  const refsOut: Record<string, unknown>[] = [];
  for (const [key, ls] of Array.from(byRef.entries())) {
    if (ls.length < 8) continue; // a reference page needs a real sample
    ls.sort((a, b) => (a.saleDate! < b.saleDate! ? -1 : 1));
    const prices = ls.map(l => l.realizedUsd!);
    const byYear = new Map<number, number[]>();
    for (const l of ls) { const y = +l.saleDate!.slice(0, 4); (byYear.get(y) || byYear.set(y, []).get(y)!).push(l.realizedUsd!); }
    const yearly = Array.from(byYear.entries()).filter(([, v]) => v.length >= 3).sort((a, b) => a[0] - b[0])
      .map(([y, v]) => ({ y, med: Math.round(median(v)), n: v.length }));
    const withEst = ls.filter(l => ((l as AuctionLot & { estHighUsd?: number }).estHighUsd || 0) > 0);
    const cut = Date.now() - 365 * 864e5;
    const ttm = ls.filter(l => (l as AuctionLot & { _saleMs?: number })._saleMs! > cut).map(l => l.realizedUsd!);
    const ref = key.slice(key.indexOf(':') + 1);
    // the model line its own catalogues name (Rolex 6263 → daytona) — so a
    // "rolex daytona" search finds the Daytona references (Oct 10)
    const line = /\d/.test(ref) ? refLineOf(ls.map(l => l.title), ls[0].artist) : null;
    refsOut.push({
      key,
      maker: ls[0].artist,
      ref,
      ...(line ? { line } : {}),
      n: ls.length,
      medianUsd: Math.round(median(prices)),
      ttmMedianUsd: ttm.length >= 5 ? Math.round(median(ttm)) : null,
      beatHighPct: withEst.length >= 8
        ? Math.round(100 * withEst.filter(l => l.realizedUsd! > ((l as AuctionLot & { estHighUsd?: number }).estHighUsd || 0)).length / withEst.length)
        : null,
      houses: Array.from(new Set(ls.map(l => l.auctionHouse).filter(Boolean))).sort(),
      yearly,
      recent: ls.slice(-8).reverse().map(l => ({
        id: l.id, d: l.saleDate, h: l.auctionHouse, p: Math.round(l.realizedUsd!),
        t: cutTitle(l.title, REF_TITLE_MAX), img: l.imageUrl || null,
      })),
    });
  }
  refsOut.sort((a, b) => (b.n as number) - (a.n as number));
  if (!opts.evalOnly) {
    fs.mkdirSync(SERVED, { recursive: true });
    fs.writeFileSync(path.join(SERVED, 'refs.json'), JSON.stringify({ generatedAt: new Date().toISOString().slice(0, 10), lastCrawl: servedLastCrawl(SERVED), refs: refsOut }));
    console.log(`[market] refs.json: ${refsOut.length} references (${(fs.statSync(path.join(SERVED, 'refs.json')).size / 1024).toFixed(0)}KB) · ${((Date.now() - tRef) / 1000).toFixed(0)}s`);
  }

  markPhase('market: house cal + refs');
  // ── 3e · sports player dossiers (players.json) + live-card comps ──
  // The cross-market read Collin wants: one player, cards AND game-used AND
  // tickets/trophies — "how is this athlete doing in the wider market". All
  // parsed from titles (app/lib/cards.ts), aggregated at build, R2-only.
  const tPl = Date.now();
  // hoisted so the fitted grade ladder can be stamped into market.json below
  let gradeLadderArtifact: ReturnType<typeof fitGradeLadder>['rungs'] | null = null;
  let gradeLadderMeta: { pairs: number; groups: number } | null = null;
  {
    const { parseCard, playerOf, cardKey, cardLadderKey, rosterCardPlayerOf, playerSlugOf } = require('../app/lib/cards');
    // (r7 data fix) THE athlete test (app/lib/player-name — the one the entity key reads): a
    // stamped / parsed name is kept only as its canonical athlete. A team card's "New York",
    // "Mantle Hits", "Yankee Stadium", a president's baseball never become a player (players.json
    // held "New York" with 5,315 sales, and its /player page rendered blank)
    const { athleteName } = require('../app/lib/player-name');
    const athleteOf = (p: { player: string | null; playerSlug?: string | null }, title: string): { player: string | null; playerSlug: string | null } => {
      const a = p.player ? athleteName(p.player, title) : null;
      const slug = a ? playerSlugOf(a) : null;
      return a && slug ? { player: a, playerSlug: slug } : { player: null, playerSlug: null };
    };
    // parseCard is a pure function of the title; the same card title recurs
    // across the sold pass AND the live pass (and duplicate listings), so cache
    // by title — each unique title is parsed once. The cached CardId is returned
    // by reference; JSON serialization of `_card` stays value-identical.
    const cardCache = new Map<string, ReturnType<typeof parseCard>>();
    const parseCardCached = (title: string): ReturnType<typeof parseCard> => {
      let c = cardCache.get(title);
      if (c === undefined) { c = parseCard(title); cardCache.set(title, c); }
      return c;
    };
    // + the advisory LLM extraction (scripts/lib/extract): fills only fields
    // the regex left null; returns the cached regex CardId itself when the lot
    // carries no extraction (always, with extraction off)
    const cardIdOf = (l: AuctionLot): ReturnType<typeof parseCard> => mergeCardExtract(parseCardCached(l.title || ''), l);
    const SPORT_SET = new Set(MARKETS.sports);
    // graded-cards (REA/H&S/SCP/Lelands/ML/LOTG — 165k sold, 30yr archive)
    // joins every card path: _card identity, cardKey cross-house comps, the
    // tiered card valuer, the grade ladder. It stays ENGINE-excluded (the
    // O(pool²) passes) — the card paths are linear.
    const CARD_SLUGS = new Set(['sports-cards', 'graded-cards']);
    // compExclude-stamped sales (junk prices, duplicate listings) never enter
    // a card pool; the eval seam's clock bounds the pool to sales before it
    // (Oct 8) a non-Pokémon TCG card filed under a sports slug (subCat
    // 'tcg-other': Yu-Gi-Oh!, One Piece, Lorcana …) never comps a sports card
    const sportsSold = all.filter(l => SPORT_SET.has(l.artist) && l.status === 'sold' && (l.realizedUsd || 0) > 0 && l.saleDate
      && l.subCat !== 'tcg-other'
      && !isCompExcluded(l) && knownKey(l as AuctionLot & { datePrecision?: string | null }) <= TODAY);

    // one parse pass over every sold sports lot
    type PLot = AuctionLot & { _pid?: string | null; _pname?: string | null; _card?: ReturnType<typeof parseCard> };
    const byPlayer = new Map<string, { name: string; lots: PLot[] }>();
    // KNOWN PLAYERS (Oct 6 2026): an object lot's leading name is stamped as a
    // player only when the CARD parser has read that player ≥3 times across
    // the corpus — 'Baseball Hall', 'New York Giants', 'The Beatles' never are.
    const { knownPlayerSet } = require('../app/lib/cards');
    const cardPlayerNames: (string | null)[] = [];
    for (const l of all) if (CARD_SLUGS.has(l.artist)) cardPlayerNames.push(parseCardCached(l.title || '').player);
    const knownPlayers: Set<string> = knownPlayerSet(cardPlayerNames);
    // (W16, Oct 11 2026) THE PLAYER-ID KEEP RULE (scripts/lib/player-stamp): a
    // confident id a row already carries is never cleared, only replaced by
    // the build's read; with neither, the title is re-read against the keep
    // roster (≥3-card players ∪ the athletes the object reader names with no
    // roster at all). Every sports object/card stamp below goes through it.
    const { stampPlayer, keepRoster, NO_ROSTER, notAPlayerSlug } = require('./lib/player-stamp') as typeof import('./lib/player-stamp');
    const rosterFree: (string | null)[] = [];
    for (const l of all) if (SPORT_SET.has(l.artist) && !CARD_SLUGS.has(l.artist)) rosterFree.push(athleteOf(playerOf(l.title || '', l.artist, NO_ROSTER), l.title || '').playerSlug);
    const keepPlayers = keepRoster(knownPlayers, rosterFree);
    rosterFree.length = 0;
    const keepStats: Record<string, number> = {};
    /** the published player of a sports OBJECT lot: the build's read, else a
     *  confident existing id, else the keep-roster re-read (never written to
     *  the row here — the caller stamps it) */
    const objectPlayerOf = (l: AuctionLot): { player: string | null; playerSlug: string | null } => {
      const t = l.title || '';
      const lw = l as AuctionLot & { playerSlug?: string | null; playerName?: string | null };
      const w = { title: t, playerSlug: lw.playerSlug ?? null, playerName: lw.playerName ?? null };
      const how = stampPlayer(w, athleteOf(playerOf(t, l.artist, knownPlayers), t), keepPlayers,
        () => athleteOf(playerOf(t, l.artist, keepPlayers), t));
      keepStats[how] = (keepStats[how] || 0) + 1;
      return { player: w.playerName ?? null, playerSlug: w.playerSlug ?? null };
    };
    /** the sold object rows §3 read (their _pid is this build's, not a
     *  previous build's corpus carry-over) */
    const objectsRead = new Set<AuctionLot>();
    const byCardKey = new Map<string, AuctionLot[]>();
    const byLadderKey = new Map<string, AuctionLot[]>();
    for (const l of sportsSold as PLot[]) {
      if (CARD_SLUGS.has(l.artist)) {
        // condition-flagged sales never enter the comp medians clean lots
        // are valued against (the "Missing Back at clean prices" class)
        if (hasConditionFlag(l.title) || llmConditionFlag(l)) continue;
        const c = cardIdOf(l);
        const ca = athleteOf(c, l.title || '');
        // the sold card's player id passes the gate every other stamp does
        // (player-stamp notAPlayerSlug): 'Opening Day', 'High Grade' are no one
        const okPid = !!ca.playerSlug && !notAPlayerSlug(ca.playerSlug);
        l._card = c; l._pid = okPid ? ca.playerSlug : null; l._pname = okPid ? ca.player : null;
        const ck = cardKey(c); if (ck) (byCardKey.get(ck) || byCardKey.set(ck, []).get(ck)!).push(l);
        const lk = cardLadderKey(c); if (lk) (byLadderKey.get(lk) || byLadderKey.set(lk, []).get(lk)!).push(l);
      } else {
        const p = objectPlayerOf(l);
        l._pid = p.playerSlug; l._pname = p.player;
        objectsRead.add(l);
      }
      if (l._pid && l._pname) {
        const e = byPlayer.get(l._pid) || byPlayer.set(l._pid, { name: l._pname, lots: [] }).get(l._pid)!;
        e.lots.push(l);
      }
    }

    // ── EMPIRICAL GRADE LADDER ── fit the card-grade multiplier from graded
    // sold cards by within-card paired log-ratios (mix-immune). Every sold card
    // now carries _card (stamped above), so this reads the freshly-parsed pool.
    // Measured (~193K graded sold): the fit is monotone, holdout-validated
    // (median |log err| 0.474 fitted vs 0.507 old), and steeper than the old
    // constants at the top (PSA-10 ≈10× the PSA-8 base, not 7×). Thin rungs keep
    // the old constant. The tier-2 grade-adjust valuer consumes ladder.mult.
    // ── VENUE EFFECTS (Aug 14) — the same cardKey realizes differently per
    // house; cross-house pairs let us MEASURE it. Per-house mean log-price
    // deviation within same-key groups spanning ≥2 houses, shrunk (K=50) and
    // clamped ±10%. Applied to the tier valuation only (comps adjusted toward
    // the TARGET lot's venue); displayed medians stay raw facts. Served in
    // analytics.venueFactors.
    const venueFactor = new Map<string, number>();
    {
      const acc = new Map<string, { sum: number; n: number }>();
      for (const group of Array.from(byCardKey.values())) {
        if (group.length < 2) continue;
        const houses = new Set(group.map((g: AuctionLot) => String(g.auctionHouse)));
        if (houses.size < 2) continue;
        const logs = group.map((g: AuctionLot) => Math.log(g.realizedUsd!));
        const mean = logs.reduce((a: number, b: number) => a + b, 0) / logs.length;
        group.forEach((g: AuctionLot, i: number) => {
          const h = String(g.auctionHouse);
          const a = acc.get(h) || { sum: 0, n: 0 };
          a.sum += logs[i] - mean; a.n++;
          acc.set(h, a);
        });
      }
      const K = 50;
      // CLAMP (P0-2): ±10% by default; widened to ±20% ONLY where the evidence
      // supports it — ≥300 cross-house observations for the house (the Aug 25
      // build pinned Christie's/SCP/Memory Lane/Lelands at +10% and H&S at
      // −10%, i.e. the clamp was binding, not the data). Raw factors logged.
      const raw: Record<string, string> = {};
      acc.forEach((a, h) => {
        const f = Math.exp(a.sum / (a.n + K));
        const lim = a.n >= 300 ? 0.2 : 0.1;
        venueFactor.set(h, Math.min(1 + lim, Math.max(1 - lim, Math.round(f * 1000) / 1000)));
        raw[h] = `${f.toFixed(3)}(n${a.n}${a.n >= 300 ? ',±20%' : ',±10%'})`;
      });
      console.log('[market] venue factors RAW (shrunk, pre-clamp):', JSON.stringify(raw));
      if (markets.all?.analytics) (markets.all.analytics as unknown as Record<string, unknown>).venueFactors =
        Object.fromEntries(Array.from(venueFactor.entries()).map(([h, f]) => [h, f]));
      console.log('[market] venue factors (same-card cross-house):', JSON.stringify(Object.fromEntries(venueFactor)));
    }
    const venueAdj = (s: AuctionLot, targetHouse: string): number => {
      const fT = venueFactor.get(targetHouse) ?? 1;
      const fS = venueFactor.get(String(s.auctionHouse)) ?? 1;
      return s.realizedUsd! * (fT / fS);
    };
    const gradeLadderFit = fitGradeLadder(
      (sportsSold as PLot[]).filter(l => CARD_SLUGS.has(l.artist)),
    );
    console.log(`[market] grade ladder fitted from ${gradeLadderFit.pairs} within-card pairs (${gradeLadderFit.groups} groups): ` +
      gradeLadderFit.rungs.map(r => `${r.grade}=${r.mult.toFixed(2)}${r.fitted ? '' : '*'}`).join(' ') + ' (*=kept old constant)');
    gradeLadderArtifact = gradeLadderFit.rungs;
    gradeLadderMeta = { pairs: gradeLadderFit.pairs, groups: gradeLadderFit.groups };

    // players.json — players with real depth (≥25 sales)
    const playersOut: Record<string, unknown>[] = [];
    for (const [slug, { name, lots: ls }] of Array.from(byPlayer.entries())) {
      if (ls.length < 25) continue;
      ls.sort((a, b) => (a.saleDate! < b.saleDate! ? -1 : 1));
      // (Oct 10) EVERY slug the player's sales sit under — the old five-slug
      // list left graded cards, autographs and memorabilia counted in `n` but
      // in no category (Mantle: 6,560 sold, cats summing 3,954). Each row
      // names its scope (`label`), so a median never prints unlabeled.
      const cats: Record<string, { n: number; medUsd: number; ttmMedUsd: number | null; label: string }> = {};
      const cut = Date.now() - 365 * 864e5;
      const slugsOf = Array.from(new Set(ls.map(l => l.artist)));
      for (const cat of slugsOf) {
        const cl = ls.filter(l => l.artist === cat);
        const ttm = cl.filter(l => (l as AuctionLot & { _saleMs?: number })._saleMs! > cut).map(l => l.realizedUsd!);
        cats[cat] = {
          n: cl.length,
          medUsd: Math.round(median(cl.map(l => l.realizedUsd!))),
          ttmMedUsd: ttm.length >= 5 ? Math.round(median(ttm)) : null,
          label: ARTIST_LABEL[cat] || cat,
        };
      }
      // yearly card trend (cards are the dense series; objects ride `recent`)
      const cardLots = ls.filter(l => CARD_SLUGS.has(l.artist));
      const byYear = new Map<number, number[]>();
      for (const l of cardLots) { const y = +l.saleDate!.slice(0, 4); (byYear.get(y) || byYear.set(y, []).get(y)!).push(l.realizedUsd!); }
      const yearly = Array.from(byYear.entries()).filter(([, v]) => v.length >= 5).sort((a, b) => a[0] - b[0])
        .map(([y, v]) => ({ y, med: Math.round(median(v)), n: v.length }));
      // (pass 8) the player's CAREER ERA: the 10th–90th percentile of the card
      // years of their sold cards, every lot one sample (a lone 1952 reprint
      // never stretches a modern player), from ≥5 dated lots — the recommender
      // gates the player rung on it when a save carries no year (app/lib/player-era)
      const era = eraFromYears(cardLots.map(l => cardYear(l._card?.year)).filter((y): y is number => y != null));
      // the marquee object results (top game-used/trophy/ticket hammers — the
      // wider market). Oct 10: never a card — by TITLE (app/lib/player-rows:
      // card-shaped "autographs"/graded rows) or by clean category — and every
      // row carries its id so the dossier can link it to its lot page.
      const objects = ls.filter(l => !playerRowTag(l.title, l.artist).card
        && taxonOf(l as unknown as Parameters<typeof taxonOf>[0]).cat !== 'sports-cards')
        .sort((a, b) => (b.realizedUsd! - a.realizedUsd!)).slice(0, 6)
        .map(l => ({ id: l.id, d: l.saleDate, p: Math.round(l.realizedUsd!), t: cutTitle(l.title, REF_TITLE_MAX), cat: l.artist }));
      const recent = ls.slice(-8).reverse()
        .map(l => ({ id: l.id, d: l.saleDate, p: Math.round(l.realizedUsd!), t: cutTitle(l.title, REF_TITLE_MAX), cat: l.artist }));
      // sport: majority vote over the lots' sport — the DRILL first (normalize's
      // full read: the title stamp, the sale, the learned player / set / name
      // maps), the title stamp only where no drill was read (r9: the title
      // stamp alone left Jordan Love "Basketball" off a stale bare-"Jordan" rule
      // while his cards' own titles name no sport at all)
      const sportVotes = new Map<string, number>();
      for (const l of ls) { const s = sportLabelOfDrill((l as AuctionLot & { drill?: string | null }).drill) || (l as AuctionLot & { sport?: string | null }).sport; if (s) sportVotes.set(s, (sportVotes.get(s) || 0) + 1); }
      const sport = Array.from(sportVotes.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
      // the record across EVERY category (a card included), with its scope
      const recLot = ls.reduce<PLot | null>((b, l) => (!b || l.realizedUsd! > b.realizedUsd! ? l : b), null);
      const record = recLot ? { id: recLot.id, d: recLot.saleDate, p: Math.round(recLot.realizedUsd!), t: cutTitle(recLot.title, REF_TITLE_MAX), cat: recLot.artist, img: recLot.imageUrl || null } : null;
      playersOut.push({ slug, name, sport, n: ls.length, cats, yearly, objects, record, recent, ...(era ? { era } : {}) });
    }
    playersOut.sort((a, b) => (b.n as number) - (a.n as number));
    if (!opts.evalOnly) {
      fs.writeFileSync(path.join(SERVED, 'players.json'), JSON.stringify({ generatedAt: new Date().toISOString().slice(0, 10), lastCrawl: servedLastCrawl(SERVED), players: playersOut }));
      console.log(`[market] players.json: ${playersOut.length} players (${(fs.statSync(path.join(SERVED, 'players.json')).size / 1048576).toFixed(1)}MB)`);
    }

    // ── TIERED CARD VALUE ESTIMATOR ──────────────────────────────────────
    // Goldin cards carry a live bid but NO house estimate, so the hedonic
    // value engine (which EXCLUDES cards for scale) leaves them with no value,
    // no glow, no read. Here — in the O(n) §3 card pass, reusing the same
    // hash-join maps the cardComps display already builds — we simulate a value
    // from PAST SALES OF THAT EXACT CARD, else that player's cards, and stamp it
    // as a ValueResult so the UI (glow ring + ComparableModal) reads it exactly
    // like a real engine value. It is a CARD-COMP value, not the hedonic engine:
    // signal is always null (no fabricated buy-signal), value.basis === 'card-comp'.
    //
    // Tier 1 — EXACT card (same player+year+set+cardNo+GRADE): median of the
    //   cardKey pool if n≥2. confidence 'high'. This is the strongest identity.
    // Tier 2 — SAME card, GRADE-ADJUSTED: exact-grade pool is thin (<2) but the
    //   card sold at OTHER grades (ladderKey pool ≥2 across grades). Estimate this
    //   grade from the ladder: take the rung with the grade NEAREST this card's
    //   grade and scale it by an empirical PSA-style grade multiplier (a graded
    //   card's value rises steeply with grade). The multiplier is a coarse,
    //   published-market-shaped curve indexed by grade number (raw≈1, 8≈1, 9≈1.6,
    //   9.5≈3, 10≈7) — scale = mult[target]/mult[nearest]. Defensible and simple;
    //   confidence 'medium'. If the target grade can't be scored (no gradeNum),
    //   fall back to the flat cross-grade ladder median.
    // Tier 3 — that PLAYER's cards: RETIRED Sep 27 2026 → abstain
    //   ('card:player-tier'). A player median cannot price a specific card
    //   (live 2.87× realized/value, forward tape 1.51×).
    // If none seat → no value (null). Never fabricated.
    // grade → relative value multiplier — now the EMPIRICAL ladder fitted above
    // (was a hardcoded constant curve). Only RATIOS between rungs are used, so
    // the absolute scale is irrelevant. Thin/off-ladder grades fall back to the
    // old constant inside gradeLadderFit.mult (honesty doctrine).
    const gradeMult = gradeLadderFit.mult;
    // (bid reads go through value.vsBidRead — the ONE all-in bid comparison)
    type CardTier = 'exact' | 'grade-adj' | 'player' | 'none';
    const tierCounts: Record<CardTier | 'gated', number> = { exact: 0, 'grade-adj': 0, player: 0, none: 0, gated: 0 };
    // recency-decayed weighted median (half-life 1y — the Goldin absolute path's
    // measured optimum; memorabilia cycles faster than estimate lots)
    const saleMsOf = (s: AuctionLot) => (s as AuctionLot & { _saleMs?: number })._saleMs ?? new Date(s.saleDate as string).getTime();
    // (stats.weightedMedian — the one lower-weighted-median definition)
    const decayedMedian = (pool: { p: number; ms: number }[], asOfMs: number = NOW_MS): number => {
      const m = weightedMedian(pool.map(x => [x.p, isNaN(x.ms) ? 0.25 : Math.pow(0.5, Math.max(0, (asOfMs - x.ms) / 31_557_600_000))] as [number, number]));
      return Number.isNaN(m) ? 0 : m;
    };
    // the pool's own dispersion as the band: 15/85 lerp quantiles; [min,max] at n=2
    const dispersionBand = (vals: number[]): [number, number] => {
      const v = vals.slice().sort((a, b) => a - b);
      if (v.length < 3) return [Math.round(v[0]), Math.round(v[v.length - 1])];
      return [Math.round(quantile(v, 0.15)), Math.round(quantile(v, 0.85))];
    };
    // ── TCG COMP TIER (P2, Sep 2 2026): Pokémon lifts from 0 valued. pokemonKey
    // (sub-markets.ts — year|set|#no|edition|GRADE) is the exact identity;
    // the ladder key drops the grade segment. Grade adjustment borrows the
    // SPORTS ladder ratios (gradeMult) as a proxy — labeled tier 'tcg-grade-adj',
    // capped 'low' until a Pokémon ladder is fitted (docs/ENGINE_SPEC_V2.md).
    // regex pokemonKey first; the advisory extraction keys only what it missed
    const pkKey = (x: AuctionLot): string | null => pokemonKey(x) ?? pokemonKeyFromExtract(x);
    const tcgByKey = new Map<string, AuctionLot[]>();
    const tcgByLadder = new Map<string, AuctionLot[]>();
    for (const sPk of lotsForSlug('pokemon')) {
      if (sPk.status !== 'sold' || !(sPk.realizedUsd! > 0) || !sPk.saleDate || hasConditionFlag(sPk.title) || llmConditionFlag(sPk)) continue;
      const k = pkKey(sPk); if (!k) continue;
      (tcgByKey.get(k) || tcgByKey.set(k, []).get(k)!).push(sPk);
      const lk = k.slice(0, k.lastIndexOf('|'));
      (tcgByLadder.get(lk) || tcgByLadder.set(lk, []).get(lk)!).push(sPk);
    }
    // THE TCG TIER PRICER (Oct 3 2026: one function for the live book AND
    // its point-in-time calibration — pools cut to sales strictly before
    // asOf, decay measured from asOf). Unchanged rules: exact identity ≥2 →
    // 'tcg-exact' (high at ≥4); else the grade ladder borrowing the sports
    // ladder ratios → 'tcg-grade-adj' (low).
    type TcgPrice = { value: number; low: number; high: number; poolIds: string[]; poolN: number; confidence: 'high' | 'medium' | 'low'; tier: 'tcg-exact' | 'tcg-grade-adj' };
    const priceTcg = (k: string, exactAll: AuctionLot[], asOfMs: number, selfId?: string): TcgPrice | null => {
      const before = (x: AuctionLot) => String(x.id) !== selfId && saleMsOf(x) < asOfMs;
      const exact = exactAll.filter(before);
      const gradeNum = parseFloat(k.slice(k.lastIndexOf('|') + 1).replace(/^[A-Z]+/, ''));
      if (exact.length >= 2) {
        const pool = exact.map(x => ({ p: x.realizedUsd!, ms: saleMsOf(x) }));
        const [low, high] = dispersionBand(pool.map(x => x.p));
        return { value: Math.round(decayedMedian(pool, asOfMs)), low, high, poolIds: exact.slice(-60).map(x => x.id), poolN: exact.length, confidence: exact.length >= 4 ? 'high' : 'medium', tier: 'tcg-exact' };
      }
      const ladder = (tcgByLadder.get(k.slice(0, k.lastIndexOf('|'))) || []).filter(before);
      if (ladder.length >= 2 && isFinite(gradeNum)) {
        const adj = ladder.map(x => {
          const xk = pkKey(x)!; const g = parseFloat(xk.slice(xk.lastIndexOf('|') + 1).replace(/^[A-Z]+/, ''));
          return { p: x.realizedUsd! * (gradeMult(gradeNum) / gradeMult(g)), ms: saleMsOf(x) };
        }).filter(x => x.p > 0);
        if (adj.length >= 2) {
          const [low, high] = dispersionBand(adj.map(x => x.p));
          return { value: Math.round(decayedMedian(adj, asOfMs)), low, high, poolIds: ladder.slice(-60).map(x => x.id), poolN: ladder.length, confidence: 'low', tier: 'tcg-grade-adj' };
        }
      }
      return null;
    };
    // point-in-time TCG residuals for the card gate (fit below with the
    // sports-card rows): recent sold Pokémon priced as of their own day
    const tcgResiduals: CardResidual[] = [];
    {
      const cut = NOW_MS - CARD_GATE.windowDays * 864e5;
      const rec = lotsForSlug('pokemon').filter(x => x.status === 'sold' && (x.realizedUsd || 0) > 0 && x.saleDate && saleMsOf(x) > cut && saleMsOf(x) < NOW_MS && !hasConditionFlag(x.title) && !llmConditionFlag(x));
      const step = Math.max(1, Math.ceil(rec.length / 6000));
      for (let i = 0; i < rec.length; i += step) {
        const x = rec[i];
        const k = pkKey(x); if (!k) continue;
        const pr = priceTcg(k, tcgByKey.get(k) || [], saleMsOf(x), String(x.id));
        if (pr && pr.value > 0) tcgResiduals.push({ tier: pr.tier, conf: pr.confidence, market: 'tcg', ms: saleMsOf(x), lr: Math.log(x.realizedUsd! / pr.value) });
      }
    }
    const tcgCounts = { exact: 0, 'grade-adj': 0, none: 0, noKey: 0, bidOnly: 0, gated: 0 };
    // the live TCG pass runs once the card gate is fit (below)
    const valueTcgLive = (cal: CardCalibration) => {
    for (const l of lotsForSlug('pokemon')) {
      if (l.status !== 'upcoming') continue;
      const lv = l as AuctionLot & { currentBid?: number; estLowUsd?: number; estHighUsd?: number; value?: ValueResult | null; abstain?: string };
      const bid = lv.currentBid || 0;
      if (!(bid > 0) || (lv.estLowUsd! > 0 && lv.estHighUsd! > 0)) continue;
      tcgCounts.bidOnly++;
      if (hasConditionFlag(l.title) || llmConditionFlag(l)) { lv.abstain = 'no-identity'; tcgCounts.none++; continue; }
      const k = pkKey(l);
      if (!k) { lv.abstain = 'no-identity'; tcgCounts.noKey++; continue; }
      const exact = sameObjectFilter(l, tcgByKey.get(k) || [], { queue: !opts.evalOnly });
      const pr = priceTcg(k, exact, NOW_MS, String(l.id));
      if (!pr || !(pr.value > 0)) { lv.abstain = 'tcg:pool<2'; tcgCounts.none++; continue; }
      const res = publishCardValue(l, cal, 'tcg', pr.tier, pr.confidence, pr.value, pr.low, pr.high, pr.poolIds, pr.poolN, bid,
        pr.confidence === 'low' ? 'tcg:grade-proxy-context-only' : null);
      if (res) { tcgCounts[pr.tier === 'tcg-exact' ? 'exact' : 'grade-adj']++; }
      else { tcgCounts.gated++; }
    }
    console.log(`[market] tcg value estimator: ${tcgCounts.exact + tcgCounts['grade-adj']}/${tcgCounts.bidOnly} bid-only pokémon valued · exact=${tcgCounts.exact} · grade-adj=${tcgCounts['grade-adj']} · gated=${tcgCounts.gated} · no-key=${tcgCounts.noKey} · thin=${tcgCounts.none} · keyed sold pools ${tcgByKey.size}`);
    };

    // ── THE CARD TIER PRICER (Sep 27 2026) — one function for the live book
    // AND its own point-in-time calibration below, so the band/bias the live
    // value wears are measured on exactly this pricer.
    //
    // RECENCY WINDOW: a card is priced ONLY by its recent sales. Measured on
    // the live book (Sep 14 → 27, exact tier): the error grows with the pool's
    // age — newest comp <6mo read 1.32× realized/value, 1–3y read 2.4×; the
    // 1952 Topps Jackie Robinson PSA 4 comped $1,068 off two 2008-09 sales and
    // sold $30,463. Decay re-weights WITHIN a pool but cannot age a pool that
    // is old as a whole. Tier pools keep sales ≤ CARD_WINDOW_Y old (a lone
    // exact sale only when ≤ CARD_SINGLE_Y), weighted with a short CARD_HL_Y
    // half-life (exact tier 0.49 → 0.27 median abs error, bias 1.46 → 1.11 on
    // that book). A keyed card whose pools hold only older sales abstains
    // ('card:stale').
    type CardPrice = {
      value: number | null; low: number | null; high: number | null; poolIds: string[]; poolN: number;
      confidence: 'high' | 'medium' | 'low'; tier: CardTier; stale: boolean;
    };
    const priceCard = (c: ReturnType<typeof parseCard>, exactAll: AuctionLot[], ladderAll: AuctionLot[], house: string, asOfMs: number, selfId?: string): CardPrice => {
      const out: CardPrice = { value: null, low: null, high: null, poolIds: [], poolN: 0, confidence: 'low', tier: 'none', stale: false };
      const ageY = (s: AuctionLot) => (asOfMs - saleMsOf(s)) / 31_557_600_000;
      // strictly BEFORE asOf (the calibration pass prices past sales as of their own day)
      const recentOf = (arr: AuctionLot[]) => arr.filter(s => { if (selfId && String(s.id) === selfId) return false; const a = ageY(s); return a > 0 && a <= CARD_WINDOW_Y; });
      const olderExists = (arr: AuctionLot[]) => arr.some(s => ageY(s) > CARD_WINDOW_Y && String(s.id) !== selfId);
      const recentMedian = (pool: { p: number; ms: number; w?: number }[]) => {
        const m = weightedMedian(pool.map(x => [x.p, Math.pow(0.5, Math.max(0, (asOfMs - x.ms) / 31_557_600_000) / CARD_HL_Y) * (x.w ?? 1)] as [number, number]));
        return Number.isNaN(m) ? 0 : m;
      };
      const exactR = recentOf(exactAll);
      const ladderR = recentOf(ladderAll);
      const exactOk = exactR.length >= 2 || (exactR.length === 1 && ageY(exactR[0]) <= CARD_SINGLE_Y);
      if (exactOk) {
        // Tier 1 — exact same card + grade, recent comps venue-adjusted to this house.
        const pool = exactR.map(s => ({ p: venueAdj(s, house), ms: saleMsOf(s) }));
        // (Oct 6, wave 3, FLAGS.cardThinMedian) a thin pool prices at its
        // plain median: the short-half-life weighted median of 2–3 sales is
        // simply the newest one
        out.value = Math.round(getEngineFlags().cardThinMedian && pool.length <= CARD_THIN.n
          ? statsMedian(pool.map(x => x.p)) : recentMedian(pool));
        [out.low, out.high] = dispersionBand(pool.map(x => x.p));
        out.poolIds = exactR.map(s => s.id); out.poolN = exactR.length;
        // (Oct 6, pricing wave 2) ONE sale is one price, not a market: a
        // lone exact comp prices at most 'low' (67 of 147 live card values
        // stood on n=1 at 'medium')
        out.confidence = exactR.length >= 4 ? 'high' : exactR.length >= 2 ? 'medium' : 'low';
        out.tier = 'exact';
        return out;
      }
      if (ladderR.length >= 2 && c.gradeNum != null && !c.gradeQual) {
        // Tier 2 — same card (same variant + serial run: the ladder key),
        // cross-grade → every CLEAN numeric recent rung grade-adjusted to THIS
        // grade by the empirical ladder ratio, then the weighted median. Only
        // a card with a numeric, unqualified grade is laddered — a raw /
        // Authentic / (OC)-qualified card has no rung to scale to (the old
        // flat-ladder fallback priced a raw card at its graded copies'
        // median). GRADE PROXIMITY: a rung's vote halves per grade point from
        // the target — a 1977 Ryan PSA 9 sale ($919) outvotes a stack of
        // scaled-up PSA 4-5 copies (the ladder ratio is a market-wide
        // average; far rungs carry its error multiplied).
        // NEIGHBOUR RUNGS ONLY (Oct 5 2026): a rung more than
        // CARD_GA_MAX_STEP grades away never prices this card — the
        // market-wide ladder ratio cannot carry one card's grade premium
        // across whole grades. Point-in-time record of the tier (every sold
        // card priced as of its own day; trailing 365d): ±30% hit medium
        // 34.6% → 48.5%, low 28.8% → 46.5% (year to Oct 2025: medium 31.8%
        // → 55.5%, low 26.4% → 41.3%); live (Sep 14 book, raw tier value):
        // medium 19.3% → 57.1%, low 33.0% → 44.8%. It prices fewer cards
        // (the far-rung ones abstain 'card:pool<2'). Publication stays held
        // (CARD_TIER_HOLD — the bias-corrected live values missed the bar).
        // docs/ENGINE_LANES.md §10.
        const target = c.gradeNum;
        const adj = ladderR
          .filter(s => !(s as PLot)._card?.gradeQual)
          .map(s => ({ g: (s as PLot)._card?.gradeNum ?? null, p: venueAdj(s, house), ms: saleMsOf(s) }))
          .filter(r => r.p > 0 && r.g != null && Math.abs(r.g - target) <= CARD_GA_MAX_STEP)
          .map(r => ({ p: r.p * (gradeMult(target) / gradeMult(r.g!)), ms: r.ms, w: Math.pow(0.5, Math.abs(r.g! - target)) }));
        if (adj.length >= 2) {
          out.value = Math.round(recentMedian(adj));
          [out.low, out.high] = dispersionBand(adj.map(x => x.p));
          out.poolIds = ladderR.map(s => s.id); out.poolN = ladderR.length;
          out.confidence = adj.length >= 4 ? 'medium' : 'low';
          out.tier = 'grade-adj';
          return out;
        }
      }
      out.stale = olderExists(exactAll) || olderExists(ladderAll);
      return out;
    };

    // ── CARD CALIBRATION + THE PUBLISH GATE, point-in-time (Sep 27 / Oct 3
    // 2026) — the tier pricer run on recently sold cards AS OF each one's own
    // sale day (pools strictly before it), so realized / value is an honest
    // out-of-sample residual. app/lib/cards-gate.ts fits, from these rows
    // (+ the TCG rows above): the per-tier bias multiplier + 13/87 band +
    // max-bid quantile the live value wears (last 120d), and the per market ×
    // tier × confidence PUBLISH GATE over the last 365d (±30% hit ≥ 45%,
    // |bias| ≤ 15% after the point-in-time correction). A value in a failing
    // cell abstains with the cell's reason code (ENGINE_FLAGS.cardGate).
    let cardCalib: CardCalibration;
    {
      const CAL_MAX = 12000;
      const cut = NOW_MS - CARD_GATE.windowDays * 864e5;
      const recentSold = (sportsSold as PLot[]).filter(s => CARD_SLUGS.has(s.artist) && s._card && saleMsOf(s) > cut && saleMsOf(s) < NOW_MS && !hasConditionFlag(s.title));
      const step = Math.max(1, Math.ceil(recentSold.length / CAL_MAX));
      const rows: CardResidual[] = [];
      for (let i = 0; i < recentSold.length; i += step) {
        const s = recentSold[i];
        const c = s._card!;
        const ck = cardKey(c); const lk = cardLadderKey(c);
        const pr = priceCard(c, (ck ? byCardKey.get(ck) : undefined) || [], (lk ? byLadderKey.get(lk) : undefined) || [], String(s.auctionHouse), saleMsOf(s), String(s.id));
        if (pr.value && pr.value > 0 && s.realizedUsd! > 0) rows.push({ tier: pr.tier, conf: pr.confidence, market: 'sports', ms: saleMsOf(s), lr: Math.log(s.realizedUsd! / pr.value) });
      }
      // (Oct 6, wave 4, FLAGS.cardBandWide) the 10/90 band (13/87 covered
      // 65–74% of live card outcomes)
      cardCalib = fitCardCalibration(rows.concat(tcgResiduals), NOW_MS, getEngineFlags().cardBandWide ? CARD_BAND_WIDE_Q : undefined);
      console.log(`[market] card tier calibration (pit, ${recentSold.length} sold cards in ${CARD_GATE.windowDays}d, sampled 1/${step}; ${rows.length} sports + ${tcgResiduals.length} tcg residuals): ${JSON.stringify(cardCalib.tiers)}`);
      console.log(`[market] card publish gate (${CARD_GATE.windowDays}d OOS, ±30% ≥ ${CARD_GATE.within30Pct}% & |bias| ≤ ${CARD_GATE.maxBias}×, n ≥ ${CARD_GATE.minN}): ${Object.entries(cardCalib.cells).map(([k, c]) => `${k} n${c.n} w30=${c.within30Pct ?? '-'} b=${c.bias ?? '-'} ${c.pass ? 'PUBLISH' : c.reason}`).join(' · ')}`);
      if (markets.all?.analytics) (markets.all.analytics as unknown as Record<string, unknown>).cardCalibration = { ...cardCalib.tiers, gate: cardCalib.cells };
    }
    // THE CARD PUBLISH STEP (Oct 3): bias + band + buyer's fields + the gate,
    // shared by the sports-card and TCG tiers. Returns the stamped value, or
    // null when the gate withheld it (the lot then carries the reason).
    const publishCardValue = (
      l: AuctionLot, cal: CardCalibration, market: 'sports' | 'tcg', tier: string, confidence: 'high' | 'medium' | 'low',
      raw: number, rawLow: number | null, rawHigh: number | null, poolIds: string[], poolN: number, bid: number,
      partialAbstain: string | null,
    ): ValueResult | null => {
      const lv = l as AuctionLot & { value?: ValueResult | null; abstain?: string };
      const tc = cal.tiers[tier];
      let value = raw, low = rawLow ?? raw, high = rawHigh ?? raw;
      let mbAllIn: number | null = null;
      if (tc) {
        value = Math.round(raw * tc.bias);
        low = Math.round(value * tc.lo); high = Math.round(value * tc.hi); mbAllIn = value * tc.mb;
      }
      // (Oct 5 2026) a tier with no calibration publishes nothing: its band
      // would be the raw spread of one or two comps (live: 26% coverage); and
      // a HELD tier publishes nothing whatever its cell reads (see
      // CARD_TIER_HOLD)
      const g0 = cardGate(cal, market, tier, confidence);
      const g = !tc ? { ...g0, pass: false, reason: 'card:uncalibrated' as const }
        : CARD_TIER_HOLD.has(tier) ? { ...g0, pass: false, reason: 'card:gate-accuracy' as const }
          : g0;
      const flagsNow = getEngineFlags();
      // shadow: the candidate's verdict on the same priced value (never served)
      if (SHADOW) {
        const candPass = !ENGINE_FLAGS_CANDIDATE.cardGate || g.pass;
        if (candPass) shadowValues.set(String(l.id), { compValueUsd: value, low, high, confidence, basis: 'card-comp', ...buyerFields(l, value, Math.min(low, value), Math.max(high, value), mbAllIn) });
      }
      if (flagsNow.cardGate && !g.pass) {
        lv.value = null;
        lv.abstain = g.reason || 'card:uncalibrated';
        return null;
      }
      const v = {
        poolIds, n: poolN, compValueUsd: value, low: Math.min(low, value), high: Math.max(high, value), compRatio: null, signal: null,
        estimateUsd: value, // no house estimate — the comp value IS the estimate
        // a below/above-BID call only on a value that reflects THIS card
        vsBid: confidence === 'low' || !(bid > 0) ? null : vsBidRead(l, bid, value),
        confidence, exact: null, basis: 'card-comp', cardTier: tier,
        ...(confidence === 'low' && partialAbstain ? { abstain: partialAbstain } : {}),
        ...buyerFields(l, value, Math.min(low, value), Math.max(high, value), mbAllIn),
        ...(g.within30Pct != null ? { gate: { n: g.n, within30Pct: g.within30Pct, bias: g.bias } } : {}),
      } as ValueResult;
      lv.value = v;
      delete lv.abstain;
      return v;
    };
    valueTcgLive(cardCalib);


    // live-card comps: exact cardKey → last sales; ladderKey → grade ladder.
    // Stamped on the LIVE lot objects (they're in `all`, so the stamp flows to
    // corpus + served shards + upcoming.json). playerSlug stamps every live
    // sports lot so the client links to /player without re-parsing.
    /** THE CARD RECORD (W17) of one card from its exact-key pool + its grade
     *  ladder — the cardComps stamp: the newest 5 sales with their ids (so
     *  the page marks the rows the value read, value.poolIds), every rung
     *  and the card's own record with the pricer's window (the last
     *  CARD_WINDOW_Y as of this build: median + n) and the years on file, so
     *  an all-time median never prints undated beside a value read from last
     *  year's sales. null when the card has no sales and no rungs. One
     *  function for the live stamp and the settled one (W31). */
    type CardRecordStamp = NonNullable<AuctionLot['cardComps']>;
    const cardRecordOf = (exact: AuctionLot[], ladder: AuctionLot[], own: ReturnType<typeof parseCard> | null): CardRecordStamp | null => {
      const lastSales = exact.slice().sort((a, b) => (a.saleDate! < b.saleDate! ? 1 : -1)).slice(0, 5)
        .map(s => ({ id: String(s.id), d: s.saleDate, p: Math.round(s.realizedUsd!) }));
      // ONE POOL, ONE COUNT (Nov 29 2026, lib/card-rungs): a rung is one grade
      // as the pricer keys it, and the lot's own rung is `exact` itself — the
      // record below and its rung can no longer print two counts
      const gradeLadder = ladderRungs(ladder as PLot[], exact as PLot[], own, NOW_MS);
      if (!lastSales.length && !gradeLadder.length) return null;
      const st = cardRecordStamp(exact.map(s => ({ d: s.saleDate, p: s.realizedUsd! })), NOW_MS);
      return {
        med: exact.length ? Math.round(median(exact.map(s => s.realizedUsd!))) : null,
        n: exact.length,
        lastSales,
        gradeLadder: gradeLadder.length > 1 ? gradeLadder : [],
        r: st.r,
        ...(st.s ? { s: st.s } : {}),
      };
    };
    let stamped = 0, laddered = 0, soldStamped = 0;
    // CROSS-HOUSE LIVE COLLISIONS — the same cardKey live at 2+ houses right
    // now (the venue-arbitrage read no single-house tool can produce). Built
    // in a pre-pass so every card's stamp can cite its siblings.
    const liveByCardKey = new Map<string, { id: string; house: string; bid: number }[]>();
    for (const l of all) {
      if (l.status !== 'upcoming' || !CARD_SLUGS.has(l.artist) || l.subCat === 'tcg-other') continue;
      const ck = cardKey(cardIdOf(l));
      if (!ck) continue;
      const arr = liveByCardKey.get(ck) || [];
      arr.push({ id: String(l.id), house: String(l.auctionHouse), bid: (l as AuctionLot & { currentBid?: number }).currentBid || 0 });
      liveByCardKey.set(ck, arr);
    }
    let crossLiveStamped = 0;
    for (const l of all) {
      if (!SPORT_SET.has(l.artist)) continue;
      // Stamp playerSlug/playerName on SOLD sports OBJECT lots too (game-used,
      // trophies-awards, tickets-passes, sports-memorabilia — NOT sports-cards,
      // which are corpus-only/engine-excluded and keyed separately). Without
      // this the client comp path (soldCompBand/compPoolRead) can't gate a
      // realized band to the same PLAYER, so a Chad Ochocinco jersey comps
      // against Trout/Bird/Jordan. The §3 pass already parsed these lots'
      // player into _pid/_pname (same objects live in `all`), so reuse it —
      // fall back to a fresh playerOf() parse for any lot §3 skipped (no
      // realizedUsd/saleDate). Idempotent: re-running overwrites the same slug.
      // (Oct 6, sports labeling wave) every CLOSED object lot — a passed /
      // unresolved jersey names its athlete exactly as a sold one does (the
      // re-audit counted bought-in lots with no player as missing)
      if (l.status !== 'upcoming' && !CARD_SLUGS.has(l.artist)) {
        const sw = l as AuctionLot & { _pid?: string | null; _pname?: string | null; playerSlug?: string | null; playerName?: string | null };
        // §3 stamped _pid through the keep rule on the sold rows it read; a
        // row §3 skipped (no price / date) gets the same rule here
        let pid = sw._pid ?? null, pname = sw._pname ?? null;
        if (!objectsRead.has(l)) { const p = objectPlayerOf(l); pid = p.playerSlug; pname = p.player; }
        sw.playerSlug = pid; sw.playerName = pname;
        if (pid) soldStamped++;
        continue;
      }
      if (l.status !== 'upcoming') continue;
      const lw = l as AuctionLot & { playerSlug?: string | null; playerName?: string | null; cardComps?: unknown };
      if (CARD_SLUGS.has(l.artist)) {
        if (l.subCat === 'tcg-other') continue;
        const c = cardIdOf(l);
        const ca = athleteOf(c, l.title || '');
        // (r6) a single the slot readers can't name — a numberless pre-war /
        // oddball issue ("1954 Red Heart Stan Musial"), or a slot run that is
        // not a person ("#50 Jackie Robinson Inaugural Bowman Card"): the one
        // KNOWN player it names. A known slot read is never overridden.
        const np = athleteOf(rosterCardPlayerOf(l.title || '', knownPlayers), l.title || '');
        // (W16) no read → a confident existing id stays (no re-read: a card's
        // player is its slot)
        const how = stampPlayer(lw, np.player ? np : ca, keepPlayers);
        keepStats[`card-${how}`] = (keepStats[`card-${how}`] || 0) + 1;
        // a condition-flagged lot must not wear a clean-comp floor: no
        // cardComps → no deep-value seat, no misleading "med" on the page
        if (hasConditionFlag(l.title) || llmConditionFlag(l)) continue;
        const ck = cardKey(c); const lk = cardLadderKey(c);
        // same-object veto (advisory): drop exact comps the pair check judged
        // a different item; the pool is returned untouched with extraction off
        const exact: AuctionLot[] = sameObjectFilter(l, (ck ? byCardKey.get(ck) : undefined) || [], { queue: !opts.evalOnly });
        const ladder: AuctionLot[] = (lk ? byLadderKey.get(lk) : undefined) || [];
        const rec = cardRecordOf(exact, ladder, c);
        if (rec) lw.cardComps = rec;
        const gradeLadder = rec?.gradeLadder || [];
        // cross-house: this exact card (key incl. grade) live elsewhere NOW
        {
          // ANOTHER house only (Oct 9 2026): the stamp used to match the
          // lot's own house too — 182 of 202 entries on the Oct 9 book were
          // Goldin→Goldin / REA→REA copies, which LotPage printed as "Also
          // live at Goldin" on a Goldin lot. Same-house copies are the fold's.
          const sibs = (ck ? liveByCardKey.get(ck) : undefined)?.filter(x => x.id !== String(l.id) && x.house !== String(l.auctionHouse)) || [];
          if (sibs.length) {
            (lw as AuctionLot & { crossLive?: unknown }).crossLive = sibs
              .sort((a, b) => a.bid - b.bid).slice(0, 3)
              .map(x => ({ id: x.id, house: x.house, bid: x.bid }));
            crossLiveStamped++;
          } else {
            // a stamp from an earlier night (or the old same-house match) never lingers
            delete (lw as AuctionLot & { crossLive?: unknown }).crossLive;
          }
          stamped++;
          if (gradeLadder.length > 1) laddered++;
        }

        // ── simulate a value for bid-only cards (live bid, no house estimate) ──
        const lv = l as AuctionLot & {
          currentBid?: number; estLowUsd?: number; estHighUsd?: number;
          estimateLow?: number; estimateHigh?: number; value?: ValueResult | null;
        };
        const hasEstimate = (lv.estLowUsd! > 0 && lv.estHighUsd! > 0) || (lv.estimateLow! > 0 && lv.estimateHigh! > 0);
        const bid = lv.currentBid || 0;
        if (bid > 0 && !hasEstimate) {
          // ── P0-2 (Sep 2 2026): tier honesty. Tier 1/2 pools used ALL sales
          // (a 2019 PSA-9 priced a 2026 listing at par) while tier 3 cut at 24
          // months; the forward tape read medRatio 1.326 with only 18% within
          // ±30%. Now: recency decay (half-life 1y) on every tier's weighted
          // median; the band comes from the pool's own dispersion (15/85 lerp
          // quantiles, [min,max] at n=2) instead of low=high=value; an n=2
          // exact pool is 'medium', not 'high'; bid reads gross the bid to
          // all-in (vsBidRead) before comparing to the all-in comp value.
          let value: number | null = null;
          let low: number | null = null, high: number | null = null;
          let poolIds: string[] = [];
          let poolN = 0;                 // true comp count (poolIds is capped for shard size)
          let confidence: 'high' | 'medium' | 'low' = 'low';
          let tier: CardTier = 'none';
          let abstain: AbstainReason | null = null;
          const house = String(l.auctionHouse);

          // THE CARD TIER PRICER (above) + its point-in-time tier calibration:
          // the value is bias-corrected and wears the measured outcome band
          const pr = priceCard(c, exact, ladder, house, NOW_MS);
          if (pr.value != null && pr.value > 0) {
            // raw tier price — publishCardValue applies the tier bias/band
            value = pr.value; low = pr.low; high = pr.high;
            poolIds = pr.poolIds; poolN = pr.poolN; confidence = pr.confidence; tier = pr.tier;
          }
          const staleSeen = pr.stale;

          // Tier 3 — that player's cards — ABSTAINS (Sep 27 2026). A player
          // median cannot price a specific card: measured on the live book
          // (Sep 14 → 27, n=1,775) the tier ran realized/value 2.87× with a
          // 3.10 median abs error and 12% within ±30% (the forward tape read
          // 1.51× on its graded rows). A blank beats a wrong number: no value
          // is published; the reason is served on the lot — 'card:pool<2'
          // when the card is keyed but its exact/ladder pools are thin,
          // 'card:player-tier' when only a player pool could have priced it.
          if (value == null) abstain = staleSeen ? 'card:stale' : (ck || lk) ? 'card:pool<2' : c.playerSlug ? 'card:player-tier' : 'no-identity';
          // (Oct 6, wave 7, FLAGS.cardNewRelease) a fresh release trades down
          // as its print run reaches the market: its weeks-old comps over-call
          // it (trailing-year point-in-time record: 52% median error, realized
          // 0.79× the value, vs 28% for older sets)
          else if (getEngineFlags().cardNewRelease && isNewReleaseCard(c.year, NOW_MS)) { value = null; abstain = 'card:new-release'; }

          if (value != null && value > 0) {
            // signal is never asserted on cards; a vsBid call only on a value
            // that reflects THIS card (non-'low' — a low-confidence value is
            // context only). The publish gate may still withhold it (Oct 3).
            const pub = publishCardValue(l, cardCalib, 'sports', tier, confidence, value, low, high, poolIds, poolN, bid,
              'card:player-median-context-only');
            if (pub) tierCounts[tier]++; else tierCounts.gated++;
          } else {
            tierCounts.none++;
            (lv as AuctionLot & { abstain?: string }).abstain = abstain || 'card:pool<2';
          }
        }
      } else {
        const p = objectPlayerOf(l);
        lw.playerSlug = p.playerSlug; lw.playerName = p.player;
      }
    }
    // ── THE SETTLED CARD APPRAISAL (W31) — the served SOLD card / Pokémon
    // sample (scripts/lib/served-sample: the rows that reach the wire) in the
    // settled scope, through the same tier pricer + publish gate as a live
    // bid-only card tonight: pools as of NOW_MS with the row itself kept out
    // (priceCard / priceTcg selfId), the W17 card record beside it (cardComps:
    // the card's other sales — never its own hammer — with the past-year
    // median + n), no bid read (bid 0 → vsBid null). Advisory, like §1b.
    if (SETTLED) {
      const t2 = Date.now();
      let cValued = 0, cAbstained = 0, cRecords = 0, cSeen = 0, cCarried = 0, cAt = 0;
      const cCut = settledCut(TODAY, SETTLED.months);
      try {
        const { servedSoldSample } = require('./lib/served-sample') as typeof import('./lib/served-sample');
        const sample = servedSoldSample(lotsForSlug('sports-cards').concat(lotsForSlug('graded-cards'), lotsForSlug('pokemon')));
        const cut = settledCut(TODAY, SETTLED.months);
        for (const l of all) {
          cAt++;
          if (l.status !== 'sold' || !(l.realizedUsd! > 0) || !l.saleDate || l.saleDate.slice(0, 10) < cut || !sample.has(String(l.id))) continue;
          const self = String(l.id);
          const lw = l as AuctionLot & { value?: ValueResult | null; abstain?: string; valueAsOf?: string; cardComps?: unknown };
          const stamp = (pub: ValueResult | null, abstain: string) => {
            if (pub) { lw.value = settledValueOf(pub); lw.valueAsOf = TODAY; cValued++; }
            else { lw.value = null; lw.abstain = abstain; cAbstained++; }
          };
          if (l.artist === 'pokemon') {
            cSeen++;
            if (hasConditionFlag(l.title) || llmConditionFlag(l)) { stamp(null, 'no-identity'); continue; }
            const k = pkKey(l);
            if (!k) { stamp(null, 'no-identity'); continue; }
            const pr = priceTcg(k, sameObjectFilter(l, tcgByKey.get(k) || [], { queue: false }), NOW_MS, self);
            if (!pr || !(pr.value > 0)) { stamp(null, 'tcg:pool<2'); continue; }
            // the gate withholds through publishCardValue (it stamps the reason itself)
            const pub = publishCardValue(l, cardCalib, 'tcg', pr.tier, pr.confidence, pr.value, pr.low, pr.high, pr.poolIds, pr.poolN, 0,
              pr.confidence === 'low' ? 'tcg:grade-proxy-context-only' : null);
            if (pub) stamp(pub, ''); else cAbstained++;
            continue;
          }
          if (!CARD_SLUGS.has(l.artist) || l.subCat === 'tcg-other') continue;
          cSeen++;
          // a condition-flagged card wears no clean-comp record and no value (the live rule)
          if (hasConditionFlag(l.title) || llmConditionFlag(l)) continue;
          const c = cardIdOf(l);
          const ck = cardKey(c); const lk = cardLadderKey(c);
          const exact: AuctionLot[] = sameObjectFilter(l, ((ck ? byCardKey.get(ck) : undefined) || []).filter(s => String(s.id) !== self), { queue: false });
          const ladder: AuctionLot[] = ((lk ? byLadderKey.get(lk) : undefined) || []).filter(s => String(s.id) !== self);
          const rec = cardRecordOf(exact, ladder, c);
          if (rec) { lw.cardComps = rec; cRecords++; }
          const pr = priceCard(c, exact, ladder, String(l.auctionHouse), NOW_MS, self);
          if (pr.value == null || !(pr.value > 0)) { stamp(null, pr.stale ? 'card:stale' : (ck || lk) ? 'card:pool<2' : c.playerSlug ? 'card:player-tier' : 'no-identity'); continue; }
          if (getEngineFlags().cardNewRelease && isNewReleaseCard(c.year, NOW_MS)) { stamp(null, 'card:new-release'); continue; }
          const pub = publishCardValue(l, cardCalib, 'sports', pr.tier, pr.confidence, pr.value, pr.low, pr.high, pr.poolIds, pr.poolN, 0,
            'card:player-median-context-only');
          if (pub) stamp(pub, ''); else cAbstained++;
        }
      } catch (e) {
        // the card rows the failed pass never reached keep last night's read
        // (lib/settled-appraisal carrySettled: only a row with nothing stamped
        // tonight, still a priced sale, in scope, read within the carry window)
        for (let i = Math.max(0, cAt - 1); i < all.length; i++) {
          const l = all[i];
          if (!(l.artist === 'pokemon' || CARD_SLUGS.has(l.artist)) || !l.saleDate || l.saleDate.slice(0, 10) < cCut) continue;
          if (carrySettled(l as never, priorSettled.get(String(l.id)), TODAY)) cCarried++;
        }
        console.log(`::warning title=settled card appraisals failed::${(e as Error).message} — ${cValued} card rows stamped before the failure; ${cCarried} unreached rows keep their last read`);
      }
      console.log(`[market] settled card appraisals (W31): ${cValued} valued · ${cAbstained} abstained · ${cRecords} card records (W17) over ${cSeen} served sold card / Pokémon rows in scope · ${((Date.now() - t2) / 1000).toFixed(0)}s`);
    }
    console.log(`[market] player-id keep rule (W16): ${JSON.stringify(keepStats)} · keep roster ${keepPlayers.size}`);
    console.log(`[market] live-card comps: ${stamped} cards stamped (${laddered} w/ grade ladder) · ${soldStamped} sold sports-object lots player-stamped · players+cards pass ${((Date.now() - tPl) / 1000).toFixed(0)}s`);
    const cardValued = tierCounts.exact + tierCounts['grade-adj'] + tierCounts.player;
    const cardBidOnly = cardValued + tierCounts.none + tierCounts.gated;
    console.log(`[market] card value estimator: ${cardValued}/${cardBidOnly} bid-only cards valued (${cardBidOnly ? (100 * cardValued / cardBidOnly).toFixed(1) : '0'}%) · tier1 exact=${tierCounts.exact} · tier2 grade-adj=${tierCounts['grade-adj']} · tier3 player=${tierCounts.player} · gated=${tierCounts.gated} · none=${tierCounts.none}`);
    console.log(`[market] cross-house live collisions stamped: ${crossLiveStamped}`);
  }
  // THE LIVE-BID FLOOR (Oct 6 2026, value.floorAtBid): every served value —
  // hedonic and card tier — at or above the hammer bid already on the lot
  // (×1.1 inside the sale's last 3 days). Applied at publish, after every
  // value is stamped, so the tape, the calls ledger and the book all carry it.
  {
    let floored = 0;
    for (const l of all) {
      if (l.status !== 'upcoming') continue;
      const lw = l as AuctionLot & { value?: ValueResult | null; currentBid?: number; saleDateTime?: string | null };
      if (!lw.value || !((lw.currentBid || 0) > 0)) continue;
      const f = floorAtBid(pullTowardBid(lw.value, lw), lw, NOW_MS); // (wave 7, FLAGS.bidPull) the RR value moves part-way to the bid first
      if (f !== lw.value) { lw.value = f; if (f.bidFloor != null) floored++; }
    }
    console.log(`[market] live-bid floor: ${floored} served values lifted to the bid on the lot`);
  }
  // THE BID READ'S CLOCK (Oct 6 2026, pricing wave 2, value.vsBidLive): a
  // bid far from the close is merely early — the closing surge is ahead of it
  // (8+ days out a Goldin lot closes at ~5.7× its nightly bid), so "below
  // recent comps" on it read 130 of 147 live card values. The comps-vs-bid
  // read ships only inside VSBID_WINDOW_DAYS of the close.
  {
    let cleared = 0;
    for (const l of all) {
      if (l.status !== 'upcoming') continue;
      const lw = l as AuctionLot & { value?: ValueResult | null; saleDateTime?: string | null };
      if (!lw.value?.vsBid) continue;
      if (!vsBidLive(lw, NOW_MS)) { lw.value = { ...lw.value, vsBid: null }; cleared++; }
    }
    console.log(`[market] bid read: ${cleared} vs-bid reads withheld (close > ${VSBID_WINDOW_DAYS}d away)`);
  }
  // ── THE SETTLED APPRAISAL'S RECORD (W31): every sold row stamped tonight
  // (hedonic §1b + card §3), graded where the hammer is recent — rows sold in
  // the last 60 days, today's value vs what they realized (all-in to all-in),
  // reported like the live gate (median abs error, ±30%, bias) — plus the
  // value / realized ratio by sale age (the estimate-anchor diagnostic).
  // data/qa/settled-appraisal.json; never a gate, never a publish block.
  if (SETTLED) {
    try {
      const stamped: AuctionLot[] = [];
      for (const l of all) if (l.status === 'sold' && (l as AuctionLot & { valueAsOf?: string }).valueAsOf === TODAY) stamped.push(l);
      const grade = gradeSettled(stamped as never, TODAY, 60);
      const cohorts = cohortRatios(stamped as never, TODAY);
      const bytes = (() => { let b = 0, n = 0; for (const l of stamped) { if ((n++ & 15) === 0) b += JSON.stringify((l as AuctionLot & { value?: unknown }).value).length + 25; } return Math.round(b * 16 / 1048576 * 10) / 10; })();
      const g = grade.all;
      console.log(`[market] settled appraisals (W31) record: ${stamped.length} rows stamped valueAsOf ${TODAY} (~${bytes}MB on the wire) · 60d check n=${g.n}: medErr ${g.medAbsErrPct ?? '-'}% · ±30% ${g.within30Pct ?? '-'}% · bias ${g.bias ?? '-'}× · by path e/n/c: ${(['e', 'n', 'c'] as const).map(k => `${k} n${grade.byPath[k].n} ${grade.byPath[k].medAbsErrPct ?? '-'}%/${grade.byPath[k].within30Pct ?? '-'}%/${grade.byPath[k].bias ?? '-'}×`).join(' · ')}`);
      console.log(`[market] settled appraisals (W31) realized/value by sale age: ${Object.entries(cohorts).map(([k, c]) => `${k} n${c.all.n} med ${c.all.medRatio ?? '-'} [${c.all.q1 ?? '-'}–${c.all.q3 ?? '-'}]`).join(' · ')}`);
      const qa = path.join(process.cwd(), 'data', 'qa');
      fs.mkdirSync(qa, { recursive: true });
      fs.writeFileSync(path.join(qa, 'settled-appraisal.json'), JSON.stringify({
        generatedAt: new Date().toISOString(), valueAsOf: TODAY, engineVersion: ENGINE_VERSION,
        hedonic: settledStats, stampedRows: stamped.length, wireMbEstimate: bytes, grade, cohorts,
      }, null, 2));
    } catch (e) { console.log(`::warning title=settled appraisal record failed::${(e as Error).message}`); }
    if (!opts.evalOnly) {
      try { console.log(`[market] settled reads: ${saveSettledReads(all as never)} saved for the next build`); }
      catch (e) { console.log(`::warning title=settled reads not saved::${(e as Error).message} — the next build re-reads from the last saved file`); }
    }
  }
  // the point-in-time evaluation seam stops here: every upcoming lot now
  // carries the value/abstain/cardComps it would have been served
  if (opts.evalOnly) {
    for (const l of all) { const t = l as AuctionLot & { _v?: unknown; _saleMs?: unknown }; delete t._v; delete t._saleMs; }
    setTimeIndex(null);
    setHouseBias(null);
    return all;
  }

  markPhase('market: players + cards');
  // ── 3f · stats.json rows for corpus-only / non-ARTISTS slugs ──
  // The nightly stats loop iterates ARTISTS, which OMITS sports-cards (corpus-
  // only), sports-memorabilia, and the 3 culture slugs — so the client reads
  // "no data / no record / empty analytics" for those whole verticals. Compute
  // each here at build from the FULL corpus with the SAME computeStats every
  // other maker uses. (sports-cards is corpus-only; the others just fell
  // through the ARTISTS gap — same fix either way.)
  {
    const { computeStats } = require('./compute-stats');
    const statsPath = path.join(SERVED, 'stats.json');
    const STATS_SLUGS = ['sports-cards', 'sports-memorabilia', 'movie-tv', 'music-memorabilia', 'entertainment-memorabilia'];
    try {
      const stats = JSON.parse(fs.readFileSync(statsPath, 'utf8'));
      for (const slug of STATS_SLUGS) {
        const slugLots = lotsForSlug(slug);
        if (!slugLots.length) continue;
        stats[slug] = { ...computeStats(slugLots, stats[slug] || null), crawl: servedLastCrawl(SERVED) };
        console.log(`[market] stats.json: ${slug} row (${slugLots.length} lots, record $${(stats[slug].recordPrice || 0).toLocaleString()})`);
      }
      fs.writeFileSync(statsPath, JSON.stringify(stats, null, 2));
    } catch (e) { console.warn('[market] stats.json rows update failed:', (e as Error).message); }
  }

  // ── 3g · sub-market reads: per vertical, each tracked slug with the STRONGEST
  // honest read its data supports — a verified CI'd maker index, else measured
  // demand (%-over-estimate), else descriptive (typical/record/volume). No
  // fabricated appreciation: a descriptive slug carries no movement number.
  // Reads the fresh stats.json (rewritten in 3f) for the descriptive layer, the
  // full corpus for demand/coverage/sell-through, and makerIndex for 'index'.
  let subMarkets: ReturnType<typeof buildSubMarkets> = {};
  try {
    const statsBySlug = JSON.parse(fs.readFileSync(path.join(SERVED, 'stats.json'), 'utf8'));
    subMarkets = buildSubMarkets(all, statsBySlug, makerIndex);
    const breakdown = Object.entries(subMarkets).map(([v, rows]) => {
      const c = { index: 0, demand: 0, descriptive: 0 };
      for (const r of rows) c[r.readType]++;
      return `${v}[i${c.index} d${c.demand} x${c.descriptive}]`;
    }).join(' ');
    console.log(`[market] subMarkets: ${breakdown}`);
  } catch (e) {
    // load-bearing for the lander hero + every dossier read: a missing/corrupt
    // stats.json must FAIL the build (last-good market.json stays live) — a
    // green exit must never publish market.json with empty subMarkets.
    throw new Error(`[market] subMarkets build failed: ${(e as Error).message}`);
  }

  // sub-category DRILL rows (new `drills` key — additive; subMarkets untouched)
  let drills: ReturnType<typeof buildDrillRows> = {};
  try {
    drills = buildDrillRows(all);
    const breakdown = Object.entries(drills).map(([v, rows]) => {
      const c = { index: 0, demand: 0, descriptive: 0 };
      for (const r of rows) c[r.readType]++;
      return `${v}[i${c.index} d${c.demand} x${c.descriptive}]`;
    }).join(' ');
    console.log(`[market] drills: ${breakdown}`);
  } catch (e) { console.warn('[market] drills build failed:', (e as Error).message); }

  // ── VERTICAL REPEAT-SALE (the read ladder's top rung, Aug 6 2026) ─────────
  // Same engine and gates as the card drills, generalized to watch references
  // and art editions. Only verticals where at least one horizon certifies are
  // emitted — an all-abstain block would be dead weight.
  const repeatSale: Record<string, ReturnType<typeof buildVerticalRepeatSale>> = {};
  const REPEAT_SALE_HELD = new Set(['art']);
  for (const v of ['watches', 'art', 'sports', 'tcg']) {
    try {
      const vLots = all.filter(l => (MARKETS[v] || []).includes(l.artist) && l.status === 'sold' && (l.priceUsd || 0) > 0);
      const r = buildVerticalRepeatSale(vLots, v);
      // HELD (Oct 2026 index fix wave): art editions first certify under the
      // house-effect / Huber fit (5Y ≈ −25%, end-point sensitive: −14% one
      // quarter earlier). A vertical that never published before is a new
      // visible read on the tape — it stays off market.json until reviewed.
      if (r && REPEAT_SALE_HELD.has(v)) { console.log(`[market] ${v} repeat-sale HELD for review — ${Object.entries(r.horizons).filter(([, h]) => h.publishable).map(([k, h]) => `${k} ${h.changePct!.toFixed(1)}%`).join(' ') || 'none'}`); continue; }
      if (r) { repeatSale[v] = r; console.log(`[market] ${v} repeat-sale: pairs ${r.nPairs} objects ${r.nObjects} — ${Object.entries(r.horizons).filter(([, h]) => h.publishable).map(([k, h]) => `${k} ${h.changePct!.toFixed(1)}%`).join(' ') || 'none'}`); }
    } catch (e) { console.warn(`[market] ${v} repeat-sale failed:`, (e as Error).message); }
  }

  // ── COVERAGE FLOOR (P1-8): a build that values >40% fewer upcoming lots
  // than the last one (while the book itself didn't shrink comparably) is a
  // broken engine, not a quiet week — fail before market.json/upcoming.json
  // are written so the last-good payload stays live. RAY_SKIP_COVERAGE_GATE=1
  // for deliberate roster surgery.
  const coverage = (() => {
    const up = all.filter(l => l.status === 'upcoming');
    const valuedUp = up.filter(l => !!(l as AuctionLot & { value?: unknown }).value).length;
    const cardValued = up.filter(l => (l as AuctionLot & { value?: { basis?: string } }).value?.basis === 'card-comp').length;
    const abstained = up.filter(l => !!(l as AuctionLot & { abstain?: string }).abstain).length;
    return { upcoming: up.length, valuedUpcoming: valuedUp, hedonicValued: valuedUp - cardValued, cardValued, abstained };
  })();
  console.log(`[market] coverage: ${coverage.valuedUpcoming}/${coverage.upcoming} upcoming valued (hedonic ${coverage.hedonicValued}, card/tcg ${coverage.cardValued}, abstained ${coverage.abstained})` +
    (prevCoverage?.valuedUpcoming ? ` · prior ${prevCoverage.valuedUpcoming}/${prevCoverage.upcoming}` : ''));
  if (prevCoverage && (prevCoverage.valuedUpcoming || 0) >= 200 && process.env.RAY_SKIP_COVERAGE_GATE !== '1') {
    const prevV = prevCoverage.valuedUpcoming!, prevU = prevCoverage.upcoming || 0;
    const bookHeld = !prevU || coverage.upcoming >= 0.6 * prevU;
    if (coverage.valuedUpcoming < 0.6 * prevV && bookHeld) {
      throw new Error(`[market] COVERAGE FLOOR: valued upcoming fell ${prevV} → ${coverage.valuedUpcoming} (>40%) while the book held ${prevU} → ${coverage.upcoming} — refusing to publish (RAY_SKIP_COVERAGE_GATE=1 to override)`);
    }
  }

  markPhase('market: sub-markets + drills');
  const market = {
    generatedAt: new Date().toISOString().slice(0, 10),
    markets,
    repeatSale,   // vertical repeat-sale — the ladder's top rung (cards / watch refs / art editions), CI-gated
    hedonic,      // statistically-defensible hedonic price-change index (per market) + composite — see scripts/hedonic-index.ts
    makerIndex,   // per-maker hedonic index (bottom-up components of the market composites)
    subMarkets,   // per-vertical sub-market reads (strongest honest read per slug) — see scripts/sub-markets.ts
    drills,       // sub-category drill rows (subCat x sport / maker x family / domain / program) — see buildDrillRows
    makers,
    houseCal,     // per house×market estimate honesty (hammer-led, n≥40 cells)
    seasonality,  // per market calendar-month performance (UI gates on n)
    // (the hardcoded `calibration` block — stale 2024 holdout constants no UI
    // read; every surface cites backtest.json.calibration — removed Sep 2 2026)
    coverage,     // valued-upcoming counts (the P1-8 coverage floor's baseline)
    // the empirical card-grade multiplier ladder (within-card paired log-ratios,
    // base grade 8 = 1.00) that the tier-2 card valuer runs on — inspectable and
    // reusable. null if the card pass didn't run (no sports corpus).
    ...(gradeLadderArtifact ? { gradeLadder: { base: 8, rungs: gradeLadderArtifact, ...gradeLadderMeta } } : {}),
  };
  fs.mkdirSync(SERVED, { recursive: true });
  // ── CALLS RECORD — grade the settled tape for the unreceipted products
  {
    const { gradeCalls } = require('./lib/calls-ledger');
    const soldById = new Map<string, { realizedUsd: number; saleDate: string }>();
    // statusById = the FULL corpus: a call whose lot is bought in, has no
    // result, or VANISHED from it grades as a miss 7 days after its close
    const statusById = new Map<string, { status?: string; saleDate?: string | null }>();
    for (const l of all) {
      // (W16) a call logged under an id the build has since collapsed into
      // this row (a Christie's twin) grades on this row — never "vanished"
      const ids = [String(l.id)].concat(((l as { idAliases?: unknown }).idAliases as string[] | undefined) || []);
      for (const id of ids) {
        statusById.set(id, { status: l.status, saleDate: l.saleDate });
        if (l.status === 'sold' && (l.realizedUsd || 0) > 0 && l.saleDate) soldById.set(id, { realizedUsd: l.realizedUsd!, saleDate: l.saleDate });
      }
    }
    const rec = gradeCalls(soldById, statusById, TODAY);
    (markets.all.analytics as unknown as Record<string, unknown>).callsRecord = rec;
    console.log(`[market] calls record — card: ${rec.card.graded}/${rec.card.n} graded medRatio=${rec.card.medRatio} within30=${rec.card.within30Pct}% · vsbid: ${rec.vsbid.graded}/${rec.vsbid.n} medRatio=${rec.vsbid.medRatio} belowHit=${rec.vsbid.belowHit}%`);
    // the receipts tape — graded rows with lot identity, served to /receipts
    const { emitReceipts } = require('./lib/calls-ledger');
    const lotIdent = new Map<string, { title?: string; artist?: string; auctionHouse?: string }>();
    for (const l of all) lotIdent.set(String(l.id), { title: l.title, artist: l.artist, auctionHouse: l.auctionHouse });
    const nR = emitReceipts(path.join(SERVED, 'receipts.json'), lotIdent, rec);
    console.log(`[market] receipts tape — ${nR} graded rows served`);
  }
  // ── THE VALUE TAPE (Sep 27) — the first value every upcoming lot was served,
  // engine-version tagged; validate-engine grades it as the live forward check
  {
    const soldIds = new Set<string>();
    for (const l of all) if (l.status === 'sold') soldIds.add(String(l.id));
    const t = appendValueTape(all, TODAY, MARKET_BY_SLUG, ENGINE_VERSION, soldIds, undefined,
      SHADOW ? { version: ENGINE_FLAGS_CANDIDATE.version, values: shadowValues } : undefined);
    console.log(`[market] value tape — ${t.added} first-served values appended, ${t.lastUpdated} last-served states moved${SHADOW ? ` (+${t.shadowAdded} candidate shadow rows, ${ENGINE_FLAGS_CANDIDATE.version})` : ''} (${t.total} rows, ${t.pruned} pruned)`);
  }
  // ── CLOSE-DAY GROWTH CURVE (Aug 13 value audit; conditioned Sep 27) — how
  // much of final hammer arrives in the last days, fitted from Goldin's own
  // nightly bidHistory on SOLD lots, now per days-out bucket × bid-level band
  // (scripts/build-market-curve.ts). Served in market.json
  // analytics.closeCurve; build-upcoming + close-board project through
  // lanes.closeGrowth.
  {
    const closeCurve = fitCloseCurve(all);
    (markets.all.analytics as unknown as Record<string, unknown>).closeCurve = closeCurve;
    console.log('[market] close curve (median finalBid/bid by daysOut):', closeCurve.buckets.join(' '), '| n:', (closeCurve.n || []).join(' '),
      '| grid by bid band', JSON.stringify(closeCurve.grid));
  }

  // the coherence stamp (scripts/lib/served-stamp)
  (market as unknown as Record<string, unknown>).lastCrawl = servedLastCrawl(SERVED);
  fs.writeFileSync(path.join(SERVED, 'market.json'), JSON.stringify(market));
  // persist same-object pairs queued for the next extraction run (no-op when off)
  flushExtractQueue();
  console.log(`[market] wrote market.json (${(fs.statSync(path.join(SERVED, 'market.json')).size / 1024).toFixed(0)}KB)`);
  // the engine's module state is not read by the persist phase (build-upcoming
  // never imports value.ts) — release it with the engine's working set
  setTimeIndex(null);
  setHouseBias(null);
  markPhase('market: engine');
  return all;
}

export async function runMarketBuild(opts: MarketBuildOpts = {}): Promise<AuctionLot[]> {
  const t0 = Date.now();
  // The engine runs in its OWN function so its working set (IDF vectors,
  // pools, per-slug buckets, card maps — ~as large as the corpus) is garbage
  // the moment it returns: the persist phase below then holds the corpus once.
  const all = await runMarketEngine(opts);
  if (opts.evalOnly) return all;
  return persistMarket(all, t0);
}

async function persistMarket(all: AuctionLot[], t0: number): Promise<AuctionLot[]> {
  const lotsForSlug = (slug: string): AuctionLot[] => all.filter(l => l.artist === slug);
  // ── 4 · persist: full corpus (gz) + slim served (value flows to the client) ──
  // The engine scratch keys are CLEARED (set undefined), not `delete`d:
  // JSON.stringify and slimForClient skip an undefined value exactly as they
  // skip an absent key, so every written byte is unchanged — while a `delete`
  // drops a JSON-parsed V8 object into dictionary mode (measured: +2.8GB of
  // heap over the corpus for one deleted key). The reparsed view returned by
  // the persist below carries neither key.
  for (const l of all) { const t = l as AuctionLot & { _v?: unknown; _saleMs?: unknown }; if (t._saleMs !== undefined) t._saleMs = undefined; if (t._v !== undefined) t._v = undefined; }
  const { persistCorpusAndServed } = require('./corpus-io');
  // Served sold-card SAMPLE: the artist page / archive surfaces need real card
  // rows (record sale, past results, realized cohort) but 288k would blow the
  // payload — ship the most-recent 1,500 + top 500 by price (the record lives
  // in the top slice) on the ON-DEMAND archive tier; the rest stay corpus-only.
  // (r7) one sampler for the served write AND the entity emitter
  // (scripts/lib/served-sample) — an entity page links a sold card only when
  // the lot page can open it
  const { servedSoldSample } = require('./lib/served-sample') as typeof import('./lib/served-sample');
  const soldSample = servedSoldSample(lotsForSlug('sports-cards').concat(lotsForSlug('graded-cards'), lotsForSlug('pokemon')));
  console.log(`[market] served sold card + Pokémon sample: ${soldSample.size}`);
  // Culture is a MIXED vertical (Goldin no-estimate + Sotheby's/Christie's
  // estimate-bearing), and only sports/science surfaces mount the phase-3
  // archive — so Goldin culture sold rows (~9k) went unreachable, hiding half
  // the vertical. Keep them in the phase-2 shards (the estimate-aware path that
  // culture surfaces load via useFullLots) instead of archiving them.
  const CULTURE_KEEP = new Set(['movie-tv', 'music-memorabilia', 'entertainment-memorabilia']);
  // The archive predicate must MATCH assemble.ts's isArchiveTier — this
  // re-split runs after assemble and overwrites its output. Dropping the
  // `archived === true` clause once leaked the 252K-row RR sold archive into
  // the phase-2 shards (~290MB on the wire for every useFullLots surface).
  // NOTE: 'pokemon' is deliberately NOT in CULTURE_KEEP — its bulk sold
  // history goes to the archive tier like sports cards, not phase-2 shards.
  const isArchived = (l: Record<string, unknown>) => (l.auctionHouse === 'Goldin' && l.status === 'sold' && !CULTURE_KEEP.has(l.artist as string)) || l.archived === true;
  // corpus-only: SOLD sport cards + Pokémon stay off the wire — except the
  // samples above. Live lots always ship (they're on the block).
  const isCorpusOnly = (l: Record<string, unknown>) =>
    (l.artist === 'sports-cards' || l.artist === 'graded-cards' || l.artist === 'pokemon') && l.status === 'sold' && !soldSample.has(String(l.id));
  // (the corpus + served write runs LAST, below: it consumes `all` — every
  // lot is replaced by its written-and-reparsed row as it streams out)

  // ── SOLD-OUTCOMES LEDGER — a slim id→[priceUsd, saleDate] map so the profile
  // can resolve SAVED lots that sold into the archive / corpus-only tiers (whose
  // full rows are never shipped to the browser). Bounded to the last 24 months:
  // the saveable window — a user can only save an UPCOMING lot, and nothing
  // older than our live-crawl history was ever upcoming, so a 24-mo cut is
  // complete for real saves while keeping the payload small. Sharded to stay
  // under Cloudflare Pages' 25 MiB/file cap; loaded on-demand, profile-only. ──
  const LEDGER_CUT = new Date(Date.now() - 24 * 31 * 864e5).toISOString().slice(0, 10);
  // entry: [priceUsd, saleDate] — or [priceUsd, saleDate, 1] when the price is
  // PROVISIONAL (basis 'last-tracked-bid': a promoted close whose true hammer
  // hasn't been confirmed by the sold sweep yet — extended bidding means the
  // real figure is usually higher; the UI must not present it as the result).
  const ledger: Record<string, [number, string] | [number, string, 1]> = {};
  for (const l of all) {
    const lot = l as AuctionLot & { realizedUsd?: number; priceBasis?: string };
    if (lot.status !== 'sold') continue;
    const sd = (lot.saleDate || '').slice(0, 10);
    if (!sd || sd < LEDGER_CUT) continue;         // window excludes the deep archives
    const px = lot.priceUsd || lot.realizedUsd || 0;
    if (px > 0) {
      const e: [number, string] | [number, string, 1] = lot.priceBasis === 'last-tracked-bid' ? [px, sd, 1] : [px, sd];
      ledger[lot.id] = e;
      // (W16) a save keyed under an id collapsed into this lot (a Christie's
      // twin) resolves its outcome too — on every reader, alias-aware or not
      for (const a of ((lot as { idAliases?: unknown }).idAliases as string[] | undefined) || []) ledger[a] = e;
    }
  }
  const ledgerEntries = Object.entries(ledger);
  const LEDGER_SHARD = 15 * 1048576;              // ~15 MiB raw per shard, cap-safe
  let li = 0, lshard = 0;
  while (li < ledgerEntries.length) {
    const obj: Record<string, [number, string] | [number, string, 1]> = {};
    let bytes = 2;
    while (li < ledgerEntries.length) {
      const [id, v] = ledgerEntries[li];
      const add = JSON.stringify(id).length + JSON.stringify(v).length + 2;
      if (bytes > 2 && bytes + add > LEDGER_SHARD) break;
      obj[id] = v; bytes += add; li++;
    }
    fs.writeFileSync(path.join(SERVED, `sold-ledger-${lshard}.json`), JSON.stringify(obj));
    lshard++;
  }
  // clear any stale shards beyond the new count
  for (let i = lshard; ; i++) { const p = path.join(SERVED, `sold-ledger-${i}.json`); if (fs.existsSync(p)) fs.unlinkSync(p); else break; }
  fs.writeFileSync(path.join(SERVED, 'sold-ledger-index.json'), JSON.stringify({ shards: lshard, entries: ledgerEntries.length, since: LEDGER_CUT }));
  console.log(`[market] sold-ledger: ${ledgerEntries.length} outcomes since ${LEDGER_CUT} → ${lshard} shard(s)`);

  // rebuild the eager payload so upcoming lots carry their fresh `value`.
  // Hand it the IN-MEMORY corpus: letting it re-read the gz from disk doubled
  // the full lot set in RAM while `all` was still live — the +40k Pokémon rows
  // tipped that over the runner's ceiling (OOM, Aug 13 dispatch run).
  // (Runs BEFORE the corpus write since the scale pass — it reads no file the
  // write produces, and the write then consumes `all`. Its only mutation of a
  // lot is the transient `_saleMs` stamp, cleared again before the write.)
  const { buildUpcoming } = require('./build-upcoming');
  buildUpcoming(SERVED, all as unknown as AuctionLot[]);
  for (const l of all) (l as AuctionLot & { _saleMs?: unknown })._saleMs = undefined; // see the clearing note above
  markPhase('market: upcoming (in-memory)');

  // ── the corpus gz + slim served shards (+ the columnar corpus.parquet) ──
  // Returns the corpus exactly as readCorpus() would parse it back from the
  // files just written (main tier, then archive; each row JSON-roundtripped) —
  // the standalone readers' view, with no second parse of the files.
  // the columnar corpus rides the same stream (advisory: a DuckDB failure
  // costs tonight's corpus.parquet, never the publish)
  // RAY_CORPUS_PARQUET=0 skips it (the nightly sets it, Oct 11 2026): nothing
  // in CI reads corpus.parquet — data-store.sh push leaves it out of the
  // corpus tar unless CORPUS_TAR_PARQUET=1 — and on the runner it doubled the
  // persist phase (measured locally on the 1.14M-row corpus: 58s gz-only vs
  // 124-134s with the sink). The gz NDJSON bytes are identical either way.
  let sink: import('./corpus-io').CorpusRowSink | null = null;
  if (process.env.RAY_CORPUS_PARQUET === '0') console.log('[market] corpus.parquet skipped (RAY_CORPUS_PARQUET=0)');
  else try {
    const { openParquetSink, PARQUET_FILE } = require('./lib/corpus-parquet');
    sink = await openParquetSink(path.join(CORPUS, PARQUET_FILE));
  } catch (e) { console.log(`::warning title=corpus.parquet skipped::${(e as Error).message}`); }
  const io = await persistCorpusAndServed(all as unknown as Record<string, unknown>[], isArchived, isCorpusOnly, { sink });
  console.log(`[market] wrote corpus ${io.corpusMb}+${io.archiveMb}MB gz | served ${io.servedMb}MB`);
  markPhase('market: persist');
  console.log(`[market] done in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  return io.view as unknown as AuctionLot[];
}

// standalone entry — fail loud with a clear message + non-zero exit rather than
// a raw stack, so a failed rebuild is never mistaken for a successful one.
if (require.main === module) {
  runMarketBuild().catch(err => { console.error('[market] build failed:', err); process.exit(1); });
}
