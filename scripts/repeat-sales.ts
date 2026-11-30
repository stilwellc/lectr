/**
 * repeat-sales.ts — the gold-standard, MIX-IMMUNE price index.
 *
 * WHY THIS EXISTS: every index in this repo that regresses a CROSS-SECTION of
 * lots (the cohort median in app/lib/indices.ts, even the hedonic in
 * scripts/hedonic-index.ts) must fight the composition problem — if the MIX of
 * what sold shifts, the number moves even when nothing appreciated. The hedonic
 * fights it with quality controls (maker/form/size dummies); a median doesn't
 * fight it at all. A REPEAT-SALES index sidesteps it entirely: it measures the
 * price change of a SINGLE physical object across its OWN resales, so the object
 * is its own control. No hedonic dummies, no mix bias, no "which cards sold this
 * quarter" leak. This is the Case-Shiller / Bailey-Muth-Nourse method, the same
 * one behind the S&P CoreLogic home-price indices.
 *
 * THE METHOD (Bailey-Muth-Nourse 1963, "A Regression Method for Real Estate
 * Price Index Construction", JASA):
 *   1. Link an object's SOLD sales across dates via a stable object key.
 *   2. Form consecutive-sale PAIRS. Each pair (sale at period q1 → sale at q2)
 *      contributes ONE observation: the log-price relative r = ln(p2/p1).
 *   3. That relative EQUALS the cumulative index change over the interval:
 *          ln(p2/p1) = β[q2] − β[q1] + ε
 *      where β[q] is the (log) index level at period q. So we regress the vector
 *      of relatives onto a design D whose row for a pair is +1 in column q2, −1
 *      in column q1, 0 elsewhere. β is recovered by least squares (D'D β = D'r),
 *      D'D being the SPARSE, weighted period-adjacency Laplacian. The base
 *      period is dropped (β[base]≡0) to identify the system.
 *   4. Rebase exp(β) to 100 at the base quarter → a level series; horizon
 *      changes are exp(β[end]−β[start])−1 with CIs from the residual variance.
 *
 * KEYING (caller-supplied): `keyOf(lot)` returns a stable object-linkage key —
 * a cert number for a graded card, an objectFingerprint otherwise — or null to
 * skip. The engine NEVER guesses identity; it links only what the keyer asserts
 * is the same object. Swap the keyer, keep the engine.
 *
 * HONESTY: same discipline as hedonic-index.ts. Thin markets ABSTAIN rather than
 * emit a confident-looking number: a horizon publishes only when it clears a min
 * pair count AND a min distinct-object count AND its CI resolves the sign and
 * isn't pure noise. A market that can't be measured SAYS SO.
 *
 * KNOWN BIASES (documented, not hidden):
 *  • INTERVAL BIAS: repeat-sales weights long-held objects the same as fast
 *    flips; heteroskedasticity grows with holding time. We apply the standard
 *    BMN 3-stage GLS correction (weight each pair by 1/√Var(ε) where Var grows
 *    with the gap) to de-bias, and report both OLS and GLS-adjusted CIs.
 *  • SELECTION / SURVIVORSHIP: only objects that resold enter — flippers and
 *    "hot" cards are over-represented vs buy-and-hold. This tilts the sample.
 *  • THIN TAILS: early quarters carry few pairs; their β is noisy and their CI
 *    wide. The gating refuses to publish a horizon anchored on a thin quarter.
 *  • HOUSE LEVELS (Oct 2026): a pair that buys at one house and resells at
 *    another carries that house-level gap in its relative. Model-level keys
 *    (watch REFERENCE, not serial) make it worse: a quarter Sotheby's
 *    dominates moves β by Sotheby's level, not by price. House FIXED EFFECTS
 *    (+1 resale house, −1 purchase house; most-traded house = reference) take
 *    the level out of the time dummies.
 *  • OUTLIER PAIRS: a reference resold as a gold vs a steel variant, or a
 *    box-and-papers set vs a bare head, is a ×3 relative that is not price
 *    movement. Least squares lets a handful of those move a quarter; Huber
 *    IRLS (k = 1.345 × MAD scale, the hedonic's constants) down-weights them
 *    instead of either trusting or hard-dropping them.
 *  • DEPENDENT PAIRS: every pair on one key shares that key's quirks (and a
 *    reference contributes many pairs), so the classical σ²(D'WD)⁻¹ CI was far
 *    too narrow. The covariance is the CLUSTER-ROBUST sandwich, clustered by
 *    object key.
 *  • SEASONAL / MIX ENDPOINTS: the horizon ends on the last complete quarter
 *    whose sold volume is ≥ 60% of its trailing-4-quarter median (the hedonic's
 *    partial-quarter rule — watches trade in May/Nov; a thin Q3 dominated by
 *    one house is not an endpoint), and an endpoint pair whose house mix
 *    breaks (one house > 40% of one endpoint, < 12% of the other) abstains.
 *
 * BUILD-TIME ONLY (Node/tsx). No client bundle impact. Mirrors the ml-matrix /
 * Cholesky / gating conventions of scripts/hedonic-index.ts.
 */
