'use client';

import React, { useMemo, useState, useEffect, useCallback, useRef } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { LazyMotion, domAnimation } from 'framer-motion';
import type { AuctionLot } from '../types';
import { ARTIST_LABEL, MARKETS, marketArtists } from '../constants';
import { useMarket } from '../lib/market';
import MarketSwitch from '../components/MarketSwitch';
import { Colophon, pickCall, daysUntil } from '../components/Terminal';
import { useRayDataFirst, useHouseBaselines, triggerFullLoad, retryFullLoad } from '../hooks/useRayData';
import { usePathname } from 'next/navigation';
import { fsKeyOf } from '../lib/first-screen';
import { loadPageStats, markFallbackProjections, type PageStats, type SettledCallRow, type FlagOutcomes } from '../lib/page-data';
import type { Backtest } from '../hooks/useRayData';
import { useSavedLots } from '../hooks/useSavedLots';
import ArtistNav from '../components/ArtistNav';
import { lotSignal, formatEstimate, estimateOnly, confidenceMeter, LiveStamp } from '../components/LotCard';
import ComparableModal from '../components/ComparableModalLazy';
// The paper room's two recharts consumers stay OUT of the initial bundle
// (dynamic, ssr:false, fixed-height fallbacks so the swap can never shift).
const RecordByYear = dynamic(() => import('../components/RecordByYear'), {
  ssr: false,
  // 380px = the settled component's real flow height (section pad 30 + head
  // ~48 + glass panel ~302) — a 300px reserve shifted the paper room ~75px
  loading: () => <div style={{ height: 380, borderRadius: 12, opacity: 0.4 }} aria-hidden />,
});
// The market-pulse index line rides the lander's hand-rolled instrument —
// ssr:false because it measures its container with a ResizeObserver.
const HeroChart = dynamic(() => import('../preview/terminal/HeroChart'), {
  ssr: false,
  loading: () => <div style={{ height: 120 }} aria-hidden />,
});
// The CI caliper — the signature instrument for any CI'd claim. Framer m.
// components: every mount wraps in <LazyMotion features={domAnimation} strict>.
import { CIBeam } from '../preview/terminal/CIBeam';
import { useReducedMotion } from '../preview/terminal/hooks';
import RayEntrance, { RayLoading } from '../components/RayEntrance';
import FirstPaintIsland, { useFirstPaint, useFirstPaintShown } from '../components/FirstPaint';
import CloseClock from '../components/CloseClock';
import CountUp from '../components/CountUp';
// THE CELL SYSTEM — the shared ElevenLabs cell grammar (cells.tsx +
// globals.css "THE CELL SYSTEM"): figure cells for the reads room, the
// forced-color cell classes re-plate the call. Never redefined here.
import { CellGrid, FigureCell, FigGate, FigReplay, FigPools } from '../components/cells';
import { closeDayOf, getUpcomingCounts, formatPrice, formatDate, craftTitle, httpsImg, sizedImg, fmtSignedPct, localToday, isOnBlock, trueSaleDay, toneOf } from '../utils';
import { closeMs as closeAt } from '../lib/house-tz';
import { dealScore, estUsdBand } from '../lib/comps';
import { lotFace, FACE_LABEL, fmtFace, liveBidUsd } from '../lib/lot-face';
import { myMaxText } from '../profile/desk/words';
import { idAliases } from '../lib/recs';
import { recordLead, recordScope, recordCoverage } from '../lib/record-lead';
import { medianOr } from '../lib/stats';
import { gapRead, sleeperRead, valueFloor, GAP_CELL_GATE, type GapRead, type SleeperRead } from '../lib/lanes';
import TriageBar from '../components/TriageBar';
import { useUrlState, useLastVisit, passesTriage, isTriageActive, TRIAGE_DEFAULTS, triageFromParams, triageToParams, WINDOWS, fmtCeiling, relaxTriage, type TriageFilters, type RelaxKey } from '../lib/feed-filters';
import { CAT_LABEL, SUBS, MARKET_CATS } from '../lib/taxonomy';
import { byPriority, spread, projectedCloseOf } from '../lib/priority';
import { makerLineOf, labelLineOf } from '../lib/lot-labels';

/** the row's label line (app/lib/lot-labels — the home feed's words), riding
 *  the maker line as its muted inline tail: the row's own .ray-value-row-maker
 *  span tier, held inline so it never adds a line (desktop only — see .vd-label-tail) */
function LabelSuffix({ lot }: { lot: AuctionLot }) {
  const label = labelLineOf(lot);
  // (Oct 11) a pseudo-maker lot with no subject has no maker line: the label leads, no dangling " · "
  const lead = makerLineOf(lot).name ? ' · ' : '';
  return label ? <span className="vd-label-tail" style={{ display: 'inline' }}>{lead}{label}</span> : null;
}

const ROWS_PAGE = 12;

// the Flags board's order rides the URL like the triage row (?sort=odds |
// closing; "Matters most" is the default and is omitted)
type BoardOrder = 'priority' | 'odds' | 'closing';
const decodeOrder = (p: URLSearchParams): BoardOrder => {
  const s = p.get('sort');
  return s === 'odds' || s === 'closing' ? s : 'priority';
};
const encodeOrder = (s: BoardOrder, p: URLSearchParams): void => {
  if (s === 'priority') p.delete('sort'); else p.set('sort', s);
};

/* (The phase-2 sentinel that pulled the corpus as the reader approached the
   settled tape is gone: the tape reads the forward ledger via page-stats.json
   and the call band reads its build-time lot pack. The corpus now loads only
   when the comps modal opens.) */

/** "653878" → "653.9K" — coverage-dial compaction, one decimal max */
function compactCount(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e4) return `${(n / 1e3).toFixed(1)}K`;
  return n.toLocaleString();
}
const median = (nums: number[]): number => medianOr(nums, 0);

/* ── ROOM 1c · THE STAT STRIP: the system stat cell (.lx-stat), one row.
   Each cell carries an id so the phone can keep the four that answer the
   page's question and drop the two the lanes below repeat. ── */
interface Dial { id: string; k: string; v: React.ReactNode; sub: React.ReactNode; tone?: 'up' | 'down' }
function DialStrip({ dials }: { dials: Dial[] }) {
  return (
    <div className="lx-stats vd-stats" role="list">
      {dials.map(d => (
        <div key={d.id} className="lx-stat" role="listitem" data-k={d.id}>
          <span className="lx-stat-k">{d.k}</span>
          <span className={`lx-stat-v${d.tone === 'up' ? ' is-good' : d.tone === 'down' ? ' is-bad' : ''}`}>{d.v}</span>
          <span className="lx-stat-s">{d.sub}</span>
        </div>
      ))}
    </div>
  );
}

/* ── ROOM 1d · THE MARKET PULSE — the scoped market's index line + the
   honesty-ladder read beneath it (repeat-sale → hedonic → demand →
   coverage; the strongest read the data supports, its basis named). ── */
type PulseRead =
  | { kind: 'ci'; changePct: number; lo: number; hi: number; label: string }
  | { kind: 'plain'; text: React.ReactNode };

function MarketPulse({ ray, activeKey, activeLabel, play }: {
  ray: ReturnType<typeof useRayDataFirst>;
  activeKey: string;
  activeLabel: string;
  play: boolean;
}) {
  const reduce = useReducedMotion();
  const series = ray.market?.markets?.[activeKey]?.index;
  const read = useMemo<PulseRead | null>(() => {
    const rs = ray.market?.repeatSale?.[activeKey];
    const rs1 = rs?.horizons?.['1Y'];
    if (rs && rs1?.publishable && rs1.changePct != null && rs1.ciLoPct != null && rs1.ciHiPct != null) {
      return { kind: 'ci', changePct: rs1.changePct, lo: rs1.ciLoPct, hi: rs1.ciHiPct, label: `1Y · repeat-sale · ${(rs.nPairs || 0).toLocaleString()} pairs` };
    }
    const hd = ray.market?.hedonic?.[activeKey]?.horizons?.['1Y'];
    if (hd && hd.changePct != null && hd.ciLoPct != null && hd.ciHiPct != null) {
      return { kind: 'ci', changePct: hd.changePct, lo: hd.ciLoPct, hi: hd.ciHiPct, label: '1Y · hedonic index' };
    }
    const dm = ray.demand?.[activeKey];
    if (dm?.length) {
      const last = dm[dm.length - 1];
      return { kind: 'plain', text: <>demand read <b style={{ color: 'var(--color-fg)' }}>{fmtSignedPct(Math.round(last.value))}</b> vs estimate · {last.date}</> };
    }
    const n = ray.market?.markets?.[activeKey]?.n;
    if (n) return { kind: 'plain', text: <>{n.toLocaleString()} sold {activeLabel} lots read — no publishable index yet</> };
    return null;
  }, [ray.market, ray.demand, activeKey, activeLabel]);

  const anchor = useMemo(() => series && series.length >= 4 ? {
    key: 'idx',
    label: `${activeLabel} index`,
    color: 'var(--lw-45, rgba(255, 255, 255, 0.45))',
    unit: 'count' as const,
    points: series,
  } : null, [series, activeLabel]);

  if (!anchor && !read) return null;
  return (
    <div className="vd-pulse">
      <span className="lx-kicker vd-pulse-head">Market pulse</span>
      {anchor && <HeroChart anchor={anchor} height={120} compact hideTickLabels play={play} />}
      {read && (
        <div className="vd-pulse-read">
          {read.kind === 'ci' ? (
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <span className="vd-pulse-fig" data-tone={toneOf(read.changePct)}>{fmtSignedPct(Math.round(read.changePct))}</span>
                <span className="vd-pulse-beam">
                  <LazyMotion features={domAnimation} strict>
                    <CIBeam lo={read.lo} hi={read.hi} point={read.changePct} dir={read.changePct >= 0 ? 'up' : 'down'} mini play={play && !reduce} />
                  </LazyMotion>
                </span>
                <span className="vd-pulse-sub" style={{ flex: 'none' }}>95% CI {fmtSignedPct(Math.round(read.lo))} to {fmtSignedPct(Math.round(read.hi))}</span>
              </span>
              <span className="vd-pulse-sub" style={{ display: 'block', marginTop: 4, whiteSpace: 'normal' }}>{read.label}</span>
            </span>
          ) : (
            <span className="vd-pulse-sub" style={{ whiteSpace: 'normal' }}>{read.text}</span>
          )}
        </div>
      )}
    </div>
  );
}

/* ── THE GLOSSARY — the desk explains its own vocabulary. A Term renders a
   dotted-underlined word whose definition surfaces on hover/focus. Tips are
   positioned tooltips, so Terms must live OUTSIDE overflow-clipped panels
   (captions, meters, help strips) — never inside a ledger. ── */
const GLOSSARY: Record<string, string> = {
  'all-in': 'Hammer price plus buyer’s premium — the price a buyer actually pays. Every graded figure on this desk is all-in unless it says hammer.',
  'comps': 'Recent sold results for the same maker, form and size band — medians, never means. Auction results only; asking prices never enter the pool.',
  'odds': 'The share of historical calls at this comp-ratio that beat the high estimate — read from the calibration curve, refit nightly.',
  'floor': 'The engine’s conservative lower bound: the appraisal low at medium-or-better confidence, else 0.85× the card-comps median at three-plus sales.',
  'forming': '3.5–8 days from the close — the projection is still tightening, so the bar is 15 points harder than at the wire.',
  'wire': 'Closing inside 3.5 days — near enough that the projected close has the least room left to move.',
  'graded': 'A call grades when its lot hammers: the realized price is measured against the number the engine put on the tape before the outcome was known.',
  'verified fair': 'The engine’s own appraisal sits within 0.75–1.3× the estimate midpoint — fairness is measured, never inferred from a missing signal.',
  'forward tape': 'The append-only ledger of calls stamped before their outcomes. Each lane publishes its record only after 20 graded calls.',
};
function Term({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <span className="vd-term" tabIndex={0}>
      {children}
      <span className="vd-term-tip" role="tooltip">{GLOSSARY[k]}</span>
    </span>
  );
}

/* ── the shared lane head: the system section head (name + live count, one
   line saying what the lane is) with its controls on the right. `help` arms
   the "How to read" chip: a one-tap strip under the head. ── */
function LaneHead({ name, count, tag, right, help, play }: {
  name: string; count?: number | null;
  tag: React.ReactNode; right?: React.ReactNode; help?: React.ReactNode;
  play?: boolean;
}) {
  const [showHelp, setShowHelp] = useState(false);
  return (
    <>
      <div className="lx-sec-head vd-lane-head">
        <div>
          <h2 className="lx-h2 vd-lane-name">
            {name}
            {count != null && count > 0 && (
              <span className="vd-lane-count">
                <CountUp to={count} format={v => Math.round(v).toLocaleString()} animate={!!play} duration={900} />
              </span>
            )}
          </h2>
          <p className="lx-sec-note">{tag}</p>
        </div>
        {(right || help) && (
          <div className="vd-lane-tools">
            {right}
            {help && (
              <button
                type="button" className="lx-chip vd-lane-helpbtn" aria-expanded={showHelp}
                aria-label={`How to read ${name}`}
                onClick={() => setShowHelp(v => !v)}
              >How to read</button>
            )}
          </div>
        )}
      </div>
      {help && showHelp && <div className="lx-note vd-lane-help">{help}</div>}
    </>
  );
}

/* ── cell micro-instruments: a 2px fill track (share-of-cap) and a witness
   track (a dot on a bounded window with a 1.0 center mark). Purely
   presentational — the number stays the statement, the track is the shape. ── */
function CellTrack({ pct, tone }: { pct: number; tone?: 'up' }) {
  return (
    <span className={`vd-cell-track${tone === 'up' ? ' vd-track-up' : ''}`} aria-hidden>
      <span style={{ width: `${Math.max(3, Math.min(100, Math.round(pct)))}%` }} />
    </span>
  );
}
function WitnessTrack({ at }: { at: number }) {
  return (
    <span className="vd-cell-track vd-track-witness" aria-hidden>
      <span className="vd-track-dot" style={{ left: `${Math.max(0, Math.min(100, at))}%` }} />
    </span>
  );
}

/* ── ROOM 2c · THE GAP — "the bidding is behind the value" on no-estimate
   lots: THE projected close (priority.projectedCloseOf; all-in, the floor's
   basis) vs the value floor. Two shelves — AT THE
   WIRE (≤3.5d, depth ≥25%) and FORMING (3.5–8d, ≥40%). A PROJECTION product:
   neutral ink, every entry logs to the forward tape, publishes at 20 graded.
   Same ledger grammar as the Flags board — sibling boards, one language. ── */
