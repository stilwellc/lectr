/**
 * flag-min-est-population.ts — WHY TWO HOLDOUT READINGS OF flagMinEst DISAGREED (Nov 30 2026).
 *
 * validate-engine prices a STRIDE SAMPLE of the holdout: per market, every `step`-th sold lot of the back 60% by date.
 * The cut date is the 40th percentile of the corpus, so a corpus a month older or newer starts the stride somewhere
 * else and the sample is a different set of lots. The 90 flags flagMinEst removed in each reading (54.4% locally on
 * the Oct 22 corpus, 38.9% on the workflow's full corpus) were two such samples of one population.
 *
 * This prices the WHOLE population the rule can touch — every holdout lot with an estimate under --max (default $600)
 * — one stride phase at a time (phase 0 is exactly validate-engine's sample on this corpus), under the served engine
 * with the thin-gap rule off (so each row can be read with or without it), and writes one NDJSON row per lot:
 *   { id, m, house, sd, mid, kind, i, step, phase, conf, fr, sig, beat }
 * Read it with flag-min-est-read.ts. Read-only: nothing under data/ or public/ is written.
 *
 * Run: NODE_OPTIONS=--max-old-space-size=9000 npx tsx scripts/oneoff/qa/flag-min-est-population.ts --out /tmp/x.ndjson [--max 600] [--minutes 40]
 */
import * as fs from 'fs';
import * as path from 'path';
import * as zlib from 'zlib';
import type { AuctionLot } from '../../../app/types';
import { ARTISTS } from '../../../app/constants';
import {
  setCalibration, setTimeIndex, setHouseBias, setEngineFlags, estimateValueEx, houseFactorOf, adjustedTop, quarterKey, estKindOf,
  ENGINE_FLAGS_CURRENT, type TimeIndex, type HouseBias, type EngineFlags, type EngineCalibration,
} from '../../../app/lib/value';
import { inferHammerUsd } from '../../../app/lib/premiums';
import { readCorpus } from '../../corpus-io';
import { prepare, targetsOf, compsOne, calibrationFor, rehydrateState, estMidOf, type L, type BacktestState } from '../../backtest-core';

const arg = (n: string): string | null => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] ?? null : null; };
const OUT = arg('out'); if (!OUT) throw new Error('--out <file.ndjson> (outside the repo)');
const MAX = Number(arg('max') || 600), MINUTES = Number(arg('minutes') || 40), SAMPLE = Number(arg('sample') || 30000);
const MARKET_KEYS = Array.from(new Set<string>(ARTISTS.map(a => a.market)));
const MARKET_OF: Record<string, string> = {}; for (const a of ARTISTS) MARKET_OF[a.slug] = a.market;
const ENGINE_EXCLUDED = new Set(['sports-cards', 'graded-cards', 'pokemon']);

const t0 = Date.now(); const elapsed = () => `${((Date.now() - t0) / 1000).toFixed(0)}s`;
const corpus = readCorpus() as unknown as AuctionLot[];
const all = corpus.filter(l => !ENGINE_EXCLUDED.has(l.artist) && (l as AuctionLot & { source?: string }).source !== 'sothebys-algolia');
setCalibration(null);
const prep = prepare(all, console.log, elapsed);
const qStartOf = (saleDate: string) => { const q = quarterKey(saleDate); return `${q.slice(0, 4)}-${String((+q.slice(5) - 1) * 3 + 1).padStart(2, '0')}-01`; };
const tiCache = new Map<string, TimeIndex | null>();
const timeIndexFor = (sd: string): TimeIndex | null => { const q = quarterKey(sd); if (!tiCache.has(q)) tiCache.set(q, prep.timeIndexer ? prep.timeIndexer(qStartOf(sd)) : null); return tiCache.get(q)!; };
const houseBiasFor = (sd: string): HouseBias | null => (prep.houseBiasIndexer ? prep.houseBiasIndexer(qStartOf(sd)) : null);
// the point-in-time calibration comes from the backtest state, as validate-engine's candidate comparison reads it
const state = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(process.cwd(), 'data', 'corpus', 'backtest-state.json.gz'))).toString('utf8')) as BacktestState;
rehydrateState(state, prep, console.log);
// the served engine without the thin-gap rule: each row records what that rule would read
const FLAGS: EngineFlags = { ...ENGINE_FLAGS_CURRENT, lowConfGap: false, flagMinEst: false, version: `${ENGINE_FLAGS_CURRENT.version}+pop` };
const calCache = new Map<string, EngineCalibration | null>();
const calFor = (sd: string) => {
  const k = qStartOf(sd);
  if (!calCache.has(k)) { setEngineFlags(ENGINE_FLAGS_CURRENT); calCache.set(k, calibrationFor(state, k, prep.marketBySlug)); }
  return calCache.get(k)!;
};

