'use client';

import { useEffect, useId, useMemo, useState, useRef } from 'react';
import Link from 'next/link';
import { AnimatePresence, LazyMotion, domAnimation, m } from 'framer-motion';
import type { MarketData, SubMarketRead } from '../../hooks/useRayData';
import { type Market } from '../../constants';
import { makerLineOf } from '../../lib/lot-labels';
import { median as statsMedian } from '../../lib/stats';
import type { AuctionLot } from '../../types';
import { closeDayOf, formatPrice, httpsImg } from '../../utils';
import { lotFace } from '../../lib/lot-face';
import { countSubMarkets } from '../../lib/submarkets';
import { fmtInt, fmtMoneyCompact, useInView, useReducedMotion } from './hooks';
import { fmtPct, indexVolume, demandWord, subFrontRow } from './verified';
import { daysWord } from '../../components/Terminal';
import { confidenceMeter } from '../../components/LotCard';
import MarketIcon from '../../components/MarketIcon';
import { CIBeam } from './CIBeam';
import { callWords, compsAtHammerUsd } from '../../lib/call-figures';
import styles from './style.module.css';
import { makerHref } from '../../lib/entity/retired';

/* ============================================================
   ROOM A — "THE VALUE ENGINE" · the platform's sell, in three
   chapters down one page axis:

     01 · THE ENGINE — live lots the engine has flagged under
          their comparables: real plates with the read spelled
          out (est vs where comps actually sell), plus the
          method in one honest line. Picked to NOT duplicate
          Tonight's Wall above.
     02 · THE MARKETS — the verified board: the scoped read as
          a monument (95% CI beam — the range IS the headline)
          over the full-market tape. Plate & Tape grammar.
     03 · THE RECORD — the backtest as a plain system card: the
          hammer-basis edge as the lead figure, with its n, the
          markets it covers and the years; all-in as a labelled
          secondary. (The thermal slip, its barcode, stamp and
          tilt were retired Nov 30 2026.)

   Typography: Inter, light, throughout; Plex Mono only on
   percent-change figures.
   ============================================================ */

const EASE = [0.22, 1, 0.36, 1] as const;

interface Receipts {
  flaggedPct: number;
  unflaggedPct: number;
  /** hammer-only basis (backtest ships dual basis; the fine print names both) */
  flaggedHammerPct?: number | null;
  unflaggedHammerPct?: number | null;
  n: number;
  asOf?: string | null;
  /** what the record covers, from the record itself (lib/record-lead
   *  recordCoverage): the markets that hold replayed flags, and the years */
  markets?: string | null;
  years?: [number, number] | null;
}

/** the chapter-01 hero: the highest-confidence, deepest-value flagged lot */
export interface EngineHeroData {
  lot: AuctionLot;
  signal: { pct: number; basis?: number; med?: number; confidence?: 'very-high' | 'high' | 'medium' | 'low' };
}

interface Props {
  market: MarketData | null;
  activeKey: Market;
  variant?: 'desktop' | 'mobile';
  /** printed on the paper room (home) — the Value Engine treatment */
  paper?: boolean;
  /** the backtest receipts — flagged/unflagged median % + replayed count */
  receipts?: Receipts | null;
  /** chapter 01: the single hero lot the engine showcases */
  hero?: EngineHeroData | null;
  /** open a showcased lot in the comparables modal */
  onOpenLot?: (lot: AuctionLot) => void;
  /** the page's own section head already names the board: print the rows
   *  alone (no chapter title, no legend paragraph) */
  bare?: boolean;
}

const demandStrength = (r: SubMarketRead) => r.demandNow ?? -Infinity;

// THE MARQUEE (Collin's curation, Aug 4 2026) — the eight reads that open the
// board on the all-markets view, in this order. Matched case-insensitively
// against the row label, and drawn from BOTH pools: the specific ones are
// drills (a card era, one watch reference, a game-used category), the "(all)"
// ones are maker/collection-level reads that live in subMarkets. Any name that
// stops resolving simply drops out — the blend behind it still fills the board.
const FEATURED: string[] = [
  'classic cards (1980–99)',   // sports · card era
  'daytona · rolex',           // watches · reference
  'pablo picasso',             // art · maker, all work
  'george nakashima',          // design · maker, all work
  'fossils & dinosaurs',       // science · collection, all
  'andy warhol',               // art · maker, all work
  'vintage cards (pre-1980)',  // sports · card era
  'basketball · game-used',    // sports · game used
];

/** Where a board row points. Drills carry a `vertical:slug` key and own a
 *  /sub/<a>/<b> page; maker & collection reads (subMarkets) carry a single-
 *  segment slug and live at /makers/<slug>. Routing them all to /sub/ would
 *  404 every maker row, since /sub/[a]/[b] needs two segments. */
function rowHref(r: SubMarketRead): string {
  return r.slug.includes(':') ? `/sub/${r.slug.replace(':', '/')}` : makerHref(r.slug);
}

