import type { Metadata } from 'next';
import { seoMeta } from '../lib/seo';
import BookTotal from '../components/BookTotal';
import Link from 'next/link';
import ArtistNav from '../components/ArtistNav';
import Flick from '../components/Flick';
import { Colophon } from '../components/Terminal';
import { MARKETS, MAKER_MARKETS, ARTIST_MARKET, type Market } from '../constants';
import { craftTitle, formatPrice } from '../utils';
import meta from '../../public/data/ray/meta.json';
import backtest from '../../public/data/ray/backtest.json';
import { recordCoverage } from '../lib/record-lead';
import { callWords } from '../lib/call-figures';
import market from '../../public/data/ray/market.json';
import refs from '../../public/data/ray/refs.json';
import proof from './proof-cases.json';
import coverageSnapshot from './coverage.json';
import distribution from './distribution.json';
import { readLiveBook, type LiveBook } from './live';
import PlateImg from '../components/PlateImg';
import DeckFx from './DeckFx';
import { httpsImg, sizedImg } from '../utils';

/**
 * WHAT IS LECTR — the pitch deck.
 *
 * The argument (corpus → engine → record → proof → restraint → graph → stakes)
 * is unchanged from the institutional page it replaces. What changed is the
 * staging: this is the one page on the site allowed to be cinema — a scrolled
 * deck on the deep ground, chapters kept by a fixed rail, numerals that count
 * up to the truth, charts that draw themselves, and the hand-drawn mark given
 * the opening slide. The motion never invents a figure: every animation lands
 * on a value the server rendered from the shipped data.
 *
 * EVERY FIGURE IS DERIVED FROM THE SHIPPED DATA at build time — meta.json,
 * backtest.json, market.json, refs.json. Nothing is typed by hand, so nothing
 * here can quietly go stale the way a hardcoded deck does. This is a server
 * component; those imports never reach the client bundle. The only client JS
 * is DeckFx, which choreographs — it holds no data.
 */

export const metadata: Metadata = seoMeta({
  title: 'What is lectr — the auction market, priced',
  // Derived, not typed: a previous revision hardcoded the corpus count here
  // and it drifted 772 lots stale within two nightlies.
  description: `lectr reads every published estimate against every realized hammer across ${meta.sources.length} auction houses and three decades — ${Number(meta.totalSold).toLocaleString('en-US')} settled lots — and prices what comes next. The corpus, the value engine, the replayed record, and what it refuses to say.`,
  path: '/about',
  image: '/og/page/about.png',
});

const p: React.CSSProperties = { fontSize: 15, lineHeight: 1.6, color: 'var(--color-text-secondary)', margin: '0 0 16px', maxWidth: '68ch' };
const caption: React.CSSProperties = { fontSize: 12.5, color: 'var(--color-text-muted)', margin: '10px 0 0', lineHeight: 1.6, maxWidth: '72ch' };

const fmt = (n: number) => n.toLocaleString('en-US');
/** "2026-05-19" → "May 19, 2026" (a settled sale always carries its year); an unparseable date prints as given */
const day = (v: unknown): string => {
  const iso = String(v ?? '').slice(0, 10);
  const d = new Date(`${iso}T00:00:00Z`);
  return isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
};
/** how far under the value a lot sold, to the whole percent (the cards printed "36.3%") */
const under = (n: number) => Math.round(Math.abs(n));
/** A proof lot's gap in the one call grammar (lib/call-figures callWords): its comps value over the price it sold
 *  for, as the multiple every live call prints — "sold 2.2× under comps". (It read "55% under", a second unit for
 *  the same idea.) A lot that sold at or over its value keeps the plain percentage. */
const soldUnder = (c: { ourValueUsd: number; realizedUsd: number; discountPct: number }): string =>
  c.realizedUsd > 0 && c.ourValueUsd > c.realizedUsd
    ? `sold ${callWords('Below Market', Math.round((c.ourValueUsd / c.realizedUsd - 1) * 100))}`
    : `sold ${under(c.discountPct)}% ${c.discountPct <= 0 ? 'under' : 'over'} the value`;
const pct = (n: number) => `${n >= 0 ? '+' : '−'}${Math.abs(n)}%`;

/* ── figures, all read from the shipped payloads ─────────────────────────── */
const F = backtest.flagged;
const U = backtest.unflagged;
const COVER = recordCoverage(backtest as Parameters<typeof recordCoverage>[0]);
const edgeAllIn = F.medianPerfPct - U.medianPerfPct;
// THE RECORD'S ONE LEAD FIGURE (the site's): the edge at the HAMMER, flagged
// median less unflagged median, with its n, the markets it covers and the
// years. All-in is the labelled secondary.
const HAM = F.hammerMedianPct != null && U.hammerMedianPct != null;
const edgeLead = HAM ? (F.hammerMedianPct as number) - (U.hammerMedianPct as number) : edgeAllIn;
const COVER_TEXT = [
  COVER.markets ? COVER.markets.replace(/ \+ /g, ' and ') : null,
  COVER.years ? `${COVER.years[0]}–${COVER.years[1]}` : null,
].filter(Boolean).join(' · ');

const marketsRec = market.markets as Record<string, { label?: string; n?: number }>;
const MARKET_LABEL = Object.fromEntries(MARKETS.map((m) => [m.key, m.label]));
const CORPUS_BARS = (['sports', 'culture', 'watches', 'art', 'science', 'design'] as const)
  .map((k) => ({ key: k, label: MARKET_LABEL[k] || marketsRec[k]?.label || k, n: marketsRec[k]?.n || 0 }))
  .filter((b) => b.n > 0)
  .sort((a, b) => b.n - a.n);

// Coverage prefers meta.json's live block (written by every crawl and by
// assemble) and falls back to the committed snapshot. Read through a cast on
// purpose: public/data/ray/ is gitignored and pulled from R2 at build time, so
// tsc infers meta's type from whatever JSON that pull produced. Naming
// meta.coverage directly would break the build on any CI run that happens
// before the first nightly carrying the field.
interface Cov { house: string; first: number; dense: number; last: number; n: number }
const COVERAGE: Cov[] =
  ((meta as Record<string, unknown>).coverage as Cov[] | undefined)?.length
    ? ((meta as Record<string, unknown>).coverage as Cov[])
    : (coverageSnapshot.coverage as Cov[]);
// Measured from the earliest DENSE year, not the earliest record. Christie's
// has a single lot dated 1989; claiming 37 years off it would be exactly the
// overstatement the dense/first split exists to prevent. 1991 -> 2026 = 35.
const ARCHIVE_YEARS = COVERAGE.length
  ? Math.max(...COVERAGE.map((c) => c.last)) - Math.min(...COVERAGE.map((c) => c.dense))
  : 0;

const PROV = proof.provenance.withEstimate;

interface SeriesRow { year: number; flaggedMedianPct: number; unflaggedMedianPct: number; nFlagged: number }

// Prefer the live block and fall back to the committed snapshot — same
// gitignored-payload reasoning as coverage above. Regenerate the snapshot with
// `npx tsx scripts/oneoff/qa/gen-distribution.ts`.
type Dist = typeof distribution;
const DIST: Dist = (() => {
  const live = (backtest as Record<string, unknown>).distribution as Dist | undefined;
  return live?.bins?.length && live.summary ? { ...distribution, ...live } : distribution;
})();
const SERIES = ((backtest as Record<string, unknown>).series as SeriesRow[] | undefined) ?? [];

const pts = (d: number) => `${d > 0 ? '+' : ''}${Math.round(d * 10) / 10} pts`;
const RECORD_ROWS = [
  {
    k: 'Median result vs estimate · all-in', note: 'what the buyer paid, premium included',
    lo: U.medianPerfPct, hi: F.medianPerfPct, fmt: pct, edge: pts(F.medianPerfPct - U.medianPerfPct),
  },
  {
    k: 'Median result vs estimate · at hammer', note: 'like-for-like against a hammer-basis estimate',
    lo: U.hammerMedianPct ?? 0, hi: F.hammerMedianPct ?? 0, fmt: pct,
    edge: pts((F.hammerMedianPct ?? 0) - (U.hammerMedianPct ?? 0)),
  },
  {
    // (Nov 29) AT THE HAMMER. The estimate is a hammer figure; the all-in price clears it on the buyer's premium
    // alone, which is how this row read 65% while /value printed 46% for the same measure.
    k: 'Cleared the high estimate · at hammer', note: 'share of lots whose hammer beat the top of the range',
    lo: U.hammerBeatPct ?? U.beatHighPct, hi: F.hammerBeatPct ?? F.beatHighPct, fmt: (v: number) => `${v}%`,
    edge: pts((F.hammerBeatPct ?? F.beatHighPct) - (U.hammerBeatPct ?? U.beatHighPct)),
  },
  {
    k: 'Failed to sell', note: 'lower is better — no more no-sales than the control',
    lo: U.failToSellPct, hi: F.failToSellPct, fmt: (v: number) => `${v}%`, edge: pts(U.failToSellPct - F.failToSellPct),
  },
];

const drillsRec = market.drills as Record<string, { readType: string }[]>;
const allDrills = Object.values(drillsRec).flat();
const drillCount = allDrills.length;
const drillAbstain = allDrills.filter((d) => d.readType === 'descriptive').length;

const makerIdx = market.makerIndex as Record<string, { horizons?: Record<string, { publishable?: boolean }> }>;
// NAMED makers only (ROSTER.makers — the one maker count every page prints);
// category pseudo-artists carry indices too but are not makers
const namedIdx = Object.entries(makerIdx).filter(([slug]) => MAKER_MARKETS.has((ARTIST_MARKET[slug] || 'all') as Market));
const makerTotal = namedIdx.length;
const makerPublish = namedIdx.filter(([, m]) =>
  Object.values(m.horizons || {}).some((h) => h?.publishable),
).length;

// refs.json is { generatedAt, refs: [...] } — an Array.isArray() check on the
// wrapper silently yields 0, which shipped a literal "0 Reference dossiers".
const refCount = (refs as { refs?: unknown[] }).refs?.length ?? 0;
const calN = backtest.calibration?.n ?? null;

/* ── DEMO LINKS for §06 — the graph as a tour, not a diagram ─────────────
   Derived, never hardcoded: the maker link must point at a maker whose index
   actually publishes (the node's own claim), and the ref link at a dossier
   that exists in tonight's refs.json. Recognisable names preferred; any
   publishable maker as fallback. */
const DEMO_MAKER =
  ['rolex', 'patek-philippe', 'cartier', 'audemars-piguet'].find((s) => {
    const m = makerIdx[s];
    return m && Object.values(m.horizons || {}).some((h) => h?.publishable);
  })
  // (r7) a named maker only — a retired category slug (space-exploration) has no maker page
  ?? namedIdx.find(([, m]) => Object.values(m.horizons || {}).some((h) => h?.publishable))?.[0]
  ?? null;
const DEMO_REF = (refs as { refs?: { key: string; n: number }[] }).refs
  ?.slice().sort((a, b) => b.n - a.n)[0]?.key ?? null;

/* ── THE EXAMPLE LOT for "How it works" and the proof row ──────────────── */
const EX = proof.cases.find((x) => (x as { hero?: boolean }).hero) ?? proof.cases[0];
const EX_TITLE = craftTitle(EX.title);
const EX_IMG = EX.imageUrl ? sizedImg(httpsImg(EX.imageUrl), 960) : null;
const EX_COMPS = ((EX as { compRows?: CompRow[] }).compRows ?? []);
const PROOFS = proof.cases.filter((c) => c.id !== EX.id);
const HERO_ART = [EX, ...PROOFS].filter((c) => c.imageUrl).slice(0, 3);

/* ── presentation primitives ─────────────────────────────────────────────── */

/** THE stat cell (lectr-system .lx-stat): quiet label, light figure, basis line. */
function Stat({ figure, label, note, lead, good }: { figure: React.ReactNode; label: string; note?: React.ReactNode; lead?: boolean; good?: boolean }) {
  return (
    <div className={`lx-stat${lead ? ' lx-stat--lead' : ''}`}>
      <span className="lx-stat-k">{label}</span>
      <span className={`lx-stat-v${good ? ' is-good' : ''}`}>{figure}</span>
      {note && <span className="lx-stat-s">{note}</span>}
    </div>
  );
}

/** Ranked bars from a common baseline — the most accurate encoding available,
 *  one ink, sorted descending, square at the baseline with the radius on the
 *  data end only. (The stacked six-step ramp this replaced failed the
 *  categorical palette floor and had no common baseline.) */
function CorpusBars({ bars, total }: { bars: { key: string; label: string; n: number }[]; total: number }) {
  const max = bars[0]?.n || 1;
  return (
    <div className="corpus dk-s">
      {bars.map((b) => (
        <div className="corpus-item" key={b.key}>
          <span className="corpus-label">{b.label}</span>
          <span className="corpus-track">
            <span className="corpus-bar" style={{ width: `${(b.n / max) * 100}%` }} />
          </span>
          <span className="corpus-n">{fmt(b.n)}</span>
          <span className="corpus-pct">{((b.n / total) * 100).toFixed(1)}%</span>
        </div>
      ))}
    </div>
  );
}

/** ARCHIVE COVERAGE — what each house's record actually spans. The faint
 *  segment is real but thin coverage: Christie's has exactly ONE lot dated
 *  1989 against 1,331 in 1991, and drawing that solid would let a single
 *  record claim a decade. The track is an AXIS, not a bar — only real
 *  coverage gets height. */