function GapAnnex({ rows, total, measured, validated, receipts, activeKey, play, isSaved, onToggleSave }: {
  rows: { lot: AuctionLot; g: GapRead }[];
  /** the lane before the reader's filters (an empty view must say WHICH
   *  empty it is: filtered out, or no lot clears the bar tonight) */
  total: number;
  /** no-estimate live lots in scope carrying a projected close and a floor
   *  — the lane's measurable inventory (before the cell gate) */
  measured: number;
  /** of those, the projections whose cell is validated on the graded tape
   *  (gapOk) — the only ones that may seat a row */
  validated: number;
  receipts: { record: { gap?: { n: number; graded: number; medRatio?: number | null; floorHit?: number | null } } } | null;
  activeKey: string;
  play: boolean;
  isSaved: (id: string) => boolean;
  onToggleSave: (id: string, lot?: AuctionLot) => void;
}) {
  const [showForming, setShowForming] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  // display caps only — the head pill counts the TRUE lane, and a cut is
  // said out loud (no silent caps: a capped board must not read as complete)
  const wireAll = rows.filter(r => r.g.shelf === 'wire').sort((a, b) => b.g.depth - a.g.depth);
  const formingAll = rows.filter(r => r.g.shelf === 'forming').sort((a, b) => b.g.depth - a.g.depth);
  const wire = wireAll.slice(0, 8);
  // forming is opt-in (the toggle) — it opens in full, so the toggle's count
  // and the lane badge (wire + forming) always agree (was: badge 8, "show 6")
  const forming = formingAll;
  const wireCut = wireAll.length - wire.length;
  // EMPTY-STATE LAW (F32): vanish only on zero measurable inventory — an
  // empty board with a measured pool prints its abstention sentence
  const empty = !wire.length && !forming.length;
  if (empty && !total && !measured) return null;
  const gapRec = receipts?.record?.gap;
  const row = ({ lot, g }: { lot: AuctionLot; g: GapRead }) => {
    const isOpen = open === lot.id;
    return (
      <div key={lot.id} className="vd-lane-item" data-open={isOpen || undefined}>
        <div
          role="button" tabIndex={0} data-nav-row
          className="vd-lane-row vd-gap-grid"
          aria-expanded={isOpen}
          onClick={() => setOpen(o => (o === lot.id ? null : lot.id))}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(o => (o === lot.id ? null : lot.id)); } }}
        >
          <span className="ray-value-row-thumb" aria-hidden style={{ position: 'relative' }}>
            <span className="vd-thumb-letter">{(makerLineOf(lot).name || craftTitle(lot.title, lot.auctionHouse)).charAt(0)}</span>
            {lot.imageUrl && (
              <img src={sizedImg(httpsImg(lot.imageUrl), 120)} alt="" referrerPolicy="no-referrer" loading="lazy" decoding="async"
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
                onError={e => e.currentTarget.remove()} />
            )}
          </span>
          <span style={{ minWidth: 0 }}>
            <span className="ray-value-row-maker" style={{ display: 'block' }}>
              {makerLineOf(lot).name}
              {g.shelf === 'forming' && <span className="vd-lane-tag">early</span>}
              <LabelSuffix lot={lot} />
            </span>
            <span className="ray-value-row-title" style={{ display: 'block' }}>{craftTitle(lot.title, lot.auctionHouse)}</span>
          </span>
          <span className="vd-cell vd-cell-strong">
            −{Math.round(g.depth * 100)}%
            <CellTrack pct={g.depth * 100} />
          </span>
          <span className="vd-cell">
            {formatPrice(g.allIn)} → {formatPrice(g.floor)}
          </span>
          <span className="vd-cell">{liveBidUsd(lot) != null ? fmtFace(liveBidUsd(lot)!) : 'no bids'}</span>
          <span className="vd-cell">
            {lot.saleDateTime && (Date.parse(lot.saleDateTime) - Date.now()) < 24 * 3600e3 && (Date.parse(lot.saleDateTime) > Date.now())
              ? <span className="vd-breathe" style={{ color: 'var(--color-fg)', fontWeight: 600 }}><CloseClock iso={lot.saleDateTime} windowHours={24} /></span>
              : formatDate(closeDayOf(lot))}
          </span>
          {/* mobile stack */}
          <span className="vd-lane-mob">
            <span className="vd-cell-strong" style={{ display: 'block' }}>−{Math.round(g.depth * 100)}% under floor</span>
            <span style={{ display: 'block' }}>{formatPrice(g.allIn)} all-in proj → floor {formatPrice(g.floor)}</span>
            <span style={{ display: 'block' }}>closes {formatDate(closeDayOf(lot))}</span>
          </span>
        </div>
        {/* THE EVIDENCE — the row's whole case, interrogated in place */}
        <div className="vd-lane-detail">
          <div className="vd-lane-detail-in">
            <p className="vd-detail-lead">
              The room projects a close of <b>~{fmtFace(g.hammer)}</b> hammer, <b>~{fmtFace(g.allIn)}</b> all-in — <b>{Math.round(g.depth * 100)}%</b> under
              the <b>{formatPrice(g.floor)}</b> floor.
            </p>
            <div className="vd-detail-grid">
              <div>
                <span className="kicker">The floor</span>
                <p>{g.floorSrc === 'value.low'
                  ? 'the engine’s appraisal low — confidence medium or better'
                  : '0.85 × the card-comps median — three or more sales'}</p>
              </div>
              <div>
                <span className="kicker">The projection</span>
                <p>the live bid × its room&rsquo;s measured close multiple — the projected close the lot page prints · current bid {liveBidUsd(lot) != null ? fmtFace(liveBidUsd(lot)!) : 'none'}</p>
              </div>
              <div>
                <span className="kicker">The tape</span>
                <p>logged as a gap call · grades at the hammer · publishes at 20 graded</p>
              </div>
            </div>
            {/* the close on the curve's 8-day fitted window */}
            <div className="vd-curve" role="group" aria-label={`Closes in ${g.daysOut.toFixed(1)} days — the lane reads to 8`}>
              <span className="vd-curve-rail" aria-hidden>
                <span className="vd-curve-wire" style={{ width: `${(3.5 / 8) * 100}%` }} />
                <span className="vd-curve-dot" style={{ left: `${Math.min(100, (g.daysOut / 8) * 100)}%` }} />
              </span>
              <span className="vd-curve-labels" aria-hidden>
                <span>now</span>
                <span style={{ position: 'absolute', left: `${(3.5 / 8) * 100}%`, transform: 'translateX(-50%)' }}>wire ≤3.5d</span>
                <span>8d · lane edge</span>
              </span>
              <span className="vd-curve-read">closes in {g.daysOut < 1 ? `${Math.round(g.daysOut * 24)}h` : `${g.daysOut.toFixed(1)}d`} · {g.shelf === 'wire' ? 'at the wire' : 'forming'}{lot.overlayAt && <> · <LiveStamp iso={lot.overlayAt} /></>}</span>
            </div>
            <div className="vd-detail-actions">
              <Link href={`/lot/${lot.id}`} className="lx-pill lx-pill--sm" onClick={e => e.stopPropagation()}>
                Open the lot
              </Link>
              <button
                type="button" className="lx-pill lx-pill--sm vd-detail-save" data-save-btn
                aria-pressed={isSaved(lot.id)}
                onClick={e => { e.stopPropagation(); onToggleSave(lot.id, lot); }}
              >
                {isSaved(lot.id) ? 'Saved to your desk' : 'Save to your desk'}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };
  return (
    <section id="gap" className="rail ray-enter vd-annex vd-room ns-plate vd-sec" style={{ '--enter-delay': '80ms' } as React.CSSProperties}>
      <LaneHead
        name="The Gap"
        count={wireAll.length + formingAll.length}
        play={play}
        tag={<>The projected close against the value floor, on lots with no estimate. Its record is still accruing.</>}
        help={
          <>These lots post no estimate, so the engine projects the close instead — the live
          bid times its room&rsquo;s measured close multiple. A lot prints when the projection sits at least 25% under
          its <Term k="floor">floor</Term> — at the <Term k="wire">wire</Term> inside
          3.5 days, or <Term k="forming">forming</Term> at a harder bar. Every entry logs to
          the <Term k="forward tape">forward tape</Term> and is <Term k="graded">graded</Term> at
          the hammer. Click a row for its whole case.</>
        }
      />
      {empty ? (
        <div className="glass glass-quiet vd-lane-panel">
          <p className="vd-lane-empty">
            {total > 0
              ? <>No Gap row passes these filters — {total.toLocaleString()} {total === 1 ? 'is' : 'are'} on the lane.</>
              : validated > 0
                ? <>0 at the wire tonight · {validated.toLocaleString()} no-estimate {validated === 1 ? 'lot carries' : 'lots carry'} a tape-validated projection; none clears the bar of 25% under its floor inside 3.5 days.</>
                /* the cell gate cut everything: abstain OUT LOUD, with why */
                : <>The Gap abstains tonight · {measured.toLocaleString()} no-estimate {measured === 1 ? 'lot carries' : 'lots carry'} a projected close and a floor inside 8 days, but the lane now reads a new projection (Oct 11 — the projected close each lot page prints), and no house × days-out cell has yet held it across {GAP_CELL_GATE.minN} graded calls landing {GAP_CELL_GATE.lo}–{GAP_CELL_GATE.hi}× — so no row seats until one does.</>}
          </p>
        </div>
      ) : (
      <div className="glass glass-quiet vd-lane-panel">
        <div className="vd-lane-cols vd-gap-grid" aria-hidden>
          <span />
          <span className="kicker">Lot</span>
          <span className="kicker" style={{ textAlign: 'right' }}>Under floor</span>
          <span className="kicker" style={{ textAlign: 'right' }}>All-in proj → floor</span>
          <span className="kicker" style={{ textAlign: 'right' }}>Bid now</span>
          <span className="kicker" style={{ textAlign: 'right' }}>Closes</span>
        </div>
        {wire.map(row)}
        {wireCut > 0 && (
          <div className="vd-forming-toggle" style={{ cursor: 'default' }}>
            {wireCut} more at the wire below the depth cut — the deepest {wire.length} print here
          </div>
        )}
        {forming.length > 0 && (
          <>
            <button type="button" className="vd-forming-toggle" onClick={() => setShowForming(v => !v)} aria-expanded={showForming}>
              {showForming ? 'hide' : 'show'} {forming.length} forming · 3.5–8d out · the projection tightens as the close nears
            </button>
            {showForming && forming.map(row)}
          </>
        )}
      </div>
      )}
      <div className="vd-annex-meter">
        {gapRec && gapRec.graded >= 20 && gapRec.medRatio != null
          /* published (≥20 graded): the record itself — and it is why rows
             now seat only in validated cells */
          ? <>forward tape: {gapRec.n.toLocaleString()} logged · {gapRec.graded.toLocaleString()} <Term k="graded">graded</Term> · closes landed at a median {gapRec.medRatio.toFixed(2)}× the projection logged{gapRec.floorHit != null ? <>, {gapRec.floorHit}% at or over the floor</> : null} · calls before Oct 11 logged the retired growth curve</>
          : gapRec
          ? <>forward tape: {gapRec.n.toLocaleString()} logged · {gapRec.graded} <Term k="graded">graded</Term> · publishes at 20 graded</>
          : <>forward tape: — · publishes at 20 <Term k="graded">graded</Term></>}
        {' '}· estimate-house books abstain{activeKey === 'tcg' || activeKey === 'all' ? <> · tcg: no comp basis yet</> : null}
      </div>
    </section>
  );
}

/* ── ROOM 2d · THE SLEEPERS — "the price is right and nobody's looking":
   verified-fair lots with a dead room, closing ≤7 days. Bursty by
   construction — when empty it prints its calendar, never vanishes. ── */