function resolveRows(market: MarketData | null, activeKey: Market): SubMarketRead[] {
  // THE TAXONOMY (drills): cards by era & sport, watch families, art kinds,
  // design materials — the flagship sub-market work. (Was market.subMarkets,
  // the older per-maker reads; those now live in the Verified movers band.)
  const sm = market?.drills as Record<string, SubMarketRead[]> | undefined;
  if (!sm) return [];
  if (activeKey === 'all') {
    const all: SubMarketRead[] = Object.values(sm).flat();
    const index = all
      .filter((r) => r.readType === 'index' && r.index)
      .sort((a, b) => Math.abs(b.index!.changePct) - Math.abs(a.index!.changePct));
    const demand = all
      .filter((r) => r.readType === 'demand')
      .sort((a, b) => demandStrength(b) - demandStrength(a));
    // Descriptive rows (no index, no demand read — 43 of the 95 drills, e.g.
    // "Basketball · game-used" at 9,217 lots) were dropped from the ALL view
    // entirely, while every single-market view already ranks them last. That
    // inconsistency also made them unreachable from the marquee. They rank
    // last here too, ordered by depth, and carry no movement number — the
    // honesty ladder is unchanged, they're simply no longer invisible.
    const descriptive = all
      .filter((r) => r.readType === 'descriptive')
      .sort((a, b) => b.lots - a.lots);
    const ranked = [...index, ...demand, ...descriptive];
    // ── BLEND THE CONDENSED VIEW ACROSS MARKETS ──────────────────────────
    // `ranked` puts every 'index' row above every 'demand' row, and the card
    // markets are the ones with repeat-sale INDEXES while art/design/watches
    // carry DEMAND reads — so a straight ranking made the visible top rows
    // (the board caps at 8 before "show all") entirely sports cards, on the
    // view that is supposed to survey the whole market.
    //
    // Round-robin by vertical instead: take each vertical's strongest
    // remaining row in turn, so the condensed board spans art, design,
    // watches, sports, science and culture, and only repeats a vertical once
    // every other one has had a turn. Within a vertical the original
    // strength order is preserved, and EXPANDING still reveals all rows —
    // this reorders the survey, it never hides anything.
    const byVertical = new Map<string, SubMarketRead[]>();
    for (const r of ranked) {
      const v = r.vertical || 'other';
      (byVertical.get(v) || byVertical.set(v, []).get(v)!).push(r);
    }
    // vertical turn order follows each one's strongest row, so the single
    // best read on the board still leads — the blend decides what FOLLOWS it,
    // not what opens it.
    const turns = Array.from(byVertical.keys()).sort(
      (a, b) => ranked.indexOf(byVertical.get(a)![0]) - ranked.indexOf(byVertical.get(b)![0]),
    );
    const blended: SubMarketRead[] = [];
    for (let i = 0; blended.length < ranked.length; i++) {
      let placedThisPass = false;
      for (const v of turns) {
        const q = byVertical.get(v)!;
        if (i < q.length) { blended.push(q[i]); placedThisPass = true; }
      }
      if (!placedThisPass) break; // every queue drained — guard against a spin
    }
    // The marquee draws from BOTH pools. The drills above are sub-market
    // taxonomy (a card era, one watch reference); the curated list also names
    // maker- and collection-level reads ("Picasso, all"), which live in
    // subMarkets — searching only `blended` would silently drop half the
    // marquee. Maker rows are appended to the tail too, so expanding the board
    // reveals them rather than hiding them behind the eight.
    const makerRows: SubMarketRead[] = Object.values(
      (market?.subMarkets as Record<string, SubMarketRead[]> | undefined) ?? {},
    ).flat();
    const pool = [...blended, ...makerRows];
    const featured = FEATURED
      .map((name) => pool.find((r) => r.label.toLowerCase() === name))
      .filter((r): r is SubMarketRead => !!r);
    const featuredSet = new Set(featured);
    return [...featured, ...pool.filter((r) => !featuredSet.has(r))];
  }
  const rows = sm[activeKey] || [];
  const rank = { index: 0, demand: 1, descriptive: 2 } as const;
  return [...rows].sort((a, b) => {
    if (rank[a.readType] !== rank[b.readType]) return rank[a.readType] - rank[b.readType];
    if (a.readType === 'index' && a.index && b.index) return Math.abs(b.index.changePct) - Math.abs(a.index.changePct);
    if (a.readType === 'demand') return demandStrength(b) - demandStrength(a);
    return b.lots - a.lots;
  });
}

// the readType tag, caps-tracked on the tape
function tapeTag(r: SubMarketRead): string {
  if (r.readType === 'index') return r.indexMethod === 'repeat-sale' ? 'Repeat-sale index' : 'Hedonic index';
  if (r.readType === 'demand') return 'Demand read';
  return 'Descriptive, no index';
}