import { Matrix, CholeskyDecomposition, EigenvalueDecomposition } from 'ml-matrix';
import type { AuctionLot } from '../app/types';

// ── public shapes ──────────────────────────────────────────────────────────
export interface RepeatSalePoint {
  period: string;   // 'YYYY-Q{n}'
  value: number;    // index, 100 at the base quarter (FLOAT — display rounds)
  ciLo: number;     // 95% CI lower on the index level
  ciHi: number;     // 95% CI upper
  nPairs: number;   // pairs whose interval spans (touches) this quarter
}
export interface RepeatSaleHorizon {
  changePct: number | null;   // 100·(exp(β[end]−β[start])−1)
  ciLoPct: number | null;
  ciHiPct: number | null;
  publishable: boolean;
  reason: string;             // '' when publishable, else why not
  /** the same lag ending on neighbouring periods (one earlier; any later
      complete period the volume rule skipped); a one-earlier read further
      from the point than the CI is wide unpublishes the horizon (Oct 6 2026) */
  endSensitivity?: { end: string; changePct: number }[];
  /** THE BASIS of a published change (Nov 30 2026): the two periods ('YYYY-Q{n}') it is measured between —
   *  changePct = series[end] / series[start] − 1. `end` is the last COMPLETE period, never the series' last point
   *  (the partial current period and thin off-periods are in the series and not in the read). */
  start?: string;
  end?: string;
}
export interface RepeatSaleResult {
  series: RepeatSalePoint[];
  horizons: Record<string, RepeatSaleHorizon>;  // '1Y' | '3Y' | '5Y'
  nPairs: number;             // pairs contributing period contrast (q1 ≠ q2)
  nObjects: number;           // distinct linked objects with ≥2 dated sales
  note: string;
}

// ── tunables (documented; see the gating section) ───────────────────────────
export interface RepeatSaleOpts {
  now?: Date;
  minPairs?: number;          // whole-index floor: below this, abstain entirely
  minObjects?: number;        // whole-index floor: distinct objects
  minQuarterPairs?: number;   // a quarter earns a β column only with ≥ this many
                              //   pairs touching it (else pooled into the base)
  horizonMinPairs?: number;   // a HORIZON publishes only if both endpoints clear
  horizonMinObjects?: number; //   this many pairs / distinct objects
  maxLogRelative?: number;    // |ln(p2/p1)| above this ⇒ mis-link / data error,
                              //   pair dropped (a >e^3≈20× swing on the "same"
                              //   object is almost always a keyer false-positive)
  ridge?: number;             // λ on β for numerical stability of D'D
  /** period granularity: 4 = quarters (default), 2 = half-years. Halves exist
      for SEASONAL markets (design trades ~2 real quarters/year), where
      quarterly endpoints starve the pair gates even though a year of data
      clears them. A documented aggregation choice, not a gate change: the
      same pair floors apply to the half-year endpoints. */
  periodsPerYear?: 4 | 2;
  /** house fixed effects in the pair regression (+1 resale house, −1
      purchase house). Houses with fewer pair-endpoints than this fold into
      the reference house (no own level). 0 disables house effects. */
  minHousePairs?: number;
  /** Huber IRLS passes after the GLS stage (0 = plain GLS) */
  huberPasses?: number;
}
const DEFAULTS: Required<Omit<RepeatSaleOpts, 'now'>> = {
  minPairs: 150,
  minObjects: 60,
  minQuarterPairs: 8,
  horizonMinPairs: 40,
  horizonMinObjects: 20,
  maxLogRelative: 3.0,
  ridge: 1e-6,
  periodsPerYear: 4,
  minHousePairs: 30,
  huberPasses: 5,
};
const HUBER_K = 1.345;          // × robust residual scale (hedonic-index.ts)
const PARTIAL_VOL_FRAC = 0.6;   // endpoint volume ≥ 60% of trailing-4-period median
const COMP_HI = 0.40;           // one house > 40% of one endpoint…
const COMP_LO = 0.12;           // …and < 12% of the other ⇒ composition break