function CoverageChart({ rows }: { rows: Cov[] }) {
  const lo = Math.min(...rows.map((r) => r.first));
  const hi = Math.max(...rows.map((r) => r.last));
  const span = Math.max(1, hi - lo);
  const pos = (y: number) => ((y - lo) / span) * 100;
  const decades: number[] = [];
  for (let y = Math.ceil(lo / 10) * 10; y <= hi; y += 10) decades.push(y);
  return (
    <div className="cov dk-s">
      <div className="cov-grid" aria-hidden="true">
        {decades.map((y) => (
          <span className="cov-tick" key={y} style={{ left: `${pos(y)}%` }}><i>{y}</i></span>
        ))}
      </div>
      {rows.map((r) => (
        <div className="cov-row" key={r.house}>
          <span className="cov-house">{r.house.replace(/ /g, ' ')}</span>
          <span className="cov-track">
            {r.dense > r.first && (
              <span className="cov-thin" style={{ left: `${pos(r.first)}%`, width: `${pos(r.dense) - pos(r.first)}%` }} />
            )}
            <span className="cov-solid" style={{ left: `${pos(r.dense)}%`, width: `${Math.max(1.2, pos(r.last) - pos(r.dense))}%` }} />
          </span>
          <span className="cov-from">{r.first}</span>
          <span className="cov-n">{fmt(r.n)}</span>
        </div>
      ))}
    </div>
  );
}

/** THE SHAPE OF THE OUTCOMES — the whole distribution, not just its median,
 *  each arm normalised to its own size (38,734 flagged vs 28,797 controls:
 *  raw counts would draw flagged larger in every bin, including the losing
 *  ones). Control = filled mass, flagged = the green line — which draws
 *  itself on entry, because the line IS the claim. */
function OutcomeCurve({ dist }: { dist: typeof distribution }) {
  const { bins, summary } = dist;
  const fN = summary.flaggedN, uN = summary.unflaggedN;
  const share = (v: number, n: number) => (v / n) * 100;
  const peak = Math.max(...bins.map((b) => Math.max(share(b.flagged, fN), share(b.unflagged, uN))));
  const top = Math.ceil(peak / 10) * 10;

  const W = 900, H = 300;
  const slot = W / bins.length;
  const y = (v: number) => H - (v / top) * H;

  /* stepped: a histogram is bars, so the outline must be rectilinear — a
     smoothed curve would imply resolution between bins that does not exist */
  const step = (get: (b: typeof bins[number]) => number, close: boolean) => {
    const d: string[] = [];
    bins.forEach((b, i) => {
      const yy = y(get(b));
      d.push(`${i ? 'L' : 'M'} ${i * slot} ${yy}`, `L ${(i + 1) * slot} ${yy}`);
    });
    return close ? `M 0 ${H} L 0 ${y(get(bins[0]))} ${d.slice(1).join(' ')} L ${W} ${H} Z` : d.join(' ');
  };

  const zeroX = 3 * slot;
  const grid = Array.from({ length: top / 10 + 1 }, (_, i) => i * 10);
  const BOUNDS = ['−50%', '−25%', 'mid', '+25%', '+50%', '+100%', '+200%', '+500%'];

  return (
    <figure className="dist">
      <div className="lx-figure-head">
        <h3 className="lx-h3">Where every replayed lot landed</h3>
        <p>The share of each group by result against its estimate midpoint, all-in. n = {fN.toLocaleString()} flagged, {uN.toLocaleString()} unflagged, all houses.</p>
      </div>
      <div className="dist-legend">
        <span className="dist-key dist-key-u"><i />Unflagged control<b>{summary.unflaggedBelowPct.toFixed(1)}% sold under the estimate</b></span>
        <span className="dist-key dist-key-f"><i />Flagged by lectr<b>{summary.flaggedBelowPct.toFixed(1)}% sold under the estimate</b></span>
      </div>

      <div className="dist-plot">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="dist-svg" role="img"
             aria-label={`Outcome distribution. Flagged lots: ${summary.flaggedBelowPct.toFixed(1)}% sold below the estimate mid, median +${summary.flaggedMedianPct}%. Unflagged controls: ${summary.unflaggedBelowPct.toFixed(1)}% below, median +${summary.unflaggedMedianPct}%.`}>
          <rect x="0" y="0" width={zeroX} height={H} className="dist-below" />
          {grid.map((g) => <line key={g} x1="0" y1={y(g)} x2={W} y2={y(g)} className="dist-grid" />)}
          <path d={step((b) => share(b.unflagged, uN), true)} className="dist-area-u" />
          <path d={step((b) => share(b.flagged, fN), false)} className="dist-line-f dk-draw" data-draw-dur="450" />
          <line x1={zeroX} y1="0" x2={zeroX} y2={H} className="dist-zero" />
        </svg>
        {/* Axis labels live in HTML, not SVG: this viewBox is stretched to the
            rail, so SVG text would render ~18px on desktop and ~7px on a phone. */}
        <div className="dist-ylab" aria-hidden>
          {grid.slice(1).reverse().map((g) => (
            <span key={g} style={{ top: `${(y(g) / H) * 100}%` }}>{g}%</span>
          ))}
        </div>
        <div className="dist-xlab" aria-hidden>
          {BOUNDS.map((lab, i) => (
            <span key={lab} className={lab === 'mid' ? 'dist-xlab-zero' : ''}
                  style={{ left: `${((i + 1) / bins.length) * 100}%` }}>{lab}</span>
          ))}
        </div>
      </div>

      <div className="dist-foot" aria-hidden>
        <span className="dist-foot-u">← under the estimate</span>
        <span className="dist-foot-o">over the estimate →</span>
      </div>
      <figcaption className="dist-cap">
        Where every replayed lot landed against its estimate, as a share of its own arm — the two
        arms differ in size, so raw counts would draw flagged larger in every bin including the
        losing ones. Flagged sits further right, and is below the estimate <b>less</b> often than the
        control.{fN !== F.n ? <> This chart is the wider set: every flag at every house that sold ({fN.toLocaleString()} flags), where the
        record table counts only the {F.n.toLocaleString()} at houses that also publish what did not sell.</> : null}
      </figcaption>
    </figure>
  );
}

/** PERSISTENCE — the edge, year by year, from the shipped 27-year replay.
 *  The gap is the subject, so the band between the lines is shaded; both
 *  lines draw on entry, control first, flagged over it. */
function RecordYears({ series }: { series: SeriesRow[] }) {
  const rows = series.filter((r) => Number.isFinite(r.flaggedMedianPct) && Number.isFinite(r.unflaggedMedianPct));
  if (rows.length < 4) return null;
  const W = 900, H = 230;
  const hiRaw = Math.max(...rows.map((r) => Math.max(r.flaggedMedianPct, r.unflaggedMedianPct)));
  const loRaw = Math.min(0, ...rows.map((r) => Math.min(r.flaggedMedianPct, r.unflaggedMedianPct)));
  const hi = Math.ceil(hiRaw / 20) * 20, lo = Math.floor(loRaw / 20) * 20;
  const x = (i: number) => (i / (rows.length - 1)) * W;
  const y = (v: number) => H - ((v - lo) / (hi - lo)) * H;
  const line = (get: (r: typeof rows[number]) => number) =>
    rows.map((r, i) => `${i ? 'L' : 'M'} ${x(i).toFixed(1)} ${y(get(r)).toFixed(1)}`).join(' ');
  const band = `${line((r) => r.flaggedMedianPct)} ` +
    rows.slice().reverse().map((r, j) => `L ${x(rows.length - 1 - j).toFixed(1)} ${y(r.unflaggedMedianPct).toFixed(1)}`).join(' ') + ' Z';
  const ticks: number[] = [];
  for (let v = lo; v <= hi; v += 20) ticks.push(v);
  const years = rows.map((r) => r.year).filter((yr) => yr % 5 === 0);
  // counted from the series, never asserted: the sentence said "every one of the 21 years" over a chart that showed
  // 2008 (seven flagged lots) under the control
  const lost = rows.filter((r) => !(r.flaggedMedianPct > r.unflaggedMedianPct));
  const wonText = lost.length ? `${rows.length - lost.length} of the ${rows.length} years` : `every one of the ${rows.length} years`;

  return (
    <figure className="yrs">
      <div className="lx-figure-head">
        <h3 className="lx-h3">The edge, year by year</h3>
        <p>Median result against estimate by sale year, all-in. n = {rows.reduce((t, r) => t + (r.nFlagged || 0), 0).toLocaleString()} flagged lots, all houses.</p>
      </div>
      <div className="dist-legend">
        <span className="dist-key dist-key-line-u"><i />Unflagged control</span>
        <span className="dist-key dist-key-line-f"><i />Flagged by lectr</span>
        <span className="dist-key dist-key-band"><i />the edge between them</span>
      </div>
      <div className="dist-plot">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="dist-svg" role="img"
             aria-label={`Median result versus estimate by sale year, ${rows[0].year} to ${rows[rows.length - 1].year}. The flagged line sits above the unflagged control in ${wonText}.`}>
          {ticks.map((t) => (
            <line key={t} x1="0" y1={y(t)} x2={W} y2={y(t)} className={t === 0 ? 'dist-zero-h' : 'dist-grid'} />
          ))}
          <path d={band} className="yrs-band" />
          <path d={line((r) => r.unflaggedMedianPct)} className="yrs-line yrs-line-u dk-draw" data-draw-dur="400" />
          <path d={line((r) => r.flaggedMedianPct)} className="yrs-line yrs-line-f dk-draw" data-draw-dur="450" data-draw-delay="80" />
        </svg>
        <div className="dist-ylab" aria-hidden>
          {ticks.slice().reverse().map((t) => (
            <span key={t} style={{ top: `${(y(t) / H) * 100}%` }}>{t > 0 ? `+${t}` : t}%</span>
          ))}
        </div>
        <div className="dist-xlab" aria-hidden>
          {years.map((yr) => (
            <span key={yr} style={{ left: `${(rows.findIndex((r) => r.year === yr) / (rows.length - 1)) * 100}%` }}>{yr}</span>
          ))}
        </div>
      </div>
      <figcaption className="dist-cap">
        Median result against estimate by sale year, {rows[0].year}&ndash;{rows[rows.length - 1].year}. The flagged
        line clears the control in <b>{wonText}</b> on record, through two
        crashes and a boom{lost.length ? <> — it trailed in {lost.map((r) => `${r.year} (${r.nFlagged ?? 'few'} flagged lots)`).join(', ')}</> : null} — the edge is not an artifact of one regime.
      </figcaption>
    </figure>
  );
}

interface CompRow { title: string; house: string; saleDate: string; priceUsd: number; url: string | null }

/** The comps behind one call, as a disclosure. A native <details> rather than
 *  a modal: server component, static export, no client JS needed, and it
 *  stays keyboard- and screen-reader-addressable. The rows are SHIPPED
 *  (scripts/oneoff/qa/gen-proof-comps.ts), not linked to /lot?id= — settled lots
 *  carry no `value` stamp, so the lot page would gate to "no comparables"
 *  under a card claiming the opposite. */