function SleepersAnnex({ rows, total, queued, receipts, activeLabel, play, isSaved, onToggleSave }: {
  rows: { lot: AuctionLot; q: SleeperRead }[];
  /** the lane before the reader's filters */
  total: number;
  queued: number;
  receipts: { record: { quiet?: { n: number; graded: number; medRatio?: number | null; underPct?: number | null } } } | null;
  activeLabel: string;
  play: boolean;
  isSaved: (id: string) => boolean;
  onToggleSave: (id: string, lot?: AuctionLot) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  if (!rows.length && !total && !queued) return null;
  const rec = receipts?.record?.quiet;
  return (
    <section id="sleepers" className="rail ray-enter vd-annex vd-room ns-plate vd-sec" style={{ '--enter-delay': '100ms' } as React.CSSProperties}>
      <LaneHead
        name="The Sleepers"
        count={rows.length}
        play={play}
        tag={<>Fairly priced, no bids yet, closing inside seven days. Its record is still accruing.</>}
        help={
          <><Term k="verified fair">Verified-fair</Term> lots nobody has bid on, closing inside 7
          days. Fairness is measured against the engine&rsquo;s own appraisal — never inferred from a
          missing signal. The median live estimate lot carries 4 bids; zero is a dead room. Each
          entry logs to the <Term k="forward tape">forward tape</Term> and
          is <Term k="graded">graded</Term> against the appraisal, both <Term k="all-in">all-in</Term>.</>
        }
      />
      {rows.length ? (
        <div className="glass glass-quiet vd-lane-panel">
          <div className="vd-lane-cols vd-slp-grid" aria-hidden>
            <span />
            <span className="kicker">Lot</span>
            <span className="kicker" style={{ textAlign: 'right' }}>Estimate</span>
            <span className="kicker" style={{ textAlign: 'right' }}>{FACE_LABEL.value}</span>
            <span className="kicker" style={{ textAlign: 'right' }}>The room</span>
            <span className="kicker" style={{ textAlign: 'right' }}>Closes</span>
          </div>
          {rows.slice(0, 6).map(({ lot, q }) => {
            const isOpen = open === lot.id;
            // ONE LOT, ONE NUMBER: the row's value figure is lib/lot-face's —
            // the lot page's "lectr value" (expected hammer, the estimate's
            // own basis); the witness ratio is the fairness test's own
            const face = lotFace(lot);
            const val = face.value?.text ?? formatPrice(q.cvu);
            const est = estimateOnly(lot);
            const ratio = q.ratio;
            return (
              <div key={lot.id} className="vd-lane-item" data-open={isOpen || undefined}>
                <div
                  role="button" tabIndex={0} data-nav-row
                  className="vd-lane-row vd-slp-grid"
                  aria-expanded={isOpen}
                  onClick={() => setOpen(o => (o === lot.id ? null : lot.id))}
                  onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(o => (o === lot.id ? null : lot.id)); } }}
                >
                  <span className="ray-value-row-thumb" aria-hidden style={{ position: 'relative' }}>
                    <span className="vd-thumb-letter">{(makerLineOf(lot).name || craftTitle(lot.title, lot.auctionHouse)).charAt(0)}</span>
                    {lot.imageUrl && (
                      <img src={sizedImg(httpsImg(lot.imageUrl), 120)} alt="" referrerPolicy="no-referrer" loading="lazy" decoding="async"
                        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
                        onError={e => e.currentTarget.remove()} />
                    )}
                  </span>
                  <span style={{ minWidth: 0 }}>
                    <span className="ray-value-row-maker" style={{ display: 'block' }}>{makerLineOf(lot).name}<LabelSuffix lot={lot} /></span>
                    <span className="ray-value-row-title" style={{ display: 'block' }}>{craftTitle(lot.title, lot.auctionHouse)}</span>
                  </span>
                  <span className="vd-cell">{q.estMid ? est : '—'}</span>
                  <span className="vd-cell vd-cell-strong">
                    {val}
                    {ratio != null && <WitnessTrack at={((ratio - 0.75) / (1.3 - 0.75)) * 100} />}
                  </span>
                  <span className="vd-cell">0 bids{q.entry != null ? ` · opens ${formatPrice(q.entry)}` : ''}</span>
                  <span className="vd-cell">
                    {lot.saleDateTime && (Date.parse(lot.saleDateTime) - Date.now()) < 24 * 3600e3 && (Date.parse(lot.saleDateTime) > Date.now())
                      ? <span className="vd-breathe" style={{ color: 'var(--color-fg)', fontWeight: 600 }}><CloseClock iso={lot.saleDateTime} windowHours={24} /></span>
                      : formatDate(q.closes)}
                  </span>
                  {/* phone stack: short lines, so the title keeps the room */}
                  <span className="vd-lane-mob">
                    <span className="vd-cell-strong" style={{ display: 'block' }}>{FACE_LABEL.value} {val}</span>
                    <span style={{ display: 'block' }}>{q.estMid ? `${est} est.` : '0 bids'}</span>
                    <span style={{ display: 'block' }}>{q.estMid ? '0 bids · ' : ''}{formatDate(q.closes).replace(/, \d{4}$/, '')}</span>
                  </span>
                </div>
                <div className="vd-lane-detail">
                  <div className="vd-lane-detail-in">
                    <p className="vd-detail-lead">
                      {q.anchor === 'fair-est' && ratio != null
                        ? <>{FACE_LABEL.value} <b>{val}</b> {FACE_LABEL.valueSub} against a <b>{est}</b> estimate.
                            Fair, measured: {q.poolMed ? <>the comps median <b>{formatPrice(q.poolMed)}</b> all-in</> : <>the appraisal, all-in,</>} sits
                            at <b>{ratio.toFixed(2)}×</b> the estimate midpoint grossed to all-in — inside the 0.75–1.3× at-market window.</>
                        : <>No estimate posted — the lane stands on the engine&rsquo;s appraisal, {FACE_LABEL.value} <b>{val}</b> {FACE_LABEL.valueSub},
                            at high or medium confidence.</>}
                    </p>
                    <div className="vd-detail-grid">
                      <div>
                        <span className="kicker">The room</span>
                        <p>0 bids on the book{q.entry != null ? <> · opens at {formatPrice(q.entry)} — under the appraisal</> : null} · the median live estimate lot carries 4</p>
                      </div>
                      <div>
                        <span className="kicker">The window</span>
                        <p>closes {formatDate(q.closes)} — attention only means something near the hammer</p>
                      </div>
                      <div>
                        <span className="kicker">The tape</span>
                        <p>logged as a quiet call · grades vs the appraisal, both all-in · publishes at 20 graded</p>
                      </div>
                    </div>
                    <div className="vd-detail-actions">
                      <Link href={`/lot/${lot.id}`} className="lx-pill lx-pill--sm" onClick={e => e.stopPropagation()}>
                        Open the lot
                      </Link>
                      <button
                        type="button" className="lx-pill lx-pill--sm vd-detail-save" data-save-btn
                        aria-pressed={isSaved(lot.id)}
                        onClick={e => { e.stopPropagation(); onToggleSave(lot.id, lot); }}
                      >
                        {isSaved(lot.id) ? 'Saved to your desk' : 'Save to your desk'}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
          {rows.length > 6 && (
            <div className="vd-forming-toggle" style={{ cursor: 'default' }}>
              {rows.length - 6} more in the window — the 6 closing soonest print here
            </div>
          )}
        </div>
      ) : (
        <div className="glass glass-quiet vd-lane-panel">
          <p className="vd-lane-empty">
            {total > 0
              ? <>No sleeper passes these filters — {total.toLocaleString()} {total === 1 ? 'is' : 'are'} in the 7-day window.</>
              : <>0 in the 7-day window · {queued.toLocaleString()} dead-room {activeLabel} lots queued further out — the lane fills as their final week opens.</>}
          </p>
        </div>
      )}
      <div className="vd-annex-meter">
        {rec && rec.medRatio != null && rec.graded >= 20
          /* published (≥20 graded): print the record, not the gate */
          ? <>forward tape: {rec.n.toLocaleString()} logged · {rec.graded} graded · hammer vs appraisal {fmtSignedPct(Math.round((rec.medRatio - 1) * 100))} median{rec.underPct != null ? <> · {rec.underPct}% cleared at or below it</> : null} · both all-in</>
          : rec
          ? <>forward tape: {rec.n.toLocaleString()} logged · {rec.graded} graded · publishes at 20 graded · graded vs appraisal, both all-in</>
          : <>forward tape: — · publishes at 20 graded · graded vs appraisal, both all-in</>}
      </div>
    </section>
  );
}

/* ── ROOM 3b · WHERE THEY LANDED: the outcome distribution as paired share
   bars. Each group is normalized to its own n (raw counts would draw the
   larger group taller in every bin). The head says what is measured and on
   how many lots, and that this set is wider than the headline record's. ── */
function OutcomeDistribution({ backtest }: { backtest: Backtest }) {
  const dist = (backtest as Backtest & { distribution?: { bins: { label: string; flagged: number; unflagged: number }[] } }).distribution;
  if (!dist?.bins?.length) return null;
  const fN = dist.bins.reduce((a, b) => a + b.flagged, 0);
  const uN = dist.bins.reduce((a, b) => a + b.unflagged, 0);
  if (fN < 500 || uN < 500) return null;
  const rows = dist.bins.map(b => ({ label: b.label, f: b.flagged / fN, u: b.unflagged / uN }));
  const max = Math.max(...rows.flatMap(r => [r.f, r.u]));
  const headN = backtest.flagged.n;
  return (
    <section className="rail ray-enter vd-fig">
      <figure className="lx-figure">
        <div className="lx-figure-head">
          <h3 className="lx-h3">Where they landed</h3>
          <p>
            The share of each group by result against the estimate midpoint, all-in.
            Every flag that sold, at every house: n = {fN.toLocaleString()} flagged, {uN.toLocaleString()} unflagged
            {fN !== headN ? <> (a wider set than the headline record, n = {headN.toLocaleString()}, which counts only houses that also publish what did not sell)</> : null}.
          </p>
        </div>
        <div className="vd-fig-card">
          <div className="vd-dist" role="group" aria-label="Outcome distribution: flagged vs unflagged share by result bucket">
            {rows.map(r => (
              <div key={r.label} className="vd-dist-col">
                <div className="vd-dist-bars" aria-hidden>
                  <span className="vd-dist-bar vd-dist-bar-f" style={{ height: `${Math.round((r.f / max) * 100)}%` }} />
                  <span className="vd-dist-bar vd-dist-bar-u" style={{ height: `${Math.round((r.u / max) * 100)}%` }} />
                </div>
                <span className="vd-dist-pcts">
                  <b>{Math.round(r.f * 100)}%</b> · {Math.round(r.u * 100)}%
                </span>
                <span className="vd-dist-label">{r.label}</span>
              </div>
            ))}
          </div>
          <div className="vd-dist-legend">
            <span><span className="vd-dist-key vd-dist-bar-f" />flagged</span>
            <span><span className="vd-dist-key vd-dist-bar-u" />unflagged</span>
          </div>
        </div>
        <p className="lx-figure-cap">
          The flagged bars sit further right: that is the edge, shown as a spread rather than one median.
          New closes are added nightly and the whole history is replayed weekly.
        </p>
      </figure>
    </section>
  );
}

/* ── THE GAP IN ONE UNIT. A flag is a lot whose comps cleared above its ask;
   every surface on this page prints that as the multiple (comps over ask),
   never "+95%" on one row and "3.5×" on the next. Same cap as
   comps.signalMagnitude: past 5× the precise multiple stops being credible. ── */
function gapMultiple(pct: number): string {
  if (pct > 400) return '5×+';
  return `${(pct / 100 + 1).toFixed(1)}×`;
}
const ptsText = (d: number): string => `${d >= 0 ? '+' : '−'}${Math.abs(Math.round(d * 10) / 10)} pts`;
/** "Dec 9, 2026" → "Dec 9" (a close on the live book is this season's) */
const shortDate = (day: string): string => formatDate(day).replace(/, \d{4}$/, '');

/* ── ONE LOT, ONE ROW. A lot that reaches the book twice (the same sale
   catalogued under two titles) printed two rows with identical figures. Two
   rows are the same lot when the house, the sale day, the maker, the title
   (maker name and life dates stripped), the estimate, the comps median and
   the gap all agree — and their lot numbers do not differ. ── */
function sameLotKey(lot: AuctionLot, pct: number): string {
  const maker = (makerLineOf(lot).name || '').toLowerCase();
  let t = craftTitle(lot.title, lot.auctionHouse).toLowerCase();
  if (maker) t = t.split(maker).join(' ');
  t = t.replace(/\(\s*\d{4}\s*[-–]\s*\d{4}\s*\)/g, ' ').replace(/[^a-z0-9À-ɏ]+/g, '');
  return [lot.auctionHouse, trueSaleDay(lot) || lot.saleDate, maker, t, estimateOnly(lot), lotFace(lot).comps?.text ?? '', Math.round(pct)].join('|');
}
function flagsOf(lots: AuctionLot[]) {
  const today = localToday();
  // THE ONE FLAGGED RANKING — dealScore (lib/comps): calibrated odds first,
  // then the gap capped at 400%. Same ordering as every other surface.
  const ranked = lots
    .filter(l => isOnBlock(l, today))
    .map(l => ({ lot: l, signal: lotSignal(l, lots) }))
    .filter(d => d.signal && d.signal.label === 'Below Market')
    .sort((a, b) => dealScore(b.lot, b.signal!.pct) - dealScore(a.lot, a.signal!.pct));
  const seen = new Map<string, string | null>();
  return ranked.filter(d => {
    const k = sameLotKey(d.lot, d.signal!.pct);
    const no = d.lot.lotNumber ? String(d.lot.lotNumber) : null;
    if (!seen.has(k)) { seen.set(k, no); return true; }
    const prev = seen.get(k) ?? null;
    return prev != null && no != null && prev !== no;
  });
}

/* ── TODAY'S CALL, compact: the object, its title, the gap as the one large
   figure with its words, the ask and the comps with their labels, one ink
   pill. The full ledger (the comps rows, the lectr value, the derivation)
   is one tap away behind "See the comps". ── */
function DeskCall({ call, saved, onToggleSave, onSeeComps }: {
  call: NonNullable<ReturnType<typeof pickCall>>;
  saved: boolean;
  onToggleSave: (id: string, lot?: AuctionLot) => void;
  onSeeComps: (lot: AuctionLot) => void;
}) {
  const { lot, signal } = call;
  const [imgOk, setImgOk] = useState(true);
  const face = lotFace(lot);
  const maker = makerLineOf(lot).name || '';
  const title = craftTitle(lot.title, lot.auctionHouse);
  const day = trueSaleDay(lot) || lot.saleDate;
  const dU = daysUntil(day);
  const closesToday = dU != null && dU <= 0;
  return (
    <div className="lx-card vd-call">
      {lot.imageUrl && imgOk && (
        <span className="vd-call-img">
          <img src={sizedImg(httpsImg(lot.imageUrl), 480)} alt="" referrerPolicy="no-referrer" loading="lazy" decoding="async"
            onError={() => setImgOk(false)} />
        </span>
      )}
      <div className="vd-call-main">
        <span className="lx-kicker">Today&rsquo;s call · {confidenceMeter(signal!.confidence).word} confidence</span>
        <h2 className="vd-call-title">
          {maker && !title.toLowerCase().includes(maker.toLowerCase()) ? <>{maker} · </> : null}{title}
        </h2>
        <p className="vd-call-gap">
          <b>{gapMultiple(Math.round(signal!.pct))}</b>
          <span>under comps: comparable sales cleared at that multiple of the ask</span>
        </p>
        <dl className="vd-call-facts">
          <div>
            <dt>Ask</dt>
            <dd>{lot.estimateLow || lot.estimateHigh ? `${estimateOnly(lot)} est.` : formatEstimate(lot)}</dd>
          </div>
          <div>
            <dt>{FACE_LABEL.comps}</dt>
            <dd>{face.comps ? <>{face.comps.text} <i>{face.comps.sub}</i></> : '—'}</dd>
          </div>
          <div>
            <dt>{closesToday ? 'Closes' : 'Hammers'}</dt>
            <dd>
              {closesToday
                ? <>today{lot.saleDateTime && <> · <CloseClock iso={lot.saleDateTime} windowHours={24} /></>}</>
                : formatDate(day)}
              {lot.auctionHouse ? <> <i>{lot.auctionHouse}</i></> : null}
            </dd>
          </div>
        </dl>
        <div className="vd-call-ctas">
          <button type="button" className="lx-pill lx-pill--ink" onClick={() => onSeeComps(lot)}>See the comps</button>
          <Link className="lx-pill" href={`/lot?id=${encodeURIComponent(lot.id)}`}>Open the lot</Link>
          <button type="button" className="lx-chip" data-save-btn aria-pressed={saved} onClick={() => onToggleSave(lot.id, lot)}>
            {saved ? 'Saved' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Value — THE DESK. The first viewport is a five-dial cockpit read of the
 * scoped market (structurally never empty), the ranked signal ledger under
 * one butter lamp is the centerpiece, and everything after it is proof: the
 * certified record on paper, the odds ladder that ranks the board, the
 * settled tape, the engine's plate. Every figure names its basis.
 */
export default function ValuePage() {
  return <ValueDesk />;
}

function ValueDesk() {
  // useRayData + sentinel: the cockpit/board/record all paint from phase 1;
  // the corpus loads only on approach to the settled tape or on modal open.
  // (perf W13) the cockpit, the call, the Flags and the Sleepers paint from
  // the desk's first-screen slice (app/lib/first-screen: every Below-Market
  // flag, every dead-room appraised lot, every gapOk lot — the exact rows
  // those lanes read); the whole book replaces it. Counts over the whole
  // live book ("of N live") print '—' until then (`partial`).
  const fsKey = fsKeyOf(usePathname());
  // (W27) the build's first paint renders this desk per step from a pinned
  // snapshot of the same slice (components/FirstPaint) — never a fetch
  const snap = useFirstPaint();
  const live = useRayDataFirst(snap ? null : fsKey);
  const ray = snap ? snap.ray : live;
  const { allLots, backtest, lastCrawl, loading, fullError, receipts, partial } = ray;
  // the first-paint copy already on screen is replaced in place, resolved:
  // every entrance (rises, count-ups) plays only when nothing was painted
  const fpShown = useFirstPaintShown(fsKey);
  const fromCache = ray.fromCache || fpShown;
  const { market, setMarket } = useMarket();
  const activeKey = MARKETS.find(m => m.key === market)?.live ? market : 'all';
  const activeLabel = activeKey === 'all' ? 'collectible' : activeKey === 'tcg' ? 'TCG' : MARKETS.find(m => m.key === activeKey)!.label.toLowerCase();
  const mktSet = useMemo(() => marketArtists(activeKey), [activeKey]);
  const marketLots = useMemo(() => allLots.filter(l => mktSet.has(l.artist)), [allLots, mktSet]);
  const { savedIds, toggle, isSaved, savedMeta } = useSavedLots();
  // (pass 19) a watched lot's My max, in the desk's words — the save may sit under an aliased id
  const myMaxOf = useCallback((lotId: string): number | null => {
    const sid = savedIds.find(id => id === lotId || idAliases(id).includes(lotId));
    const m = sid ? savedMeta[sid]?.maxUsd : null;
    return typeof m === 'number' && m > 0 ? m : null;
  }, [savedIds, savedMeta]);
  // One modal for the whole page — the call plate and every row open the
  // same comps view, and a lot can be saved without closing it.
  const [modalLot, setModalLotRaw] = useState<AuctionLot | null>(null);
  // THE MODAL JOINS HISTORY (A2-4, TerminalHome's pattern hardened per
  // B3-terminal 1b/2): opening pushes a `lectrLot` entry so browser Back (and
  // the mobile back-gesture) CLOSES the modal instead of leaving the site.
  // Closing via ✕/ESC pops our entry — but only while it's still the live
  // entry — and a rapid close→reopen before the async back() lands re-pushes
  // instead of letting the pending pop swallow the fresh modal.
  const modalPushed = useRef(false);
  const pendingBack = useRef(false);       // our history.back() hasn't landed yet
  const reopenedDuringBack = useRef(false); // reader reopened inside that window
  const setModalLot = useCallback((lot: AuctionLot | null) => {
    if (lot) {
      triggerFullLoad(); // comps depth rides the corpus — start it now
      if (pendingBack.current) {
        // close→reopen race: our entry is mid-pop — mark it; onPop re-pushes
        reopenedDuringBack.current = true;
        modalPushed.current = true;
      } else if (!modalPushed.current) {
        try { window.history.pushState({ ...window.history.state, lectrLot: true }, ''); modalPushed.current = true; } catch { /* ignore */ }
      }
      setModalLotRaw(lot);
    } else {
      if (modalPushed.current) {
        modalPushed.current = false;
        // only pop while our entry is still live — after a pushState landed
        // on top (e.g. a market switch), back() would eat the wrong entry
        if (window.history.state?.lectrLot) {
          pendingBack.current = true;
          try { window.history.back(); } catch { pendingBack.current = false; }
        }
      }
      setModalLotRaw(null);
    }
  }, []);
  useEffect(() => {
    const onPop = () => {
      if (pendingBack.current) {
        pendingBack.current = false;
        if (reopenedDuringBack.current) {
          // the reopen won the race — restore the history entry it deserves
          reopenedDuringBack.current = false;
          try { window.history.pushState({ ...window.history.state, lectrLot: true }, ''); } catch { /* ignore */ }
        }
        return; // our own close-pop settling — the modal is already closed
      }
      if (modalPushed.current) { modalPushed.current = false; setModalLotRaw(null); }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const [shown, setShown] = useState(ROWS_PAGE);
  // the board's orderings (Oct 8): "Matters most" (app/lib/priority — size,
  // measured edge, evidence, closing time) is the default; the engine's odds
  // (nearly flat on live flags, 47–54%) and hammer time remain one tap away
  const [sortMode, setSortMode] = useUrlState<BoardOrder>('priority', decodeOrder, encodeOrder);
  // the triage row (closing window, sub-category, house, value floor, new)
  // narrows all three lanes; it lives in the URL so a reload keeps the view
  const [triage, setTriage] = useUrlState<TriageFilters>(TRIAGE_DEFAULTS, triageFromParams, triageToParams);
  const prevVisitDay = useLastVisit();
  // a house's first-crawl flood is not "new" — read off the whole book, not the lanes
  const baselines = useHouseBaselines(ray);

  // ── INPUT CRAFT — j/k walks every board row on the page, enter opens
  // (native on the flags <button>, handled on the lane rows), s saves.
  // Typing surfaces and the modal keep their own keys.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (modalLot) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      // any open overlay owns the keyboard — the ⌘K palette's results are
      // focusable buttons that pass the tagName check, and walking board
      // rows underneath a palette scrolls the page under it
      if (t?.closest('[role="dialog"],[role="listbox"],[role="menu"]')) return;
      if (document.querySelector('.ray-ck-overlay, .ray-maker-sheet')) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key !== 'j' && e.key !== 'k' && e.key !== 's') return;
      const rowEls = Array.from(document.querySelectorAll<HTMLElement>('[data-nav-row]'));
      if (!rowEls.length) return;
      const cur = rowEls.indexOf(document.activeElement as HTMLElement);
      if (e.key === 's') {
        if (cur < 0) return;
        e.preventDefault();
        rowEls[cur].closest('.ray-value-rowwrap, .vd-lane-item')
          ?.querySelector<HTMLElement>('[data-save-btn]')?.click();
        return;
      }
      e.preventDefault();
      const next = cur < 0
        ? 0
        : e.key === 'j' ? Math.min(rowEls.length - 1, cur + 1) : Math.max(0, cur - 1);
      const el = rowEls[next];
      el.focus({ preventScroll: true });
      el.scrollIntoView({ block: 'nearest', behavior: 'auto' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalLot]);

  // deep link: /value#gap etc. — land on the room once the desk has painted
  useEffect(() => {
    if (loading) return;
    const id = window.location.hash.slice(1);
    if (!id) return;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      // 'instant', not 'auto' — html carries scroll-behavior:smooth, and a
      // deep link should LAND on its room, not tour the whole desk first
      document.getElementById(id)?.scrollIntoView({ behavior: 'instant' as ScrollBehavior, block: 'start' });
    }));
  }, [loading]);

  // the scoped market's flags (ranked, one row per lot — flagsOf above)
  const deals = useMemo(() => flagsOf(marketLots), [marketLots]);
  // every market's flags: what a market with none of its own shows instead
  // of an empty board (only read off a market page)
  const allDeals = useMemo(() => (activeKey === 'all' ? [] : flagsOf(allLots)), [allLots, activeKey]);

  const summary = useMemo(() => {
    const withEst = deals.filter(d => (d.lot.estimateLow || 0) > 0 || (d.lot.estimateHigh || 0) > 0);
    const totalEst = withEst.reduce((s, d) => {
      const lo = d.lot.estimateLow || d.lot.estimateHigh || 0;
      const hi = d.lot.estimateHigh || d.lot.estimateLow || 0;
      return s + (lo + hi) / 2;
    }, 0);
    const medianGap = median(deals.map(d => d.signal!.pct));
    // trueSaleDay, not raw saleDate — the crawl-day artifact must never pick
    // (or date) the "first hammer" line; grace-window lots (already hammered,
    // results pending) must never print yesterday as "first hammer".
    const today = localToday();
    const soonest = [...deals]
      .filter(d => trueSaleDay(d.lot) >= today)
      .sort((a, b) => trueSaleDay(a.lot).localeCompare(trueSaleDay(b.lot)))[0] || null;
    const artists = new Set(deals.map(d => d.lot.artist)).size;
    return { totalEst, medianGap, soonest, artists };
  }, [deals]);

  // the LIVE book in scope — post-phase-2 marketLots is the whole sold
  // corpus, so every "in the book" denominator must re-scope to live lots
  const liveLots = useMemo(() => {
    const today = localToday();
    return marketLots.filter(l => isOnBlock(l, today));
  }, [marketLots]);

  // ── THE GAP + THE SLEEPERS: the two uncertified lanes, computed from the
  // SAME readers the nightly ledger logs from (app/lib/lanes) — one lot,
  // one statistic. The close-board overlay refreshes currentBid every ~4h
  // and the projected close is read off it here (priority.projectedCloseOf),
  // so these client reads inherit that freshness for free.
  const gapRows = useMemo(() => {
    const now = Date.now();
    return liveLots
      .map(lot => ({ lot, g: gapRead(lot, now) }))
      .filter((x): x is { lot: AuctionLot; g: GapRead } => !!x.g);
  }, [liveLots]);
  const sleeperRows = useMemo(() => {
    const now = Date.now();
    return liveLots
      .map(lot => ({ lot, q: sleeperRead(lot, now) }))
      .filter((x): x is { lot: AuctionLot; q: SleeperRead } => !!x.q)
      .sort((a, b) => (a.q.closes || '').localeCompare(b.q.closes || ''));
  }, [liveLots]);
  // the sleeper QUEUE: dead-room lots further out than the 7-day window —
  // the empty-state calendar's honest denominator
  const sleeperQueue = useMemo(() => {
    const now = Date.now();
    return liveLots.filter(l => {
      if (typeof l.bidCount !== 'number' || l.bidCount !== 0) return false;
      const cvu = l.value?.compValueUsd;
      if (!cvu || cvu <= 0) return false;
      // the ONE close clock (house-tz): date-only = the sale day's end where it is sold
      const ms = closeAt(l);
      return ms != null && (ms - now) / 86400000 > 7;
    }).length;
  }, [liveLots]);

  // the Gap's measurable inventory in scope: no-estimate live lots closing
  // inside the 8-day window with THE projected close (priority.projectedCloseOf)
  // and a floor by THE floor rule (lanes.valueFloor) — the empty lane's honest
  // denominator, never a statistic of its own. (Oct 11) counted BEFORE the
  // cell gate (gapOk), so a lane the gate cuts entirely abstains out loud
  // instead of vanishing while the dial still counts it
  const gapPool = useMemo(() => {
    const now = Date.now();
    return liveLots.filter(l => {
      const ms = closeAt(l);
      if (ms == null || ms <= now || (ms - now) / 86400000 > 8) return false;
      const pc = projectedCloseOf(l as Parameters<typeof projectedCloseOf>[0], now);
      if (!pc || !(pc.allIn > 0)) return false;
      const est = estUsdBand(l);
      if (est.low != null || est.high != null) return false;
      return valueFloor(l) != null;
    });
  }, [liveLots]);

  // NEXT HAMMER — book-wide (survives a zero-flag scope): the soonest close
  // still strictly ahead (the results-pending grace window must never print
  // yesterday as "next").
  const nextHammer = useMemo(() => {
    const today = localToday();
    const ahead = liveLots.filter(l => trueSaleDay(l) && trueSaleDay(l) >= today);
    if (!ahead.length) return null;
    return ahead.sort((a, b) => trueSaleDay(a).localeCompare(trueSaleDay(b)))[0];
  }, [liveLots]);

  // live scoped lots the engine actually read (a value or signal stamp
  // exists) — the abstention copy's honest denominator
  const appraisedCount = useMemo(
    () => liveLots.filter(l => (l as { value?: unknown }).value || (l.signal !== undefined && l.signal !== null)).length,
    [liveLots]
  );
  // SETTLED CALLS — the honesty-critical tape. A lot only carries a
  // below-market `signal` if it was in the eager upcoming set while LIVE (the
  // build stamps it; the corpus shards never do — useRayData re-attaches by id).
  // So a lot with signal.label === 'Below Market' AND a realized priceUsd is an
  // HONEST settled call: the flag was measured before the outcome was known —
  // never a post-hoc recompute against a pool that now includes the sale itself.
  // SETTLED CALLS (Sep 27 2026). This used to scan the phase-2 corpus for
  // lots carrying a Below-Market `signal` AND a realized price — but the
  // corpus shards never carry signals (only the eager, upcoming-only tape
  // does), so the list was structurally empty: ghost rows until ~35MB
  // landed, then "no flags have hammered". The honest settled record of
  // calls made BEFORE the hammer is the forward ledger (receipts); the build
  // pre-slices its newest graded rows per market into page-stats.json. Fallback
  // projections (an opening bid run through the curve) are marked and hidden.
  const [pageStats, setPageStats] = useState<PageStats | null | undefined>(undefined);
  useEffect(() => {
    let on = true;
    loadPageStats().then(s => { if (on) setPageStats(s); });
    return () => { on = false; };
  }, []);
  const settled = useMemo<SettledCallRow[] | null>(() => {
    const pre = pageStats?.settled?.[activeKey];
    if (pre) return pre;
    if (pageStats === undefined || partial) return null;    // still answering
    // an older data build: the same rule over the eager receipts tape
    const rows = (receipts?.rows || []) as unknown as SettledCallRow[];
    return markFallbackProjections(rows)
      .filter(r => !r.fb && r.r > 0 && (activeKey === 'all' || r.m === activeKey || mktSet.has(r.a)))
      .slice(0, 6);
  }, [pageStats, activeKey, receipts, mktSet, partial]);

  // THE FLAGS, GRADED (Oct 11): did the flags that hammered beat the
  // estimate? The live accuracy ledger grades every flagged lot on the last
  // value served before its sale (hammer vs the house-adjusted high, a
  // bought-in counted as a miss) — the build slices it per market into
  // page-stats. null = an older data build (the block steps aside).
  const flagGraded = useMemo<FlagOutcomes | null>(() => {
    const fo = pageStats?.flagOutcomes;
    if (!fo) return null;
    return fo[activeKey] || { asOf: fo.all?.asOf || '', days: fo.all?.days || 30, n: 0, hits: 0, rows: [] };
  }, [pageStats, activeKey]);

  // the tape grouped by lot, first-seen order (each call keeps its own line)
  const settledByLot = useMemo(() => {
    const by = new Map<string, SettledCallRow[]>();
    for (const r of settled || []) { const a = by.get(r.id); if (a) a.push(r); else by.set(r.id, [r]); }
    return Array.from(by, ([id, calls]) => ({ id, calls }));
  }, [settled]);

  // HONESTY-FLEX — name our WORST cohort year openly. Only years with an
  // adequate flagged sample (≥30) are eligible; among those, the lowest
  // flaggedMedianPct. Naming the low is the strongest trust signal.
  const worstYear = useMemo(() => {
    if (!backtest?.series) return null;
    const eligible = backtest.series.filter(s => s.flaggedMedianPct != null && s.nFlagged >= 30);
    if (!eligible.length) return null;
    return eligible.reduce((w, s) => (s.flaggedMedianPct! < w.flaggedMedianPct! ? s : w));
  }, [backtest]);
  // the current year's row (the certificate's YTD leader line)
  const ytd = useMemo(() => {
    const rows = backtest?.series;
    if (!rows?.length) return null;
    const last = rows[rows.length - 1];
    return last.flaggedMedianPct != null && last.unflaggedMedianPct != null ? last : null;
  }, [backtest]);
  const tiers = (backtest as (Backtest & { flaggedTiers?: Record<string, { n: number; medianPerfPct: number }> }) | null)?.flaggedTiers;

  // the nav's per-maker live counts read the whole book: none while partial
  const upcomingCounts = useMemo(() => (partial ? {} : getUpcomingCounts(allLots)), [allLots, partial]);

  // A market flip starts the rows over at the first page.
  // only on a real market FLIP — never on mount, or a shared ?cat= link
  // would be wiped the instant the URL state hydrates
  const flipKey0 = useRef(activeKey);
  useEffect(() => {
    if (flipKey0.current === activeKey) return;
    flipKey0.current = activeKey;
    setShown(ROWS_PAGE);
    setSortMode('priority');
    // sub-categories are market-scoped; window/house/value/new travel
    setTriage(t => (t.cat || t.sub ? { ...t, cat: null, sub: null } : t));
  }, [activeKey, setTriage, setSortMode]);
  const inTriage = useCallback(
    (l: AuctionLot) => passesTriage(l, triage, { prevVisitDay, baselines }),
    [triage, prevVisitDay, baselines]
  );
  // (Oct 9) the triage chips count the lots ON the board — counting the whole
  // live book offered "Graded 833" over a board that held none of them.
  // (r7, QA2 Q10) and only the FLAGS (the call + the Flags list the chips sit
  // over): counting the sleepers too read "Historical & Documents 41" over a
  // list of 38, chips summing to 102 under "96 flags live". The chips still
  // narrow every lane.
  const flagLots = useMemo(() => deals.map(d => d.lot), [deals]);
  const dealsView = useMemo(() => deals.filter(d => inTriage(d.lot)), [deals, inTriage]);
  const gapRowsView = useMemo(() => gapRows.filter(r => inTriage(r.lot)), [gapRows, inTriage]);
  const sleeperRowsView = useMemo(() => sleeperRows.filter(r => inTriage(r.lot)), [sleeperRows, inTriage]);
  // the Gap's measurable inventory under the reader's filters (fine art has
  // none — the lane steps aside instead of quoting the sports book's count)
  const gapMeasuredLots = useMemo(() => gapPool.filter(inTriage), [gapPool, inTriage]);
  const gapMeasured = gapMeasuredLots.length;
  const gapValidated = useMemo(() => gapMeasuredLots.filter(l => l.gapOk === true).length, [gapMeasuredLots]);
  useEffect(() => { setShown(ROWS_PAGE); }, [triage]);

  // Today's call: the strongest deal Ray can STAND BEHIND — highest
  // confidence tier first, never low (one thin comp is not a headline).
  const call = useMemo(() => pickCall(marketLots, marketLots, activeKey), [marketLots, activeKey]);
  // (Oct 9 r6) the triage row sits above the plate and narrows it too: a call
  // that fails the reader's filters stands aside (it is the market's call,
  // not an answer to "48 hours, under $25K"), and the board takes its seat
  const callShown = useMemo(
    () => (call && (!isTriageActive(triage) || inTriage(call.lot)) ? call : null),
    [call, triage, inTriage]
  );
  const gridDeals = useMemo(() => {
    const base = callShown ? dealsView.filter(d => d.lot.id !== callShown.lot.id) : dealsView;
    if (sortMode === 'priority') {
      const cmp = byPriority(Date.now());
      const sorted = [...base].sort((a, b) => cmp(a.lot, b.lot));
      // re-dealt like the home feed: ≤3 per sale or maker in any 12 rows
      const byLot = new Map(sorted.map(d => [d.lot, d] as const));
      return spread(sorted.map(d => d.lot)).map(l => byLot.get(l)!);
    }
    if (sortMode !== 'closing') return base;
    // hammer time: exact close first, day-only after, ties by odds order
    return [...base].sort((a, b) => {
      const ka = a.lot.saleDateTime || `${trueSaleDay(a.lot)}T99`;
      const kb = b.lot.saleDateTime || `${trueSaleDay(b.lot)}T99`;
      return ka.localeCompare(kb);
    });
  }, [dealsView, callShown, sortMode]);
  // A MARKET WITH NO FLAGS OF ITS OWN shows the all-markets list under a
  // one-line note (it used to print an empty board over "140 flags live"
  // elsewhere). Same order as the scoped board's default: what matters most.
  const crossMode = deals.length === 0 && activeKey !== 'all' && allDeals.length > 0;
  const crossDeals = useMemo(() => {
    if (!crossMode) return [];
    const cmp = byPriority(Date.now());
    const sorted = [...allDeals].sort((a, b) => cmp(a.lot, b.lot));
    const byLot = new Map(sorted.map(d => [d.lot, d] as const));
    return spread(sorted.map(d => d.lot)).map(l => byLot.get(l)!);
  }, [crossMode, allDeals]);
  const boardDeals = crossMode ? crossDeals : gridDeals;
  // THE WAY BACK (Oct 9 r6): when the reader's filters cut every flag, each
  // active filter offers itself as a one-tap undo, with the count of flags
  // that undo would bring back — counted over the same lane, the same rule
  // (passesTriage) the board itself runs. Only undos that bring flags back.
  const relaxations = useMemo(() => {
    if (!isTriageActive(triage) || dealsView.length > 0) return [];
    const words: Record<RelaxKey, string> = {
      win: 'Any closing day',
      sub: triage.cat ? `All ${CAT_LABEL[triage.cat]}` : 'All categories',
      cat: 'All categories', house: 'All houses', value: 'Any value',
      new: 'New or not', fx: 'Without the refinements',
    };
    return relaxTriage(deals.map(d => d.lot), triage, { prevVisitDay, baselines })
      .map(r => ({ ...r, label: words[r.k] }));
  }, [triage, dealsView.length, deals, prevVisitDay, baselines]);
  // the closing-window cut's honest context: when the soonest flag (under
  // every OTHER filter) hammers
  const soonestOutsideWindow = useMemo(() => {
    if (!triage.win || dealsView.length > 0) return null;
    const opts = { prevVisitDay, baselines };
    const today = localToday();
    const days = deals
      .filter(d => passesTriage(d.lot, { ...triage, win: null }, opts))
      .map(d => trueSaleDay(d.lot))
      .filter(d => !!d && d >= today)
      .sort();
    return days[0] || null;
  }, [triage, dealsView.length, deals, prevVisitDay, baselines]);
  // the filter row in words, for the empty states ("48 hours · under $25K")
  const filterWords = useMemo(() => {
    const w: string[] = [];
    if (triage.win) w.push((WINDOWS.find(x => x.key === triage.win)?.label || '').toLowerCase());
    if (triage.cat) w.push(triage.sub ? (SUBS[triage.cat].find(x => x.key === triage.sub)?.label ?? triage.sub) : CAT_LABEL[triage.cat]);
    if (triage.house) w.push(triage.house);
    if (triage.minUsd) w.push(`$${triage.minUsd >= 1000 ? `${triage.minUsd / 1000}K` : triage.minUsd}+`);
    if (triage.maxUsd) w.push(fmtCeiling(triage.maxUsd).replace(/^Under/, 'under'));
    if (triage.newOnly) w.push('new');
    if (triage.fx.length) w.push(`${triage.fx.length} refinement${triage.fx.length === 1 ? '' : 's'}`);
    return w.join(' · ');
  }, [triage]);

  // ODDS ONCE: when every printed flag row carries the same calibrated odds,
  // the figure prints once in the column header instead of on each row
  const uniformOdds = useMemo(() => {
    const rows = boardDeals.slice(0, shown);
    if (rows.length < 2) return null;
    let v: number | null = null;
    for (const d of rows) {
      const b = d.lot.value?.signal?.beatRatePct;
      if (b == null) return null;
      const r = Math.round(b);
      if (v == null) v = r;
      else if (v !== r) return null;
    }
    return v;
  }, [boardDeals, shown]);
  const hasFlags = deals.length > 0;
  const coverage = ray.market?.markets?.[activeKey]?.n;

  // ── FLIP — a sort flip re-RANKS the same rows, so they should visibly
  // travel, not teleport. Animate only when the id set is unchanged (pure
  // reorder); data swaps, pagination and market flips stay instant.
  const boardRef = useRef<HTMLDivElement | null>(null);
  const flipPos = useRef<Map<string, number>>(new Map());
  const flipTimers = useRef<number[]>([]);
  const flipKey = boardDeals.slice(0, shown).map(d => d.lot.id).join('|');
  React.useLayoutEffect(() => {
    const board = boardRef.current;
    if (!board) { flipPos.current = new Map(); return; }
    // BOARD-relative tops, never viewport-relative — the previous measurement
    // can be an arbitrary scroll distance (and any layout shift above the
    // board) away, and a viewport delta would lurch the whole ledger by it
    const boardTop = board.getBoundingClientRect().top;
    const prev = flipPos.current;
    const next = new Map<string, number>();
    board.querySelectorAll<HTMLElement>('[data-flip-id]').forEach(el => {
      next.set(el.dataset.flipId!, el.getBoundingClientRect().top - boardTop);
    });
    // a re-sort inside the settle window must not let run 1's cleanup strip
    // run 2's transition mid-flight
    flipTimers.current.forEach(t => window.clearTimeout(t));
    flipTimers.current = [];
    const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduce && prev.size > 0 && next.size === prev.size && Array.from(next.keys()).every(k => prev.has(k))) {
      const moved: HTMLElement[] = [];
      board.querySelectorAll<HTMLElement>('[data-flip-id]').forEach(el => {
        const delta = (prev.get(el.dataset.flipId!) ?? 0) - (next.get(el.dataset.flipId!) ?? 0);
        if (Math.abs(delta) > 2) {
          el.style.transform = `translateY(${delta}px)`;
          el.style.transition = 'none';
          moved.push(el);
        }
      });
      // FORCE a style flush between offset and reset — a rAF scheduled from
      // this commit runs BEFORE the first style recalc, so without the
      // reflow the offset never lands and the transition has nothing to
      // travel from (rows teleport; the makers review caught this)
      if (moved.length) void board.offsetHeight;
      requestAnimationFrame(() => {
        for (const el of moved) {
          el.style.transform = '';
          el.style.transition = 'transform 380ms var(--ease-signature)';
        }
      });
      flipTimers.current.push(window.setTimeout(() => {
        for (const el of moved) el.style.transition = '';
      }, 440));
    }
    flipPos.current = next;
  }, [flipKey]);

  // THE RECORD'S ONE LEAD FIGURE: the edge at the HAMMER (flagged median less
  // unflagged median, the basis the Flags are called on), with what it covers
  // (lib/record-lead recordCoverage: the markets and the years). All-in is
  // the labelled secondary. The strip, the record band and the closer all
  // print this object — the band said "+18 pts" and the closer "23 pts".
  const rec = useMemo(() => {
    if (!backtest || !(backtest.flagged.n >= 100)) return null;
    const F = backtest.flagged, U = backtest.unflagged;
    const ham = F.hammerMedianPct != null && U.hammerMedianPct != null;
    const f = ham ? F.hammerMedianPct! : F.medianPerfPct;
    const u = ham ? U.hammerMedianPct! : U.medianPerfPct;
    const cov = recordCoverage(backtest as Parameters<typeof recordCoverage>[0]);
    const scope = [
      cov.markets ? cov.markets.replace(/ \+ /g, ' and ') : null,
      cov.years ? `${cov.years[0]}–${cov.years[1]}` : null,
    ].filter(Boolean).join(' · ');
    return { ham, f, u, edge: f - u, allInEdge: F.medianPerfPct - U.medianPerfPct, scope };
  }, [backtest]);
  const marketName = activeKey === 'all' ? 'all markets' : (MARKETS.find(m => m.key === activeKey)?.label || activeLabel);

  // the stat strip — the flags, their median gap, the two other lanes, the
  // next hammer, the record, the coverage. A cell with nothing to say in this
  // scope is left out (never a dash over another scope's count).
  const dials = useMemo<Dial[]>(() => {
    const out: Dial[] = [
      {
        id: 'flags',
        k: activeKey === 'all' ? 'Flags live' : `Flags live in ${marketName}`,
        v: <CountUp to={deals.length} format={v => Math.round(v).toLocaleString()} animate={!fromCache} />,
        sub: hasFlags
          ? <>of {partial ? '—' : liveLots.length.toLocaleString()} live lots in the book</>
          : allDeals.length > 0
            ? <>{allDeals.length.toLocaleString()} live across all markets</>
            : <>no lot clears the 1.3× bar today</>,
      },
    ];
    if (hasFlags) {
      out.push({
        id: 'gap',
        k: 'Median gap',
        v: gapMultiple(Math.round(summary.medianGap)),
        tone: 'up',
        sub: 'under comps: the comps median over the ask',
      });
    }
    {
      const gw = gapRows.filter(r => r.g.shelf === 'wire').length;
      const gf = gapRows.length - gw;
      if (gw + gf > 0 || sleeperRows.length > 0 || sleeperQueue > 0) {
        out.push({
          id: 'lanes',
          k: 'The gap · sleepers',
          v: <>{gw + gf} · {sleeperRows.length}</>,
          sub: <>{gw} at the wire{gf > 0 ? <> · {gf} forming</> : null} · {sleeperRows.length > 0 ? <>{sleeperRows.length} asleep, closing inside 7 days</> : <>{sleeperQueue} queued</>}</>,
        });
      }
    }
    if (!partial && nextHammer) {
      const day = trueSaleDay(nextHammer);
      const dU = daysUntil(day);
      const closeMs = nextHammer.saleDateTime ? Date.parse(nextHammer.saleDateTime) - Date.now() : null;
      out.push({
        id: 'next',
        k: 'Next hammer',
        // the clock only when the close is genuinely ahead and inside the
        // window — CloseClock returns null past close, which would blank the
        // cell; the date always stands behind it
        v: closeMs != null && closeMs > 0 && closeMs < 24 * 3600e3 && dU != null && dU <= 0
          ? <CloseClock iso={nextHammer.saleDateTime!} windowHours={24} />
          : shortDate(day),
        sub: nextHammer.auctionHouse,
      });
    }
    if (backtest) {
      // lib/record-lead decides WHETHER this scope has a record (a market
      // with no replayed flags prints none) and, where the replay published
      // this market's own median, that scoped figure with its own label
      const lead = recordLead(backtest as Parameters<typeof recordLead>[0], recordScope(activeKey));
      if (lead && lead.scope) {
        out.push({
          id: 'record',
          k: `The ${marketName} record`,
          v: fmtSignedPct(lead.pct),
          tone: lead.pct > 0 ? 'up' : lead.pct < 0 ? 'down' : undefined,
          sub: <>{lead.sub}</>,
        });
      } else if (lead && rec) {
        out.push({
          id: 'record',
          k: 'The record',
          v: ptsText(rec.edge),
          tone: rec.edge > 0 ? 'up' : rec.edge < 0 ? 'down' : undefined,
          sub: <>{rec.ham ? 'at the hammer' : 'all-in'}, flagged vs unflagged · n&nbsp;{backtest.flagged.n.toLocaleString()}{rec.scope ? <> · {rec.scope}</> : null}</>,
        });
      }
    }
    if (coverage) {
      out.push({
        id: 'coverage',
        k: 'Coverage',
        v: <CountUp to={coverage} format={v => compactCount(Math.round(v))} animate={!fromCache} />,
        sub: <>sold {activeLabel} lots read</>,
      });
    }
    return out;
  }, [deals.length, hasFlags, allDeals.length, liveLots.length, summary.medianGap, nextHammer, backtest, rec, coverage, activeKey, activeLabel, marketName, fromCache, gapRows, sleeperRows.length, sleeperQueue, partial]);

  // ONE FLAG ROW (the scoped board's and the all-markets fallback's). The
  // gap leads: one unit (the multiple), with its words. ONE LOT, ONE NUMBER
  // (r8): the comps figure is lib/lot-face's — the modal's, the lot page's.
  const flagRow = (d: (typeof deals)[number], i: number) => {
    const conf = d.lot.value?.signal ? null : (d.lot.signal?.confidence ?? d.signal?.confidence);
    const face = lotFace(d.lot);
    const gap = gapMultiple(Math.round(d.signal!.pct));
    const maker = makerLineOf(d.lot).name || '';
    const title = craftTitle(d.lot.title, d.lot.auctionHouse);
    const day = trueSaleDay(d.lot) || d.lot.saleDate;
    const past = !!trueSaleDay(d.lot) && trueSaleDay(d.lot) < localToday();
    const dU = daysUntil(day);
    const today = !past && dU != null && dU <= 0;
    const iso = d.lot.saleDateTime;
    const ms = iso ? Date.parse(iso) - Date.now() : null;
    const clock = iso && ms != null && ms > 0 && ms < 24 * 3600e3;
    const estText = (d.lot.estimateLow || d.lot.estimateHigh) ? `est. ${estimateOnly(d.lot)}` : formatEstimate(d.lot);
    return (
      <div key={d.lot.id} className="ray-value-rowwrap ray-enter-card" data-flip-id={d.lot.id}
        style={{ '--enter-delay': `${Math.min(i, 8) * 40}ms` } as React.CSSProperties}>
        <button
          type="button"
          className="ray-value-row"
          data-nav-row
          onClick={() => setModalLot(d.lot)}
          aria-haspopup="dialog"
        >
          {/* Thumbnail — monogram plate always behind, photo overlays;
              on a hotlink-block the plate shows through, never a gap */}
          <span className="ray-value-row-thumb" aria-hidden="true" style={{ position: 'relative' }}>
            <span className="vd-thumb-letter">{(maker || title).charAt(0)}</span>
            {d.lot.imageUrl && (
              <img src={sizedImg(httpsImg(d.lot.imageUrl), 120)} alt="" referrerPolicy="no-referrer" loading="lazy" decoding="async"
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
                onError={e => e.currentTarget.remove()} />
            )}
          </span>
          <span className="vd-row-main">
            <span className="ray-value-row-maker" style={{ display: 'block' }}>
              {maker}
              <LabelSuffix lot={d.lot} />
            </span>
            <span className="ray-value-row-title" style={{ display: 'block' }}>{title}</span>
            {/* the phone's title: the work, led by its maker where the title does not name them */}
            <span className="vd-row-mobtitle">
              {maker && !title.toLowerCase().includes(maker.toLowerCase()) ? `${maker} · ` : ''}{title}
            </span>
            {/* (pass 19) a watched lot's My max — the desk row's and the lot page's words (desk/words myMaxText) */}
            {myMaxOf(d.lot.id) != null && (
              <span className="vd-row-max">{myMaxText(d.lot, myMaxOf(d.lot.id))}</span>
            )}
            {/* the phone's one line: the gap in words, the estimate, the close */}
            <span className="vd-row-mobline">
              <b>{gap} under comps</b> · {estText} ·{' '}
              {today
                ? <>closes {iso && new Date(iso).getHours() >= 17 ? 'tonight' : 'today'}</>
                : <>{past ? 'hammered' : 'closes'} {shortDate(day)}</>}
            </span>
          </span>
          <span className="ray-value-cell ray-value-cell-num vd-gapcell">
            <b>{gap}</b>
            <i>under comps</i>
          </span>
          <span className="ray-value-cell ray-value-cell-num ray-value-cell-est">{estimateOnly(d.lot)}</span>
          <span className="ray-value-cell ray-value-cell-num">
            {face.comps ? face.comps.text : '—'}
          </span>
          <span className="ray-value-cell ray-value-cell-num ray-value-cell-odds">
            {uniformOdds != null
              ? null
              : d.lot.value?.signal?.beatRatePct != null
              ? `${Math.round(d.lot.value.signal.beatRatePct)}%`
              : conf
                ? <span className="ray-value-conf"><span aria-hidden="true">{confidenceMeter(conf).dots}</span><span className="sr-only">{confidenceMeter(conf).word} confidence</span></span>
                : '—'}
          </span>
          <span className="ray-value-cell vd-closecell">
            <b>
              {clock
                ? <span className="vd-breathe"><CloseClock iso={iso!} windowHours={24} /></span>
                : formatDate(day)}
            </b>
            <i>{d.lot.auctionHouse}</i>
          </span>
          {/* row-hover leader — the certificate sentence, the same
              statistic the modal shows; mono only on the figure */}
          <span className="ray-value-leader" aria-hidden="true">
            {face.comps
              ? <>comps median <b>{face.comps.text}</b> ({face.comps.sub}) against the {estimateOnly(d.lot)} estimate · <span className="up">{gap} under comps</span>{face.call?.derivation ? <> · {face.call.derivation}</> : null}{face.value ? <> · {FACE_LABEL.value} <b>{face.value.text}</b></> : null}</>
              : <><span className="up">{gap} under comps</span>{d.signal!.basis ? <> · {d.signal!.basis} sales</> : null}</>}
          </span>
        </button>
        {/* save — sibling of the row button (both interactive) */}
        <button
          type="button"
          className="ray-value-save"
          data-save-btn
          data-saved={isSaved(d.lot.id)}
          onClick={() => toggle(d.lot.id, d.lot)}
          aria-label={isSaved(d.lot.id) ? 'Remove from saved' : 'Save lot'}
          aria-pressed={isSaved(d.lot.id)}
        >
          <span className="ray-value-save-glyph">
            <svg width="10" height="12" viewBox="0 0 12 14" fill="none" aria-hidden="true">
              <path d="M1 1.5C1 1.22386 1.22386 1 1.5 1H10.5C10.7761 1 11 1.22386 11 1.5V12.5C11 12.6894 10.8862 12.8625 10.7096 12.9472C10.533 13.0319 10.3239 13.0136 10.1646 12.8994L6 9.91421L1.83541 12.8994C1.67614 13.0136 1.46698 13.0319 1.29037 12.9472C1.11377 12.8625 1 12.6894 1 12.5V1.5Z"
                fill={isSaved(d.lot.id) ? 'var(--color-bg)' : 'var(--color-text-faint)'} />
            </svg>
          </span>
        </button>
      </div>
    );
  };

  // the desk's first screen — what replaces the loading line (and, at
  // build, the one thing a first-paint step prints)
  const body = (
        <RayEntrance animate={!fromCache}>
          <div className="rail ray-enter" style={{ paddingTop: 'var(--space-4)' }}><MarketSwitch compact /></div>


          {/* ════ ROOM 1 · THE FIRST SCREEN: one statement, one line, the stat
              strip. (The line no longer repeats the strip's first two cells.) ════ */}
          <section id="desk" className="rail ray-enter vd-room vd-top">
            <div className="vd-cockpit">
              <div className="vd-cockpit-main">
                <h1 className="lx-h1 vd-h1">
                  {hasFlags
                    ? <>Priced under where the {activeLabel === 'collectible' ? 'market' : `${activeLabel} market`} clears.</>
                    : <>No {activeLabel === 'collectible' ? 'lot' : `${activeLabel} lot`.replace(/^watches lot$/, 'watch').replace(/^sports lot$/, 'sports lot')} clears the bar today.</>}
                </h1>
                <p className="lx-lede vd-lede">
                  {hasFlags
                    ? <>
                        Live lots whose comparable sales cleared well above the ask.{' '}
                        {formatPrice(summary.totalEst)} at estimate across {summary.artists} {summary.artists === 1 ? 'maker' : 'makers'}
                        {summary.soonest && <>, first hammer {formatDate(trueSaleDay(summary.soonest.lot))}</>}.
                      </>
                    : partial
                      ? <>The engine abstains rather than force a thin call.</>
                      : <>
                          The engine abstains rather than force a thin call:{' '}
                          {appraisedCount > 0
                            ? <>{appraisedCount.toLocaleString()} live lots read here, none flagged</>
                            : <>{liveLots.length.toLocaleString()} live lots here, none read yet</>}
                          {nextHammer && <>, next hammer {formatDate(trueSaleDay(nextHammer))}</>}.
                        </>}
                </p>
              </div>
              <div className="vd-cockpit-pulse">
                <MarketPulse ray={ray} activeKey={activeKey} activeLabel={activeLabel} play={!fromCache} />
              </div>
              <div className="vd-dials-wrap">
                <DialStrip dials={dials} />
              </div>
            </div>
          </section>

          {/* ════ ROOM 2 · THE BOARD ════ */}
          {/* phase-2 failed: the ledger stands on the precomputed stamps —
              say what's missing instead of blanking the page */}
          {fullError && (
            <div className="rail ray-enter" style={{ paddingTop: 12 }}>
              <button type="button" className="lx-pill lx-pill--sm" onClick={() => retryFullLoad()}>
                Part of the book didn&rsquo;t load, so comps depth is missing. Try again
              </button>
            </div>
          )}

          {/* the triage row leads the lanes (Oct 9 r6): it narrows the call,
              the Flags, the Gap and the Sleepers — so it sits above all four,
              on the phone's first screen instead of four screens down */}
          <div id="narrow" className="rail ray-enter vd-room vd-narrow">
            <TriageBar
              lots={flagLots}
              cats={activeKey === 'all' ? undefined : MARKET_CATS[activeKey]}
              filters={triage}
              onChange={setTriage}
              prevVisitDay={prevVisitDay}
              baselines={baselines}
              shown={dealsView.length}
              total={deals.length}
              label="Narrow the lanes"
            />
          </div>

          {/* TODAY'S CALL, compact (DeskCall): pickCall's lot, lot-face's
              figures; the ledger sits behind "See the comps" */}
          {callShown && call && (
            <section id="call" className="rail ray-enter vd-room vd-callsec" style={{ '--enter-delay': '40ms' } as React.CSSProperties}>
              <DeskCall
                key={call.lot.id}
                call={call}
                saved={isSaved(call.lot.id)}
                onToggleSave={toggle}
                onSeeComps={l => setModalLot(l)}
              />
            </section>
          )}

          <section id="flags" className="ray-value-section rail vd-room vd-flags">
            <div className="ray-enter">
              <LaneHead
                name={crossMode ? 'The Flags, all markets' : 'The Flags'}
                count={crossMode ? allDeals.length : dealsView.length}
                play={!fromCache}
                tag={crossMode
                  ? <>Live lots priced under their comps, in every market. Ordered by what matters most: size, measured edge, evidence, closing time.</>
                  : sortMode === 'priority'
                    ? <>Live lots priced under their comps. Ordered by what matters most: size, measured edge, evidence, closing time.</>
                    : sortMode === 'odds'
                      ? <>Live lots priced under their comps. Ordered by calibrated odds; the deepest gap breaks ties.</>
                      : <>Live lots priced under their comps. Ordered by the soonest hammer.</>}
                help={
                  <>Each row is a live lot whose <Term k="comps">comps median</Term> clears its
                  estimate by at least 1.3×; the gap is that multiple. <Term k="odds">Odds</Term> are the share of
                  historical calls at that ratio which beat the high estimate. Click a row for the full comps case;
                  j/k walk the rows, s saves.</>
                }
                right={crossMode ? undefined : (
                  <span className="vd-sort" role="group" aria-label="Board order">
                    <button type="button" className="lx-chip" aria-pressed={sortMode === 'priority'} onClick={() => setSortMode('priority')}>Matters most</button>
                    <button type="button" className="lx-chip" aria-pressed={sortMode === 'odds'} onClick={() => setSortMode('odds')}>Odds</button>
                    <button type="button" className="lx-chip" aria-pressed={sortMode === 'closing'} onClick={() => setSortMode('closing')}>Closing next</button>
                  </span>
                )}
              />
            </div>
            {crossMode && (
              <div className="vd-cross ray-enter">
                <p className="lx-note">No flags in {marketName} today. These are the {allDeals.length.toLocaleString()} live across all markets.</p>
                {/* /value bare resolves to the STORED market, so the switch
                    goes through setMarket (pushStates the bare path, flips storage) */}
                <button type="button" className="lx-pill lx-pill--sm" onClick={() => setMarket('all')}>Switch to all markets</button>
              </div>
            )}
            <div ref={boardRef} className="glass glass-quiet ray-enter vd-board" style={{ overflow: 'clip' }}>
              <div className="ray-value-head" aria-hidden="true">
                <span />
                <span className="kicker">Lot</span>
                <span className="kicker" style={{ textAlign: 'right' }}>Gap</span>
                <span className="kicker" style={{ textAlign: 'right' }}>Estimate</span>
                <span className="kicker" style={{ textAlign: 'right' }}>Comps median</span>
                <span className="kicker" style={{ textAlign: 'right' }}>Odds{uniformOdds != null && <> {uniformOdds}%</>}</span>
                <span className="kicker">Closes</span>
              </div>
              {!hasFlags && !crossMode ? (
                /* zero flags and no other market's to show: abstention is
                   stated, the doors stay open */
                <div className="vd-empty ray-enter">
                  <p>
                    The engine abstains in the {activeLabel} market today: {partial ? <>its live lots are still being read</> : appraisedCount > 0
                      ? <>{appraisedCount.toLocaleString()} live lots read, none clears the 1.3× flag bar</>
                      : <>none of its {liveLots.length.toLocaleString()} live lots carries a comps read yet</>}. A blank beats a wrong number.
                  </p>
                  <div className="vd-empty-links">
                    {activeKey !== 'all' && (
                      <button type="button" className="lx-pill lx-pill--sm" onClick={() => setMarket('all')}>See all markets</button>
                    )}
                    <Link href={activeKey === 'all' ? '/' : `/analytics/${activeKey}`} className="lx-pill lx-pill--sm">
                      {activeKey === 'all' ? 'Browse everything live' : `The ${activeLabel} research desk`}
                    </Link>
                  </div>
                </div>
              ) : boardDeals.length === 0 ? (
                /* flags exist, the triage row cut them all: say which filters,
                   when the nearest flag hammers, and offer each filter back */
                <div className="vd-empty ray-enter">
                  <p>
                    {!isTriageActive(triage)
                      ? <>Today&rsquo;s call above is the only flag live in the {activeLabel} market.</>
                      : dealsView.length > 0
                        ? <>Only today&rsquo;s call above passes these filters ({filterWords}). {deals.length.toLocaleString()} {deals.length === 1 ? 'flag is' : 'flags are'} live in the {activeLabel} market.</>
                        : <>No flag passes these filters ({filterWords}). {deals.length.toLocaleString()} {deals.length === 1 ? 'is' : 'are'} live in the {activeLabel} market{soonestOutsideWindow ? <>; the soonest one that fits the other filters hammers {formatDate(soonestOutsideWindow)}</> : null}.</>}
                  </p>
                  <div className="vd-empty-links">
                    {relaxations.map(r => (
                      <button key={r.k} type="button" className="lx-pill lx-pill--sm" onClick={() => setTriage(r.next)}>
                        {r.label} · {r.n} {r.n === 1 ? 'flag' : 'flags'}
                      </button>
                    ))}
                    {isTriageActive(triage) && (
                      <button type="button" className="lx-pill lx-pill--sm" onClick={() => setTriage(TRIAGE_DEFAULTS)}>
                        Clear the filters
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                boardDeals.slice(0, shown).map(flagRow)
              )}
            </div>
            {boardDeals.length > shown && (
              <div className="ray-enter vd-more">
                <button type="button" className="lx-pill" onClick={() => setShown(s => s + ROWS_PAGE)}>
                  Show {Math.min(ROWS_PAGE, boardDeals.length - shown)} more of {(boardDeals.length - shown).toLocaleString()}
                </button>
              </div>
            )}
          </section>

          {/* ── ROOM 2c · THE GAP ── (its measurable inventory counts the whole
              live book: the lane waits for it) */}
          {!partial && <GapAnnex rows={gapRowsView} total={gapRows.length} measured={gapMeasured} validated={gapValidated} receipts={receipts} activeKey={activeKey} play={!ray.fromCache} isSaved={isSaved} onToggleSave={toggle} />}

          {/* ── ROOM 2d · THE SLEEPERS ── */}
          <SleepersAnnex rows={sleeperRowsView} total={sleeperRows.length} queued={sleeperQueue} receipts={receipts} activeLabel={activeLabel} play={!fromCache} isSaved={isSaved} onToggleSave={toggle} />

          {partial && <RayLoading />}
          {!partial && (<>
          {/* ════ HOW THE DESK READS (Oct 9 r6: after the lanes — the explainer
              no longer stands between a reader and the board) — the cell grammar: split
              head (quiet kicker, light headline) over three patent-figure
              cells, one per lane. Copy states each lane's real gates
              (pickCall/comps ladder, lanes.ts) in the lanes' own words. No
              thresholds invented, no new signal labels. ════ */}
          <section id="reads" className="rail ray-enter vd-room ns-plate vd-reads vd-sec" style={{ '--enter-delay': '20ms' } as React.CSSProperties}>
            <div className="ns-split">
              <div>
                <span className="lx-kicker">Three lanes, one question each</span>
                <h2 className="lx-h2">How the desk reads</h2>
              </div>
              <p>
                Every claim on this desk belongs to one lane. Each lane asks one question,
                prints one statistic, and keeps its own record — the Flags on the certified
                replay, the Gap and the Sleepers accruing theirs on the forward tape. When
                the data runs thin, a lane abstains out loud.
              </p>
            </div>
            <CellGrid min={250} className="vd-reads-grid">
              <FigureCell
                figure={<FigGate />}
                label="The Flags"
                body={<>Live lots whose comps median clears the estimate by at least 1.3&times; —
                  ranked by calibrated odds, confidence-gated, and the engine abstains rather
                  than print a thin call.</>}
              />
              <FigureCell
                figure={<FigReplay />}
                label="The Gap"
                body={<>No-estimate lots where the projected close sits at least 25% under the
                  value floor — the live bid times its room&rsquo;s close multiple, measured
                  nightly on bids that went on to sell.</>}
              />
              <FigureCell
                figure={<FigPools />}
                label="The Sleepers"
                body={<>Verified-fair lots with no printed bid yet, closing inside seven days —
                  fairness measured against the engine&rsquo;s own appraisal, never inferred
                  from a missing signal.</>}
              />
            </CellGrid>
          </section>

          {/* ════ ROOM 3 · THE RECORD ════
              ONE lead figure (`rec`, above): the edge at the hammer, with its
              n, the markets it covers and the years. All-in is the labelled
              secondary. Each chart's head says the set it draws (the charts
              cover every flag that sold; the lead counts only houses that
              also publish what did not sell). */}
          {backtest && rec && (
            <div id="record" className="ray-band vd-room vd-record">
              <section className="rail ray-enter" style={{ '--enter-delay': '60ms' } as React.CSSProperties}>
                <div className="lx-sec-head">
                  <div>
                    <h2 className="lx-h2">The record</h2>
                    <p className="lx-sec-note">
                      Every flag replayed against what its lot went on to do, beside the unflagged lots in the same replay
                      {rec.scope ? <> · {rec.scope}</> : null}.
                    </p>
                  </div>
                  <Link href="/receipts" className="lx-pill lx-pill--sm">The full record</Link>
                </div>
                <div className="lx-stats vd-record-stats">
                  <div className="lx-stat lx-stat--lead">
                    <span className="lx-stat-k">The edge {rec.ham ? 'at the hammer' : 'all-in'}</span>
                    <span className={`lx-stat-v${rec.edge > 0 ? ' is-good' : rec.edge < 0 ? ' is-bad' : ''}`}>{ptsText(rec.edge)}</span>
                    <span className="lx-stat-s">
                      flagged {fmtSignedPct(rec.f)} against unflagged {fmtSignedPct(rec.u)}, median {rec.ham ? 'hammer' : 'all-in price'} vs estimate
                      · n&nbsp;=&nbsp;{backtest.flagged.n.toLocaleString()} flagged, {backtest.unflagged.n.toLocaleString()} unflagged
                      {rec.scope ? <> · {rec.scope}</> : null}
                    </span>
                  </div>
                  {rec.ham && (
                    <div className="lx-stat">
                      <span className="lx-stat-k">The edge all-in</span>
                      <span className="lx-stat-v">{ptsText(rec.allInEdge)}</span>
                      <span className="lx-stat-s">buyer&rsquo;s premium included: flagged {fmtSignedPct(backtest.flagged.medianPerfPct)}, unflagged {fmtSignedPct(backtest.unflagged.medianPerfPct)}</span>
                    </div>
                  )}
                  <div className="lx-stat">
                    <span className="lx-stat-k">Beat the high estimate</span>
                    <span className="lx-stat-v">{Math.round(backtest.flagged.hammerBeatPct ?? backtest.flagged.beatHighPct)}%</span>
                    <span className="lx-stat-s">
                      {backtest.flagged.hammerBeatPct != null
                        ? <>of flagged lots, at the hammer · {backtest.unflagged.hammerBeatPct ?? backtest.unflagged.beatHighPct}% of unflagged</>
                        : <>of flagged lots, all-in · {backtest.unflagged.beatHighPct}% of unflagged</>}
                    </span>
                  </div>
                  {backtest.flagged.failToSellPct != null && backtest.above.failToSellPct != null ? (
                    <div className="lx-stat">
                      <span className="lx-stat-k">Failed to sell</span>
                      <span className="lx-stat-v">{backtest.flagged.failToSellPct.toFixed(1)}%</span>
                      <span className="lx-stat-s">of flagged lots · {backtest.above.failToSellPct}% of lots called &ldquo;above market&rdquo;</span>
                    </div>
                  ) : (
                    <div className="lx-stat">
                      <span className="lx-stat-k">&ldquo;Above market&rdquo; calls</span>
                      <span className="lx-stat-v">{fmtSignedPct(backtest.above.medianPerfPct)}</span>
                      <span className="lx-stat-s">all-in vs estimate: under both groups, so the ordering holds</span>
                    </div>
                  )}
                </div>
              </section>

              <RecordByYear backtest={backtest} />

              <OutcomeDistribution backtest={backtest} />

              {/* the record's fine print, led by the low */}
              <section className="rail ray-enter vd-honesty">
                {worstYear && (
                  <div className="vd-honesty-row">
                    <span>Worst flagged year since 2000</span>
                    <span><b>{worstYear.year}</b> <span className={toneOf(worstYear.flaggedMedianPct!) === 'up' ? 'vd-honesty-up' : 'vd-honesty-down'}>{fmtSignedPct(worstYear.flaggedMedianPct!)}</span> all-in · {worstYear.nFlagged.toLocaleString()} flags</span>
                  </div>
                )}
                {ytd && (
                  <div className="vd-honesty-row">
                    <span>{ytd.year} to date</span>
                    <span>flagged <span className={toneOf(ytd.flaggedMedianPct!) === 'up' ? 'vd-honesty-up' : 'vd-honesty-down'}>{fmtSignedPct(ytd.flaggedMedianPct!)}</span> against unflagged {fmtSignedPct(ytd.unflaggedMedianPct!)}, all-in · n&nbsp;{ytd.nFlagged.toLocaleString()}</span>
                  </div>
                )}
                {tiers?.main && tiers?.fallback && (
                  <div className="vd-honesty-row">
                    <span>Both arms of the engine carry the edge</span>
                    <span>main {fmtSignedPct(tiers.main.medianPerfPct)} (n&nbsp;{tiers.main.n.toLocaleString()}) · fallback {fmtSignedPct(tiers.fallback.medianPerfPct)} (n&nbsp;{tiers.fallback.n.toLocaleString()})</span>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* ════ ROOM 4 · THE SETTLED TAPE ════
              (REDUCE AUDIT Aug 25 2026, Collin's call: /value is ONLY the
              value engine's metrics and data. The odds-ladder room and the
              conditions room were cut here — the calibration curve renders
              on /analytics under "The engine's record", and house
              calibration + the calendar are /analytics rooms outright.) */}

          {/* settled tape — calls logged before the hammer, then graded (the
              forward ledger; no corpus, no sentinel — page-stats.json) */}
          <section id="tape" className="rail ray-enter vd-room ns-plate vd-sec">
              {/* THE FLAGS, GRADED — the live answer to "did the last flags
                  beat the estimate?", lot by lot (hammer basis, graded on the
                  last value served before the sale; counts = the window) */}
              {flagGraded && (
                <div id="graded" className="vd-room vd-tape-block">
                  <div className="lx-sec-head vd-sub-head">
                    <div>
                      <h2 className="lx-h3">The Flags, graded</h2>
                      <p className="lx-sec-note">
                        {flagGraded.n > 0
                          ? <>{flagGraded.hits} of {flagGraded.n} {flagGraded.n === 1 ? 'flag' : 'flags'} hammered above the high estimate in the last {flagGraded.days} days. Each is graded on the last value served before its sale.</>
                          : <>Graded nightly on the last value served before the sale.</>}
                      </p>
                    </div>
                  </div>
                  {flagGraded.rows.length > 0 ? flagGraded.rows.map(r => {
                    const delta = r.ham > 0 && r.top > 0 ? Math.round((r.ham / r.top - 1) * 100) : null;
                    return (
                      <Link key={r.id} href={`/lot/${encodeURIComponent(r.id)}`} className="vd-tape-row">
                        <span style={{ minWidth: 0 }}>
                          <span className="vd-tape-title">{r.t ? craftTitle(r.t) : r.id}</span>
                          <span className="vd-tape-maker">{r.a ? (ARTIST_LABEL[r.a] || r.a) : ''}{r.h ? `${r.a ? ' · ' : ''}${r.h}` : ''}</span>
                        </span>
                        <span className="vd-tape-cells">
                          <span className="vd-tape-real">{r.ham > 0 ? <>hammer {fmtFace(r.ham)}</> : <>bought in</>}{r.sd ? ` · ${formatDate(r.sd)}` : ''}</span>
                          <span className="vd-tape-vs">
                            high estimate {fmtFace(r.top)} · {r.ham > 0 && delta != null
                              ? <><span data-tone={r.hit ? 'up' : 'down'}>{fmtSignedPct(delta)}</span> {r.hit ? 'beat it' : 'short of it'}</>
                              : <span data-tone="down">a counted miss</span>}
                          </span>
                        </span>
                      </Link>
                    );
                  }) : (
                    <p className="vd-tape-none">
                      No {activeLabel === 'collectible' ? '' : `${activeLabel} `}flag has settled in the last {flagGraded.days} days. Each one grades here the night its lot hammers.
                    </p>
                  )}
                  {flagGraded.rows.length > 0 && (
                    <p className="lx-figure-cap">
                      {flagGraded.n > flagGraded.rows.length ? <>The {flagGraded.rows.length} newest of {flagGraded.n} graded. </> : null}Hammer basis. The high estimate is the house-adjusted top the odds are fit to. A bought-in lot is a miss.
                    </p>
                  )}
                </div>
              )}
              <div className="lx-sec-head vd-sub-head">
                <div>
                  <h2 className="lx-h3">Settled calls</h2>
                  <p className="lx-sec-note">
                    Comps calls and bid projections, logged before the hammer and graded at it: green landed within 30% of the price paid, red missed by more.
                  </p>
                </div>
                <Link href="/receipts" className="lx-pill lx-pill--sm">The full record</Link>
              </div>
              {settled === null ? (
                <div aria-hidden>
                  {Array.from({ length: 3 }, (_, i) => <div key={i} className="vd-tape-ghost" />)}
                </div>
              ) : settled.length > 0 ? (
                /* one row per LOT (Oct 9 r6): a lot the tape called twice (its
                   comps read and its bid projection) printed twice, back to
                   back — every call stays, stacked under the one realized price */
                settledByLot.map(({ id, calls }) => {
                  const s0 = calls.find(c => c.t) || calls[0];
                  return (
                    <Link key={id} href={`/lot/${encodeURIComponent(id)}`} className="vd-tape-row">
                      <span style={{ minWidth: 0 }}>
                        <span className="vd-tape-title">{s0.t ? craftTitle(s0.t) : s0.h ? `${s0.h} lot (title not on file)` : 'Untitled lot'}</span>
                        <span className="vd-tape-maker">{s0.a ? (ARTIST_LABEL[s0.a] || s0.a) : ''}{s0.h ? ` · ${s0.h}` : ''}</span>
                      </span>
                      <span className="vd-tape-cells">
                        <span className="vd-tape-real">sold for {formatPrice(s0.r)} all-in{s0.sd ? ` · ${formatDate(s0.sd)}` : ''}</span>
                        {calls.map(s => {
                          const delta = s.p > 0 ? Math.round((s.r / s.p - 1) * 100) : null;
                          const kind = ({ card: 'comps call', vsbid: 'bid projection', gap: 'gap call', quiet: 'sleeper appraisal' } as Record<string, string>)[s.k] || s.k;
                          return (
                            <span key={s.k} className="vd-tape-vs">
                              {kind} {formatPrice(s.p)}
                              {delta != null && <> · <span data-tone={Math.abs(delta) <= 30 ? 'up' : 'down'}>{fmtSignedPct(delta)}</span> vs the call</>}
                            </span>
                          );
                        })}
                      </span>
                    </Link>
                  );
                })
              ) : (
                <p className="vd-tape-none">
                  No {activeLabel} calls have hammered yet this cycle. The tape fills as the board settles.
                </p>
              )}
            </section>

          {/* ════ ROOM 5 · THE CLOSER: how a read is made, and the record's
              one lead figure again (the same `rec` the band prints). ════ */}
          <section id="engine" className="rail ray-enter vd-room ns-plate vd-sec">
            <div className="lx-card vd-closer">
              <h2 className="lx-h2">Every flag here earned its ink.</h2>
              <p className="lx-lede">
                A read is comps, not opinion: same maker, same form, size-banded;
                medians, never means. Each vertical carries its own gate (a jersey
                only comps that player&rsquo;s jerseys; a Daytona only same-reference,
                same-metal Daytonas), and where the data can&rsquo;t carry a call, the
                engine abstains rather than guesses.
              </p>
              {backtest && rec && backtest.flagged.n > 500 && (
                <p className="vd-closer-rec">
                  <b>{backtest.flagged.n.toLocaleString()}</b> flags replayed{rec.scope ? <> ({rec.scope})</> : null}:
                  {' '}the edge {rec.ham ? 'at the hammer' : 'all-in'} is <b className={rec.edge > 0 ? 'is-good' : rec.edge < 0 ? 'is-bad' : undefined}>{ptsText(rec.edge)}</b> over unflagged lots
                  {rec.ham ? <>, {ptsText(rec.allInEdge)} all-in</> : null}.
                </p>
              )}
              <Link href="/blog/how-we-built-the-pricing-engine" className="lx-pill">
                Read how it&rsquo;s built
              </Link>
            </div>
          </section>

          </>)}

          {modalLot && !partial && (
            <ComparableModal
              lot={modalLot}
              allLots={marketLots}
              onClose={() => setModalLot(null)}
              saved={isSaved(modalLot.id)}
              onToggleSave={id => toggle(id, modalLot)}
            />
          )}
        </RayEntrance>
  );
  if (snap) return body;

  return (
    <div className="ray-mobnav-pad terminal-shell" style={{
      fontFamily: 'var(--font-sans), sans-serif',
    }}>
      {/* __html, not a text child: this CSS carries '<'/'>' characters (and
          SSR entity-escapes text children of raw-text elements) — a
          guaranteed hydration mismatch otherwise. RecordBand's pattern. */}
      <style dangerouslySetInnerHTML={{ __html: `
        /* ════ THE DESK — page skin (the one-shot pass, Nov 30 2026).
           Built from the shared layer (app/lectr-system.css: lx-h1/h2/h3,
           lx-stat, lx-sec-head, lx-pill, lx-chip, lx-card, lx-figure,
           lx-note). Only what the page alone needs lives here. ════ */

        /* the shared roles are declared on :root, so a scope that re-points
           the colour tokens (the shell, the record band) must re-resolve them */
        .terminal-shell, .vd-record {
          --lx-ground: var(--color-bg);
          --lx-raised: var(--color-bg-elevated, var(--color-bg));
          --lx-ink: var(--color-fg);
          --lx-ink-2: var(--color-text-secondary);
          --lx-ink-3: var(--color-text-muted);
          --lx-line: var(--hairline, rgba(28, 25, 23, 0.10));
          --lx-good: var(--color-up);
          --lx-bad: var(--color-down-text, var(--color-down));
        }
        .vd-record { --lx-ground: var(--paper); --lx-raised: var(--paper); }

        /* ── rhythm: one gap between sections, one head ── */
        .vd-room { scroll-margin-top: 76px; }
        .vd-top { padding-top: var(--s-5); }
        .vd-narrow { padding-top: var(--s-5); }
        .vd-callsec { padding-top: var(--s-4); }
        .vd-flags { padding-block: var(--s-6) var(--s-7); }
        .vd-sec { padding-block: var(--s-7); }
        .vd-annex.vd-sec { padding-block: var(--s-7); }
        @media (max-width: 640px) {
          .vd-top { padding-top: var(--s-4); }
          .vd-narrow { padding-top: var(--s-4); }
          .vd-flags { padding-block: var(--s-5) var(--s-6); }
          .vd-sec, .vd-annex.vd-sec { padding-block: var(--s-6); }
        }

        /* ── ROOM 1 · the first screen ── */
        .vd-cockpit { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--s-5) 40px; }
        .vd-h1 { max-width: 15ch; }
        .vd-lede { margin-top: var(--s-4); }
        @media (min-width: 900px) {
          .vd-cockpit { grid-template-columns: minmax(0, 7fr) minmax(0, 5fr); align-items: center; }
          .vd-cockpit-main { grid-column: 1; }
          .vd-cockpit-pulse { grid-column: 2; }
          .vd-dials-wrap { grid-column: 1 / -1; }
        }
        @media (max-width: 640px) {
          .vd-h1 { font-size: 34px; }
          .vd-lede { font-size: 15px; margin-top: var(--s-3); }
        }
        /* the stat strip: six cells across, hairline above */
        .vd-stats { border-top: 1px solid var(--lx-line); padding-top: var(--s-5); grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); }
        .vd-stats .lx-stat-v { white-space: nowrap; overflow-wrap: normal; }
        @media (max-width: 899px) {
          .vd-stats { grid-template-columns: repeat(3, minmax(0, 1fr)); }
        }
        /* phones: the four cells that answer the page's question; the two the
           lanes below repeat (the gap and sleepers count, coverage) stand down */
        @media (max-width: 640px) {
          .vd-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); padding-top: var(--s-4); gap: var(--s-4); }
          .vd-stats .lx-stat[data-k="lanes"], .vd-stats .lx-stat[data-k="coverage"] { display: none; }
          .vd-stats .lx-stat-v { font-size: 22px; }
          .vd-cockpit-pulse { display: none; }
        }
        /* the pulse panel — the room's only surfaced panel */
        .vd-pulse {
          background: var(--surface-well, #0d0f11);
          border: 1px solid var(--lx-line);
          border-radius: var(--r-card);
          padding: var(--s-4) 18px 14px;
        }
        .vd-pulse-head { margin-bottom: 10px; }
        .vd-pulse-read { display: flex; align-items: center; gap: 14px; margin-top: 10px; min-height: 30px; }
        .vd-pulse-fig {
          font-family: var(--font-mono), monospace; font-size: 20px; font-weight: 600;
          font-variant-numeric: tabular-nums; letter-spacing: -0.01em; color: var(--color-fg);
          flex: none;
        }
        .vd-pulse-fig[data-tone="up"] { color: var(--color-up); }
        .vd-pulse-fig[data-tone="down"] { color: var(--color-down-text); }
        .vd-pulse-beam { flex: 1 1 170px; min-width: 110px; max-width: 240px; }
        .vd-pulse-read b { font-weight: 600; }
        .vd-pulse-sub { font-size: 12.5px; color: var(--color-text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

        /* ── TODAY'S CALL, compact ── */
        .vd-call { display: grid; grid-template-columns: 168px minmax(0, 1fr); gap: var(--s-5); align-items: start; }
        .vd-call:not(:has(.vd-call-img)) { grid-template-columns: minmax(0, 1fr); }
        .vd-call-img {
          display: block; position: relative; width: 100%; aspect-ratio: 1 / 1;
          border-radius: var(--r-ctl); overflow: hidden; background: rgba(28, 25, 23, 0.04);
        }
        .vd-call-img img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
        .vd-call-main { min-width: 0; display: flex; flex-direction: column; gap: var(--s-3); }
        .vd-call-title {
          margin: 0; font-size: var(--t-sub); font-weight: 400; letter-spacing: -0.01em; line-height: 1.3; color: var(--lx-ink);
          display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
        }
        .vd-call-gap { margin: 0; display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; }
        .vd-call-gap b {
          font-size: 44px; font-weight: var(--w-display); letter-spacing: -0.03em; line-height: 1;
          color: var(--lx-good); font-variant-numeric: tabular-nums;
        }
        .vd-call-gap span { font-size: var(--t-ui); color: var(--lx-ink-2); max-width: 44ch; }
        .vd-call-facts { margin: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--s-3) var(--s-5); padding-top: var(--s-3); border-top: 1px solid var(--lx-line); }
        .vd-call-facts > div { min-width: 0; }
        .vd-call-facts dt { font-size: var(--t-cap); color: var(--lx-ink-3); margin-bottom: 3px; }
        .vd-call-facts dd { margin: 0; font-family: var(--font-mono), monospace; font-size: var(--t-data); color: var(--lx-ink); font-variant-numeric: tabular-nums; }
        .vd-call-facts dd i { font-style: normal; font-family: var(--font-sans), sans-serif; font-size: var(--t-cap); color: var(--lx-ink-3); }
        .vd-call-ctas { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-2); margin-top: var(--s-1); }
        .vd-call-ctas .lx-chip { min-height: 40px; padding: 0 16px; }
        @media (max-width: 640px) {
          .vd-call { grid-template-columns: 76px minmax(0, 1fr); gap: var(--s-3) var(--s-4); }
          .vd-call-main { display: contents; }
          .vd-call-img { grid-row: 1 / span 2; align-self: start; }
          .vd-call:has(.vd-call-img) .vd-call-main > .lx-kicker { grid-column: 2; }
          .vd-call:has(.vd-call-img) .vd-call-title { grid-column: 2; }
          .vd-call-title { font-size: 16px; }
          .vd-call-gap, .vd-call-facts, .vd-call-ctas { grid-column: 1 / -1; }
          .vd-call-gap b { font-size: 34px; }
          .vd-call-facts { grid-template-columns: 1fr; gap: 0; padding-top: 0; border-top: 0; }
          .vd-call-facts > div { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; padding: 9px 0; border-top: 1px solid var(--lx-line); }
          .vd-call-facts dt { margin: 0; flex: none; }
          .vd-call-facts dd { text-align: right; }
          .vd-call-ctas .lx-pill--ink { flex: 1 1 100%; }
          .vd-call-ctas .lx-pill:not(.lx-pill--ink) { flex: 1 1 0; }
          .vd-call-ctas .lx-chip { min-height: 44px; }
        }

        /* ── the lane head (system section head; the panel under it carries the rule) ── */
        .vd-lane-head { border-bottom: 0; padding-bottom: 0; margin-bottom: var(--s-4); align-items: flex-end; }
        .vd-lane-name { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; }
        .vd-lane-count {
          font-family: var(--font-mono), monospace; font-size: var(--t-ui); font-weight: 400;
          letter-spacing: 0; color: var(--lx-ink-3); font-variant-numeric: tabular-nums;
        }
        .vd-lane-tools { display: flex; align-items: center; gap: var(--s-2); flex-wrap: wrap; }
        .vd-sort { display: inline-flex; gap: 6px; flex-wrap: wrap; }
        .vd-lane-help { margin: 0 0 var(--s-4); max-width: 72ch; }
        @media (max-width: 640px) {
          .vd-lane-tools .lx-chip { min-height: 40px; padding: 0 14px; }
        }
        /* the sub-heads inside a section (the graded flags, the settled calls) */
        .vd-sub-head { align-items: flex-end; }
        .vd-tape-block { margin-bottom: var(--s-7); }

        /* ── a market with none of its own: the note and the way out ── */
        .vd-cross { display: flex; align-items: center; gap: var(--s-3); flex-wrap: wrap; margin-bottom: var(--s-4); }
        .vd-cross .lx-note { flex: 1 1 320px; }

        /* ── ROOM 2 · the Flags board ── */
        .ray-value-row {
          display: grid;
          grid-template-columns: 44px minmax(0, 1fr);
          gap: 0 12px;
          align-items: center;
          width: 100%;
          min-height: 56px;
          padding: 12px 16px;
          background: transparent;
          border: none;
          border-bottom: 1px solid var(--color-border);
          text-align: left;
          font-family: var(--font-sans), sans-serif;
          color: var(--color-fg);
          cursor: pointer;
          transition: background var(--duration-fast) var(--ease-signature);
        }
        .ray-value-rowwrap:last-child .ray-value-row { border-bottom: none; }
        .ray-value-row:hover { background: var(--color-hover-item); }
        .ray-value-row:active { background: var(--color-hover-item); }
        .ray-value-row-thumb {
          width: 44px; height: 44px; border-radius: 6px; overflow: hidden;
          background: var(--color-bg-elevated);
          display: flex; align-items: center; justify-content: center; flex-shrink: 0;
        }
        .ray-value-row-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
        .vd-thumb-letter { font-family: var(--font-sans), sans-serif; font-weight: 400; font-size: 17px; line-height: 1; color: var(--color-text-muted); }
        .vd-row-main { min-width: 0; display: block; }
        .ray-value-row-maker { font-size: var(--t-body); font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .ray-value-row-title { font-size: var(--t-cap); font-weight: 400; color: var(--color-text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px; }
        .vd-row-max { display: block; margin-top: 2px; font-size: var(--t-cap); color: var(--color-text-secondary); }
        .vd-row-mobtitle, .vd-row-mobline { display: none; }
        .ray-value-head { display: none; }
        .ray-value-cell { display: none; }
        /* phones: the title, then ONE line (the gap in words, the estimate, the close) */
        @media (max-width: 899px) {
          .ray-value-row .ray-value-row-maker, .ray-value-row .ray-value-row-title { display: none !important; }
          .vd-row-mobtitle {
            display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
            font-size: var(--t-body); font-weight: 500; line-height: 1.35; color: var(--color-fg);
          }
          .vd-row-mobline { display: block; margin-top: 4px; font-size: var(--t-cap); line-height: 1.45; color: var(--color-text-muted); font-variant-numeric: tabular-nums; }
          .vd-row-mobline b { font-weight: 600; color: var(--color-up); }
        }
        /* the label tail rides the maker line where the line has room */
        @media (max-width: 899px) { .vd-label-tail { display: none !important; } .ray-value-leader { display: none; } }
        /* desktop ledger (≥900px): thumb · lot · GAP · estimate · comps median · odds · closes */
        @media (min-width: 900px) {
          .ray-value-row,
          .ray-value-head {
            grid-template-columns: 56px minmax(0, 1fr) 112px 118px 96px 56px 148px;
            gap: 0 16px;
          }
          .ray-value-row-thumb { width: 56px; }
          .ray-value-head {
            display: grid;
            align-items: baseline;
            width: 100%;
            padding: 12px 42px 10px 16px;
            border-bottom: 1px solid var(--color-border);
          }
          .ray-value-head .kicker { font-size: var(--t-cap); letter-spacing: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
          .ray-value-cell {
            display: block;
            font-family: var(--font-mono), monospace;
            font-size: var(--t-data);
            letter-spacing: -0.01em;
            font-variant-numeric: tabular-nums;
            color: var(--color-text-secondary);
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            min-width: 0;
          }
          .ray-value-cell-num { text-align: right; }
          .ray-value-cell-est { color: var(--color-fg); }
          /* the gap LEADS: the row's largest figure, green, with its words */
          .vd-gapcell b { display: block; font-size: 15px; font-weight: 600; line-height: 1.2; color: var(--color-up); }
          .vd-gapcell i { display: block; margin-top: 2px; font-style: normal; font-family: var(--font-sans), sans-serif; font-size: 11.5px; letter-spacing: 0; color: var(--color-text-muted); }
          /* the close: the day or the clock in full (it clipped at "6:16 AM · in"), the house under it */
          .vd-closecell { white-space: normal; overflow: visible; }
          .vd-closecell b { display: block; font-weight: 400; color: var(--color-fg); white-space: nowrap; }
          .vd-closecell i { display: block; margin-top: 2px; font-style: normal; font-family: var(--font-sans), sans-serif; font-size: 11.5px; letter-spacing: 0; color: var(--color-text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        }
        /* row save affordance — sibling of the row button, floated right */
        .ray-value-rowwrap { position: relative; }
        .ray-value-rowwrap .ray-value-row { padding-right: 52px; }
        .ray-value-save {
          position: absolute; top: 50%; right: 4px; transform: translateY(-50%);
          width: 44px; height: 44px;
          display: flex; align-items: center; justify-content: center;
          background: none; border: none; border-radius: 100px;
          cursor: pointer; padding: 0; z-index: 2;
          opacity: 0.55;
          transition: opacity var(--duration-fast) var(--ease-signature);
        }
        .ray-value-save:hover, .ray-value-save:focus-visible,
        .ray-value-save[data-saved="true"] { opacity: 1; }
        .ray-value-save:active .ray-value-save-glyph { transform: scale(0.92); }
        .ray-value-save-glyph {
          width: 26px; height: 26px; display: flex; align-items: center;
          justify-content: center; border-radius: 100px;
          background: var(--color-bg-elevated);
        }
        .ray-value-save[data-saved="true"] .ray-value-save-glyph { background: var(--color-fg); }
        @media (min-width: 900px) {
          .ray-value-rowwrap .ray-value-row { padding-right: 42px; }
          .ray-value-save { width: 30px; height: 30px; right: 6px; }
        }
        .ray-value-conf { font-size: 10px; letter-spacing: 0.5px; color: var(--color-text-faint); white-space: nowrap; }
        /* row-hover leader line — collapses to zero so it never shifts rest */
        .ray-value-leader {
          grid-column: 1 / -1;
          overflow: hidden;
          max-height: 0;
          opacity: 0;
          font-size: var(--t-cap);
          color: var(--color-text-muted);
          font-variant-numeric: tabular-nums;
          transition: max-height var(--duration-fast) var(--ease-signature),
                      opacity var(--duration-fast) var(--ease-signature),
                      margin-top var(--duration-fast) var(--ease-signature);
        }
        @media (hover: hover) and (min-width: 900px) {
          .ray-value-row:hover .ray-value-leader,
          .ray-value-row:focus-visible .ray-value-leader {
            max-height: 40px;
            opacity: 1;
            margin-top: 6px;
          }
        }
        .ray-value-leader b { color: var(--color-fg); font-weight: 600; }
        .ray-value-leader .up { color: var(--color-up); font-weight: 600; }
        .vd-more { display: flex; justify-content: center; margin-top: var(--s-5); }

        /* ── the empty board ── */
        .vd-empty { padding: var(--s-6) var(--s-5); text-align: center; }
        .vd-empty p { font-size: var(--t-body); line-height: 1.5; color: var(--color-text-secondary); max-width: 560px; margin: 0 auto var(--s-4); }
        .vd-empty-links { display: flex; flex-wrap: wrap; gap: var(--s-2); justify-content: center; }

        /* ── the lane ledger panels (the Gap, the Sleepers): the Flags board's grammar ──
           overflow: clip, not hidden — clip keeps the radius crop without
           becoming a scroll container, so the sticky column heads can stick */
        .vd-lane-panel { overflow: clip; }
        .vd-lane-cols {
          display: none;
          align-items: baseline;
          padding: 12px 16px 10px;
          border-bottom: 1px solid var(--color-border);
        }
        .vd-lane-cols .kicker { font-size: var(--t-cap); letter-spacing: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .vd-lane-row {
          display: grid;
          gap: 12px;
          align-items: center;
          width: 100%;
          padding: 12px 16px;
          color: inherit; text-decoration: none;
          min-height: 56px;
          cursor: pointer;
          transition: background var(--duration-fast) var(--ease-signature);
        }
        .vd-lane-row:hover { background: var(--color-hover-item); }
        .vd-cell {
          display: none;
          font-family: var(--font-mono), monospace;
          font-size: var(--t-data);
          letter-spacing: -0.01em;
          font-variant-numeric: tabular-nums;
          color: var(--color-text-secondary);
          white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
          text-align: right; min-width: 0;
        }
        .vd-cell-strong { color: var(--color-fg); font-weight: 600; }
        .vd-lane-mob {
          text-align: right; font-variant-numeric: tabular-nums;
          font-size: var(--t-cap); color: var(--color-text-muted);
          white-space: nowrap;
        }
        .vd-lane-mob .vd-cell-strong { font-family: var(--font-mono), monospace; font-size: var(--t-data); }
        .vd-gap-grid { grid-template-columns: 44px minmax(0, 1fr) auto; }
        .vd-slp-grid { grid-template-columns: 44px minmax(0, 1fr) auto; }
        .vd-lane-row .ray-value-row-thumb { width: 44px; }
        @media (min-width: 900px) {
          .vd-gap-grid { grid-template-columns: 56px minmax(0, 1fr) 96px 170px 90px 110px; gap: 16px; }
          .vd-slp-grid { grid-template-columns: 56px minmax(0, 1fr) 100px 100px 150px 110px; gap: 16px; }
          .vd-lane-row .ray-value-row-thumb { width: 56px; }
          .vd-lane-cols { display: grid; }
          .vd-cell { display: block; }
          .vd-lane-mob { display: none; }
        }
        .vd-lane-empty { font-size: var(--t-ui); line-height: 1.5; color: var(--color-text-secondary); margin: 0; padding: var(--s-5) var(--s-4); max-width: 90ch; }
        /* phones: the WORK first in ink, its maker on the muted line */
        @media (max-width: 899px) {
          .vd-lane-row > span:nth-child(2) { display: flex !important; flex-direction: column; }
          .vd-lane-row .ray-value-row-title { order: -1; font-size: var(--t-body); font-weight: 500; color: var(--color-fg); margin-top: 0; }
          .vd-lane-row .ray-value-row-maker { font-size: var(--t-cap); font-weight: 400; color: var(--color-text-muted); }
        }
        /* doubled selector outguns the global '.ray-value-row-maker span'
           display:block descendant rule — the tag must stay an inline chip */
        .vd-lane-tag.vd-lane-tag {
          display: inline-block; margin-left: 8px; padding: 1px 7px;
          font-family: var(--font-sans), sans-serif; font-size: 11px; font-weight: 400;
          letter-spacing: 0; color: var(--color-text-muted);
          border: 1px solid var(--color-border); border-radius: 100px;
          vertical-align: 1px;
        }
        .vd-forming-toggle {
          display: block; width: 100%; text-align: left;
          background: none; border: none; cursor: pointer;
          padding: 12px 16px; min-height: 44px;
          border-bottom: 1px solid var(--color-border);
          font-family: var(--font-sans), sans-serif; font-size: var(--t-cap);
          letter-spacing: 0; color: var(--color-text-muted);
          transition: color var(--duration-fast) var(--ease-signature);
        }
        .vd-forming-toggle:last-child { border-bottom: 0; }
        .vd-forming-toggle:hover { color: var(--color-fg); }
        /* the lane's record line, under its panel */
        .vd-annex-meter {
          margin-top: var(--s-3);
          font-size: var(--t-cap); line-height: 1.5; letter-spacing: 0;
          color: var(--color-text-muted);
          font-variant-numeric: tabular-nums;
          max-width: 90ch;
        }

        /* ── STICKY COLUMN HEADS — the ledger keeps its map while you read ── */
        @media (min-width: 900px) {
          .ray-value-head, .vd-lane-cols {
            position: sticky; top: 54px; z-index: 20;
            background: color-mix(in srgb, var(--surface-mix, #0b0c0e) 90%, transparent);
            backdrop-filter: blur(14px);
          }
        }

        /* ── INPUT CRAFT — a real focus ring on every walked row ── */
        .ray-value-row:focus-visible, .vd-lane-row:focus-visible {
          outline: 1.5px solid color-mix(in srgb, var(--color-fg) 70%, transparent);
          outline-offset: -1.5px;
          background: var(--color-hover-item);
        }

        /* ── cell micro-instruments — the number is the statement, the
           track is its shape (2px, neutral ink) ── */
        .vd-cell-track {
          display: block; height: 2px; margin-top: 5px;
          background: var(--lw-08, rgba(255, 255, 255, 0.08)); border-radius: 2px;
          position: relative; overflow: visible;
        }
        .vd-cell-track > span:not(.vd-track-dot) {
          display: block; height: 100%; border-radius: 2px;
          background: var(--lw-45, rgba(255, 255, 255, 0.45));
          margin-left: auto; /* right-aligned cells fill from the right */
        }
        .vd-track-up > span:not(.vd-track-dot) { background: var(--color-up); opacity: 0.7; }
        .vd-track-witness::before {
          content: ''; position: absolute; top: -3px; bottom: -3px;
          left: 45.45%; width: 1px; background: var(--lw-28, rgba(255, 255, 255, 0.28));
        }
        .vd-track-dot {
          position: absolute; top: 50%; width: 5px; height: 5px;
          border-radius: 100px; background: var(--color-fg);
          transform: translate(-50%, -50%);
        }

        /* ── INLINE INTERROGATION — the row's whole case, opened in place ── */
        .vd-lane-item { border-bottom: 1px solid var(--color-border); }
        .vd-lane-item:last-child { border-bottom: none; }
        .vd-lane-item[data-open] > .vd-lane-row { background: var(--color-hover-item); }
        .vd-lane-detail {
          display: grid; grid-template-rows: 0fr;
          transition: grid-template-rows 340ms var(--ease-signature);
        }
        .vd-lane-item[data-open] .vd-lane-detail { grid-template-rows: 1fr; }
        /* visibility keeps the collapsed detail's link/save OUT of the tab
           order and away from screen readers; the 340ms delay lets the
           collapse animation finish before the content vanishes */
        .vd-lane-detail-in { overflow: hidden; min-height: 0; visibility: hidden; transition: visibility 0s 340ms; }
        .vd-lane-item[data-open] .vd-lane-detail-in { visibility: visible; transition: visibility 0s; }
        .vd-lane-item[data-open] .vd-lane-detail-in {
          border-top: 1px solid var(--color-hair, rgba(255,255,255,0.06));
        }
        .vd-detail-lead {
          margin: 0; padding: var(--s-4) var(--s-4) 0;
          font-size: var(--t-ui); line-height: 1.5; color: var(--color-text-secondary);
        }
        .vd-detail-lead b { color: var(--color-fg); font-weight: 600; font-variant-numeric: tabular-nums; }
        .vd-detail-grid {
          display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
          gap: 12px 26px; padding: 12px var(--s-4) 0;
        }
        .vd-detail-grid .kicker { font-size: var(--t-cap); font-weight: 400; letter-spacing: 0; text-transform: none; }
        .vd-detail-grid p { margin: 4px 0 0; font-size: var(--t-cap); color: var(--color-text-secondary); line-height: 1.5; }
        .vd-curve { position: relative; padding: var(--s-4) var(--s-4) 0; }
        .vd-curve-rail {
          display: block; position: relative; height: 2px;
          background: var(--lw-10, rgba(255, 255, 255, 0.10)); border-radius: 2px;
        }
        .vd-curve-wire {
          position: absolute; left: 0; top: 0; bottom: 0;
          background: var(--lw-26, rgba(255, 255, 255, 0.26)); border-radius: 2px;
        }
        .vd-curve-dot {
          position: absolute; top: 50%; width: 7px; height: 7px;
          border-radius: 100px; background: var(--color-fg);
          transform: translate(-50%, -50%);
          box-shadow: 0 0 0 3px var(--lw-08, rgba(255, 255, 255, 0.08));
        }
        .vd-curve-labels {
          position: relative; display: flex; justify-content: space-between;
          margin-top: 6px;
          font-family: var(--font-mono), monospace; font-size: 11px;
          letter-spacing: 0; color: var(--color-text-muted);
        }
        .vd-curve-read {
          display: block; margin-top: 8px;
          font-size: var(--t-cap);
          color: var(--color-text-secondary); font-variant-numeric: tabular-nums;
        }
        .vd-detail-actions {
          display: flex; align-items: center; gap: var(--s-2);
          padding: 14px var(--s-4) var(--s-4); flex-wrap: wrap;
        }
        .vd-detail-save[aria-pressed="true"] { background: var(--lx-ink); color: var(--lx-ground); border-color: transparent; }

        /* ── THE GLOSSARY — dotted terms that explain themselves ── */
        .vd-term {
          position: relative;
          border-bottom: 1px dotted var(--color-text-faint);
          cursor: help; outline: none;
        }
        .vd-term:focus-visible { outline: 2px solid var(--color-fg); outline-offset: 2px; border-radius: 2px; }
        .vd-term-tip {
          position: absolute; bottom: calc(100% + 9px); left: 50%;
          transform: translateX(-50%);
          width: max-content; max-width: 260px; white-space: normal;
          background: var(--surface-tip, #101214); border: 1px solid var(--color-border-mid);
          border-radius: 10px; padding: 9px 12px;
          font-family: var(--font-sans), sans-serif;
          font-size: 12px; line-height: 1.55; letter-spacing: 0;
          color: var(--color-text-secondary); text-align: left;
          font-variant-numeric: normal;
          opacity: 0; pointer-events: none; z-index: 30;
          transition: opacity var(--duration-fast) var(--ease-signature);
        }
        .vd-term:hover .vd-term-tip, .vd-term:focus .vd-term-tip { opacity: 1; }

        /* ── how the desk reads — split head over the figure cells. All
           cell chrome lives in globals ("THE CELL SYSTEM"). ── */
        .vd-reads .ns-split { margin-bottom: var(--s-5); }
        .vd-reads .ns-split > div { display: flex; flex-direction: column; gap: 6px; }

        /* ── ROOM 3 · THE RECORD ── the band keeps its ground in light mode
           (the dark vault). In dark mode the same band used to flip to tan
           paper; it is a raised dark surface with a hairline instead (the
           ramp below is the vault's own, from globals). */
        html:not([data-lectr-light]) .terminal-shell .vd-record.ray-band {
          --paper: var(--surface-well, #0d0f11);
          --paper-ink: #F2F1E9;
          --paper-secondary: #CBC9BE;
          --paper-muted: #A3A194;
          --paper-faint: #8C8A7D;
          --paper-line: rgba(242, 241, 233, 0.15);
          --paper-edge: rgba(242, 241, 233, 0.15);
          --paper-up: #57BE87;
          --paper-down: #E0755F;
          --paper-up-text: #63C58D;
          --paper-down-text: #E58D7B;
          --pa-3: rgba(242, 241, 233, 0.3);
        }
        .vd-record { margin-top: var(--s-5); padding-block: var(--s-7); }
        .vd-record .lx-pill { border-color: var(--lx-line); }
        .vd-record .lx-pill:hover { background: color-mix(in srgb, var(--lx-ink) 8%, transparent); }
        .vd-record-stats { grid-template-columns: minmax(0, 1.5fr) repeat(3, minmax(0, 1fr)); }
        @media (max-width: 899px) { .vd-record-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); } .vd-record-stats .lx-stat--lead { grid-column: 1 / -1; } }
        .vd-record-stats .lx-stat--lead .lx-stat-s { max-width: 52ch; }
        .vd-fig { padding-top: var(--s-7); }
        .vd-fig-card { border: 1px solid var(--lx-line); border-radius: var(--r-card); padding: var(--s-5) var(--s-4) var(--s-4); }
        .vd-dist { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 10px; align-items: end; }
        .vd-dist-col { display: grid; gap: 6px; justify-items: center; min-width: 0; }
        .vd-dist-bars { display: flex; align-items: flex-end; gap: 3px; height: 120px; width: 100%; justify-content: center; }
        .vd-dist-bar { width: min(26px, 40%); min-height: 2px; border-radius: var(--r-bar) var(--r-bar) 0 0; }
        .vd-dist-bar-f { background: var(--paper-up, var(--lx-good)); }
        .vd-dist-bar-u { background: var(--pa-3, rgba(28, 23, 18, 0.3)); }
        .vd-dist-pcts { font-family: var(--font-mono), monospace; font-size: 11.5px; color: var(--lx-ink-3); font-variant-numeric: tabular-nums; white-space: nowrap; }
        .vd-dist-pcts b { color: var(--lx-good); font-weight: 600; }
        .vd-dist-label { font-size: 11.5px; color: var(--lx-ink-3); text-align: center; line-height: 1.25; min-height: 2.5em; }
        .vd-dist-legend { display: flex; flex-wrap: wrap; gap: 6px 22px; margin-top: var(--s-3); font-size: var(--t-cap); color: var(--lx-ink-3); }
        .vd-dist-legend > span { white-space: nowrap; }
        .vd-dist-key { display: inline-block; width: 12px; height: 8px; margin-right: 6px; vertical-align: baseline; border-radius: 0; }
        /* phones: a tidy three-by-three grid, every label the same height */
        @media (max-width: 700px) {
          .vd-dist { grid-auto-flow: row; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--s-4) var(--s-2); }
          .vd-dist-bars { height: 64px; }
        }
        /* the record's fine print: label left, figures right; stacks on a phone */
        .vd-honesty { padding-top: var(--s-6); }
        .vd-honesty-row {
          display: flex; align-items: baseline; justify-content: space-between; gap: 6px var(--s-5); flex-wrap: wrap;
          padding: 12px 0; border-top: 1px solid var(--lx-line);
          font-size: var(--t-ui); color: var(--lx-ink-2);
        }
        .vd-honesty-row > span:last-child { font-family: var(--font-mono), monospace; font-size: var(--t-data); font-variant-numeric: tabular-nums; color: var(--lx-ink-3); }
        .vd-honesty-row b { color: var(--lx-ink); font-weight: 600; }
        .vd-honesty-up { color: var(--lx-good); font-weight: 600; }
        .vd-honesty-down { color: var(--lx-bad); font-weight: 600; }

        /* ── ROOM 4 · the settled tape ── */
        .vd-tape-row {
          display: grid;
          grid-template-columns: minmax(0, 1fr) auto;
          gap: 4px 16px;
          align-items: baseline;
          padding: 12px 0;
          border-bottom: 1px solid var(--lx-line);
          color: inherit; text-decoration: none;
          min-height: 56px;
          transition: background var(--duration-fast) var(--ease-signature);
        }
        .vd-tape-row:hover { background: var(--color-hover-item); }
        .vd-tape-title { display: block; font-size: var(--t-body); font-weight: 500; color: var(--lx-ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .vd-tape-maker { display: block; margin-top: 2px; font-size: var(--t-cap); font-weight: 400; color: var(--lx-ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .vd-tape-cells { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
        .vd-tape-real { font-family: var(--font-mono), monospace; font-size: var(--t-data); color: var(--lx-ink); }
        .vd-tape-vs { display: block; margin-top: 2px; font-family: var(--font-mono), monospace; font-size: 12px; color: var(--lx-ink-3); }
        .vd-tape-vs [data-tone="up"] { color: var(--lx-good); font-weight: 600; }
        .vd-tape-vs [data-tone="down"] { color: var(--lx-bad); font-weight: 600; }
        .vd-tape-ghost { height: 56px; border-bottom: 1px solid var(--lx-line); background: var(--lw-02, rgba(255, 255, 255, 0.02)); }
        .vd-tape-none { margin: 0; font-size: var(--t-ui); color: var(--lx-ink-3); }
        @media (max-width: 640px) {
          .vd-tape-row { grid-template-columns: minmax(0, 1fr); }
          .vd-tape-title { white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
          .vd-tape-cells { text-align: left; white-space: normal; }
        }

        /* ── ROOM 5 · the closer: a raised card in both modes (it was tan paper) ── */
        .vd-closer { display: flex; flex-direction: column; align-items: flex-start; gap: var(--s-4); padding: var(--s-6); }
        .vd-closer-rec { margin: 0; font-size: var(--t-ui); line-height: 1.5; color: var(--lx-ink-2); max-width: 70ch; font-variant-numeric: tabular-nums; }
        .vd-closer-rec b { font-weight: 600; color: var(--lx-ink); }
        .vd-closer-rec b.is-good { color: var(--lx-good); }
        .vd-closer-rec b.is-bad { color: var(--lx-bad); }
        @media (max-width: 640px) { .vd-closer { padding: var(--s-5) var(--s-4); } }

        /* ── MOTION WITH INTENT (armed only when motion is welcome) ── */
        @media (prefers-reduced-motion: no-preference) {
          .vd-breathe { animation: vdBreathe 2.6s ease-in-out infinite; }
        }
        @keyframes vdBreathe { 0%, 100% { opacity: 1; } 50% { opacity: 0.68; } }
      ` }} />

      <ArtistNav activeSlug="value" savedCount={savedIds.length} upcomingCounts={upcomingCounts} lastCrawl={lastCrawl ? formatDate(lastCrawl) : undefined} />

      {/* Paint from PHASE 1 — every cockpit and board figure rides the eager
          upcoming.json signal stamps + backtest/market. Corpus-dependent
          extras (call-plate band, settled tape, modal comp rows) hydrate in
          behind without ever swapping a printed figure. */}
      {loading ? (
        <>
          {/* (W27) the first screen, drawn into the HTML at build time; the
              loading line right after it shows only when the gate drops it */}
          <FirstPaintIsland fsKey={fsKey} render={() => <ValueDesk />} />
          <RayLoading />
        </>
      ) : (
        body
      )}
      <Colophon record={null} />
    </div>
  );
}