// validate-engine's holdout, to the letter
const { soldTargets } = targetsOf(prep);
const sorted = soldTargets.slice().sort((a, b) => (a.saleDate < b.saleDate ? -1 : 1));
const cutoff = sorted[Math.floor(sorted.length * 0.4)].saleDate;
const perMarketCap = Math.max(500, Math.floor(SAMPLE / MARKET_KEYS.length));
const byM = new Map<string, L[]>();
for (const l of sorted) { if (l.saleDate < cutoff) continue; const m = MARKET_OF[l.artist] || 'other'; (byM.get(m) || byM.set(m, []).get(m)!).push(l); }
type Job = { lot: L; m: string; i: number; step: number; phase: number };
const jobs: Job[] = [];
byM.forEach((arr, m) => {
  const step = Math.max(1, Math.ceil(arr.length / perMarketCap));
  arr.forEach((lot, i) => { const mid = estMidOf(lot); if (mid > 0 && mid < MAX) jobs.push({ lot, m, i, step, phase: i % step }); });
  console.log(`[pop] ${m}: ${arr.length} holdout lots, step ${step}`);
});
// one stride phase at a time, so every finished phase is a full replicate of validate-engine's sample
jobs.sort((a, b) => a.phase - b.phase || (a.lot.saleDate < b.lot.saleDate ? -1 : 1));
console.log(`[pop] cutoff ${cutoff.slice(0, 10)} · ${jobs.length} lots with an estimate under $${MAX} · budget ${MINUTES} min (${elapsed()})`);

const fd = fs.openSync(OUT, 'w');
const deadline = Date.now() + MINUTES * 60_000;
let done = 0, lastPhase = -1;
for (const j of jobs) {
  if (j.phase !== lastPhase) { if (Date.now() > deadline) break; lastPhase = j.phase; fs.writeSync(fd, `${JSON.stringify({ phaseStart: j.phase })}\n`); }
  const lot = j.lot;
  setTimeIndex(timeIndexFor(lot.saleDate)); setHouseBias(houseBiasFor(lot.saleDate));
  setEngineFlags(ENGINE_FLAGS_CURRENT);
  const comps = compsOne(prep, lot);
  const kind = estKindOf(lot.estLowUsd, lot.estHighUsd);
  const hf = houseFactorOf(j.m, lot.auctionHouse, kind)?.f;
  setEngineFlags(FLAGS); setCalibration(calFor(lot.saleDate));
  const v = comps ? estimateValueEx(lot, comps, prep.tbl).value : null;
  setEngineFlags(null); setCalibration(null);
  const hm = inferHammerUsd(lot) || lot.realizedUsd || 0;
  const lab = v?.signal?.label || '';
  fs.writeSync(fd, `${JSON.stringify({
    id: lot.id, m: j.m, house: lot.auctionHouse, sd: String(lot.saleDate).slice(0, 10), mid: estMidOf(lot), kind, i: j.i, step: j.step, phase: j.phase,
    conf: v?.confidence || null, fr: v?.flagRatio ?? null, sig: v?.signal ? (lab.startsWith('below') ? 'b' : lab.startsWith('above') ? 'a' : 't') : null,
    ab: v?.abstain || null, beat: hm > adjustedTop(lot.estLowUsd, lot.estHighUsd, hf ?? 1) ? 1 : 0,
  })}\n`);
  if (++done % 2000 === 0) console.log(`[pop] ${done}/${jobs.length} · phase ${j.phase} (${elapsed()})`);
}
fs.writeSync(fd, `${JSON.stringify({ end: true, done, of: jobs.length, lastPhase })}\n`);
fs.closeSync(fd);
console.log(`[pop] wrote ${done} rows (${elapsed()})`);