function CompTable({ comps, pool, label }: { comps: CompRow[]; pool: number; label: string }) {
  if (!comps.length) return null;
  return (
    <details className="comp-disc">
      <summary>
        <span>{label}{comps.length < pool ? ` · ${comps.length} shown` : ''}</span>
        <span className="comp-caret" aria-hidden>+</span>
      </summary>
      <div className="comp-wrap">
        <table className="comp-table">
          <thead><tr><th>Sold</th><th>Lot</th><th className="comp-num">Price</th></tr></thead>
          <tbody>
            {comps.map((r, i) => (
              <tr key={i}>
                <td className="comp-date">{day(r.saleDate)}</td>
                <td className="comp-lot">
                  {r.url
                    ? <a href={r.url} target="_blank" rel="noopener noreferrer">{craftTitle(r.title)}</a>
                    : <span>{craftTitle(r.title)}</span>}
                  <i>{r.house}</i>
                </td>
                <td className="comp-num" title={`$${fmt(r.priceUsd)}`}>{formatPrice(r.priceUsd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="comp-note">
          The pool this lot was priced against, most recent first — every one settled <b>before</b> it
          sold. The value is a recency-weighted median over the full {pool}, not over the{' '}
          {comps.length} shown.
        </p>
      </div>
    </details>
  );
}

/** TONIGHT'S BOOK — the one live moment in an otherwise retrospective deck:
 *  the same engine pointed at lots that have not sold yet, where the ratio is
 *  the story — §05's restraint stated as tonight's number. */
function LiveBand({ book }: { book: LiveBook }) {
  const share = (book.called / book.total) * 100;
  // the book is read at BUILD time (live.ts) — "tonight" is the edition the
  // page was built from, so its date prints in the legend (the kicker above
  // the headline is a retired eyebrow: .dk-kick is display:none)
  const asOf = book.generatedAt && !isNaN(Date.parse(book.generatedAt))
    ? new Date(book.generatedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    : null;
  return (
    <section className="deck-live">
      <div className="rail dk-s">
        <h2 className="deck-h">
          <b data-count>{fmt(book.total)}</b> lots are on the book. lectr has something to say
          about <b data-count>{String(book.called)}</b>.
        </h2>

        <div className="live-ratio" aria-hidden="true">
          {/* the called slice is a hairline against the full book on purpose —
              at 0.5% any "readable minimum" width would be a lie about the ratio */}
          <span className="live-called" style={{ width: `${Math.max(share, 0.35)}%` }} />
        </div>
        <div className="live-legend">
          <span><b>{fmt(book.total - book.called)}</b> no directional call — priced at market, or no usable pool of comparable sales</span>
          <span className="live-legend-on"><b>{book.called}</b> called &middot; {share.toFixed(1)}% of the book{asOf && <> &middot; as of {asOf}</>}</span>
        </div>

        <div className="live-split">
          <div className="live-cell">
            <span className="live-n" data-count>{String(book.below)}</span>
            <span className="live-k">trading below where comparables clear</span>
          </div>
          <div className="live-cell">
            <span className="live-n" data-count>{String(book.above)}</span>
            <span className="live-k">trading above it</span>
          </div>
          <div className="live-cell">
            <span className="live-n" data-count>{String(book.high)}</span>
            <span className="live-k">at the high-confidence tier</span>
          </div>
        </div>

        <p style={caption}>
          Both directions are published: a lot trading above where its comparables clear is as much
          of a call as one trading below.
        </p>
      </div>
    </section>
  );
}

/** One proof lot as a card: the photo on a plate, the title, the value
 *  against the price paid, the gap as a chip; its comps behind a disclosure. */
function ProofMini({ c }: { c: typeof proof.cases[number] }) {
  const title = craftTitle(c.title);
  const img = c.imageUrl ? sizedImg(httpsImg(c.imageUrl), 640) : null;
  const comps = ((c as { compRows?: CompRow[] }).compRows ?? []);
  return (
    <article className="ab-proof">
      <div className="ab-proof-shot" aria-hidden>
        <span className="proof-mono">{(title || '?').charAt(0)}</span>
        {img && <PlateImg src={img} alt="" loading="lazy" referrerPolicy="no-referrer" />}
      </div>
      <div className="ab-proof-body">
        <span className="ab-proof-meta">{c.market} · {c.house} · {day(c.saleDate)}</span>
        <h3 className="ab-proof-title"><Link href={`/lot?id=${encodeURIComponent(c.id)}`}>{title}</Link></h3>
        <p className="ab-proof-line">
          Comps <b>{formatPrice(c.ourValueUsd)}</b> → sold <b>{formatPrice(c.realizedUsd)}</b>
          <i>the median of {c.comps} earlier sales</i>
        </p>
        <div className="ab-proof-foot">
          <span className="lx-signal is-good">{soldUnder(c)}</span>
          {/* Always render the tier, never only the flattering one. */}
          <span className="ab-proof-conf">{c.confidence} confidence{c.houseEstLow == null ? ' · no house estimate' : ''}</span>
        </div>
        <CompTable comps={comps} pool={c.comps} label={`${c.comps} comparable sales`} />
      </div>
    </article>
  );
}

/** A step in the pricing chain. Numbered, not arrowed — the flow reads down.
 *  The seam above each step draws itself as the block reveals. */
function Step({ n, title, body }: { n: string; title: string; body: React.ReactNode }) {
  return (
    <div className="method-step">
      <div className="method-n">{n}</div>
      <div className="method-t">{title}</div>
      <div className="method-b">{body}</div>
    </div>
  );
}

export default function AboutPage() {
  // Build-time read (server component, output:'export') — see app/about/live.ts
  // for why this is fs and not a JSON import.
  const liveBook = readLiveBook();
  const serial = String(meta.lastCrawl).slice(0, 10).replace(/-/g, '');
  return (
    <div className="deck-scope terminal-shell" style={{ minHeight: '100vh', background: 'var(--color-bg-deep, var(--color-bg))', color: 'var(--color-fg)', fontFamily: 'var(--font-sans), sans-serif' }}>
      {/* The proof lots hotlink four house CDNs; they stay lazy (the LCP is the
          cover headline) but DNS resolves off the scroll path. */}
      <link rel="preconnect" href="https://sothebys-com.brightspotcdn.com" crossOrigin="" />
      <link rel="dns-prefetch" href="https://images2.bonhams.com" />
      <link rel="dns-prefetch" href="https://d2tt46f3mh26nl.cloudfront.net" />
      <link rel="dns-prefetch" href="https://www.wright20.com" />
      <style dangerouslySetInnerHTML={{ __html: DECK_CSS }} />
      <ArtistNav activeSlug="about" />
      <DeckFx />

      <div className="ab" style={{ paddingBottom: 56 }}>
        {/* ── HERO: one sentence, the result as the big figure, one primary pill ── */}
        <header className="ab-hero" data-ch="00">
          <div className="rail ab-hero-grid">
            <div className="ab-hero-words">
            <span className="lx-kicker">What is lectr</span>
            <h1 className="lx-h1 ab-h1">
              Every lot arrives with a guess. <span>We score it against what sold.</span>
            </h1>
            {/* THE RESULT — the record's lead figure, with its basis, n, markets and years */}
            <div className="ab-result">
              <span className={`ab-result-v${edgeLead > 0 ? ' is-good' : ''}`}>{pts(edgeLead)}</span>
              <span className="ab-result-w">
                the edge {HAM ? 'at the hammer' : 'all-in'}: lots lectr flagged against lots it didn&rsquo;t
              </span>
              <span className="ab-result-s">n&nbsp;=&nbsp;{fmt(F.n)} replayed flags{COVER_TEXT ? <> · {COVER_TEXT}</> : null}</span>
              {/* the figure's method, opened in place; the full record is one tap further */}
              <details className="ab-meas">
                <summary>How this is measured</summary>
                <p>
                  Every flag the engine would have raised is replayed over history, using only sales dated before each lot,
                  and scored on what the lot did next: the median {HAM ? 'hammer' : 'all-in price'} against the estimate for flagged lots,
                  less the same median for the {fmt(U.n)} unflagged lots. The edge is the difference.{' '}
                  <Link href="/receipts">See the public record</Link>
                </p>
              </details>
            </div>
            <div className="ab-cta">
              <Link href="/value" className="lx-pill lx-pill--ink">See today&rsquo;s calls</Link>
              <a href="#how" className="ab-link">How it works</a>
              <span className="ab-free">Public and free. No account needed.</span>
            </div>
            </div>
            {/* three real calls from the proof set below: the object, and how far under the value it sold */}
            <div className="ab-hero-art" aria-hidden>
              {HERO_ART.map((c, i) => (
                <span key={c.id} className="ab-art" data-i={i}>
                  {c.imageUrl && <PlateImg src={sizedImg(httpsImg(c.imageUrl), 640)} alt="" loading={i === 0 ? 'eager' : 'lazy'} referrerPolicy="no-referrer" />}
                  <span className="lx-signal is-good">{soldUnder(c)}</span>
                </span>
              ))}
            </div>
          </div>
        </header>

        {/* ── HOW IT WORKS: three steps on one real lot ── */}
        <section className="ab-sec" id="how">
          <div className="rail">
            <div className="ab-head">
              <h2 className="lx-h2">How it works</h2>
              <p className="lx-sec-note">Three steps, on one real lot.</p>
            </div>
            <div className="ab-how">
              <figure className="ab-plate">
                {/* the example is a real lot: the plate and its caption open it */}
                <Link href={`/lot?id=${encodeURIComponent(EX.id)}`} className="ab-plate-link" aria-label={`Open the lot: ${EX_TITLE}`}>
                  <span className="ab-plate-img">
                    <span className="proof-mono" aria-hidden>{(EX_TITLE || '?').charAt(0)}</span>
                    {EX_IMG && <PlateImg src={EX_IMG} alt={EX_TITLE} loading="lazy" referrerPolicy="no-referrer" />}
                  </span>
                  <figcaption>
                    <b>{EX_TITLE}</b>
                    <span>{EX.house} · {day(EX.saleDate)}</span>
                    <i>Open this lot <span aria-hidden>›</span></i>
                  </figcaption>
                </Link>
              </figure>
              <ol className="ab-steps">
                <li>
                  <h3>Read the object</h3>
                  <p>The catalogue entry is resolved into maker, form, reference, edition and size, so two lots match on what they are, never on how they were described.</p>
                </li>
                <li>
                  <h3>Price it from what sold</h3>
                  <p>
                    Comps <b className="ab-fig">{formatPrice(EX.ourValueUsd)}</b>, the recency-weighted median of {EX.comps} comparable sales, every one dated before this lot sold.
                  </p>
                </li>
                <li>
                  <h3>Grade it at the hammer</h3>
                  <p>
                    It sold for <b className="ab-fig">{formatPrice(EX.realizedUsd)}</b>{' '}
                    <span className="lx-signal is-good">{soldUnder(EX).replace(/^sold /, '')}</span>
                  </p>
                </li>
              </ol>
            </div>
            <div className="ab-discs">
              <CompTable comps={EX_COMPS} pool={EX.comps} label={`The ${EX.comps} sales it was priced against`} />
              <details className="ab-disc">
                <summary>The method in full</summary>
                <div className="ab-disc-in">
                  <p style={p}>
                    The engine does not forecast taste. It answers a narrower question with evidence: given
                    everything that has actually sold, where should this lot clear, and does the house&rsquo;s
                    estimate agree?
                  </p>
                  <div>
                    <Step n="1" title="Resolve the object"
                      body={<>Every lot is parsed into a structured identity — maker, form, model line, reference, edition, dimensions, year, materials — not just a title string. Two lots match on what they <em>are</em>, never on how a cataloguer chose to describe them.</>} />
                    <Step n="2" title="Build the comparable pool"
                      body={<>Candidates are scored on title similarity <em>and</em> structural agreement, then put through hard gates: a sofa never comps a chair, a Daytona never comps a Datejust. Pools that don&rsquo;t clear the bar are discarded rather than loosened.</>} />
                    <Step n="3" title="Price it, with dispersion"
                      body={<>A recency-weighted median over the surviving pool, with a dispersion guard that widens or withdraws the read when comparable sales disagree with each other.</>} />
                    <Step n="4" title="Call the direction, and rate the confidence"
                      body={<>The output is a directional read — trading below or above where comparables clear — carried with a confidence tier calibrated against{calN ? <> {fmt(calN)} scored observations</> : ' the replay'}, and a band showing how tightly reads at that tier have historically landed.</>} />
                  </div>
                  <p style={caption}>
                    Validated by temporal holdout: every call is made using only sales dated strictly before
                    the lot in question, so the record is what the engine would have said at the time —
                    not what it can explain in hindsight.{' '}
                    <Link href="/blog/how-we-built-the-pricing-engine" className="deck-more">The method in full <Flick size={11} /></Link>
                  </p>
                </div>
              </details>
            </div>
          </div>
        </section>

        {/* ── THE RECORD: one chart; the table and the histogram fold away ── */}
        <section className="ab-sec ab-band" id="record">
          <div className="rail">
            <div className="ab-head ab-head-row">
              <div>
                <h2 className="lx-h2">The record</h2>
                <p className="lx-sec-note">
                  {fmt(F.n)} flagged calls and {fmt(U.n)} unflagged controls, each scored on what the lot did next.
                </p>
              </div>
              <Link href="/receipts" className="lx-pill lx-pill--sm">See the full record</Link>
            </div>
            {SERIES.length >= 4 && <RecordYears series={SERIES} />}
            <div className="ab-discs">
              <details className="ab-disc">
                <summary>The record in four measures</summary>
                <div className="ab-disc-in">
                  <p style={{ ...p, fontSize: 14 }}>
                    Unflagged control against lectr-flagged, same replay, same period. n = {fmt(F.n)} flagged, {fmt(U.n)} unflagged{COVER_TEXT ? <>, {COVER_TEXT}</> : null}
                    {COVER.markets && COVER.partial ? <> — the markets whose houses publish what did not sell</> : null}.
                    Two bases are published side by side: <b style={{ color: 'var(--color-fg)' }}>all-in</b> is what a buyer paid,
                    including the house&rsquo;s premium; <b style={{ color: 'var(--color-fg)' }}>at hammer</b> strips
                    the premium out for a like-for-like comparison against an estimate that never included it.
                  </p>
                  <table className="rec-table">
                    <caption className="sr-only">The record: unflagged control versus lectr-flagged, same replay, same period.</caption>
                    <thead>
                      <tr>
                        <th scope="col">Measure</th>
                        <th scope="col" className="rec-num">Control</th>
                        <th scope="col" className="rec-num">Flagged</th>
                        <th scope="col" className="rec-num">Edge</th>
                      </tr>
                    </thead>
                    <tbody>
                      {RECORD_ROWS.map((r) => (
                        <tr key={r.k}>
                          <th scope="row">
                            {r.k}
                            <i>{r.note}</i>
                          </th>
                          <td className="rec-num rec-ctrl" data-label="Control">{r.fmt(r.lo)}</td>
                          <td className="rec-num rec-flag" data-label="Flagged">{r.fmt(r.hi)}</td>
                          <td className="rec-num rec-edge" data-label="Edge">{r.edge}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p style={caption}>
                    Bought-in lots are scored as outcomes rather than dropped, so a flag on something that
                    then failed to sell counts against the record. Flagged lots failed to sell about as often as
                    unflagged ones ({F.failToSellPct}% against {U.failToSellPct}%): the edge is not bought with more no-sales.
                    {HAM ? <> The lead figure is {pts(edgeLead)} at the hammer; {pts(edgeAllIn)} all-in, the buyer&rsquo;s premium included.</> : null}
                  </p>
                </div>
              </details>
              <details className="ab-disc">
                <summary>Where every result landed</summary>
                <div className="ab-disc-in">
                  <OutcomeCurve dist={DIST} />
                </div>
              </details>
            </div>
          </div>
        </section>

        {/* ── THE PROOF: the record as individual lots, each with its photo ── */}
        <section className="ab-sec" id="proof">
          <div className="rail">
            <div className="ab-head">
              <h2 className="lx-h2">The proof, lot by lot</h2>
              <p className="lx-sec-note">The engine priced each object from comparable sales. The hammer came in under that number.</p>
            </div>
          </div>
          <div className="ab-proofs-wrap">
            <div className="ab-proofs">
              {PROOFS.map((c) => <ProofMini key={c.id} c={c} />)}
            </div>
          </div>
          <div className="rail">
            <div className="ab-discs">
              <details className="ab-disc">
                <summary>How these were chosen</summary>
                <div className="ab-disc-in">
                  <p style={{ ...caption, marginTop: 0 }}>
                    Of {fmt(PROV.targets)} lots sold
                    since 2024 above a $3,000 estimate, the engine priced {fmt(PROV.priced)} from at least eight
                    comparable sold lots at non-low confidence — and {fmt(PROV.hits)} of those cleared 30% or more below
                    the number. That sweep is exhaustive, not a sample; four of the six above are drawn from it,
                    as is the lot in How it works.
                  </p>
                  <p style={caption}>
                    Two of the six carried no house estimate at all: lectr&rsquo;s figure was the only valuation in existence
                    when the hammer fell. That pair comes from Goldin and Sotheby&rsquo;s NBA auctions, which publish none.
                    That population has not been swept exhaustively, so no rate is claimed for it.
                  </p>
                </div>
              </details>
            </div>
          </div>
        </section>

        {/* ── THE CORPUS: one compact stat row; the coverage charts fold away ── */}
        <section className="ab-sec ab-band" id="corpus">
          <div className="rail">
            <div className="ab-head">
              <h2 className="lx-h2">The corpus</h2>
              <p className="lx-sec-note">{ARCHIVE_YEARS} years of auction results, held in one schema. Nothing licensed: every row crawled and reconciled lot by lot.</p>
            </div>
            <div className="ab-stats">
              <div className="lx-stat">
                <span className="lx-stat-v"><BookTotal fallback={meta.totalLots} /></span>
                <span className="lx-stat-k">lots read</span>
              </div>
              <div className="lx-stat">
                <span className="lx-stat-v"><BookTotal fallback={meta.totalSold} field="sold" /></span>
                <span className="lx-stat-k">settled results</span>
              </div>
              <div className="lx-stat">
                <span className="lx-stat-v"><BookTotal fallback={meta.sources.length} field="sources" format={false} /></span>
                <span className="lx-stat-k">auction houses</span>
              </div>
              <div className="lx-stat">
                <span className="lx-stat-v">{fmt(refCount)}</span>
                <span className="lx-stat-k">reference dossiers</span>
              </div>
            </div>
            <div className="ab-discs">
              <details className="ab-disc">
                <summary>Coverage by house and by market</summary>
                <div className="ab-disc-in">
                  <p style={p}>
                    Comparable-sales pricing is only as good as the pool behind it, and auction results are
                    scattered across houses that publish in different shapes, purge lots when a sale closes,
                    and rarely keep a machine-readable archive. lectr holds all of it in one schema — every
                    lot normalized to a dated FX rate, a declared price basis, and a structured identity, so
                    a 1994 Geneva watch sale and a lot closing tonight are the same kind of object.
                  </p>
                  <CoverageChart rows={COVERAGE} />
                  <div className="cov-split">
                    <CorpusBars bars={CORPUS_BARS} total={CORPUS_BARS.reduce((t, b) => t + b.n, 0)} />
                  </div>
                  <p style={caption}>
                    Settled records per house by sale year, then by market. The faint segment is coverage
                    that exists but is thin — Christie&rsquo;s has a single lot dated 1989 against 1,331 in
                    1991 — so early depth is shown as early depth, not rounded up.{' '}
                    <Link href="/blog/q2-2026-science" className="deck-more">What that reconciliation looks like <Flick size={11} /></Link>
                  </p>
                </div>
              </details>
            </div>
          </div>
        </section>

        {/* ── READ MORE: the long material, one disclosure each ── */}
        <section className="ab-sec" id="more">
          <div className="rail">
            <div className="ab-head">
              <h2 className="lx-h2">Read more</h2>
            </div>
            <div className="ab-discs ab-discs-top">
              <details className="ab-disc">
                <summary>
                  <span>What it refuses to say</span>
                  <i>{makerPublish} of {makerTotal} makers clear the 95% bar</i>
                </summary>
                <div className="ab-disc-in">
                  <p style={p}>
                    The number we are proudest of is how often it says nothing. lectr runs an explicit ladder: a confidence-interval
                    index where the data resolves the sign, a measured demand read where coverage allows, and
                    below that, no movement number at all.
                  </p>
                  <div className="lx-stats" style={{ margin: '8px 0 0', paddingTop: 18, borderTop: '1px solid var(--hairline)' }}>
                    <Stat figure={<>{String(makerPublish)} of {String(makerTotal)}</>}
                      label="Makers clear the 95% bar" note="the rest publish no index — the interval doesn't resolve the sign" />
                    <Stat figure={<>{String(drillAbstain)} of {String(drillCount)}</>}
                      label="Sub-markets abstain" note="tracked and searchable, but carrying no movement claim" />
                  </div>
                  <p style={caption}>
                    Every published figure names its
                    method and its sample size — and when one drifts, it is restated in public rather than
                    quietly patched.{' '}
                    <Link href="/blog/corrections" className="deck-more">The corrections register <Flick size={11} /></Link>
                  </p>
                  <div className="scope-note">
                    <span className="lx-kicker" style={{ margin: '0 0 10px' }}>What this does not cover</span>
                    <p style={{ ...caption, margin: 0 }}>
                      lectr reads <b style={{ color: 'var(--color-text-muted)' }}>auction results only</b> — public sales with a
                      published price, at the houses named above. Private treaty, dealer
                      inventory, fixed-price and buy-now listings are deliberately out: a price nobody bid
                      against is not a comparable, and mixing them in would quietly inflate every figure on
                      this page. Fairs, regional and online-only houses are not yet read, so a maker whose
                      market lives largely outside these rooms will show thinner coverage here than it has in
                      the world. Where that is true, the engine abstains rather than extrapolating.
                    </p>
                  </div>
                </div>
              </details>

              {liveBook && (
                <details className="ab-disc">
                  <summary>
                    <span>Tonight&rsquo;s book</span>
                    <i>{fmt(liveBook.total)} lots live, {liveBook.called} called</i>
                  </summary>
                  <div className="ab-disc-in ab-flat">
                    <LiveBand book={liveBook} />
                  </div>
                </details>
              )}

              <details className="ab-disc">
                <summary>
                  <span>One lot, linked to everything that explains it</span>
                  <i>{fmt(refCount)} reference dossiers</i>
                </summary>
                <div className="ab-disc-in">
                  <p style={p}>
                    A price is not an answer on its own. Every lot resolves into a chain you can walk — and
                    every step of it is a page, not a footnote. The links below open real ones.
                  </p>
                  {/* Each node links to a LIVE example. Targets are derived
                      (DEMO_MAKER must actually publish; DEMO_REF is tonight's
                      deepest dossier) so a link can never demo a claim the
                      data no longer makes. */}
                  <ol className="chain">
                    <li className="chain-node">
                      <Link className="chain-k" href="/value">The lot</Link>
                      <span className="chain-v">what it was expected to make, what it made, and the call that preceded it</span>
                    </li>
                    <li className="chain-node">
                      <a className="chain-k" href="#proof">Its comparables</a>
                      <span className="chain-v">the exact settled sales the call was argued from, each one clickable</span>
                    </li>
                    <li className="chain-node">
                      <Link className="chain-k" href="/analytics">Its sub-market</Link>
                      <span className="chain-v">cards by era and sport, watch families, art kinds, design materials</span>
                    </li>
                    <li className="chain-node">
                      {/* plain <a>, not Link: artist routes ship no RSC .txt payload,
                          so Link's viewport prefetch 404s in the console sitewide */}
                      <a className="chain-k" href={DEMO_MAKER ? `/${DEMO_MAKER}` : '/makers'}>Its maker</a>
                      <span className="chain-v">a quality-controlled index, published only where the interval resolves</span>
                    </li>
                    <li className="chain-node">
                      <Link className="chain-k" href={DEMO_REF ? `/ref?id=${DEMO_REF}` : '/analytics'}>Its reference</Link>
                      <span className="chain-v">one of {fmt(refCount)} dossiers, each with the full yearly series for that model line</span>
                    </li>
                  </ol>
                  <p style={p}>
                    Tracked lots keep permanent addresses. A lot the house purges the moment its sale ends
                    stays resolvable here — with its estimate, its result, and the call that preceded it —
                    which is what makes the archive usable as evidence rather than nostalgia.
                  </p>
                </div>
              </details>

            </div>
          </div>
        </section>

        <section className="deck-close ab-close">
          <div className="rail">
            <p className="close-line">
              Stop bidding against a guess.
            </p>
            <p className="close-sub">
              The whole market read is public and free to inspect. Nothing on this page is a
              projection — it is what {fmt(meta.totalSold)} settled results already say.
            </p>
            {/* ONE next step; the two side doors are quiet links under it */}
            <div className="close-actions">
              <Link href="/value" className="lx-pill lx-pill--ink ab-close-go">See today&rsquo;s calls</Link>
            </div>
            <p className="ab-close-also">
              Or <Link href="/receipts" className="deck-more">check the public record</Link>,{' '}
              <Link href="/analytics" className="deck-more">open the research desk</Link> or{' '}
              <Link href="/blog" className="deck-more">read the notes</Link>.
            </p>
            <p style={{ ...caption, marginTop: 26 }}>
              Figures on this page are read from the live corpus at build time, dated{' '}
              {day(meta.lastCrawl)}. Each quarter is
              written up market by market —{' '}
              <Link href="/blog/q2-2026-watches" className="deck-more">watches</Link>,{' '}
              <Link href="/blog/q2-2026-art" className="deck-more">art</Link>,{' '}
              <Link href="/blog/q2-2026-design" className="deck-more">design</Link>,{' '}
              <Link href="/blog/q2-2026-sports" className="deck-more">sports</Link>{' '}and{' '}
              <Link href="/blog/q2-2026-science" className="deck-more">science</Link>.
            </p>
          </div>
        </section>
      </div>

      <Colophon record={F.n > 500 ? { n: F.n, medianPerfPct: F.medianPerfPct, hammerMedianPct: F.hammerMedianPct ?? null } : null} />
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════════════
   THE DECK'S CSS. One block, dangerouslySetInnerHTML (raw-text style children
   break hydration in this repo). Motion grammar throughout is the brand's
   own: clip-path write-on, pen-draw scaleX seams, measured-stroke draws,
   --ease-signature reveals. Everything that moves is gated three ways —
   prefers-reduced-motion, the .dk-anim class DeckFx arms (no JS → no hiding),
   and server-rendered final values.
   ══════════════════════════════════════════════════════════════════════════ */
const DECK_CSS = `
  /* ── deck scale ─────────────────────────────────────────────────── */
  .deck-scope {
    --d-cover: clamp(38px, 5.2vw, 64px);      /* the opening statement: the system display size */
    --d-figure: clamp(88px, 15vw, 188px);     /* the one-number slide */
    --d-close: clamp(32px, 5.6vw, 64px);      /* closing line */
    --d-h: clamp(29px, 4vw, 54px);            /* chapter headings */
    --d-figure-md: clamp(28px, 3.6vw, 46px);
    --d-figure-sm: clamp(24px, 2.4vw, 30px);
    --d-lead: clamp(16px, 1.5vw, 19px);
    --d-lead-lg: clamp(17px, 1.9vw, 24px);
    --d-body: var(--text-body);
    --d-ui: var(--text-ui);
    --d-cap: var(--text-caption);
    --d-label: var(--text-label);
    --measure: 60ch;
  }
  /* the shared roles (lectr-system.css) re-resolved in the deck's scope */
  .deck-scope {
    --lx-ground: var(--color-bg-deep, var(--color-bg));
    --lx-raised: var(--color-bg-elevated, var(--color-bg));
    --lx-ink: var(--color-fg);
    --lx-ink-2: var(--color-text-secondary);
    --lx-ink-3: var(--color-text-muted);
    --lx-line: var(--hairline, rgba(28, 25, 23, 0.10));
    --lx-good: var(--color-up);
    --lx-bad: var(--color-down-text, var(--color-down));
  }
  /* nothing above 600: a bare <b> is emphasis by ink, at medium weight */
  .deck-scope b, .deck-scope strong { font-weight: 500; }
  .deck-scope p, .deck-scope .hero-cap, .deck-scope .method-b,
  .deck-scope .value-what { max-width: var(--measure); }

  /* ── the reveal grammar: hidden ONLY once DeckFx arms .dk-anim ─────
     (no JS, no hiding — the whole deck reads as plain document) */
  @media (prefers-reduced-motion: no-preference) {
    .dk-anim .dk-s > * {
      opacity: 0; transform: translateY(18px);
      transition: opacity .75s var(--ease-signature), transform .75s var(--ease-signature);
    }
    .dk-anim .dk-s.on > * { opacity: 1; transform: none; }

    /* bars grow along the seam, never fade */
    .dk-anim .dk-s .cov-solid, .dk-anim .dk-s .cov-thin,
    .dk-anim .dk-s .corpus-bar, .dk-anim .dk-s .live-called,
    .dk-anim .dk-s .proof-bullet-paid {
      transform: scaleX(0); transform-origin: left;
      transition: transform 1.15s var(--ease-draw) .25s;
    }
    .dk-anim .dk-s.on .cov-solid, .dk-anim .dk-s.on .cov-thin,
    .dk-anim .dk-s.on .corpus-bar, .dk-anim .dk-s.on .live-called,
    .dk-anim .dk-s.on .proof-bullet-paid { transform: none; }

    /* the method seams pen-draw in */
    .dk-anim .dk-s .method-step::before {
      transform: scaleX(0); transform-origin: left;
      transition: transform .9s var(--ease-draw) .15s;
    }
    .dk-anim .dk-s.on .method-step::before { transform: none; }
  }

  /* ── fixed instruments ──────────────────────────────────────────── */
  .dk-prog {
    position: fixed; top: 0; left: 0; right: 0; height: 2px; z-index: 80;
    background: var(--color-fg);
    transform: scaleX(0); transform-origin: left;
    pointer-events: none;
  }
  .dk-rail { display: none; }
  @media (min-width: 1400px) and (min-height: 560px) {
    .dk-rail {
      position: fixed; left: clamp(14px, 1.6vw, 26px); top: 50%;
      transform: translateY(-50%); z-index: 40;
      display: flex; flex-direction: column; gap: 16px;
    }
    .dk-rail a {
      display: flex; align-items: center; gap: 8px;
      font-family: var(--font-sans), sans-serif; font-size: 12.5px;
      letter-spacing: 0; text-decoration: none;
      color: var(--color-text-muted);
      transition: color .35s var(--ease-ui);
      /* full-bleed content (the tape) passes under the fixed rail — the blur
         keeps the label legible while anything crosses, and is invisible over
         the flat ground (a tinted pill read as a slab in the cover's light pool) */
      padding: 3px 8px 3px 0; border-radius: 6px;
      backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px);
    }
    .dk-rail a i { display: block; width: 12px; height: 1px; background: currentColor; transition: width .35s var(--ease-ui); }
    .dk-rail a:hover, .dk-rail a.act { color: var(--color-fg); }
    .dk-rail a.act i { width: 22px; }
    /* the labels are always printed: seven bare dashes named nothing */
    .dk-rail-lb { opacity: 1; }
  }

  /* ── cover ──────────────────────────────────────────────────────── */
  .dk-cover {
    position: relative;
    min-height: calc(100svh - 64px);
    display: flex; flex-direction: column; justify-content: center;
    padding: clamp(28px, 4vw, 56px) 0 0;
    overflow: hidden;
  }
  /* one warm pool of light behind the mark — the OG card's radial, in situ */
  .dk-cover::before {
    content: ""; position: absolute; inset: -20% -10% auto;
    height: 90%;
    background: none;
    pointer-events: none;
  }
  .dk-cover-rail { position: relative; }
  .dk-kickrow {
    display: flex; justify-content: space-between; align-items: baseline;
    padding-bottom: 12px; margin-bottom: clamp(22px, 3vw, 40px);
    border-bottom: 1px solid var(--hairline);
  }
  .dk-serial { color: var(--color-text-faint); }
  .dk-mark {
    display: block; width: clamp(120px, 14vw, 180px); height: auto;
    margin: 0 0 clamp(18px, 2.4vw, 30px);
  }
  /* NORTH STAR: the cover statement goes LIGHT — impact through lightness,
     never boldness; the numeral carries one ink step more than its words */
  .dk-h1 {
    font-family: var(--font-sans), sans-serif;
    font-size: var(--d-cover); font-weight: 300;
    letter-spacing: -0.03em; line-height: 1.06;
    color: var(--color-fg);
    margin: 0 0 clamp(18px, 2.2vw, 28px);
    max-width: 17ch; text-wrap: balance;
  }
  .dk-h1-line2 { display: block; }
  .dk-h1 b { font-weight: 450; font-variant-numeric: tabular-nums; }
  .dk-sub {
    font-size: var(--d-lead); line-height: 1.62;
    color: var(--color-text-secondary); max-width: 58ch; margin: 0;
  }
  .dk-sub b { color: var(--color-fg); font-weight: 500; }
  .dk-cover-cta { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; margin-top: clamp(22px, 2.6vw, 32px); }
  .dk-free { font-size: var(--d-cap); color: var(--color-text-muted); margin: 0 0 0 4px; }
  /* the hero's three stats are the system stat cell (.lx-stat--lead) */
  .dk-statband {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    margin-top: clamp(30px, 4vw, 52px);
    padding-top: clamp(18px, 2.2vw, 26px);
    border-top: 1px solid var(--hairline);
  }
  .dk-statband .lx-stat-s { max-width: 40ch; }
  @media (max-width: 760px) { .dk-statband { grid-template-columns: 1fr; } }

  /* cover choreography — pure CSS, runs with or without hydration */
  @media (prefers-reduced-motion: no-preference) {
    .dk-mark { clip-path: inset(0 100% 0 0); animation: dkWrite 1.5s var(--ease-draw) .25s forwards; }
    @keyframes dkWrite { to { clip-path: inset(0 0 0 0); } }
    .dk-kickrow, .dk-h1, .dk-sub, .dk-cover-cta, .dk-free { animation: dkRise .8s var(--ease-signature) both; }
    .dk-h1 { animation-delay: .12s; }
    .dk-sub { animation-delay: .24s; }
    .dk-cover-cta { animation-delay: .34s; }
    .dk-free { animation-delay: .42s; }
    @keyframes dkRise { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
  }

  /* the accumulation curve, pinned under the cover copy */
  .dk-curve { position: relative; margin-top: clamp(26px, 4vh, 56px); }
  .dk-curve-plot { position: relative; }
  .dk-curve svg { display: block; width: 100%; height: clamp(110px, 17vh, 200px); overflow: visible; }
  .dk-curve-line {
    fill: none; stroke: var(--color-fg); stroke-width: 2;
    vector-effect: non-scaling-stroke; stroke-linejoin: round; stroke-linecap: round;
    opacity: .92;
  }
  .dk-curve-dot {
    position: absolute; right: -3px; width: 7px; height: 7px; border-radius: 50%;
    background: var(--color-fg); transform: translateY(-50%);
    /* glow retired — flat identification, north star and house law agree */
  }
  @media (prefers-reduced-motion: no-preference) {
    .dk-curve-dot { opacity: 0; animation: dkDot .5s ease 3.1s forwards; }
    @keyframes dkDot { to { opacity: 1; } }
  }
  .dk-curve-ticks { position: relative; height: 16px; margin-top: 4px; }
  .dk-curve-ticks span {
    position: absolute; transform: translateX(-50%);
    font-family: var(--font-mono), monospace; font-size: var(--d-label);
    color: var(--color-text-faint); letter-spacing: 0;
  }
  .dk-curve-cap {
    position: absolute; right: 0; top: -18px;
    font-family: var(--font-mono), monospace; font-size: var(--d-label);
    text-transform: none;
    color: var(--color-text-faint);
  }
  .dk-curve, .dk-curve-ticks { margin-inline: calc(50% - 50vw); padding-inline: 0; }
  .dk-curve-cap { right: var(--gutter, 24px); }

  /* ── the tape ───────────────────────────────────────────────────── */
  .dk-tape {
    overflow: hidden; padding: 13px 0;
    border-block: 1px solid var(--hairline);
    -webkit-mask-image: linear-gradient(90deg, transparent, #000 5%, #000 95%, transparent);
    mask-image: linear-gradient(90deg, transparent, #000 5%, #000 95%, transparent);
  }
  .dk-tape-track { display: flex; align-items: center; width: max-content; }
  @media (prefers-reduced-motion: no-preference) {
    .dk-tape-track { animation: dkTape 90s linear infinite; }
    .dk-tape:hover .dk-tape-track { animation-play-state: paused; }
    @keyframes dkTape { to { transform: translateX(-50%); } }
  }
  .dk-chip { display: inline-flex; align-items: baseline; white-space: nowrap; font-size: var(--d-cap); }
  .dk-chip i { font-style: normal; color: var(--color-text-faint); }
  .dk-chip em { font-style: normal; color: var(--color-text-faint); margin-left: 8px; }
  .dk-chip b { color: var(--color-fg); font-weight: 500; margin-left: 8px; font-variant-numeric: tabular-nums; }

  /* ── slides ─────────────────────────────────────────────────────── */
  .deck-slide { padding: clamp(64px, 8vw, 120px) 0 clamp(20px, 2.6vw, 36px); scroll-margin-top: 76px; }
  .dk-kick { display: none; } /* eyebrow above headline — retired */
  .dk-ord {
    position: absolute; right: var(--gutter, 24px); top: clamp(-30px, -3vw, -14px);
    font-family: var(--font-sans), sans-serif;
    font-size: clamp(110px, 15vw, 230px); line-height: 1; font-weight: 400;
    color: color-mix(in srgb, var(--color-fg) 4.5%, transparent);
    pointer-events: none; user-select: none; z-index: 0;
  }
  /* chapter heads: bigger stays, weight drops — the pen, not the marker */
  .deck-h {
    font-family: var(--font-sans), sans-serif;
    font-size: var(--d-h); font-weight: 330;
    letter-spacing: -0.025em; line-height: 1.1;
    color: var(--color-fg);
    margin: 0 0 16px; max-width: 22ch; text-wrap: balance;
    position: relative; z-index: 1;
  }
  .deck-h b { font-weight: 450; font-variant-numeric: tabular-nums; }
  /* split section head — headline left, the lede right (stacks under 900) */
  .deck-slide .ns-split { margin-bottom: 10px; }
  .deck-slide .ns-split .deck-h { margin-bottom: 0; }

  /* ── statement: the deck inhales ────────────────────────────────── */
  .deck-statement {
    min-height: min(78svh, 760px);
    display: grid; align-content: center;
    padding: clamp(52px, 7vw, 100px) 0;
    border-block: 1px solid var(--hairline);
    margin-block: clamp(24px, 3vw, 44px);
    background:
      none;
  }
  .statement-fig {
    font-size: var(--d-figure); font-weight: 300;
    letter-spacing: -0.05em; line-height: 0.92;
    color: var(--color-up);
    margin-bottom: clamp(18px, 2.2vw, 30px);
    font-variant-numeric: tabular-nums;
  }
  .statement-unit {
    font-size: clamp(22px, 3vw, 40px); font-weight: 330;
    letter-spacing: -0.02em; margin-left: 0.28em;
    color: var(--color-fg);
    vertical-align: baseline;
  }
  .statement-lede {
    font-size: var(--d-lead-lg); line-height: 1.45;
    color: var(--color-fg); max-width: 30ch; margin: 0;
    font-weight: 400; text-wrap: balance;
  }
  .statement-foot {
    font-size: var(--d-cap); line-height: 1.6;
    color: var(--color-text-muted); max-width: 60ch; margin: 18px 0 0;
  }

  /* ── hero lot ───────────────────────────────────────────────────── */
  .deck-hero { margin-block: clamp(28px, 3.4vw, 52px); }
  .hero-plate {
    position: relative;
    height: clamp(230px, 30vw, 430px);
    background: var(--panel-mat, var(--color-bg-elevated));
    overflow: hidden;
    border: 1px solid var(--hairline);
    border-radius: 14px;
  }
  .hero-plate img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; padding: clamp(14px, 2vw, 26px); }
  .hero-cap {
    font-size: var(--d-lead); line-height: 1.55;
    color: var(--color-text-secondary); margin: 20px 0 0; max-width: 62ch;
  }
  .hero-cap b { color: var(--color-fg); font-weight: 500; }
  .hero-cap-paid { color: var(--color-fg); }

  /* ── method steps ───────────────────────────────────────────────── */
  .method-step {
    display: grid;
    grid-template-columns: 26px minmax(0, 1fr);
    gap: 5px 16px;
    padding: clamp(13px, 1.4vw, 16px) 0;
    position: relative;
  }
  .method-step::before {
    /* the spec-ledger seam — dotted, the invoice grammar */
    content: ""; position: absolute; top: 0; left: 0; right: 0; height: 0;
    border-top: 1px dotted var(--color-border-mid);
  }
  .method-n {
    grid-row: 1; font-size: var(--d-cap); font-weight: 400;
    color: var(--color-text-muted); font-variant-numeric: tabular-nums; padding-top: 3px;
    font-family: var(--font-mono), monospace;
  }
  .method-t { font-size: var(--d-ui); font-weight: 500; color: var(--color-fg); }
  .method-b {
    grid-column: 2; font-size: var(--d-body); line-height: 1.65;
    color: var(--color-text-secondary);
  }
  @media (min-width: 900px) {
    .method-step { grid-template-columns: 26px 232px minmax(0, 1fr); gap: 0 28px; align-items: baseline; }
    .method-b { grid-column: 3; }
  }

  /* ── value rows ─────────────────────────────────────────────────── */
  .value-list { margin-top: clamp(24px, 3vw, 34px); }
  .value-row {
    display: grid; grid-template-columns: 1fr; gap: 12px;
    padding: clamp(16px, 1.7vw, 20px) 0;
    border-top: 1px solid var(--hairline);
  }
  .value-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; }
  .value-who { font-size: var(--d-body); font-weight: 500; color: var(--color-fg); letter-spacing: -0.01em; }
  .value-job { font-size: var(--d-cap); color: var(--color-text-faint); }
  .value-swap { display: grid; gap: 10px; }
  .value-before, .value-after {
    font-size: var(--d-body); line-height: 1.6;
    padding-left: 14px; border-left: 2px solid var(--hairline);
    max-width: var(--measure);
    text-wrap: pretty;
  }
  .value-before { color: var(--color-text-faint); }
  .value-after { color: var(--color-fg); border-left-color: var(--color-fg); }
  .value-before i, .value-after i {
    display: block; font-style: normal;
    font-family: var(--font-sans), sans-serif; font-size: var(--d-label);
    text-transform: none;
    color: var(--color-text-muted); margin-bottom: 3px;
  }
  .value-after i { color: var(--color-text-secondary); }
  @media (min-width: 900px) {
    .value-row { grid-template-columns: 210px minmax(0, 1fr); gap: 0 28px; align-items: start; }
    .value-head { flex-direction: column; gap: 3px; }
    .value-swap { grid-template-columns: 1fr 1fr; gap: 0 22px; }
    .value-before, .value-after { max-width: none; }
  }

  /* ── close ──────────────────────────────────────────────────────── */
  .deck-close {
    padding: clamp(64px, 8vw, 110px) 0 clamp(36px, 4vw, 56px);
    border-top: 1px solid var(--hairline);
    margin-top: clamp(28px, 3vw, 44px);
  }
  .close-line {
    font-family: var(--font-sans), sans-serif;
    font-size: var(--d-close); font-weight: 300;
    letter-spacing: -0.025em; line-height: 1.08;
    color: var(--color-fg);
    margin: 0 0 18px; max-width: 20ch; text-wrap: balance;
  }
  .close-sub {
    font-size: var(--d-lead); line-height: 1.6;
    color: var(--color-text-secondary); max-width: 54ch;
    margin: 0 0 clamp(26px, 3vw, 34px);
  }
  .close-sub b { color: var(--color-fg); }
  .deck-more {
    display: inline; padding: 14px 0; margin: -14px 0;
    color: var(--color-fg); font-weight: 500;
    text-decoration: underline; text-decoration-color: var(--color-border-mid, var(--hairline)); text-underline-offset: 3px;
  }
  .deck-more svg { margin-left: 5px; vertical-align: -1px; }
  .deck-more:hover { text-decoration-color: var(--color-fg); }
  .close-actions { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; }
  @media (max-width: 700px) {
    .close-actions { flex-direction: column; align-items: stretch; }
    .dk-cover-cta .lx-pill { flex: 1 1 auto; }
    .dk-cover-cta .dk-free { flex-basis: 100%; margin: 0; }
  }
  /* the CTAs are the system pills (.lx-pill; the primary is .lx-pill--ink) */

  .scope-note {
    margin-top: clamp(20px, 2.2vw, 26px);
    padding-top: clamp(16px, 1.8vw, 20px);
    border-top: 1px solid var(--hairline);
  }

  /* ── tonight's book ─────────────────────────────────────────────── */
  .deck-live { padding: clamp(48px, 5.5vw, 80px) 0 clamp(16px, 2vw, 24px); }
  .deck-live .dk-kick { margin-bottom: 12px; }
  .live-ratio {
    position: relative; height: 12px; border-radius: 6px; overflow: hidden;
    background: color-mix(in srgb, var(--color-fg) 7%, transparent);
    margin: clamp(24px, 3vw, 32px) 0 10px;
  }
  .live-called { position: absolute; inset: 0 auto 0 0; background: var(--color-fg); border-radius: 6px; }
  .live-legend {
    display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px 18px;
    font-size: var(--d-cap); color: var(--color-text-faint);
  }
  .live-legend b { color: var(--color-text-secondary); font-variant-numeric: tabular-nums; }
  .live-legend-on b { color: var(--color-fg); }
  .live-split {
    display: grid; grid-template-columns: 1fr; gap: clamp(16px, 2vw, 24px);
    margin: clamp(24px, 2.8vw, 32px) 0 0;
    padding-top: clamp(16px, 1.8vw, 20px);
    border-top: 1px solid var(--hairline);
  }
  .live-cell { display: grid; gap: 6px; align-content: start; }
  .live-n {
    font-size: var(--d-figure-md); font-weight: 320; letter-spacing: -0.03em;
    color: var(--color-fg); line-height: 1; font-variant-numeric: tabular-nums;
  }
  .live-k { font-size: var(--d-cap); line-height: 1.55; color: var(--color-text-secondary); max-width: 30ch; }
  @media (min-width: 760px) { .live-split { grid-template-columns: repeat(3, minmax(0,1fr)); } }

  /* ── comps, inspectable ─────────────────────────────────────────── */
  .comp-disc { margin: 2px 0 0; }
  .comp-disc > summary {
    display: flex; align-items: baseline; justify-content: space-between; gap: 10px;
    cursor: pointer; list-style: none;
    padding: 13px 0; margin: -13px 0;
    color: var(--color-text-secondary);
    border-bottom: 1px solid transparent;
  }
  .comp-disc > summary::-webkit-details-marker { display: none; }
  .comp-disc > summary:hover { color: var(--color-fg); }
  .comp-disc > summary:hover .comp-caret { color: var(--color-fg); border-color: var(--color-fg); }
  .comp-disc > summary:focus-visible { outline: 2px solid var(--color-fg); outline-offset: 3px; }
  .comp-caret {
    flex: none; width: 17px; height: 17px; border-radius: 50%;
    border: 1px solid var(--hairline); color: var(--color-text-faint);
    display: inline-flex; align-items: center; justify-content: center;
    font-size: 11px; line-height: 1; font-weight: 500;
    transition: transform .18s ease;
  }
  .comp-disc[open] .comp-caret { transform: rotate(45deg); }
  .comp-wrap { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--hairline); }
  .comp-table { width: 100%; border-collapse: collapse; font-size: var(--d-cap); }
  .comp-table th {
    text-align: left; font-weight: 400; padding: 0 0 6px;
    color: var(--color-text-muted); font-size: var(--d-label);
    text-transform: none;
    border-bottom: 1px solid var(--hairline);
  }
  .comp-table td { padding: 7px 0; border-bottom: 1px solid var(--hairline); vertical-align: top; }
  .comp-table tr:last-child td { border-bottom: none; }
  .comp-date { color: var(--color-text-faint); font-variant-numeric: tabular-nums; white-space: nowrap; padding-right: 12px !important; }
  .comp-lot { color: var(--color-text-secondary); line-height: 1.4; }
  .comp-lot a, .comp-lot > span {
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .comp-lot a { color: var(--color-text-secondary); text-decoration: none; border-bottom: 1px solid var(--hairline); }
  .comp-lot a:hover { color: var(--color-fg); border-bottom-color: var(--color-fg); }
  .comp-lot i { display: block; font-style: normal; color: var(--color-text-faint); font-size: var(--d-label); margin-top: 2px; }
  .comp-num {
    text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums;
    color: var(--color-fg); font-weight: 600; padding-left: 12px !important;
  }
  th.comp-num { color: var(--color-text-muted); font-weight: 400; }
  .comp-note { font-size: var(--d-label); line-height: 1.5; color: var(--color-text-faint); margin: 9px 0 0; }
  .comp-disc-hero { margin-top: 16px; max-width: var(--measure); }
  .comp-disc-hero .comp-table { font-size: var(--d-cap); }
  .comp-disc-hero .comp-lot a, .comp-disc-hero .comp-lot > span { -webkit-line-clamp: 1; }
  .comp-note b { color: var(--color-text-secondary); font-weight: 500; }

  /* ── archive coverage ───────────────────────────────────────────── */
  .cov { margin: clamp(26px, 3vw, 34px) 0 0; position: relative; }
  .cov-grid { position: relative; height: 16px; margin-left: 0; }
  .cov-tick { position: absolute; top: 0; width: 1px; height: 100%; background: var(--hairline); }
  .cov-tick i {
    position: absolute; top: 0; left: 4px; font-style: normal;
    font-family: var(--font-mono), monospace; font-size: var(--d-label);
    color: var(--color-text-faint); letter-spacing: 0;
  }
  .cov-row {
    display: grid;
    grid-template-columns: 1fr auto auto;
    grid-template-areas: "house from n" "track track track";
    gap: 7px 10px;
    align-items: baseline;
    padding: 8px 0;
    border-top: 1px solid var(--hairline);
  }
  .cov-house { grid-area: house; font-size: var(--d-ui); font-weight: 500; color: var(--color-fg); }
  .cov-track { grid-area: track; position: relative; display: block; height: 10px; }
  .cov-track::before {
    content: ""; position: absolute; left: 0; right: 0; top: 50%;
    height: 1px; background: var(--hairline);
  }
  .cov-from { grid-area: from; }
  .cov-n { grid-area: n; }
  .cov-from::after { content: " ·"; }
  .cov-thin, .cov-solid { position: absolute; top: 0; height: 100%; border-radius: 5px; }
  .cov-thin { background: color-mix(in srgb, var(--color-fg) 30%, transparent); }
  .cov-solid { background: var(--color-fg); }
  .cov-from, .cov-n {
    font-size: var(--d-cap); color: var(--color-text-faint);
    font-variant-numeric: tabular-nums;
  }
  .cov-n { color: var(--color-text-secondary); }
  @media (min-width: 760px) {
    .cov-grid { margin-left: 132px; margin-right: 148px; }
    .cov-row {
      grid-template-columns: 132px minmax(0, 1fr) 52px 86px;
      grid-template-areas: "house track from n";
      gap: 0 16px; align-items: center; padding: 11px 0;
    }
    .cov-from { text-align: right; }
    .cov-from::after { content: none; }
    .cov-n { text-align: right; }
  }
  .cov-split { margin-top: clamp(34px, 4.5vw, 54px); }

  /* ── the chain ──────────────────────────────────────────────────── */
  .chain { list-style: none; margin: clamp(26px, 3vw, 36px) 0 clamp(22px, 2.5vw, 30px); padding: 0; }
  .chain-node {
    position: relative;
    padding: 0 0 clamp(20px, 2.4vw, 26px) 34px;
    border-left: 1px solid var(--hairline);
    display: grid;
    grid-template-rows: auto auto auto;
    align-content: start;
  }
  .chain-node:last-child { border-left-color: transparent; padding-bottom: 0; }
  .chain-node:last-child::after {
    content: ""; position: absolute; left: -1px; top: 0; width: 1px; height: 10px;
    background: var(--hairline);
  }
  .chain-node::before {
    content: "";
    position: absolute; left: -5px; top: 6px;
    width: 9px; height: 9px; border-radius: 50%;
    background: var(--color-text-faint);
  }
  .chain-node:first-child::before { background: var(--color-fg); }
  .chain-k { display: block; font-size: var(--d-body); font-weight: 500; color: var(--color-fg); letter-spacing: -0.01em; }
  a.chain-k {
    width: fit-content; text-decoration: none;
    border-bottom: 1px solid var(--hairline);
    transition: border-color .25s var(--ease-ui);
  }
  a.chain-k:hover { border-bottom-color: var(--color-fg); }
  .chain-v { display: inline; font-size: var(--d-body); line-height: 1.6; color: var(--color-text-secondary); }
  @media (min-width: 900px) {
    .chain { display: grid; grid-template-columns: repeat(5, minmax(0,1fr)); gap: 0; }
    .chain-node { border-left: none; border-top: 1px solid var(--hairline); padding: 22px 18px 0 0; }
    .chain-node:last-child { border-top: none; }
    .chain-node:last-child::after {
      content: ""; position: absolute; left: 0; top: -1px; width: 8px; height: 1px;
      background: var(--hairline);
    }
    .chain-node::before { left: 0; top: -5px; }
    .chain-k { font-size: var(--d-ui); }
    .chain-v { display: block; font-size: var(--d-cap); margin-top: 4px; }
  }

  /* ── corpus bars ────────────────────────────────────────────────── */
  .corpus { margin-top: clamp(26px, 3vw, 36px); }
  .corpus-item {
    display: grid;
    grid-template-columns: 96px minmax(0,1fr) auto 52px;
    gap: 14px; align-items: center;
    padding: 10px 0; border-top: 1px solid var(--hairline);
    font-variant-numeric: tabular-nums;
  }
  .corpus-item:last-child { border-bottom: 1px solid var(--hairline); }
  .corpus-label { font-size: var(--d-body); font-weight: 500; color: var(--color-fg); }
  .corpus-track { display: block; height: 14px; }
  .corpus-bar {
    display: block; height: 100%;
    background: var(--color-text-muted);
    border-radius: 0 4px 4px 0;
  }
  .corpus-n { font-size: var(--d-ui); color: var(--color-text-secondary); }
  .corpus-pct { font-size: var(--d-cap); color: var(--color-text-faint); text-align: right; }
  @media (max-width: 620px) {
    .corpus-item { grid-template-columns: 1fr auto; gap: 4px 10px; }
    .corpus-track { grid-column: 1 / -1; }
    .corpus-pct { grid-column: 2; }
  }

  /* ── record charts + table ──────────────────────────────────────── */
  .dist, .yrs { margin: clamp(26px, 3.2vw, 38px) 0 0; padding: 0; }
  .dist-legend { display: flex; flex-wrap: wrap; gap: 8px 26px; margin-bottom: 14px; }
  .dist-key { display: inline-flex; align-items: center; gap: 8px; font-size: var(--d-cap); color: var(--color-text-secondary); }
  .dist-key i { width: 11px; height: 11px; border-radius: 2px; flex: none; }
  .dist-key b { color: var(--color-fg); font-weight: 500; font-variant-numeric: tabular-nums; }
  .dist-key-u i { background: color-mix(in srgb, var(--color-fg) 20%, transparent); border: 1px solid color-mix(in srgb, var(--color-fg) 40%, transparent); }
  .dist-key-f i { background: transparent; border: 2px solid var(--color-up); }
  .dist-key-line-u i, .dist-key-line-f i { height: 2px; border-radius: 0; width: 16px; }
  .dist-key-line-u i { background: color-mix(in srgb, var(--color-fg) 45%, transparent); }
  .dist-key-line-f i { background: var(--color-up); }
  .dist-key-band i { background: color-mix(in srgb, var(--color-up) 20%, transparent); }
  .dist .lx-figure-head, .yrs .lx-figure-head, .rec-head { margin-bottom: var(--s-4); }
  .dist .lx-figure-head h3, .yrs .lx-figure-head h3, .rec-head h3 { max-width: none; }
  .rec-head { margin-top: clamp(30px, 3.6vw, 44px); }
  .dist-plot { position: relative; padding: 0 0 26px 42px; }
  .dist-svg { display: block; width: 100%; height: clamp(165px, 19vw, 230px); overflow: visible; }
  .yrs .dist-svg { height: clamp(125px, 14vw, 170px); }
  .dist-ylab { position: absolute; left: 0; top: 0; bottom: 26px; width: 38px; }
  .dist-ylab span {
    position: absolute; right: 8px; transform: translateY(-50%);
    font-family: var(--font-mono), monospace; font-size: var(--d-label);
    color: var(--color-text-faint); white-space: nowrap;
  }
  .dist-xlab { position: absolute; left: 42px; right: 0; bottom: 4px; height: 16px; }
  .dist-xlab span {
    position: absolute; transform: translateX(-50%);
    font-family: var(--font-mono), monospace; font-size: var(--d-label);
    color: var(--color-text-faint); white-space: nowrap;
  }
  .dist-xlab-zero { color: var(--color-fg) !important; }
  @media (max-width: 620px) {
    .dist-xlab span { display: none; }
    .dist-xlab span:nth-child(1), .dist-xlab span:nth-child(3),
    .dist-xlab span:nth-child(6), .dist-xlab span:nth-child(8) { display: block; }
  }
  .dist-below { fill: color-mix(in srgb, var(--color-fg) 3%, transparent); }
  .dist-grid { stroke: var(--hairline); stroke-width: 1; vector-effect: non-scaling-stroke; }
  .dist-zero { stroke: var(--color-fg); stroke-width: 1; stroke-dasharray: 3 3; opacity: 0.45; vector-effect: non-scaling-stroke; }
  .dist-zero-h { stroke: color-mix(in srgb, var(--color-fg) 45%, transparent); stroke-width: 1; vector-effect: non-scaling-stroke; }
  .dist-area-u { fill: color-mix(in srgb, var(--color-fg) 15%, transparent); stroke: color-mix(in srgb, var(--color-fg) 38%, transparent); stroke-width: 1.5; vector-effect: non-scaling-stroke; }
  .dist-line-f { fill: none; stroke: var(--color-up); stroke-width: 2.5; vector-effect: non-scaling-stroke; stroke-linejoin: round; }
  .dist-foot {
    display: flex; margin: 2px 0 0; padding-left: 42px;
    font-size: var(--d-label); text-transform: none;
    color: var(--color-text-faint); font-family: var(--font-mono), monospace;
  }
  .dist-foot-u { width: 33.333%; text-align: right; padding-right: 10px; white-space: nowrap; }
  .dist-foot-o { flex: 1; text-align: left; padding-left: 10px; white-space: nowrap; }
  /* phones: a third of the plot is narrower than the words, so the two
     labels ran into each other — they take the two ends of the axis instead */
  @media (max-width: 620px) {
    .dist-foot { justify-content: space-between; gap: 12px; letter-spacing: 0; }
    .dist-foot-u { width: auto; text-align: left; padding-right: 0; }
    .dist-foot-o { flex: none; text-align: right; padding-left: 0; }
  }
  .dist-cap { font-size: var(--d-cap); line-height: 1.6; color: var(--color-text-faint); margin: 12px 0 0; max-width: var(--measure); }
  .dist-cap b { color: var(--color-text-secondary); font-weight: 500; }
  .yrs-band { fill: color-mix(in srgb, var(--color-up) 16%, transparent); }
  .yrs-line { fill: none; stroke-width: 2; vector-effect: non-scaling-stroke; stroke-linejoin: round; }
  .yrs-line-u { stroke: color-mix(in srgb, var(--color-fg) 45%, transparent); }
  .yrs-line-f { stroke: var(--color-up); }

  .rec-table { width: 100%; border-collapse: collapse; margin-top: 0; }
  .rec-table th, .rec-table td { text-align: left; vertical-align: baseline; }
  .rec-table thead th {
    font-size: var(--d-label); text-transform: none;
    color: var(--color-text-muted); font-weight: 400;
    padding: 0 0 9px; border-bottom: 1px solid var(--hairline);
  }
  .rec-table thead th.rec-num { padding-left: 24px; }
  .rec-table tbody th {
    font-size: var(--d-body); font-weight: 500; color: var(--color-fg);
    padding: 14px 16px 14px 0; border-bottom: 1px solid var(--hairline);
  }
  .rec-table tbody th i {
    display: block; font-style: normal; font-weight: 400;
    font-size: var(--d-cap); color: var(--color-text-faint); margin-top: 3px;
    max-width: 46ch;
  }
  .rec-table td { padding: 14px 0; border-bottom: 1px solid var(--hairline); }
  .rec-num { text-align: right !important; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .rec-table tbody .rec-num { font-size: var(--d-body); font-weight: 600; padding-left: 24px; }
  .rec-ctrl { color: var(--color-text-muted); }
  .rec-flag { color: var(--color-fg); }
  .rec-edge { color: var(--color-up); }
  /* phones: each measure is a stacked row (its name, then the three figures
     each under its own label) — the header row jammed "Control Flagged" */
  @media (max-width: 560px) {
    .rec-table thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
    .rec-table tbody tr { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px 12px; padding: 14px 0; border-bottom: 1px solid var(--hairline); }
    .rec-table tbody th { grid-column: 1 / -1; padding: 0; border-bottom: 0; }
    .rec-table tbody td { padding: 0; border-bottom: 0; }
    .rec-table tbody .rec-num { text-align: left !important; padding-left: 0; }
    .rec-table tbody .rec-num::before {
      content: attr(data-label); display: block; margin-bottom: 2px;
      font-size: var(--d-label); font-weight: 400; color: var(--color-text-muted);
    }
  }

  /* ── proof cards ────────────────────────────────────────────────── */
  .proof-grid { display: grid; grid-template-columns: 1fr; gap: 14px; margin-top: clamp(26px, 3vw, 38px); }
  .proof-card {
    border: 1px solid var(--hairline);
    border-radius: 16px;
    background: var(--panel);
    overflow: hidden;
    min-width: 0;
    display: flex;
    flex-direction: column;
    transition: transform .45s var(--ease-signature), box-shadow .45s var(--ease-signature), border-color .45s var(--ease-signature);
  }
  @media (hover: hover) and (prefers-reduced-motion: no-preference) {
    .proof-card:hover {
      transform: translateY(-4px);
      box-shadow: var(--shadow-pop);
      border-color: var(--color-border-mid);
    }
    .proof-card .proof-shot img { transition: transform 1.1s var(--ease-signature); }
    .proof-card:hover .proof-shot img { transform: scale(1.025); }
  }
  .proof-shot {
    position: relative;
    aspect-ratio: 16 / 10;
    background: var(--panel-mat, var(--color-bg-elevated));
    display: flex; align-items: center; justify-content: center;
    overflow: hidden;
    border-bottom: 1px solid var(--hairline);
  }
  .proof-shot img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; padding: 10px; }
  @media (min-width: 760px) {
    .proof-shot img { position: sticky; top: 88px; inset: auto; height: 260px; }
    .proof-card:has(details[open]) .proof-shot { padding-block: 18px; }
  }
  .proof-shot:has(img) .proof-mono { display: none; }
  .proof-mono { font-size: var(--d-figure-md); font-weight: 320; color: var(--color-text-faint); opacity: 0.5; }
  .proof-body { padding: 18px 18px 20px; display: flex; flex-direction: column; flex: 1; }
  .proof-meta { display: flex; flex-wrap: wrap; gap: 7px; align-items: center; }
  .proof-conf { border: 1px solid var(--hairline); border-radius: 999px; padding: 2px 9px; color: var(--color-text-muted); }
  .proof-conf-mid { border-style: dashed; }
  .proof-title { font-size: var(--d-body); font-weight: 500; line-height: 1.3; color: var(--color-fg); margin: 9px 0 15px; }
  .proof-figs { display: flex; gap: 26px; align-items: baseline; margin-bottom: 10px; }
  .proof-fig { display: flex; flex-direction: column; gap: 3px; }
  .proof-fig-k { color: var(--color-text-faint); }
  .proof-fig-v { font-size: var(--d-body); font-weight: 600; color: var(--color-fg); font-variant-numeric: tabular-nums; }
  .proof-fig-ref .proof-fig-v { color: var(--color-text-muted); font-weight: 600; }
  .proof-bullet {
    position: relative; height: 14px; width: 100%;
    background: var(--color-bg-elevated);
    border-radius: 0 4px 4px 0;
  }
  .proof-bullet-paid {
    display: block; height: 100%;
    background: var(--color-text-muted);
    border-radius: 0 4px 4px 0;
  }
  .proof-bullet-ref {
    position: absolute; top: -4px; bottom: -4px; left: calc(100% - 2px);
    width: 2px; background: var(--color-fg);
  }
  .proof-foot {
    margin-top: auto; padding-top: 14px;
    border-top: 1px solid var(--hairline);
    font-size: var(--d-label); line-height: 1.55; color: var(--color-text-faint);
    display: flex; flex-direction: column; gap: 5px;
  }
  .proof-gap { font-size: var(--d-figure-sm); font-weight: 330; color: var(--color-up); letter-spacing: -0.025em; line-height: 1; }
  @media (min-width: 760px) {
    .proof-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: clamp(16px, 1.8vw, 22px); align-items: start; }
    .proof-card { flex-direction: row; }
    .proof-shot {
      aspect-ratio: auto;
      flex: 0 0 34%;
      border-bottom: none;
      border-right: 1px solid var(--hairline);
      align-self: stretch;
    }
    .proof-body { padding: 20px 20px 22px; }
  }
  @media (min-width: 1180px) {
    .proof-shot { flex-basis: 36%; }
  }

  /* ══ THE PRODUCT PAGE (Nov 30): hero, three steps on a real lot, the record
     chart, the proof row, the corpus strip, read-more disclosures, a closer.
     The long material folds into disclosures; nothing measured was deleted. ══ */
  .ab { --ab-gap: clamp(56px, 7vw, 96px); }
  .ab-hero { padding: clamp(40px, 6vw, 88px) 0 clamp(8px, 2vw, 24px); }
  .ab-h1 { margin-top: 14px; max-width: 18ch; }
  .ab-h1 span { color: var(--color-text-muted); }
  .ab-result { display: flex; flex-direction: column; gap: 6px; margin-top: clamp(28px, 4vw, 48px); }
  .ab-result-v { font-size: clamp(56px, 6.4vw, 92px); font-weight: 300; letter-spacing: -0.04em; line-height: 1; color: var(--color-fg); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .ab-result-v.is-good { color: var(--color-up); }
  .ab-result-w { margin-top: 8px; font-size: 19px; line-height: 1.35; color: var(--color-fg); max-width: 40ch; }
  .ab-result-s { font-size: 13px; color: var(--color-text-muted); font-variant-numeric: tabular-nums; }
  .ab-meas { margin-top: 2px; max-width: 52ch; }
  .ab-meas > summary {
    display: inline-flex; align-items: center; min-height: 40px; cursor: pointer; list-style: none;
    font-size: 13px; color: var(--color-text-muted);
    text-decoration: underline; text-decoration-color: var(--color-border-mid, var(--hairline)); text-underline-offset: 3px;
  }
  .ab-meas > summary::-webkit-details-marker { display: none; }
  .ab-meas > summary:hover, .ab-meas[open] > summary { color: var(--color-fg); }
  .ab-meas > summary:focus-visible { outline: 2px solid var(--color-fg); outline-offset: 2px; border-radius: 4px; }
  .ab-meas > p { margin: 2px 0 0; padding: 12px 14px; border: 1px solid var(--hairline); border-radius: 12px; font-size: 13.5px; line-height: 1.55; color: var(--color-text-secondary); }
  .ab-meas > p a { color: var(--color-fg); text-underline-offset: 3px; white-space: nowrap; }
  .ab-plate-link { display: block; color: inherit; text-decoration: none; }
  .ab-plate-link:focus-visible { outline: 2px solid var(--color-fg); outline-offset: 4px; border-radius: 16px; }
  .ab-plate figcaption i { font-style: normal; margin-top: 6px; font-size: 13.5px; color: var(--color-fg); text-decoration: underline; text-decoration-color: var(--color-border-mid, var(--hairline)); text-underline-offset: 3px; }
  .ab-proof-title a { color: inherit; text-decoration: none; }
  .ab-proof-title a:hover { text-decoration: underline; text-underline-offset: 3px; }
  .ab-close-go { min-height: 52px; padding: 0 30px; font-size: 16px; }
  .ab-close-also { margin: 16px 0 0; font-size: 14px; line-height: 1.6; color: var(--color-text-muted); }
  .ab-cta { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 20px; margin-top: clamp(24px, 3vw, 36px); }
  .ab-cta .lx-pill { min-height: 48px; padding: 0 26px; font-size: 15px; }
  .ab-link { font-size: 14.5px; color: var(--color-fg); text-decoration: underline; text-decoration-color: var(--color-border-mid, var(--hairline)); text-underline-offset: 4px; }
  .ab-free { font-size: 13px; color: var(--color-text-muted); }

  .ab-sec { padding: var(--ab-gap) 0 0; scroll-margin-top: 72px; }
  .ab-band { margin-top: var(--ab-gap); padding-block: clamp(48px, 6vw, 80px); background: var(--color-bg-elevated, var(--color-bg)); border-block: 1px solid var(--hairline); }
  .ab-band + .ab-sec:not(.ab-band) { padding-top: var(--ab-gap); }
  .ab-head { display: flex; flex-direction: column; gap: 6px; margin-bottom: clamp(20px, 2.6vw, 32px); }
  .ab-head .lx-sec-note { max-width: 60ch; }
  .ab-head-row { flex-direction: row; align-items: flex-end; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
  .ab-head-row > div { display: flex; flex-direction: column; gap: 6px; min-width: 0; }

  /* how it works: the lot's plate beside three steps */
  .ab-how { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 6fr); gap: clamp(28px, 5vw, 72px); align-items: center; }
  .ab-plate { margin: 0; }
  .ab-plate-img { position: relative; display: flex; align-items: center; justify-content: center; aspect-ratio: 4 / 3; border-radius: 16px; background: var(--lx-plate, #fff); border: 1px solid var(--hairline); overflow: hidden; }
  .ab-plate-img img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; padding: clamp(12px, 2vw, 24px); }
  .ab-plate-img:has(img) .proof-mono { display: none; }
  .ab-plate figcaption { display: flex; flex-direction: column; gap: 2px; margin-top: 12px; font-size: 13px; color: var(--color-text-muted); }
  .ab-plate figcaption b { font-size: 15px; font-weight: 450; color: var(--color-fg); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .ab-steps { list-style: none; margin: 0; padding: 0; }
  .ab-steps li { padding: 20px 0; border-top: 1px solid var(--hairline); }
  .ab-steps li:last-child { border-bottom: 1px solid var(--hairline); }
  .ab-steps h3 { margin: 0 0 6px; font-size: 19px; font-weight: 400; letter-spacing: -0.012em; color: var(--color-fg); }
  .ab-steps p { margin: 0; font-size: 15px; line-height: 1.55; color: var(--color-text-secondary); max-width: 52ch; }
  .ab-fig { font-family: var(--font-mono), monospace; font-size: 17px; font-weight: 400; color: var(--color-fg); font-variant-numeric: tabular-nums; }
  .ab-steps .lx-signal { margin-left: 6px; vertical-align: 1px; }

  /* disclosures */
  .ab-discs { margin-top: clamp(22px, 3vw, 34px); border-top: 1px solid var(--hairline); }
  .ab-discs-top { margin-top: 0; }
  .ab-disc, .ab-discs > .comp-disc { border-bottom: 1px solid var(--hairline); margin: 0; }
  .ab-disc > summary, .ab-discs > .comp-disc > summary {
    position: relative; display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 16px; min-height: 54px; padding: 15px 30px 15px 0;
    cursor: pointer; list-style: none; font-size: 15.5px; font-weight: 400; letter-spacing: 0; text-transform: none; color: var(--color-fg);
  }
  .ab-discs > .comp-disc > summary { margin: 0; justify-content: flex-start; border-bottom: 0; }
  .ab-disc > summary::-webkit-details-marker { display: none; }
  .ab-link { display: inline-flex; align-items: center; min-height: 44px; }
  .ab-meas > summary { min-height: 44px; }
  .ab-result-w, .close-line { text-wrap: balance; }
  @media (prefers-reduced-motion: reduce) { .ab-disc > summary::after, .comp-caret { transition: none; } }
  /* small grey text must still read: the faint ink sat near 3:1 on this ground */
  .ab .comp-date, .ab .comp-lot i, .ab .comp-note, .ab .value-job, .ab .dist-ylab span, .ab .dist-xlab span, .ab .dist-foot, .ab .dist-cap { color: var(--color-text-muted); }
  .ab .comp-note { font-size: 12.5px; max-width: 72ch; }
  .ab .dist-ylab span, .ab .dist-xlab span { font-size: 11.5px; }
  /* the comps table inside a section disclosure: a readable ledger, the link underlined on its own words */
  .ab-discs > .comp-disc .comp-wrap { margin-top: 0; padding: 0 0 20px; border-top: 0; max-width: 980px; }
  .ab-discs > .comp-disc .comp-table { font-size: 14px; }
  .ab-discs > .comp-disc .comp-table td { padding: 10px 0; }
  .ab-discs > .comp-disc .comp-date { width: 132px; }
  .ab .comp-lot i { font-size: 12px; }
  .ab .comp-lot a { border-bottom: 0; text-decoration: underline; text-decoration-color: var(--color-border-mid, var(--hairline)); text-underline-offset: 3px; }
  .ab .comp-lot a:hover { text-decoration-color: currentColor; }
  /* a disclosure names its figure once: the figure's own heading stays for screen readers */
  .ab-disc-in .dist > .lx-figure-head .lx-h3 { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  .ab .method-b { font-size: 15px; line-height: 1.6; }
  /* the whole card opens its lot (the title link alone was a 19px target); the comps disclosure stays its own control */
  .ab-proof { position: relative; }
  .ab-proof-title a::after { content: ''; position: absolute; inset: 0; }
  .ab-proof .comp-disc { position: relative; z-index: 1; background: var(--color-bg-elevated, var(--color-bg)); }
  .ab-proof-title a:focus-visible { outline: none; }
  .ab-proof:has(.ab-proof-title a:focus-visible) { outline: 2px solid var(--color-fg); outline-offset: 2px; }
  @media (max-width: 899px) { .ab-head-row .lx-pill--sm { min-height: 44px; } }
  /* the confidence line wraps rather than cutting "no house estimate" short */
  .ab-proof-foot { flex-wrap: wrap; gap: 6px 10px; }
  .ab-proof-conf { white-space: normal; overflow: visible; }
  .ab-disc > summary i { font-style: normal; font-size: 13px; color: var(--color-text-muted); font-variant-numeric: tabular-nums; }
  .ab-disc > summary::after, .ab-discs > .comp-disc > summary::after {
    content: ''; position: absolute; right: 4px; top: 21px; width: 8px; height: 8px;
    border-right: 1.5px solid var(--color-text-secondary); border-bottom: 1.5px solid var(--color-text-secondary); transform: rotate(45deg);
    transition: transform .18s ease;
  }
  .ab-disc[open] > summary::after, .ab-discs > .comp-disc[open] > summary::after { transform: rotate(-135deg); top: 26px; }
  .ab-discs > .comp-disc .comp-caret { display: none; }
  .ab-disc > summary:focus-visible { outline: 2px solid var(--color-fg); outline-offset: 2px; }
  .ab-disc-in { padding: 4px 0 28px; max-width: 980px; }
  .ab-disc-in > :first-child { margin-top: 0; }
  .ab-flat .deck-live { padding: 0; }
  .ab-flat .rail { padding-inline: 0; max-width: none; }
  .ab-flat .deck-h { font-size: 22px; line-height: 1.25; }
  .ab-disc-in .dist, .ab-disc-in .cov { margin-top: 8px; }

  /* the record band keeps one chart */
  .ab-band .yrs { margin: 0; }

  /* the proof row: a snap-scroller on a phone, a grid on a desktop */
  .ab-proofs-wrap { max-width: var(--content-max); margin-inline: auto; padding-inline: var(--gutter); }
  .ab-proofs { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; align-items: start; }
  .ab-proof { display: flex; flex-direction: column; min-width: 0; border: 1px solid var(--hairline); border-radius: 16px; background: var(--color-bg-elevated, var(--color-bg)); overflow: hidden; }
  .ab-proof-shot { position: relative; display: flex; align-items: center; justify-content: center; aspect-ratio: 4 / 3; background: var(--lx-plate, #fff); border-bottom: 1px solid var(--hairline); }
  .ab-proof-shot img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; padding: 14px; }
  .ab-proof-shot:has(img) .proof-mono { display: none; }
  .ab-proof-body { display: flex; flex-direction: column; gap: 8px; padding: 16px 18px 12px; min-width: 0; }
  .ab-proof-meta { font-size: 12.5px; color: var(--color-text-muted); text-transform: capitalize; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ab-proof-title { margin: 0; font-size: 15.5px; font-weight: 450; line-height: 1.35; letter-spacing: -0.005em; color: var(--color-fg); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; min-height: 2.7em; }
  .ab-proof-line { margin: 0; font-size: 13.5px; color: var(--color-text-secondary); font-variant-numeric: tabular-nums; }
  .ab-proof-line b { font-family: var(--font-mono), monospace; font-weight: 400; color: var(--color-fg); }
  .ab-proof-line i { display: block; margin-top: 2px; font-style: normal; font-size: 12.5px; color: var(--color-text-muted); }
  .ab-proof-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .ab-proof-conf { font-size: 12.5px; color: var(--color-text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ab-proof .comp-disc { margin-top: 4px; border-top: 1px solid var(--hairline); }
  .ab-proof .comp-disc > summary { min-height: 44px; font-size: 13px; }

  /* the corpus: one compact stat row */
  .ab-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0; border: 1px solid var(--hairline); border-radius: 16px; background: var(--color-bg); }
  .ab-stats .lx-stat { padding: 18px 20px; gap: 4px; border-left: 1px solid var(--hairline); }
  .ab-stats .lx-stat:first-child { border-left: 0; }
  .ab-stats .lx-stat-v { font-size: 30px; white-space: nowrap; }
  .ab-stats .lx-stat-k { font-size: 13px; }

  .ab-close { margin-top: var(--ab-gap); }

  @media (max-width: 899px) {
    .ab-how { grid-template-columns: minmax(0, 1fr); gap: 20px; }
    .ab-proofs-wrap { padding-inline: 0; }
    .ab-proofs {
      display: flex; gap: 12px; overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: none;
      padding-inline: var(--gutter); scroll-padding-inline: var(--gutter);
    }
    .ab-proofs::-webkit-scrollbar { display: none; }
    .ab-proof { flex: 0 0 min(78vw, 320px); scroll-snap-align: start; }
  }
  @media (max-width: 640px) {
    .ab { --ab-gap: 44px; }
    .ab-hero { padding: 28px 0 0; }
    .ab-h1 { margin-top: 10px; }
    .ab-result { margin-top: 22px; gap: 4px; }
    .ab-result-v { font-size: 32px; letter-spacing: -0.03em; line-height: 1.05; }
    .ab-result-w { font-size: 15.5px; margin-top: 2px; }
    .ab-cta { margin-top: 20px; gap: 10px 16px; }
    .ab-cta .lx-pill { flex: 1 1 100%; }
    .ab-band { padding-block: 40px; }
    .ab-head { margin-bottom: 16px; }
    .ab-head-row .lx-pill { order: 3; }
    .ab-plate-img { aspect-ratio: 16 / 10; }
    .ab-plate figcaption { margin-top: 8px; }
    .ab-steps li { padding: 14px 0; }
    .ab-steps h3 { font-size: 17px; margin-bottom: 4px; }
    .ab-steps p { font-size: 14.5px; }
    .ab-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .ab-stats .lx-stat { padding: 14px 14px; }
    .ab-stats .lx-stat:nth-child(odd) { border-left: 0; }
    .ab-stats .lx-stat:nth-child(n+3) { border-top: 1px solid var(--hairline); }
    .ab-stats .lx-stat-v { font-size: 22px !important; }
    .ab-disc > summary { font-size: 15px; }
    .ab-disc > summary i { flex-basis: 100%; }
  }

  /* the hero's art: three real lots from the proof set, desktop only */
  html:not([data-lectr-light]) :is(.ab-plate-img img, .ab-proof-shot img, .ab-art img) { filter: brightness(0.94); }
  .ab-hero-art { display: none; }
  @media (min-width: 1000px) {
    .ab-hero-grid { display: grid; grid-template-columns: minmax(0, 7fr) minmax(0, 5fr); gap: 56px; align-items: center; }
    .ab-hero-art { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
    .ab-art { position: relative; display: block; aspect-ratio: 1 / 1; border-radius: 16px; background: var(--lx-plate, #fff); border: 1px solid var(--hairline); overflow: hidden; }
    .ab-art[data-i="0"] { grid-column: 1 / -1; aspect-ratio: 16 / 10; }
    .ab-art img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; padding: 18px 18px 46px; }
    .ab-art .lx-signal { position: absolute; left: 12px; bottom: 12px; background: color-mix(in srgb, var(--color-up) 12%, #fff); }
  }
`;