// ── small helpers (mirror hedonic-index.ts) ─────────────────────────────────
function quarterOf(saleDate: string, ppy: 4 | 2 = 4): string | null {
  const m = /^(\d{4})-(\d{2})/.exec(saleDate);
  if (!m) return null;
  const mo = +m[2];
  if (mo < 1 || mo > 12) return null;
  const bucket = Math.ceil(mo / (12 / ppy));
  return ppy === 4 ? `${m[1]}-Q${bucket}` : `${m[1]}-H${bucket}`;
}
/** integer index of a period for arithmetic (year*ppy + p-1). */
function quarterOrdinal(period: string): number {
  const half = period.includes('-H');
  const [ys, qs] = period.split(half ? '-H' : '-Q');
  return half ? +ys * 2 + (+qs - 1) : +ys * 4 + (+qs - 1);
}
function currentQuarter(now: Date, ppy: 4 | 2 = 4): string {
  const y = now.getUTCFullYear();
  const b = Math.floor(now.getUTCMonth() / (12 / ppy)) + 1;
  return ppy === 4 ? `${y}-Q${b}` : `${y}-H${b}`;
}
function shiftQuarter(period: string, k: number): string {
  const half = period.includes('-H');
  const per = half ? 2 : 4;
  const total = quarterOrdinal(period) - k;
  const y = Math.floor(total / per);
  const q = (total % per + per) % per + 1;
  return `${y}-${half ? 'H' : 'Q'}${q}`;
}

// ── linear algebra (mirror hedonic-index.ts) ────────────────────────────────
function solveSPD(A: Matrix, B: Matrix): Matrix {
  try {
    return new CholeskyDecomposition(A).solve(B);
  } catch {
    return pseudoInverse(A).mmul(B);
  }
}
function pseudoInverse(A: Matrix): Matrix {
  const evd = new EigenvalueDecomposition(A);
  const V = evd.eigenvectorMatrix;
  const d = evd.realEigenvalues;
  const tol = 1e-10 * Math.max(...d.map(Math.abs), 1e-30);
  const dInv = d.map((x) => (Math.abs(x) > tol ? 1 / x : 0));
  return V.mmul(Matrix.diag(dInv)).mmul(V.transpose());
}

// ── pair extraction ─────────────────────────────────────────────────────────
interface Sale { period: string; ord: number; logP: number; date: string; price: number; house: string; }
interface Pair {
  q1: string; q2: string;   // sale periods (q1 < q2 by construction after sort)
  ord1: number; ord2: number;
  r: number;                // ln(p2/p1)
  gap: number;              // q2ord − q1ord (in quarters, ≥1 for kept pairs)
  key: string;              // object key (for distinct-object counting per horizon)
  h1: string; h2: string;   // purchase / resale house
}
/** sold volume + house mix of the keyed pool in one period (endpoint gates) */
export interface PeriodStat { n: number; houses: Map<string, number>; }
/** Group a lot's SOLD sales by key, keep keys with ≥2 dated sales, form
 *  consecutive-sale pairs. Returns pairs + the distinct-object count. */
function extractPairs(
  lots: AuctionLot[],
  keyOf: (l: AuctionLot) => string | null,
  maxLogRelative: number,
  ppy: 4 | 2 = 4,
): { pairs: Pair[]; nObjects: number; totalConsecutive: number; periodStats: Map<string, PeriodStat> } {
  const byKey = new Map<string, Sale[]>();
  const periodStats = new Map<string, PeriodStat>();
  for (const l of lots) {
    if (l.status !== 'sold') continue;
    const price = l.priceUsd || 0;
    if (!(price > 0)) continue;
    const date = l.saleDate;
    if (!date || !/^\d{4}-\d{2}-\d{2}/.test(date)) continue;
    const period = quarterOf(date, ppy);
    if (!period) continue;
    const key = keyOf(l);
    if (!key) continue;
    const house = l.auctionHouse || 'unknown';
    (byKey.get(key) || byKey.set(key, []).get(key)!).push({
      period, ord: quarterOrdinal(period), logP: Math.log(price), date, price, house,
    });
    const ps = periodStats.get(period) || periodStats.set(period, { n: 0, houses: new Map() }).get(period)!;
    ps.n++;
    ps.houses.set(house, (ps.houses.get(house) || 0) + 1);
  }
  const pairs: Pair[] = [];
  let nObjects = 0;
  let totalConsecutive = 0;
  for (const [key, salesRaw] of Array.from(byKey.entries())) {
    // need ≥2 sales AND ≥2 DISTINCT sale dates (two lots on the same day at the
    // same auction aren't a resale of one object through time — they're two
    // interchangeable copies; the interval is undefined). Sort by date.
    const sales = salesRaw.slice().sort((a, b) => a.date.localeCompare(b.date));
    const distinctDates = new Set(sales.map((s) => s.date));
    if (sales.length < 2 || distinctDates.size < 2) continue;
    let pushedForKey = 0;
    for (let i = 1; i < sales.length; i++) {
      const a = sales[i - 1], b = sales[i];
      totalConsecutive++;
      const r = b.logP - a.logP;
      // drop implausible relatives (keyer false-positive / data error) and
      // same-PERIOD pairs (no period contrast — they can't move any β, though
      // they'd inflate residual dof; standard BMN drops them from the fit).
      if (Math.abs(r) > maxLogRelative) continue;
      if (b.ord === a.ord) continue;
      pairs.push({ q1: a.period, q2: b.period, ord1: a.ord, ord2: b.ord, r, gap: b.ord - a.ord, key, h1: a.house, h2: b.house });
      pushedForKey++;
    }
    // the honesty floor counts objects that CONTRIBUTE — an object whose pairs
    // were all dropped (same-period / >20x) inflated "over N linked objects"
    if (pushedForKey > 0) nObjects++;
  }
  return { pairs, nObjects, totalConsecutive, periodStats };
}