// signed integer for CI terminals: +79 / −4
const fmtCI = (v: number) => { const r = Math.round(v); return r === 0 ? '0' : `${r > 0 ? '+' : '−'}${Math.abs(r)}`; }; // never '−0'

export { CIBeam };

/* ── the demand line — the real quarterly series over its median. */
export function DemandLine({ series, mini = false, dir }: { series: { period: string; value: number }[]; mini?: boolean; dir?: 'up' | 'down' }) {
  const gid = useId();
  const pts = useMemo(() => {
    // decimate to ≤48 points
    const step = Math.max(1, Math.ceil(series.length / 48));
    const vals = series.filter((_, i) => i % step === 0 || i === series.length - 1).map((s) => s.value);
    if (vals.length < 2) return null;
    // THE median (was sorted[n/2], the upper-middle, for even n)
    const median = statsMedian(vals);
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const span = (hi - lo) || 1;
    const px = (i: number) => (i / (vals.length - 1)) * 100;
    const py = (v: number) => 66 - ((v - lo) / span) * 60;
    return {
      d: vals.map((v, i) => `${i === 0 ? 'M' : 'L'} ${px(i).toFixed(2)} ${py(v).toFixed(2)}`).join(' '),
      medianY: py(median),
      endY: py(vals[vals.length - 1]),
      first: series[0].period,
      last: series[series.length - 1].period,
    };
  }, [series]);
  if (!pts) return null;
  return (
    <div className={mini ? styles.demandLineMini : styles.demandLine} data-dir={dir} aria-hidden>
      <svg viewBox="0 0 100 72" preserveAspectRatio="none" className={styles.demandSvg}>
        {/* the area under the line — Robinhood's gradient wash. Stops ride
            currentColor at falling opacity, so it only appears on surfaces
            that set a color on the svg (the hero); paper boards stay ink. */}
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="currentColor" stopOpacity="0.16" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={`${pts.d} L 100 72 L 0 72 Z`} fill={`url(#${gid})`} stroke="none" className={styles.demandFill} />
        <line x1="0" y1={pts.medianY} x2="100" y2={pts.medianY} className={styles.demandBase} vectorEffect="non-scaling-stroke" />
        <path d={pts.d} className={styles.demandPath} fill="none" vectorEffect="non-scaling-stroke" />
        {/* a zero-length round-capped stroke: non-scaling, so it stays a dot inside the stretched viewBox (a circle squashed to an oval) */}
        <path d={`M 100 ${pts.endY} l 0 0`} className={styles.demandDot} vectorEffect="non-scaling-stroke" />
      </svg>
      {!mini && (
        <div className={styles.demandEnds}>
          <span>{pts.first}</span>
          <span>sold over estimate · by quarter</span>
          <span>{pts.last}</span>
        </div>
      )}
    </div>
  );
}

/* ── THE MONUMENT — the scoped read as an engraved plate.
   Fixed-height zone; the figure stamps in whole (clip reveal). */
function Monument({ r, play }: { r: SubMarketRead; play: boolean }) {
  const stamp = {
    initial: play ? { clipPath: 'inset(100% 0 0 0)', opacity: 0.6 } : false,
    animate: { clipPath: 'inset(0% 0 0 0)', opacity: 1 },
    transition: { duration: 0.7, ease: EASE, delay: 0.15 },
  } as const;

  if (r.readType === 'index' && r.index) {
    const dir = r.index.changePct >= 0 ? 'up' : 'down';
    return (
      // no single point figure — a lone "+86.9%" reads as a precise market
      // headline when the honest picture is the 95% RANGE. The beam is the
      // monument; the number lives on its own row in the tape below.
      <div className={styles.monBody}>
        <m.div className={styles.monBeamStamp} {...stamp}>
          <CIBeam lo={r.index.ciLoPct} hi={r.index.ciHiPct} point={r.index.changePct} dir={dir} play={play} large />
        </m.div>
        <div className={styles.monChip}>{tapeTag(r)} · {r.index.horizon} · {indexVolume(r)}</div>
        {r.bidCompNow != null && <div className={styles.monBids}>{r.bidCompNow} median bids per lot</div>}
      </div>
    );
  }

  if (r.readType === 'demand' && r.demandNow != null) {
    return (
      <div className={styles.monBody}>
        <m.div className={styles.monFigureRow} {...stamp}>
          <span className={styles.monFigure}>
            <sup>{r.demandNow >= 0 ? '+' : '−'}</sup>
            {Math.abs(r.demandNow).toFixed(1)}
            <sup>%</sup>
          </span>
          <span className={styles.monHorizon}>demand now</span>
        </m.div>
        {r.demandSeries.length >= 2 && <DemandLine series={r.demandSeries} />}
        <div className={styles.monChip}>Demand read · quarterly · {fmtInt(r.lots)} lots</div>
      </div>
    );
  }

  // descriptive — the abstention worn as the room's most confident badge
  return (
    <div className={styles.monBody}>
      <m.div className={styles.monFigureRow} {...stamp}>
        <span className={`${styles.monFigure} ${styles.monFigureDesc}`}>
          <span className={styles.monDescLabel}>{r.typicalUsd != null ? 'Typical' : 'On file'}</span>{' '}
          {r.typicalUsd != null ? fmtMoneyCompact(r.typicalUsd) : `${fmtInt(r.lots)} ${r.lots === 1 ? 'lot' : 'lots'}`}
        </span>
      </m.div>
      {r.record && <div className={styles.monRecordLine}>Record {fmtMoneyCompact(r.record.usd)}</div>}
      <div className={styles.monChip} data-abstain="true">Descriptive market, no index published</div>
    </div>
  );
}

/* ── a chapter head inside the vault: one light sentence-case title, an
   optional one-line note under it. (The tracked-uppercase label, its gold
   glyph and its dotted leaders were retired Nov 30 2026.) ── */
function Chapter({ label, note }: { label: string; note?: React.ReactNode }) {
  return (
    <div className={styles.chapter}>
      <h3 className={styles.chapterTitle}>{label}</h3>
      {note ? <p className={styles.chapterSub}>{note}</p> : null}
    </div>
  );
}

/* ── chapter 01: THE ENGINE, demonstrated on ONE lot — the highest-
   confidence, deepest-value flag on the book. A dossier: the photograph
   matted left, the engine's full read right (ask · comps median · basis ·
   confidence), the verdict as a small monument (the multiple, in green),
   and the method as fine print. The whole plate opens the comparables. ── */
function EngineHero({ h, onOpen }: { h: EngineHeroData; onOpen?: (lot: AuctionLot) => void }) {
  const { lot, signal } = h;
  const makerName = makerLineOf(lot).name;
  const estLo = lot.estimateLow ?? lot.estimateHigh ?? null;
  const estHi = lot.estimateHigh ?? lot.estimateLow ?? null;
  const askText = estLo != null
    ? (estLo === estHi ? `${formatPrice(estLo)}` : `${formatPrice(estLo!)}–${formatPrice(estHi!)}`)
    : lot.currentBid ? `${formatPrice(lot.currentBid)} bid` : '—';
  // ONE LOT, ONE NUMBER (r8): lib/lot-face's comps median and call — the
  // plate's, the modal's, the lot page's (the estMid × (1 + pct) derivation
  // printed a median the engine never made)
  const face = lotFace(lot);
  // (Nov 30) one grammar and one comps figure (lib/call-figures): the call in words, the comps at the hammer
  const words = callWords('Below Market', face.call && face.call.label === 'Below Market' ? face.call.pct : signal.pct);
  const ratioText = words.slice(0, words.indexOf(' '));
  const med = compsAtHammerUsd(lot);
  const conf = confidenceMeter(signal.confidence);
  return (
    <button type="button" className={styles.engineHero} onClick={() => onOpen?.(lot)}>
      <span className={styles.ehImg}>
        {/* the maker's monogram holds the mat — a dead image hides itself and
            leaves the letter (the feed thumb's exact fallback grammar) */}
        <span className={styles.ehMonogram} aria-hidden>{(lot.title || '?').charAt(0)}</span>
        {lot.imageUrl && (
          <img
            src={httpsImg(lot.imageUrl)}
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={(e) => { e.currentTarget.style.display = 'none'; }}
          />
        )}
      </span>
      <span className={styles.ehRead}>
        <span className={styles.ehTopRow}>
          <span className={styles.ehMaker}>{makerName}</span>
          <span className={styles.ehWhen}>{lot.auctionHouse} · hammers {daysWord(closeDayOf(lot))}</span>
        </span>
        <span className={styles.ehTitle}>{lot.title}</span>
        <span className={styles.ehVerdict}>
          <span className={styles.ehRatio}>{ratioText}</span>
          <span className={styles.ehVerdictCap}><b>under comps</b>its comparables sell above this ask, at the median</span>
        </span>
        <span className={styles.ehRows}>
          <span className={styles.ehRow}><span>The ask</span><span className={styles.ehDots} /><span>{askText}</span></span>
          {med != null && (
            <span className={styles.ehRow}><span>Comps</span><span className={styles.ehDots} /><span>{formatPrice(med)} · at the hammer</span></span>
          )}
          <span className={styles.ehRow}><span>Confidence</span><span className={styles.ehDots} /><span><b className={styles.ehConfDots}>{conf.dots}</b> {conf.word}</span></span>
        </span>
        <span className={styles.ehFine}>read from same-maker, same-form, size-banded comps · medians, never means</span>
        <span className={`lx-pill lx-pill--sm ${styles.ehCta}`}>Open the full read</span>
      </span>
    </button>
  );
}