// ── the BMN regression ───────────────────────────────────────────────────────
// Columns = quarters that earn a β (≥ minQuarterPairs pairs touch them), minus
// the BASE (earliest such quarter, β≡0), then one column per non-reference
// house (house fixed effects). Each pair row is +1 @ q2, −1 @ q1, +1 @ h2,
// −1 @ h1 (the house terms cancel on a same-house resale).
// We never materialize the dense n×p design: we accumulate D'WD (p×p) and D'Wr
// by touching only each pair's nonzero entries — O(nPairs) not O(nPairs·p).
interface FitOut {
  cols: string[];                 // quarter for each β column (base excluded)
  colOf: Map<string, number>;     // quarter → column index (base absent ⇒ β=0)
  beta: number[];                 // length p (log index level, base=0 implied; house FE after the quarters)
  cov: number[][];                // p×p cluster-robust covariance of β
  sigma2: number;
  base: string;
  quarters: string[];             // ALL indexable quarters incl. base, sorted
  pairsTouching: Map<string, number>;
  /** house → log level vs the reference house (reference and folded houses absent) */
  houseFx: Map<string, number>;
  refHouse: string | null;
}
type Row = { c: number[]; v: number[] };
function fitBMN(
  pairs: Pair[], minQuarterPairs: number, ridge: number, gls: boolean,
  opts: { minHousePairs?: number; huberPasses?: number } = {},
): FitOut | null {
  const minHousePairs = opts.minHousePairs ?? 0;
  const huberPasses = opts.huberPasses ?? 0;
  // count pairs touching each quarter (endpoint membership)
  const touch = new Map<string, number>();
  for (const p of pairs) {
    touch.set(p.q1, (touch.get(p.q1) || 0) + 1);
    touch.set(p.q2, (touch.get(p.q2) || 0) + 1);
  }
  const quarters = Array.from(touch.keys())
    .filter((q) => (touch.get(q) || 0) >= minQuarterPairs)
    .sort();
  if (quarters.length < 2) return null;
  const keep = new Set(quarters);
  // keep only pairs whose BOTH endpoints are indexable quarters (a pair to a
  // pooled thin quarter has no defined contrast)
  const usable = pairs.filter((p) => keep.has(p.q1) && keep.has(p.q2));
  if (usable.length < 1) return null;

  const base = quarters[0];
  const cols = quarters.filter((q) => q !== base);
  const colOf = new Map<string, number>();
  cols.forEach((q, i) => colOf.set(q, i));
  const nq = cols.length;
  if (nq < 1) return null;

  // house fixed effects: only CROSS-house pairs identify a house level, so a
  // house earns a column only with ≥ minHousePairs cross-house endpoints; the
  // most-traded house is the reference (level 0), the rest fold into it.
  const houseCol = new Map<string, number>();
  let refHouse: string | null = null;
  if (minHousePairs > 0) {
    const cross = new Map<string, number>();
    const all = new Map<string, number>();
    for (const p of usable) {
      all.set(p.h1, (all.get(p.h1) || 0) + 1); all.set(p.h2, (all.get(p.h2) || 0) + 1);
      if (p.h1 !== p.h2) { cross.set(p.h1, (cross.get(p.h1) || 0) + 1); cross.set(p.h2, (cross.get(p.h2) || 0) + 1); }
    }
    const ranked = Array.from(all.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    refHouse = ranked.length ? ranked[0][0] : null;
    for (const [h] of ranked) {
      if (h === refHouse || (cross.get(h) || 0) < minHousePairs) continue;
      houseCol.set(h, nq + houseCol.size);
    }
  }
  const p = nq + houseCol.size;

  // sparse design rows (≤ 4 nonzeros; same-house terms cancel)
  const rows: Row[] = usable.map((pr) => {
    const m = new Map<number, number>();
    const add = (c: number | undefined, v: number) => { if (c !== undefined) m.set(c, (m.get(c) || 0) + v); };
    add(colOf.get(pr.q2), 1); add(colOf.get(pr.q1), -1);
    add(houseCol.get(pr.h2), 1); add(houseCol.get(pr.h1), -1);
    const c: number[] = [], v: number[] = [];
    for (const [k, x] of Array.from(m.entries())) if (x !== 0) { c.push(k); v.push(x); }
    return { c, v };
  });
  const n = usable.length;

  const solveWeighted = (weights: number[]): { beta: number[]; resid: number[]; A: Matrix } => {
    const DtWD = new Float64Array(p * p);
    const DtWr = new Float64Array(p);
    for (let i = 0; i < n; i++) {
      const { c, v } = rows[i];
      const w = weights[i];
      for (let a = 0; a < c.length; a++) {
        DtWr[c[a]] += w * v[a] * usable[i].r;
        for (let b = 0; b < c.length; b++) DtWD[c[a] * p + c[b]] += w * v[a] * v[b];
      }
    }
    for (let c = 0; c < p; c++) DtWD[c * p + c] += ridge;
    const A = new Matrix(p, p);
    for (let r = 0; r < p; r++) for (let c = 0; c < p; c++) A.set(r, c, DtWD[r * p + c]);
    const beta = solveSPD(A, Matrix.columnVector(Array.from(DtWr))).to1DArray();
    const resid = new Array<number>(n);
    for (let i = 0; i < n; i++) {
      const { c, v } = rows[i];
      let fit = 0;
      for (let a = 0; a < c.length; a++) fit += v[a] * beta[c[a]];
      resid[i] = usable[i].r - fit;
    }
    return { beta, resid, A };
  };

  // Stage 1: OLS
  let w = new Array<number>(n).fill(1);
  let cur = solveWeighted(w);
  if (gls) {
    // Stage 2: Var(ε_i) ≈ a + b·gap_i, fit by OLS on squared residuals; floor at
    // a small positive so 1/Var is finite. Weight = 1/Var, refit (Stage 3).
    const e = cur.resid;
    let sg = 0, sgg = 0, se = 0, sge = 0;
    for (let i = 0; i < n; i++) { const g = usable[i].gap, e2 = e[i] * e[i]; sg += g; sgg += g * g; se += e2; sge += g * e2; }
    const s2ols = se / Math.max(n - p, 1);
    const det = n * sgg - sg * sg;
    let a = s2ols, b = 0;
    if (Math.abs(det) > 1e-12) { b = (n * sge - sg * se) / det; a = (se - b * sg) / n; }
    const floor = Math.max(s2ols * 0.05, 1e-6);
    w = usable.map((pr) => 1 / Math.max(a + b * pr.gap, floor));
    cur = solveWeighted(w);
  }
  // Huber IRLS on the variance-standardized residuals: a pair more than
  // k·scale out keeps weight k/|z| instead of 1 (never dropped).
  const w0 = w.slice();
  for (let pass = 0; pass < huberPasses; pass++) {
    const z = cur.resid.map((e, i) => Math.abs(e) * Math.sqrt(w0[i]));
    const scale = medianOf(z) / 0.6745;
    if (!(scale > 0)) break;
    const k = HUBER_K * scale;
    w = w0.map((wi, i) => wi * (z[i] <= k ? 1 : k / z[i]));
    cur = solveWeighted(w);
  }

  // σ² (weighted RSS / dof) — reported in the note's diagnostics only
  let wrss = 0;
  for (let i = 0; i < n; i++) wrss += w[i] * cur.resid[i] * cur.resid[i];
  const sigma2 = wrss / Math.max(n - p, 1);

  // CLUSTER-ROBUST sandwich, clustered by object key:
  //   V = A⁻¹ (Σ_g s_g s_gᵀ) A⁻¹ · G/(G−1),  s_g = Σ_{i∈g} w_i e_i d_i
  const Ainv = pseudoInverse(cur.A);
  const scores = new Map<string, Map<number, number>>();
  for (let i = 0; i < n; i++) {
    const { c, v } = rows[i];
    const k = usable[i].key;
    const sg = scores.get(k) || scores.set(k, new Map()).get(k)!;
    const we = w[i] * cur.resid[i];
    for (let a = 0; a < c.length; a++) sg.set(c[a], (sg.get(c[a]) || 0) + we * v[a]);
  }
  const meat = new Float64Array(p * p);
  for (const sg of Array.from(scores.values())) {
    const ks = Array.from(sg.keys()), vs = Array.from(sg.values());
    for (let a = 0; a < ks.length; a++) for (let b = 0; b < ks.length; b++) meat[ks[a] * p + ks[b]] += vs[a] * vs[b];
  }
  const G = scores.size;
  const M = new Matrix(p, p);
  for (let r = 0; r < p; r++) for (let c = 0; c < p; c++) M.set(r, c, meat[r * p + c]);
  const cov = Ainv.mmul(M).mmul(Ainv).mul(G > 1 ? G / (G - 1) : 1).to2DArray();

  const houseFx = new Map<string, number>();
  for (const [h, c] of Array.from(houseCol.entries())) houseFx.set(h, cur.beta[c]);
  return {
    cols, colOf, beta: cur.beta, cov, sigma2,
    base, quarters, pairsTouching: touch, houseFx, refHouse,
  };
}
function medianOf(xs: number[]): number {
  if (!xs.length) return 0;
  const s = xs.slice().sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// ── main entry ────────────────────────────────────────────────────────────
export function buildRepeatSaleIndex(
  lots: AuctionLot[],
  keyOf: (l: AuctionLot) => string | null,
  opts: RepeatSaleOpts = {},
): RepeatSaleResult {
  const o = { ...DEFAULTS, ...opts };
  const now = opts.now || new Date();

  const { pairs, nObjects, periodStats } = extractPairs(lots, keyOf, o.maxLogRelative, o.periodsPerYear);
  const nPairs = pairs.length;

  const abstain = (reason: string): RepeatSaleResult => ({
    series: [], horizons: emptyHorizons(reason), nPairs, nObjects, note: reason,
  });

  if (nPairs < o.minPairs) return abstain(`insufficient repeat-sale pairs (${nPairs} < ${o.minPairs})`);
  if (nObjects < o.minObjects) return abstain(`too few linked objects (${nObjects} < ${o.minObjects})`);

  const fit = fitBMN(pairs, o.minQuarterPairs, o.ridge, /* gls */ true, { minHousePairs: o.minHousePairs, huberPasses: o.huberPasses });
  if (!fit) return abstain('fewer than 2 index-able quarters after pooling thin quarters');

  // β for a quarter: its column coefficient, or 0 for the base (dropped level).
  // A quarter that never earned a column (pooled) has no defined level.
  const betaOf = (q: string): { b: number; col: number | null } => {
    if (q === fit.base) return { b: 0, col: null };
    const c = fit.colOf.get(q);
    if (c === undefined) return { b: NaN, col: null };
    return { b: fit.beta[c], col: c };
  };
  const varOfDiff = (colA: number | null, colB: number | null): number => {
    const vaa = colA !== null ? fit.cov[colA][colA] : 0;
    const vbb = colB !== null ? fit.cov[colB][colB] : 0;
    const cab = colA !== null && colB !== null ? fit.cov[colA][colB] : 0;
    return Math.max(vaa + vbb - 2 * cab, 0);
  };

  // ── level series, rebased to 100 at the base quarter ──
  const series: RepeatSalePoint[] = fit.quarters.map((q) => {
    const { b, col } = betaOf(q);
    const se = Math.sqrt(varOfDiff(col, null));
    return {
      period: q,
      value: 100 * Math.exp(b),
      ciLo: 100 * Math.exp(b - 1.96 * se),
      ciHi: 100 * Math.exp(b + 1.96 * se),
      nPairs: fit.pairsTouching.get(q) || 0,
    };
  });

  // distinct-object + pair counts per horizon endpoint (for gating).
  // Count only pairs actually IN the fit (both endpoints indexable): a pair
  // into a pooled thin quarter contributes nothing to β, and counting it let
  // an endpoint pass horizonMinPairs while the estimate rested on far fewer.
  const fittedQ = new Set(fit.quarters);
  const endpointStats = (q: string): { pairs: number; objects: number } => {
    let pc = 0; const objs = new Set<string>();
    for (const p of pairs) {
      if (!fittedQ.has(p.q1) || !fittedQ.has(p.q2)) continue;
      if (p.q1 === q || p.q2 === q) { pc++; objs.add(p.key); }
    }
    return { pairs: pc, objects: objs.size };
  };

  // last complete quarter = latest indexed quarter strictly before the current
  // (stub) quarter (never end on the partial current quarter) whose sold
  // volume clears PARTIAL_VOL_FRAC of its trailing-4-period median — the
  // hedonic's rule. A seasonal market's off-quarter (watches: one house's
  // thin September sale after the May marquee week) is not an endpoint.
  const curQ = currentQuarter(now, o.periodsPerYear);
  const lastComplete = pickLastComplete(fit.quarters, curQ, periodStats);

  // complete periods AFTER the chosen end (skipped by the volume rule) — the
  // end-point sensitivity reports what the read would be had it ended there
  const laterEnds = lastComplete ? fit.quarters.filter((q) => q > lastComplete && q < curQ) : [];
  const ctx: Ctx = { fit, betaOf, varOfDiff, endpointStats, periodStats, o };
  const horizons: Record<string, RepeatSaleHorizon> = {};
  // horizon lags in PERIODS (quarters or halves)
  const perYr = o.periodsPerYear;
  const HZ: [string, number][] = [['1Y', perYr], ['3Y', 3 * perYr], ['5Y', 5 * perYr]];
  for (const [lbl, back] of HZ) {
    horizons[lbl] = computeHorizon(back, lastComplete, ctx, laterEnds);
  }

  const note =
    `BMN repeat-sales regression (GLS gap-weighted, Huber, house fixed effects ` +
    `${fit.houseFx.size} vs ${fit.refHouse ?? 'none'}, key-clustered CI); ${nPairs} contrast pairs over ` +
    `${nObjects} linked objects; ${fit.quarters.length} quarters; base ${fit.base}. ` +
    `Mix-immune (each object is its own control); biases: interval/holding-time ` +
    `heteroskedasticity (GLS-corrected), resale-selection (flippers over-sampled), ` +
    `thin early-quarter tails.`;

  return { series, horizons, nPairs, nObjects, note };
}

type Ctx = {
  fit: FitOut;
  betaOf: (q: string) => { b: number; col: number | null };
  varOfDiff: (a: number | null, b: number | null) => number;
  endpointStats: (q: string) => { pairs: number; objects: number };
  periodStats: Map<string, PeriodStat>;
  o: Required<Omit<RepeatSaleOpts, 'now'>>;
};

/** The INTEGRITY gates of one start→end span: both endpoints carry a fitted
 *  level, clear the pair/object floors, keep a comparable house mix, and the
 *  implied compound rate is plausible. (The CI sign/width gates are NOT here:
 *  a longer span may resolve a direction its 1-year pieces can't — that is
 *  signal, not a defect.) Returns the failure reason or the log change. */
function spanCheck(start: string, end: string, years: number, c: Ctx):
  { ok: false; reason: string } | { ok: true; diff: number; se: number } {
  const { fit, o } = c;
  if (!fit.quarters.includes(start)) return { ok: false, reason: `no index-able quarter ${years}y before ${end}` };
  if (!fit.quarters.includes(end)) return { ok: false, reason: `${end} has no index level (pooled)` };
  if (start === end) return { ok: false, reason: 'start and end are the same quarter' };
  const { b: bE, col: colE } = c.betaOf(end);
  const { b: bS, col: colS } = c.betaOf(start);
  if (!isFinite(bE) || !isFinite(bS)) return { ok: false, reason: 'an endpoint quarter has no index level (pooled)' };

  // endpoint thinness gate — the repeat-sales analogue of the hedonic density gate
  const sE = c.endpointStats(end), sS = c.endpointStats(start);
  if (sE.pairs < o.horizonMinPairs) return { ok: false, reason: `${end} thin (${sE.pairs} pairs < ${o.horizonMinPairs})` };
  if (sS.pairs < o.horizonMinPairs) return { ok: false, reason: `${start} thin (${sS.pairs} pairs < ${o.horizonMinPairs})` };
  if (sE.objects < o.horizonMinObjects) return { ok: false, reason: `${end} too few objects (${sE.objects} < ${o.horizonMinObjects})` };
  if (sS.objects < o.horizonMinObjects) return { ok: false, reason: `${start} too few objects (${sS.objects} < ${o.horizonMinObjects})` };
  const brk = compositionBreak(c.periodStats.get(start), c.periodStats.get(end));
  if (brk) return { ok: false, reason: `house mix breaks between ${start} and ${end} (${brk})` };

  const diff = bE - bS;
  // PLAUSIBILITY CEILING — the hedonic gate 6f mirrored (see hedonic-index):
  // relative gates let an absurd estimate self-certify; judge the absolute
  // implied compound rate. Repeat pairs are same-object (controls inherent),
  // so the ceiling sits at the control-rich tier. `years` is the span in
  // YEARS (it used to be back/4, which halved a half-year market's span).
  const impliedCagr = Math.exp(diff / Math.max(0.25, years)) - 1;
  if (Number.isFinite(impliedCagr) && Math.abs(impliedCagr) > 0.75) {
    return { ok: false, reason: `implied ${(impliedCagr * 100).toFixed(0)}%/yr compound move over ${years.toFixed(1)}y exceeds the ±75%/yr plausibility ceiling — reads as pair-mix artifact, not price` };
  }
  return { ok: true, diff, se: Math.sqrt(c.varOfDiff(colE, colS)) };
}

/** The endpoint spread of a horizon: max − min of the read over its own
 *  endpoint and the given alternative endpoints (points of percent change). */
export function endSensitivityGap(changePct: number, alts: { changePct: number }[]): number {
  const xs = [changePct, ...alts.map(a => a.changePct)].filter(Number.isFinite);
  return xs.length ? Math.max(...xs) - Math.min(...xs) : 0;
}

function computeHorizon(
  back: number,
  lastComplete: string | null,
  c: Ctx,
  laterEnds: string[],
): RepeatSaleHorizon {
  const notPub = (reason: string): RepeatSaleHorizon =>
    ({ changePct: null, ciLoPct: null, ciHiPct: null, publishable: false, reason });

  if (!lastComplete) return notPub('no complete quarter to end on (partial-quarter guard)');
  const perYr = c.o.periodsPerYear;
  const years = back / perYr;
  const end = lastComplete;
  const start = shiftQuarter(end, back);
  const span = spanCheck(start, end, years, c);
  if (!span.ok) return notPub(span.reason);

  // CONSTITUENT WINDOWS: a multi-year horizon is a chain of 1-year windows; if
  // any of them fails an integrity gate (thin, pooled, house-mix break,
  // implausible), the long span is built on that same broken quarter and must
  // not certify either (TCG: 1Y rejected as a pair-mix artifact while the 3Y
  // that contains it published +285%).
  for (let k = 0; years > 1 && k < years; k++) {
    const wEnd = shiftQuarter(end, k * perYr);
    const wStart = shiftQuarter(wEnd, perYr);
    const w = spanCheck(wStart, wEnd, 1, c);
    if (!w.ok) return notPub(`constituent window ${wStart}→${wEnd} fails: ${w.reason}`);
  }

  const { diff, se } = span;
  const changePct = 100 * (Math.exp(diff) - 1);
  const loPct = 100 * (Math.exp(diff - 1.96 * se) - 1);
  const hiPct = 100 * (Math.exp(diff + 1.96 * se) - 1);

  // CI must resolve the sign, and its magnitude must not be pure noise
  if (loPct <= 0 && hiPct >= 0) return notPub(`CI spans zero (${loPct.toFixed(1)}%…${hiPct.toFixed(1)}%) — direction unresolved`);
  const halfWidth = (hiPct - loPct) / 2;
  if (Math.abs(changePct) > 0 && halfWidth >= 2.0 * Math.abs(changePct)) {
    return notPub(`CI too wide (±${halfWidth.toFixed(1)}% vs point ${changePct.toFixed(1)}%) — magnitude is noise`);
  }

  // END-POINT SENSITIVITY: the same lag ending one period earlier, and ending
  // on any later complete period the volume rule skipped — how much of the
  // read is the choice of endpoint.
  const endSensitivity: { end: string; changePct: number }[] = [];
  for (const e of [shiftQuarter(end, 1)].concat(laterEnds)) {
    const s0 = shiftQuarter(e, back);
    if (!c.fit.quarters.includes(e) || !c.fit.quarters.includes(s0)) continue;
    const bE = c.betaOf(e).b, bS = c.betaOf(s0).b;
    if (isFinite(bE) && isFinite(bS)) endSensitivity.push({ end: e, changePct: 100 * (Math.exp(bE - bS) - 1) });
  }
  // (Oct 6 2026, wave 3) THE ENDPOINT GATE: when ending the same lag one
  // quarter earlier swings the read by more than the whole 95% CI is wide,
  // the CI understates the uncertainty — the number is the choice of
  // quarter. (The later ends are periods the volume rule already judged too
  // thin to end on; they stay reported, not gated.)
  const prevEnd = shiftQuarter(end, 1);
  const spread = endSensitivityGap(changePct, endSensitivity.filter(e => e.end === prevEnd));
  if (spread > hiPct - loPct) {
    return { ...notPub(`endpoint-sensitive (one-quarter shift moves the read ${spread.toFixed(1)}pt, wider than the CI ${(hiPct - loPct).toFixed(1)}pt)`), endSensitivity };
  }
  return { changePct, ciLoPct: loPct, ciHiPct: hiPct, publishable: true, reason: '', endSensitivity, start, end };
}

/** Latest indexed period before the stub whose sold volume is ≥
 *  PARTIAL_VOL_FRAC × the median of the 4 periods ending at it (inclusive). */
function pickLastComplete(quarters: string[], curQ: string, stats: Map<string, PeriodStat>): string | null {
  const past = quarters.filter((q) => q < curQ);
  for (let i = past.length - 1; i >= 0; i--) {
    const q = past[i];
    const win: number[] = [];
    for (let k = 0; k < 4; k++) win.push(stats.get(shiftQuarter(q, k))?.n ?? 0);
    const med = medianOf(win);
    if (med > 0 && (stats.get(q)?.n ?? 0) >= PARTIAL_VOL_FRAC * med) return q;
  }
  return null;
}

/** The hedonic's composition-break test on house shares: one house above
 *  COMP_HI of one endpoint's sold volume while below COMP_LO of the other's. */
function compositionBreak(a: PeriodStat | undefined, b: PeriodStat | undefined): string | null {
  if (!a || !b || !a.n || !b.n) return null;
  const houses = new Set(Array.from(a.houses.keys()).concat(Array.from(b.houses.keys())));
  for (const h of Array.from(houses)) {
    const sa = (a.houses.get(h) || 0) / a.n, sb = (b.houses.get(h) || 0) / b.n;
    if ((sa > COMP_HI && sb < COMP_LO) || (sb > COMP_HI && sa < COMP_LO)) {
      return `${h} ${(sa * 100).toFixed(0)}% vs ${(sb * 100).toFixed(0)}%`;
    }
  }
  return null;
}

function emptyHorizons(reason: string): Record<string, RepeatSaleHorizon> {
  const h: Record<string, RepeatSaleHorizon> = {};
  for (const k of ['1Y', '3Y', '5Y']) {
    h[k] = { changePct: null, ciLoPct: null, ciHiPct: null, publishable: false, reason };
  }
  return h;
}