/* ── chapter 03: THE RECORD — the backtest as a plain system card. The lead
   figure is the HAMMER-basis edge (flagged less unflagged, in points) — the
   same figure the hero's lede prints, rounded the same way — with its n, the
   markets it covers and the years. All-in is a labelled secondary. */
const fmtPts = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)} pts`;
function ValueReceipt({ r, play }: { r: Receipts; play: boolean }) {
  const allInEdge = Math.round((r.flaggedPct - r.unflaggedPct) * 10) / 10;
  const hasHammer = r.flaggedHammerPct != null && r.unflaggedHammerPct != null;
  const hammerEdge = hasHammer ? Math.round((r.flaggedHammerPct as number) - (r.unflaggedHammerPct as number)) : null;
  const lead = hammerEdge ?? allInEdge;
  const reduce = useReducedMotion();
  // #7 · "vs your last read" — the record reprints each visit; a ref guards
  // the read-then-write against StrictMode's double effect (else run 2 reads
  // the just-written value and the delta zeroes). Shown only when it moved.
  const [lastRead, setLastRead] = useState<number | null>(null);
  const captured = useRef(false);
  useEffect(() => {
    if (captured.current) return;
    captured.current = true;
    try {
      const prior = localStorage.getItem('lectr-receipt-flagged');
      localStorage.setItem('lectr-receipt-flagged', String(r.flaggedPct));
      setLastRead(prior != null ? Number(prior) : null);
    } catch { setLastRead(null); }
  }, [r.flaggedPct]);
  const move = lastRead != null && Math.abs(r.flaggedPct - lastRead) >= 0.1 ? r.flaggedPct - lastRead : null;
  const scope = [
    `n ${fmtInt(r.n)} replayed flags`,
    r.markets || null,
    r.years ? `${r.years[0]}–${r.years[1]}` : null,
  ].filter(Boolean).join(' · ');
  return (
    <div className={styles.recordWrap}>
      <m.div
        className={`lx-card ${styles.recordCard}`}
        initial={reduce ? false : { clipPath: 'inset(0 0 100% 0)' }}
        animate={play || reduce ? { clipPath: 'inset(0 0 0% 0)' } : undefined}
        transition={{ duration: 0.9, ease: 'easeOut' as const, delay: 0.15 }}
      >
        <div className={`lx-stat lx-stat--lead ${styles.recordLead}`}>
          <span className="lx-stat-k">Flagged lots against unflagged, {hasHammer ? 'at the hammer' : 'all-in'}</span>
          <span className={`lx-stat-v${lead > 0 ? ' is-good' : lead < 0 ? ' is-bad' : ''}`}>{fmtPts(lead)}</span>
          <span className="lx-stat-s">{scope}</span>
        </div>
        <div className={`lx-stats ${styles.recordStats}`}>
          {hasHammer && (
            <>
              <div className="lx-stat">
                <span className="lx-stat-k">Flagged, hammer vs estimate</span>
                <span className="lx-stat-v">{fmtPct(r.flaggedHammerPct as number)}</span>
                <span className="lx-stat-s">median</span>
              </div>
              <div className="lx-stat">
                <span className="lx-stat-k">Unflagged, hammer vs estimate</span>
                <span className="lx-stat-v">{fmtPct(r.unflaggedHammerPct as number)}</span>
                <span className="lx-stat-s">median, the control</span>
              </div>
              <div className="lx-stat">
                <span className="lx-stat-k">All-in edge</span>
                <span className="lx-stat-v">{fmtPts(allInEdge)}</span>
                <span className="lx-stat-s">{fmtPct(r.flaggedPct)} vs {fmtPct(r.unflaggedPct)}, buyer&rsquo;s premium included</span>
              </div>
            </>
          )}
          {!hasHammer && (
            <>
              <div className="lx-stat">
                <span className="lx-stat-k">Flagged, realized vs estimate</span>
                <span className="lx-stat-v">{fmtPct(r.flaggedPct)}</span>
                <span className="lx-stat-s">median, all-in</span>
              </div>
              <div className="lx-stat">
                <span className="lx-stat-k">Unflagged, realized vs estimate</span>
                <span className="lx-stat-v">{fmtPct(r.unflaggedPct)}</span>
                <span className="lx-stat-s">median, all-in, the control</span>
              </div>
            </>
          )}
        </div>
        <div className={styles.recordFoot}>
          <p className="lx-stat-s">
            Every flag replayed against the sale that followed · settled nightly{r.asOf ? ` · as of ${r.asOf}` : ''}
            {move != null ? ` · since your last visit the flagged all-in median moved ${move >= 0 ? 'up' : 'down'} ${Math.abs(move).toFixed(1)} pts` : ''}
          </p>
          <Link href="/value" className="lx-pill lx-pill--sm">See the full record</Link>
        </div>
      </m.div>
    </div>
  );
}

/* ── one tape row ── */
function TapeRow({ r, active, onPick }: { r: SubMarketRead; active: boolean; onPick: () => void }) {
  const isIndex = r.readType === 'index' && r.index;
  const dir = isIndex ? (r.index!.changePct >= 0 ? 'up' : 'down') : undefined;
  return (
    <div
      className={styles.tapeRow}
      data-scoped={active || undefined}
      // the row is a POINTER convenience; the keyboard/AT control is the
      // real button on the figures below (a role=button row wrapping the
      // dossier link was nested-interactive — the link vanished for AT)
      onClick={onPick}
    >
      {active && <m.span layoutId="brassRule" className={styles.brassRule} transition={{ duration: 0.25, ease: EASE }} />}
      {/* #3 · the label is a direct link to its dossier — one fewer tap than
          opening the read card first; stopPropagation so it navigates instead
          of toggling the card */}
      <Link
        href={rowHref(r)}
        className={styles.tapeLabelBlock}
        style={{ textDecoration: 'none', color: 'inherit' }}
        onClick={(e) => e.stopPropagation()}
      >
        <span className={styles.tapeLabel}>
          <span className={styles.tapeGlyph} aria-hidden>
            <MarketIcon market={r.vertical as Market} size={13} />
          </span>
          {r.label.replace(' · ', '\u00a0· ')}
        </span>
        <span className={styles.tapeTag}>{tapeTag(r)}</span>
      </Link>
      <span className={styles.tapeInstrument} aria-hidden>
        {isIndex ? (
          <CIBeam lo={r.index!.ciLoPct} hi={r.index!.ciHiPct} point={r.index!.changePct} dir={dir} mini play={false} />
        ) : r.readType === 'demand' && r.demandSeries.length >= 2 ? (
          <DemandLine series={r.demandSeries} mini />
        ) : null}
      </span>
      <button type="button" className={styles.tapeRight} aria-pressed={active}
        style={{ background: 'none', border: 0, padding: 0, margin: 0, font: 'inherit', color: 'inherit', cursor: 'pointer' }}>
        <span className="sr-only">{r.label}, open the read: </span>
        {isIndex ? (
          <>
            <span className={`${styles.tapeFigure} ${styles.pctData}`} data-dir={dir}>
              <span className={styles.tri} data-dir={dir} aria-hidden />
              {fmtPct(r.index!.changePct)}<em className={styles.tapeHz}>{r.index!.horizon}</em>
            </span>
            <span className={styles.tapeSub}>CI {fmtCI(r.index!.ciLoPct)} to {fmtCI(r.index!.ciHiPct)} · {indexVolume(r)}</span>
          </>
        ) : r.readType === 'demand' && r.demandNow != null ? (
          <>
            {/* a negative read is UNDER estimate (it printed "Demand −8.3% ·
                over estimate"); a flat one says so in words */}
            {demandWord(r.demandNow) === 'at estimate' ? (
              <span className={styles.tapeFigureDesc}>At estimate</span>
            ) : (
              <span className={`${styles.tapeFigure} ${styles.pctData}`} data-dir={r.demandNow > 0 ? 'up' : 'down'}>
                <span className={styles.tri} data-dir={r.demandNow > 0 ? 'up' : 'down'} aria-hidden />
                {fmtPct(r.demandNow)}
              </span>
            )}
            <span className={styles.tapeSub}>
              {demandWord(r.demandNow) === 'at estimate' ? 'median sale' : <><span className={styles.tapeSubPre}>demand, </span>{demandWord(r.demandNow)}</>} · {fmtInt(r.lots)} {r.lots === 1 ? 'lot' : 'lots'}
            </span>
          </>
        ) : (
          <>
            <span className={styles.tapeFigureDesc}>
              {r.typicalUsd != null ? `Typical ${fmtMoneyCompact(r.typicalUsd)}` : `${fmtInt(r.lots)} ${r.lots === 1 ? 'lot' : 'lots'}`}
            </span>
            <span className={styles.tapeSub}>{r.record ? `record ${fmtMoneyCompact(r.record.usd)}${r.typicalUsd != null ? ' · ' : ''}` : ''}{r.typicalUsd != null ? `${fmtInt(r.lots)} ${r.lots === 1 ? 'lot' : 'lots'}` : r.record ? '' : 'on file'}</span>
          </>
        )}
      </button>
      <span className={styles.tapeChevron} aria-hidden />
    </div>
  );
}

export default function SubMarketBoard({
  market, activeKey, variant = 'desktop', paper = false, receipts = null,
  hero, onOpenLot, bare = false,
}: Props) {
  const reduce = useReducedMotion();
  const [ref] = useInView<HTMLDivElement>();
  const [receiptsRef, receiptsSeen] = useInView<HTMLDivElement>();
  // (Nov 30) on a market page the hero's front row already prints that
  // market's leading sub-markets; this plate repeated them. It now lists the
  // ones the hero does NOT show (the whole list when leaving them out would
  // empty it).
  const allRows = useMemo(() => resolveRows(market, activeKey), [market, activeKey]);
  const frontCount = useMemo(() => {
    if (activeKey === 'all') return 0;
    const front = new Set(subFrontRow(market, activeKey).map((r) => `${r.vertical}:${r.slug}`));
    return allRows.filter((r) => front.has(`${r.vertical}:${r.slug}`)).length;
  }, [market, activeKey, allRows]);
  const rows = useMemo(() => {
    if (activeKey === 'all' || frontCount === 0 || frontCount >= allRows.length) return allRows;
    const front = new Set(subFrontRow(market, activeKey).map((r) => `${r.vertical}:${r.slug}`));
    return allRows.filter((r) => !front.has(`${r.vertical}:${r.slug}`));
  }, [market, activeKey, allRows, frontCount]);
  const frontLeftOut = rows.length < allRows.length ? frontCount : 0;
  // "154 sub-markets" was rows.length — the 100 taxonomy drills PLUS the 54
  // per-maker reads appended for the marquee. The tracked count is the
  // drills taxonomy itself (every vertical, deduped by slug), the same list
  // /analytics enumerates from market.json.
  const subMarketCount = useMemo(() => countSubMarkets(market, activeKey), [market, activeKey]);
  // (Oct 11) the total view's tape also carries the per-maker reads (its
  // tail, behind "Show more") — the intro names them, so "149 sub-markets
  // tracked" never sits over a "Show 195 more" that counts 54 others too
  const makerReadCount = useMemo(
    () => (activeKey === 'all' ? allRows.length - (market?.drills ? Object.values(market.drills as Record<string, SubMarketRead[]>).flat().length : 0) : 0),
    [allRows, market, activeKey],
  );

  // a phone gets a shorter board: the rest is one tap away behind "Show more"
  const CAP = variant === 'mobile' ? 5 : 8;
  const [expanded, setExpanded] = useState(false);
  // the pop-up read: tapping a row opens its full instrument (the CI beam /
  // demand series at monument scale) in an overlay — the tape stays compact,
  // the deep read is one tap away. Purely local; never re-scopes the page.
  const keyOf = (r: SubMarketRead) => `${r.vertical}:${r.slug}`;
  const [openRead, setOpenRead] = useState<SubMarketRead | null>(null);
  useEffect(() => { setOpenRead(null); }, [activeKey]);
  useEffect(() => {
    if (!openRead) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpenRead(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openRead]);
  // Focus discipline (ComparableModal's pattern, B3 finding 7): move focus to
  // the close button on open, trap Tab inside the card, restore the invoking
  // element's focus on close — aria-modal otherwise strands AT focus behind
  // the overlay.
  const readOpen = !!openRead;
  const readCardRef = useRef<HTMLDivElement>(null);
  const readCloseRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!readOpen) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    readCloseRef.current?.focus();
    const trapTab = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !readCardRef.current) return;
      const focusables = Array.from(
        readCardRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      const inside = active instanceof Node && readCardRef.current.contains(active);
      if (e.shiftKey) {
        if (active === first || !inside) { e.preventDefault(); last.focus(); }
      } else if (active === last || !inside) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', trapTab);
    // the page behind the read does not scroll while it is open
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', trapTab);
      document.body.style.overflow = prevOverflow;
      previouslyFocused?.focus();
    };
  }, [readOpen]);

  /* ════ ROOM A — Plate & Tape (the home's paper room) ════ */
  if (paper) {
    if (!rows.length) return null;
    // mobile collapses further: only the certified indices until expanded —
    // the demand reads join on "Show more" (less scroll, same data one tap away).
    // Markets with NO certified index (culture, science are all descriptive)
    // fall back to the capped list — never an empty tape over a "Show more".
    const capped = rows.slice(0, CAP);
    const mobileRows = capped.filter((r) => r.readType === 'index');
    const shown = expanded ? rows
      // (one certified row over "Show 203 more" read as an empty board: under
      // three, the phone shows the capped list like any other market)
      : variant === 'mobile' && mobileRows.length >= 3 ? mobileRows
      : capped;
    return (
      <LazyMotion features={domAnimation} strict>
        <div className={styles.roomA} data-bare={bare ? 'true' : undefined} ref={ref}>
          {/* the altar moved OUTSIDE the vault (north star, Aug 29): the intro
              head now speaks in the split grammar on the page ground above
              this room — see TerminalHome's engineIntro. */}

          {/* ── 01 · THE ENGINE — demonstrated on one lot ── */}
          {hero && (
            <>
              <Chapter label="The engine, on one lot" />
              <EngineHero h={hero} onOpen={onOpenLot} />
              <div className={styles.engineCtaRow}>
                <Link href="/value" className="lx-pill">See all value lots</Link>
              </div>
            </>
          )}

          {/* ── 02 · THE MARKETS — the tape IS the story; tap a row for the
              full instrument in a pop-up read card. Chapters renumber when
              the engine has no call to showcase (no orphaned "02" after a
              missing "01"). ── */}
          {!bare && <Chapter
            label="The markets"
            note={<>
              {/* the cross-market enumeration is true only at full scope — a
                  scoped lander (culture: 17 sub-markets) must not claim cards
                  and watch families it doesn't show */}
              {fmtInt(subMarketCount)} sub-markets tracked{activeKey === 'all' ? `: cards by era and sport, watch model families, art and design kinds${makerReadCount > 0 ? `, plus ${fmtInt(makerReadCount)} maker reads` : ''}.` : frontLeftOut > 0 ? `; the leading ${frontLeftOut} are on the board at the top of the page.` : '.'}{' '}
              Each is read at the strength its data supports:{' '}
              <svg className={styles.legendGlyph} viewBox="0 0 34 12" aria-label="confidence-range glyph">
                <line x1="3" y1="6" x2="31" y2="6" /><line x1="3" y1="2.5" x2="3" y2="9.5" /><line x1="31" y1="2.5" x2="31" y2="9.5" />
                <path d="M20 2.8 L23.2 6 L20 9.2 L16.8 6 Z" className={styles.legendFill} />
              </svg>{' '}
              a 95% confidence range,{' '}
              <svg className={styles.legendGlyph} viewBox="0 0 34 12" aria-label="demand-series glyph">
                <path d="M2 8.5 C5 8.5 5 3.5 8.5 3.5 S12 8.5 15.5 8.5 19 3.5 22.5 3.5 26 8.5 29 8 32 6 32 6" fill="none" />
              </svg>{' '}
              demand against estimate. Tap any row for the full instrument.
            </>}
          />}

          {(() => {
            const left = shown.slice(0, Math.ceil(shown.length / 2));
            const right = shown.slice(Math.ceil(shown.length / 2));
            // type headers only when the split is pure (the curated marquee is:
            // certified indices left, demand reads right)
            const pure = !expanded
              && left.length > 0 && left.every((r) => r.readType === 'index')
              && right.length > 0 && right.every((r) => r.readType !== 'index');
            return (
              <div className={styles.tape}>
                <div className={styles.tapeCol}>
                  {pure && <div className={styles.colHead}>Certified indices, 95% confidence range</div>}
                  {left.map((r) => (
                    <TapeRow key={keyOf(r)} r={r} active={!!openRead && keyOf(openRead) === keyOf(r)} onPick={() => setOpenRead(r)} />
                  ))}
                </div>
                <div className={styles.tapeCol}>
                  {pure && <div className={styles.colHead}>Demand reads, against estimate</div>}
                  {right.map((r) => (
                    <TapeRow key={keyOf(r)} r={r} active={!!openRead && keyOf(openRead) === keyOf(r)} onPick={() => setOpenRead(r)} />
                  ))}
                </div>
                {rows.length > shown.length || expanded ? (
                  <button type="button" className={styles.tapeMore} aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
                    {expanded ? 'Show less' : `Show ${fmtInt(rows.length - shown.length)} more`}
                  </button>
                ) : null}
              </div>
            );
          })()}

          {/* the pop-up read card — the monument, summoned */}
          <AnimatePresence>
            {openRead && (
              <m.div
                className={styles.readPop}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                onClick={() => setOpenRead(null)}
                role="dialog"
                aria-modal="true"
                aria-label={`${openRead.label} — the full read`}
              >
                <m.div
                  ref={readCardRef}
                  className={styles.readPopCard}
                  initial={reduce ? false : { opacity: 0, y: 14, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={reduce ? undefined : { opacity: 0, y: 8, scale: 0.98 }}
                  transition={{ duration: 0.22, ease: EASE }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className={styles.readPopHead}>
                    <span className={styles.readPopTitle}>{openRead.label}</span>
                    <button ref={readCloseRef} type="button" className={styles.readPopClose} onClick={() => setOpenRead(null)} aria-label="Close">×</button>
                  </div>
                  <Monument r={openRead} play={!reduce} />
                  {/* every drill row has a /sub dossier — the full instrument,
                      record and history for that sub-market */}
                  {openRead.slug.includes(':') && (
                    <div className={styles.engineCtaRow}>
                      <Link href={rowHref(openRead)} className="lx-pill">
                        Open the {openRead.label} dossier
                      </Link>
                    </div>
                  )}
                </m.div>
              </m.div>
            )}
          </AnimatePresence>

          {/* ── 03 · THE RECORD — the backtest, as a plain card ── */}
          {receipts && receipts.n > 500 && (
            <div ref={receiptsRef}>
              <Chapter label="The record" />
              <ValueReceipt r={receipts} play={receiptsSeen && !reduce} />
            </div>
          )}
        </div>
      </LazyMotion>
    );
  }

  // non-paper variants retired — the board renders only as the home's paper room
  return null;
}
