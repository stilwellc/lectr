'use client';

import React, { useMemo, useState, useEffect, useCallback, useRef } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import type { AuctionLot } from '../types';
import { MARKETS, marketArtists } from '../constants';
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
// The record chart (recharts) stays OUT of the initial bundle (dynamic,
// ssr:false, a fixed-height fallback so the swap can never shift).
const RecordByYear = dynamic(() => import('../components/RecordByYear'), {
  ssr: false,
  loading: () => <div style={{ height: 300, borderRadius: 12, opacity: 0.4 }} aria-hidden />,
});
import RayEntrance from '../components/RayEntrance';
import FirstPaintIsland, { useFirstPaint, useFirstPaintShown } from '../components/FirstPaint';
import CloseClock from '../components/CloseClock';
import PlateImg from '../components/PlateImg';
import CountUp from '../components/CountUp';
import { closeDayOf, getUpcomingCounts, formatPrice, formatDate, craftTitle, httpsImg, sizedImg, fmtSignedPct, localToday, isOnBlock, isBeforeClose, trueSaleDay, toneOf } from '../utils';
import { closeMs as closeAt } from '../lib/house-tz';
import { callWords, compsAtHammerUsd, signalMagnitude } from '../lib/call-figures';
import { dealScore, estUsdBand } from '../lib/comps';
import { lotFace, FACE_LABEL, fmtFace, liveBidUsd } from '../lib/lot-face';
import { myMaxText } from '../profile/desk/words';
import { idAliases } from '../lib/recs';
import { recordLead, recordScope, recordCoverage } from '../lib/record-lead';
import { medianOr } from '../lib/stats';
import { gapRead, sleeperRead, valueFloor, GAP_CELL_GATE, type GapRead, type SleeperRead } from '../lib/lanes';
import TriageBar from '../components/TriageBar';
import SectionBoundary from '../components/SectionBoundary';
import { useUrlState, useLastVisit, passesTriage, isTriageActive, TRIAGE_DEFAULTS, triageFromParams, triageToParams, WINDOWS, fmtCeiling, relaxTriage, type TriageFilters, type RelaxKey } from '../lib/feed-filters';
import { CAT_LABEL, SUBS, MARKET_CATS } from '../lib/taxonomy';
import { byPriority, spread, projectedCloseOf } from '../lib/priority';
import { makerLineOf, labelLineOf } from '../lib/lot-labels';
import { setTrail } from '../lib/lot-trail';
import { readSignals, markLot, unmarkLot, type SignalMark } from '../lib/recs-signals';

/* ── THE HUNT AS A LOOP (Nov 30). In-app lot links ride ?id= (the soft
   navigation the lot page documents); every list records its trail on tap so
   the lot page's Next walks this board in order. ── */
const lotHref = (id: string): string => `/lot?id=${encodeURIComponent(id)}`;
const hereHref = (): string => `${window.location.pathname}${window.location.search}${window.location.hash}`;
const TRAIL_LABEL = 'The value desk';
/** the shell's one toast: the control has already changed in place */
function watchToast(): void {
  try {
    window.dispatchEvent(new CustomEvent('lectr:toast', { detail: { text: 'Watching · View on your desk', href: '/profile', hrefLabel: 'Your desk' } }));
  } catch { /* no host */ }
}
/* today's triage, on this device: the flags opened (seen) and the ones set
   aside with "Not for me" (hidden until tomorrow). Guarded; a new day starts clean. */
const DAY_KEY = 'lectr:vd-reviewed:v1';
interface DayMarks { day: string; seen: string[]; hidden: string[] }
function readDayMarks(): DayMarks {
  const day = localToday();
  try {
    const j = JSON.parse(window.localStorage.getItem(DAY_KEY) || 'null') as Partial<DayMarks> | null;
    if (j && j.day === day && Array.isArray(j.seen) && Array.isArray(j.hidden)) {
      return { day, seen: j.seen.filter(x => typeof x === 'string'), hidden: j.hidden.filter(x => typeof x === 'string') };
    }
  } catch { /* private mode, a hand-edited value: start clean */ }
  return { day, seen: [], hidden: [] };
}
function writeDayMarks(m: DayMarks): void {
  try { window.localStorage.setItem(DAY_KEY, JSON.stringify({ ...m, seen: m.seen.slice(-600), hidden: m.hidden.slice(-600) })); } catch { /* quota */ }
}
/** lots opened today anywhere on the site (the lot page and the comps view log to recs-signals) */
function openedToday(): string[] {
  try {
    const t0 = new Date(); t0.setHours(0, 0, 0, 0);
    return readSignals(undefined, Date.now(), { view: false }).ev
      .filter(e => (e.k === 'lot' || e.k === 'comps') && e.t >= t0.getTime())
      .map(e => e.id);
  } catch { return []; }
}
/* the board to come back to: its "show more" count and scroll, keyed by the URL (which carries the rest) */
const RETURN_KEY = 'lectr:vd-return:';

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

/* A HAND-TYPED URL FALLS BACK CLEANLY: the shared decoder takes ?cat= and ?sub=
   on trust; an unknown category or sub-category would cut the board to nothing
   under a filter the reader cannot see. Unknown values are dropped here. */
const decodeTriage = (p: URLSearchParams): TriageFilters => {
  const t = triageFromParams(p);
  const cat = t.cat && Object.prototype.hasOwnProperty.call(CAT_LABEL, t.cat) ? t.cat : null;
  const sub = cat && t.sub && (SUBS[cat] || []).some(x => x.key === t.sub) ? t.sub : null;
  const minUsd = t.minUsd != null && t.maxUsd != null && t.minUsd >= t.maxUsd ? null : t.minUsd;
  return { ...t, cat, sub, minUsd, fx: t.fx.slice(0, 12) };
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
interface Dial { id: string; k: string; v: React.ReactNode; sub: React.ReactNode; tone?: 'up' | 'down'; title?: string }
function DialStrip({ dials }: { dials: Dial[] }) {
  return (
    <div className="lx-stats vd-stats" role="list">
      {dials.map(d => (
        <div key={d.id} className="lx-stat" role="listitem" data-k={d.id} title={d.title}>
          <span className="lx-stat-k">{d.k}</span>
          <span className={`lx-stat-v${d.tone === 'up' ? ' is-good' : d.tone === 'down' ? ' is-bad' : ''}`}>{d.v}</span>
          <span className="lx-stat-s">{d.sub}</span>
        </div>
      ))}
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
function GapAnnex({ rows, total, measured, validated, receipts, activeKey, play, isSaved, onToggleSave, onOpen, onClear, onFlags, flagsN }: {
  /** the empty lane's next step: drop the filters, or go to the Flags */
  onClear: () => void;
  onFlags: () => void;
  flagsN: number;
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
  /** a lot of this lane is being opened: record the lane, as shown, as the trail */
  onOpen: (id: string, ids: string[]) => void;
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
              <PlateImg src={sizedImg(httpsImg(lot.imageUrl), 240)} alt="" referrerPolicy="no-referrer" loading="lazy" decoding="async" width={144} height={144}
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }} />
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
              : shortDate(closeDayOf(lot))}
          </span>
          {/* the phone's call and its one line */}
          <span className="vd-lane-mob">
            <span className="lx-signal">{Math.round(g.depth * 100)}% under floor</span>
            <span className="vd-lane-mobline">proj. {formatPrice(g.allIn)} all-in · floor {formatPrice(g.floor)} · closes {shortDate(closeDayOf(lot))}</span>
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
              <Link href={lotHref(lot.id)} className="lx-pill lx-pill--sm lx-pill--ink"
                onClick={e => { e.stopPropagation(); onOpen(lot.id, [...wire, ...(showForming ? forming : [])].map(r => r.lot.id)); }}>
                Open the lot
              </Link>
              <button
                type="button" className="lx-pill lx-pill--sm vd-detail-save" data-save-btn
                aria-pressed={isSaved(lot.id)}
                onClick={e => { e.stopPropagation(); onToggleSave(lot.id, lot); }}
              >
                {isSaved(lot.id) ? 'Watching' : 'Watch'}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };
  return (
    <section id="gap" role="tabpanel" aria-labelledby="vd-tab-gap" className="rail ray-enter vd-annex vd-room vd-sec" style={{ '--enter-delay': '80ms' } as React.CSSProperties}>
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
          the hammer. Tap a row for its whole case.</>
        }
      />
      {empty ? (
        /* ONE honest line and the next step (the long why sits behind "How to read") */
        <div className="vd-empty vd-lane-emptybox">
          <p>
            {total > 0
              ? <>No Gap lot passes these filters. {total.toLocaleString()} {total === 1 ? 'is' : 'are'} on the lane without them.</>
              : validated > 0
                ? <>Nothing at the wire tonight. {validated.toLocaleString()} no-estimate {validated === 1 ? 'lot carries' : 'lots carry'} a tested projection, and none sits 25% under its floor inside 3.5 days.</>
                /* the cell gate cut everything: abstain OUT LOUD, with why */
                : <>The Gap abstains tonight. {measured.toLocaleString()} no-estimate {measured === 1 ? 'lot is' : 'lots are'} measured, but no room&rsquo;s projection has yet held across {GAP_CELL_GATE.minN} graded calls, so none prints.</>}
          </p>
          <div className="vd-empty-links">
            {total > 0
              ? <button type="button" className="lx-pill lx-pill--sm lx-pill--ink" onClick={onClear}>Clear filters</button>
              : flagsN > 0
                ? <button type="button" className="lx-pill lx-pill--sm lx-pill--ink" onClick={onFlags}>See the {flagsN.toLocaleString()} {flagsN === 1 ? 'flag' : 'flags'}</button>
                : <Link href="/" className="lx-pill lx-pill--sm lx-pill--ink">See today&rsquo;s calls</Link>}
          </div>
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
          : <>forward tape: nothing logged yet · publishes at 20 <Term k="graded">graded</Term></>}
        {' '}· estimate-house books abstain{activeKey === 'tcg' || activeKey === 'all' ? <> · tcg: no comp basis yet</> : null}
      </div>
    </section>
  );
}

/* ── ROOM 2d · THE SLEEPERS — "the price is right and nobody's looking":
   verified-fair lots with a dead room, closing ≤7 days. Bursty by
   construction — when empty it prints its calendar, never vanishes. ── */
function SleepersAnnex({ rows, total, queued, receipts, activeLabel, play, isSaved, onToggleSave, onOpen, onClear, onFlags, flagsN }: {
  onClear: () => void;
  onFlags: () => void;
  flagsN: number;
  rows: { lot: AuctionLot; q: SleeperRead }[];
  /** the lane before the reader's filters */
  total: number;
  queued: number;
  receipts: { record: { quiet?: { n: number; graded: number; medRatio?: number | null; underPct?: number | null } } } | null;
  activeLabel: string;
  play: boolean;
  isSaved: (id: string) => boolean;
  onToggleSave: (id: string, lot?: AuctionLot) => void;
  onOpen: (id: string, ids: string[]) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  if (!rows.length && !total && !queued) return null;
  const rec = receipts?.record?.quiet;
  return (
    <section id="sleepers" role="tabpanel" aria-labelledby="vd-tab-sleepers" className="rail ray-enter vd-annex vd-room vd-sec" style={{ '--enter-delay': '100ms' } as React.CSSProperties}>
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
                      <PlateImg src={sizedImg(httpsImg(lot.imageUrl), 240)} alt="" referrerPolicy="no-referrer" loading="lazy" decoding="async" width={144} height={144}
                        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }} />
                    )}
                  </span>
                  <span style={{ minWidth: 0 }}>
                    <span className="ray-value-row-maker" style={{ display: 'block' }}>{makerLineOf(lot).name}<LabelSuffix lot={lot} /></span>
                    <span className="ray-value-row-title" style={{ display: 'block' }}>{craftTitle(lot.title, lot.auctionHouse)}</span>
                  </span>
                  <span className="vd-cell">{q.estMid ? est : 'none'}</span>
                  <span className="vd-cell vd-cell-strong">
                    {val}
                    {ratio != null && <WitnessTrack at={((ratio - 0.75) / (1.3 - 0.75)) * 100} />}
                  </span>
                  <span className="vd-cell">0 bids{q.entry != null ? ` · opens ${formatPrice(q.entry)}` : ''}</span>
                  <span className="vd-cell">
                    {lot.saleDateTime && (Date.parse(lot.saleDateTime) - Date.now()) < 24 * 3600e3 && (Date.parse(lot.saleDateTime) > Date.now())
                      ? <span className="vd-breathe" style={{ color: 'var(--color-fg)', fontWeight: 600 }}><CloseClock iso={lot.saleDateTime} windowHours={24} /></span>
                      : shortDate(q.closes)}
                  </span>
                  {/* the phone's figure and its one line */}
                  <span className="vd-lane-mob">
                    <span className="lx-signal">{FACE_LABEL.value} {val}</span>
                    <span className="vd-lane-mobline">{q.estMid ? `est. ${est} · ` : ''}0 bids · closes {shortDate(q.closes)}</span>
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
                        <p>closes {shortDate(q.closes)} — attention only means something near the hammer</p>
                      </div>
                      <div>
                        <span className="kicker">The tape</span>
                        <p>logged as a quiet call · grades vs the appraisal, both all-in · publishes at 20 graded</p>
                      </div>
                    </div>
                    <div className="vd-detail-actions">
                      <Link href={lotHref(lot.id)} className="lx-pill lx-pill--sm lx-pill--ink"
                        onClick={e => { e.stopPropagation(); onOpen(lot.id, rows.slice(0, 6).map(r => r.lot.id)); }}>
                        Open the lot
                      </Link>
                      <button
                        type="button" className="lx-pill lx-pill--sm vd-detail-save" data-save-btn
                        aria-pressed={isSaved(lot.id)}
                        onClick={e => { e.stopPropagation(); onToggleSave(lot.id, lot); }}
                      >
                        {isSaved(lot.id) ? 'Watching' : 'Watch'}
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
        <div className="vd-empty vd-lane-emptybox">
          <p>
            {total > 0
              ? <>No sleeper passes these filters. {total.toLocaleString()} {total === 1 ? 'closes' : 'close'} inside seven days without them.</>
              : <>No sleepers close in the next seven days. {queued.toLocaleString()} {activeLabel} {queued === 1 ? 'lot' : 'lots'} with no bids {queued === 1 ? 'is' : 'are'} queued further out.</>}
          </p>
          <div className="vd-empty-links">
            {total > 0
              ? <button type="button" className="lx-pill lx-pill--sm lx-pill--ink" onClick={onClear}>Clear filters</button>
              : flagsN > 0
                ? <button type="button" className="lx-pill lx-pill--sm lx-pill--ink" onClick={onFlags}>See the {flagsN.toLocaleString()} {flagsN === 1 ? 'flag' : 'flags'}</button>
                : <Link href="/" className="lx-pill lx-pill--sm lx-pill--ink">See today&rsquo;s calls</Link>}
          </div>
        </div>
      )}
      <div className="vd-annex-meter">
        {rec && rec.medRatio != null && rec.graded >= 20
          /* published (≥20 graded): print the record, not the gate */
          ? <>forward tape: {rec.n.toLocaleString()} logged · {rec.graded} graded · hammer vs appraisal {fmtSignedPct(Math.round((rec.medRatio - 1) * 100))} median{rec.underPct != null ? <> · {rec.underPct}% cleared at or below it</> : null} · both all-in</>
          : rec
          ? <>forward tape: {rec.n.toLocaleString()} logged · {rec.graded} graded · publishes at 20 graded · graded vs appraisal, both all-in</>
          : <>forward tape: nothing logged yet · publishes at 20 graded · graded vs appraisal, both all-in</>}
      </div>
    </section>
  );
}

/* ── THE GAP IN ONE UNIT. A flag is a lot whose comps cleared above its ask;
   every surface on this page prints that as the multiple (comps over ask),
   never "+95%" on one row and "3.5×" on the next. Same cap as
   comps.signalMagnitude: past 5× the precise multiple stops being credible. ── */
function gapMultiple(pct: number): string {
  return signalMagnitude('Below Market', pct);
}
/** THE CALL IN WORDS for a flag: the lot page's own call (lib/lot-face) in the one grammar (lib/call-figures) */
function flagWords(lot: AuctionLot, pct: number): string {
  const c = lotFace(lot).call;
  return callWords('Below Market', c && c.label === 'Below Market' ? c.pct : pct);
}
/** THE COMPS FIGURE BESIDE A CALL: the pool's median at the hammer, the basis the call is measured on
 *  (lib/call-figures; the lot page prints the same number). The all-in median sits behind "See the comps". */
function compsText(lot: AuctionLot): string | null {
  const v = compsAtHammerUsd(lot);
  return v != null ? formatPrice(v) : null;
}
const MARKET_NOUN: Record<string, string> = { art: 'art', design: 'design', watches: 'watch', sports: 'sports', tcg: 'TCG', science: 'science', culture: 'pop culture' };
const ptsText = (d: number): string => `${d >= 0 ? '+' : '−'}${Math.abs(Math.round(d * 10) / 10)} pts`;
/** "Dec 9" in the reader's year, "Jan 9, 2027" otherwise; never the raw string of a date that does not parse */
const shortDate = (day: string | null | undefined): string => {
  if (!day || isNaN(new Date(day).getTime())) return 'date to come';
  const full = formatDate(day);
  return full.endsWith(`, ${localToday().slice(0, 4)}`) ? full.replace(/, \d{4}$/, '') : full;
};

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
    .filter(l => isBeforeClose(l, today))   // (D8) never a lot past its close — the one predicate (utils)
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
function DeskCall({ call, saved, seen, onToggleSave, onSeeComps, onOpen }: {
  call: NonNullable<ReturnType<typeof pickCall>>;
  saved: boolean;
  seen: boolean;
  onToggleSave: (id: string, lot?: AuctionLot) => void;
  onSeeComps: (lot: AuctionLot) => void;
  /** the call is the first stop on the board's trail */
  onOpen: (id: string) => void;
}) {
  const { lot, signal } = call;
  const [imgOk, setImgOk] = useState(true);
  const maker = makerLineOf(lot).name || '';
  const title = craftTitle(lot.title, lot.auctionHouse);
  const day = trueSaleDay(lot) || lot.saleDate;
  const dU = daysUntil(day);
  const closesToday = dU != null && dU <= 0;
  const callText = flagWords(lot, signal!.pct);
  const comps = compsText(lot);
  return (
    <div className="lx-card vd-call" data-seen={seen || undefined}>
      <Link className="vd-call-img" href={lotHref(lot.id)} onClick={() => onOpen(lot.id)} aria-label={`Open the lot: ${title}`}>
        <span className="vd-thumb-letter" aria-hidden>{(maker || title).charAt(0)}</span>
        {lot.imageUrl && imgOk && (
          <PlateImg src={sizedImg(httpsImg(lot.imageUrl), 640)} alt="" referrerPolicy="no-referrer" loading="eager" decoding="async" width={480} height={480}
            onDead={() => setImgOk(false)} />
        )}
      </Link>
      <div className="vd-call-main">
        <span className="lx-kicker vd-call-kicker">Today&rsquo;s call · {confidenceMeter(signal!.confidence).word} confidence</span>
        <h3 className="vd-call-title" title={title}>
          {maker && !title.toLowerCase().includes(maker.toLowerCase()) ? <>{maker} · </> : null}{title}
        </h3>
        <p className="vd-call-gap" title="Comparable sales cleared at that multiple of the ask">
          <b>{callText.slice(0, callText.indexOf(' '))}</b>
          <span>{callText.slice(callText.indexOf(' ') + 1)}</span>
        </p>
        <dl className="vd-call-facts">
          <div>
            <dt>Estimate</dt>
            <dd>{lot.estimateLow || lot.estimateHigh ? estimateOnly(lot) : formatEstimate(lot)}</dd>
          </div>
          <div>
            <dt>Comps</dt>
            <dd>{comps ? <>{comps} <i>at the hammer</i></> : 'not on file'}</dd>
          </div>
          <div>
            <dt>{closesToday ? 'Closes' : 'Hammers'}</dt>
            <dd>
              {closesToday
                ? <>today{lot.saleDateTime && <> · <CloseClock iso={lot.saleDateTime} windowHours={24} /></>}</>
                : shortDate(day)}
              {lot.auctionHouse ? <> <i>{lot.auctionHouse}</i></> : null}
            </dd>
          </div>
        </dl>
        <div className="vd-call-ctas">
          <button type="button" className="lx-pill lx-pill--ink" onClick={() => onSeeComps(lot)}>See the comps</button>
          <Link className="lx-pill" href={lotHref(lot.id)} onClick={() => onOpen(lot.id)}>Open the lot</Link>
          <button type="button" className="lx-pill vd-call-save" data-save-btn aria-pressed={saved} onClick={() => onToggleSave(lot.id, lot)}>
            {saved ? 'Watching' : 'Watch'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ── THE DESK, HOLDING ITS PLACE (r4). The loading state is the desk's own
   boxes with nothing in them: the real market switch, the real title, the
   stat strip, the lane tabs, the control row, today's call and the first
   rows — the same classes the lots will fill, so nothing moves when they
   land. A bar is real text set transparent on a tinted ground (.vd-sk-t), so
   it takes the line height of the type it stands in for at every width.
   ONE root element: the first-paint gate hides exactly the island's next
   sibling (app/lib/first-paint-gate). `part="board"` is only the board, for
   the moment the head has painted and the lots are still being read. ── */
function ValueSkeleton({ part = 'page' }: { part?: 'page' | 'board' | 'below' }) {
  const t = (text: string) => <span className="vd-sk-t">{text}</span>;
  if (part === 'below') {
    return (
      <div className="rail vd-sk vd-sk-below" aria-hidden="true">
        <span className="lx-h2">{t('The record')}</span>
        <div className="lx-stats vd-stats">
          {['The edge', 'Flagged lots', 'Unflagged lots'].map(k => (
            <div key={k} className="lx-stat"><span className="lx-stat-k">{t(k)}</span><span className="lx-stat-v">{t('+00 pts')}</span><span className="lx-stat-s">{t('median vs estimate')}</span></div>
          ))}
        </div>
      </div>
    );
  }
  const board = (
    <div className="vd-desk vd-sk" aria-hidden="true">
      <div className="rail vd-tabs-wrap">
        <div className="lx-tabs">
          <span className="lx-tab">{t('Flags 000')}</span>
          <span className="lx-tab">{t('The Gap')}</span>
          <span className="lx-tab">{t('Sleepers 00')}</span>
        </div>
      </div>
      <div className="vd-bar vd-room">
        <div className="rail vd-bar-in">
          <div className="vd-ctl">
            <div className="vd-seg">
              {['All', 'Today', '48h', 'Week'].map((w, i) => <button key={w} type="button" disabled tabIndex={-1} aria-pressed={i === 0}>{w}</button>)}
            </div>
            <div className="vd-ctl2">
              <span className="vd-order"><span>Sort</span><span className="vd-sk-sel">Matters most</span></span>
              <span className="vd-filt">Filters</span>
            </div>
          </div>
        </div>
      </div>
      <section className="ray-value-section rail vd-room vd-flags">
        <div className="vd-room vd-callsec">
          <div className="lx-card vd-call">
            <span className="vd-call-img lx-skel" />
            <div className="vd-call-main">
              <span className="lx-kicker vd-call-kicker">{t('Today’s call · medium confidence')}</span>
              <h3 className="vd-call-title">{t('The lot the desk would open first today, by name')}</h3>
              <p className="vd-call-gap"><b>{t('0.0×')}</b><span>{t('under comps')}</span></p>
              <dl className="vd-call-facts">
                {['Estimate', 'Comps', 'Hammers'].map(k => (
                  <div key={k}><dt>{t(k)}</dt><dd>{t('$00K')} <i>{t('at the hammer')}</i></dd></div>
                ))}
              </dl>
              <div className="vd-call-ctas">
                <span className="lx-pill lx-pill--ink lx-skel">{t('See the comps')}</span>
                <span className="lx-pill lx-skel">{t('Open the lot')}</span>
                <span className="lx-pill vd-call-save lx-skel">{t('Watch')}</span>
              </div>
            </div>
          </div>
        </div>
        <div className="vd-board-head"><p>{t('000 more flags · by what matters most')}</p></div>
        <div className="vd-board">
          {[0, 1, 2, 3, 4].map(i => (
            <div key={i} className="vd-sk-row">
              <span className="ray-value-row-thumb lx-skel" />
              <span className="vd-sk-lines">
                <span className="lx-skel lx-skel-line" style={{ width: `${72 - (i % 3) * 13}%`, height: 14, marginTop: 0 }} />
                <span className="lx-skel lx-skel-line" style={{ width: `${44 - (i % 2) * 9}%`, height: 11, marginTop: 10 }} />
                <span className="lx-skel lx-skel-line" style={{ width: 120, height: 11, marginTop: 10 }} />
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
  if (part === 'board') return board;
  return (
    <div className="vd-skel" role="status" aria-label="Loading the value desk">
      <div className="rail vd-switch" style={{ paddingTop: 'var(--space-4)' }}><MarketSwitch compact /></div>
      <section className="rail vd-room vd-top">
        <div className="vd-head">
          <div className="vd-head-words">
            <h1 className="lx-h1 vd-h1">The value desk</h1>
            <p className="lx-lede vd-lede vd-lede--plain">Live lots priced under where the market clears.</p>
          </div>
          <div className="vd-head-figs vd-sk" aria-hidden="true">
            <span className="vd-statline"><span className="vd-statline-t">{t('000 flags · 0.0× median gap · +00 pts record')}</span></span>
            <div className="lx-stats vd-stats">
              {['Flags live', 'Median gap', 'The record', 'Next hammer', 'Coverage'].map(k => (
                <div key={k} className="lx-stat"><span className="lx-stat-k">{k}</span><span className="lx-stat-v">{t('000')}</span><span className="lx-stat-s">{t('of 00,000')}</span></div>
              ))}
            </div>
            <span className="vd-helpbtn vd-measbtn">{t('How this is measured')}</span>
          </div>
        </div>
      </section>
      {board}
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
  // the eager book failed outright: the page must say so, never "0 lots, none flagged"
  const loadError = !loading && !!(ray as { error?: string | null }).error && allLots.length === 0;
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
  // EVIDENCE WITHOUT LEAVING: the comps open over the board and closing them
  // hands the keyboard back to the row they were opened from
  const modalOpener = useRef<HTMLElement | null>(null);
  // THE PLACE UNDER THE SHEET (round 5). Closing the sheet pops the history entry it pushed, and the browser then
  // restores the scroll it saved for the entry underneath — the position at the moment the sheet OPENED. Anything
  // that moved the page while the sheet was up (the Filters panel folding away, the "reviewed today" line arriving)
  // was undone, and the reader landed somewhere else in the list. The page's position under the sheet is kept here
  // and put back once the pop has settled.
  const sheetY = useRef<number | null>(null);
  const sheetClosing = useRef(false);
  const holdPlace = useCallback(() => {
    const y = sheetY.current;
    if (y == null) return;
    const put = () => { if (Math.abs(window.scrollY - y) > 1) window.scrollTo({ top: y, behavior: 'instant' as ScrollBehavior }); };
    // held for a few frames: the market provider also answers the pop, two frames later, with the position it last
    // stamped on the entry (a smooth scroll to wherever the reader was a moment before the sheet opened)
    put();
    let n = 0;
    const tick = () => { put(); if (++n < 8) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    window.setTimeout(() => { put(); sheetY.current = null; sheetClosing.current = false; }, 280);
  }, []);
  const setModalLot = useCallback((lot: AuctionLot | null) => {
    if (lot) {
      modalOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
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
      sheetY.current = window.scrollY;
      sheetClosing.current = true;
      if (modalPushed.current) {
        modalPushed.current = false;
        // only pop while our entry is still live — after a pushState landed
        // on top (e.g. a market switch), back() would eat the wrong entry
        if (window.history.state?.lectrLot) {
          pendingBack.current = true;
          try { window.history.back(); } catch { pendingBack.current = false; }
        }
      }
      if (!pendingBack.current) { sheetY.current = null; sheetClosing.current = false; }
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
        holdPlace();
        return; // our own close-pop settling — the modal is already closed
      }
      if (modalPushed.current) { modalPushed.current = false; sheetClosing.current = true; holdPlace(); setModalLotRaw(null); }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [holdPlace]);
  // while the sheet is up, remember where the page sits under it (the browser's Back closes it too)
  useEffect(() => {
    if (!modalLot) return;
    sheetClosing.current = false;
    sheetY.current = window.scrollY;
    const onScroll = () => { if (!sheetClosing.current && !pendingBack.current) sheetY.current = window.scrollY; };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [modalLot]);
  useEffect(() => {
    if (modalLot) return;
    const el = modalOpener.current;
    modalOpener.current = null;
    if (el && el.isConnected) { try { el.focus({ preventScroll: true }); } catch { /* ignore */ } }
  }, [modalLot]);
  const [shown, setShown] = useState(ROWS_PAGE);
  // the board's orderings (Oct 8): "Matters most" (app/lib/priority — size,
  // measured edge, evidence, closing time) is the default; the engine's odds
  // (nearly flat on live flags, 47–54%) and hammer time remain one tap away
  const [sortMode, setSortMode] = useUrlState<BoardOrder>('priority', decodeOrder, encodeOrder);
  // the triage row (closing window, sub-category, house, value floor, new)
  // narrows all three lanes; it lives in the URL so a reload keeps the view
  const [triage, setTriage] = useUrlState<TriageFilters>(TRIAGE_DEFAULTS, decodeTriage, triageToParams);
  const prevVisitDay = useLastVisit();
  // a house's first-crawl flood is not "new" — read off the whole book, not the lanes
  const baselines = useHouseBaselines(ray);

  // ── TRIAGE IN PLACE (Nov 30): what was opened today (seen), what was set
  // aside with "Not for me" (hidden until tomorrow, Undo in its seat), and
  // whether the reviewed rows are folded away. `touched` holds the rows
  // acted on during THIS visit so a row never vanishes under the thumb.
  const [seen, setSeen] = useState<Set<string>>(() => new Set());
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const [undoable, setUndoable] = useState<Map<string, SignalMark | null>>(() => new Map());
  const touched = useRef<Set<string>>(new Set());
  const [hideSeen, setHideSeen] = useState(false);
  // ── THE LANES AS TABS: one board, three lanes; the lane rides the URL
  // (?lane=gap | sleepers — /value#gap and /value#sleepers still open theirs)
  const [lane, setLane] = useState<'flags' | 'gap' | 'sleepers'>('flags');
  // ── STATE IN THE URL, AND THE WAY BACK: everything that shapes the board is
  // in the query string; the "show more" count and the scroll are kept per URL
  // for this tab and put back when the reader returns to this history entry.
  const [urlRead, setUrlRead] = useState(false);
  const returning = useRef<boolean | null>(null);
  const canSave = useRef(false);
  const shownRef = useRef(ROWS_PAGE);
  useEffect(() => {
    const m = readDayMarks();
    setSeen(new Set([...m.seen, ...openedToday()]));
    setHidden(new Set(m.hidden));
    const p = new URLSearchParams(window.location.search);
    const l = p.get('lane') || window.location.hash.slice(1);
    if (l === 'gap' || l === 'sleepers') setLane(l);
    setHideSeen(p.get('reviewed') === 'hide');
    if (returning.current == null) {
      // the mark this page leaves on its own history entry: present = a return
      returning.current = !!(window.history.state as { vdReturn?: unknown } | null)?.vdReturn;
      try { window.history.replaceState({ ...window.history.state, vdReturn: 1 }, ''); } catch { /* ignore */ }
    }
    setUrlRead(true);
  }, []);
  useEffect(() => {
    if (!urlRead) return;
    const p = new URLSearchParams(window.location.search);
    triageToParams(triage, p);
    encodeOrder(sortMode, p);
    if (lane === 'flags') p.delete('lane'); else p.set('lane', lane);
    if (hideSeen) p.set('reviewed', 'hide'); else p.delete('reviewed');
    const qs = p.toString();
    const hash = /^#(gap|sleepers)$/.test(window.location.hash) ? '' : window.location.hash;
    const url = `${window.location.pathname}${qs ? `?${qs}` : ''}${hash}`;
    try { window.history.replaceState({ ...window.history.state, vdReturn: 1 }, '', url); } catch { /* ignore */ }
    // activeKey: a market switch moves the path under the board and drops the query — put it back
  }, [urlRead, triage, sortMode, lane, hideSeen, activeKey]);
  const saveReturn = useCallback(() => {
    if (!canSave.current || !window.location.pathname.startsWith('/value')) return;
    // the router can rewrite this entry's state after mount and drop the mark: put it back before leaving
    try { if (!(window.history.state as { vdReturn?: unknown } | null)?.vdReturn) window.history.replaceState({ ...window.history.state, vdReturn: 1 }, ''); } catch { /* ignore */ }
    try {
      window.sessionStorage.setItem(
        RETURN_KEY + window.location.pathname + window.location.search,
        JSON.stringify({ y: Math.round(window.scrollY), shown: shownRef.current }),
      );
    } catch { /* private mode: Back simply lands at the top */ }
  }, []);
  useEffect(() => {
    if (loading || !urlRead || canSave.current) return;
    const done = () => { canSave.current = true; };
    let saved: { y?: number; shown?: number } | null = null;
    if (returning.current && !window.location.hash) {
      try { saved = JSON.parse(window.sessionStorage.getItem(RETURN_KEY + window.location.pathname + window.location.search) || 'null'); } catch { saved = null; }
    }
    if (!saved) { done(); return; }
    if (typeof saved.shown === 'number' && saved.shown > ROWS_PAGE) setShown(Math.min(saved.shown, 600));
    const y = typeof saved.y === 'number' ? saved.y : 0;
    if (!(y > 0)) { done(); return; }
    let tries = 0;
    let timer = 0;
    // the rows arrive over a few frames: keep landing until the page is tall enough
    const go = () => {
      window.scrollTo({ top: y, behavior: 'instant' as ScrollBehavior });
      if (Math.abs(window.scrollY - y) > 4 && tries++ < 25) timer = window.setTimeout(go, 80);
      else done();
    };
    timer = window.setTimeout(go, 30);
    return () => window.clearTimeout(timer);
  }, [loading, urlRead]);
  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        saveReturn();
        // the control row knows when it is pinned (a DOM flag: no re-render on scroll)
        const bar = document.getElementById('narrow');
        if (bar) {
          const stuck = bar.getBoundingClientRect().top <= (parseFloat(getComputedStyle(bar).top) || 0) + 0.5 && window.scrollY > 8;
          if (stuck !== bar.hasAttribute('data-stuck')) bar.toggleAttribute('data-stuck', stuck);
        }
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); if (raf) cancelAnimationFrame(raf); };
  }, [saveReturn]);
  useEffect(() => { shownRef.current = shown; saveReturn(); }, [shown, saveReturn]);

  const markSeen = useCallback((id: string) => {
    touched.current.add(id);
    setSeen(prev => { if (prev.has(id)) return prev; const n = new Set(prev); n.add(id); return n; });
    const m = readDayMarks();
    if (!m.seen.includes(id)) { m.seen.push(id); writeDayMarks(m); }
  }, []);
  /** a lot is being opened from a list on this page: remember the place, record the trail */
  const leaveFor = useCallback((id: string, ids: string[]) => {
    markSeen(id);
    saveReturn();
    // the navigation's own scroll-to-top must not overwrite the place just saved
    canSave.current = false;
    window.setTimeout(() => { canSave.current = true; }, 1500);
    setTrail(ids, TRAIL_LABEL, hereHref());
  }, [markSeen, saveReturn]);
  /** Watch, in place: the control flips, the shell's toast names the next step */
  const watchToggle = useCallback((id: string, lot?: AuctionLot) => {
    const was = isSaved(id);
    toggle(id, lot);
    markSeen(id);
    if (!was) watchToast();
  }, [isSaved, toggle, markSeen]);
  /** "Not for me": off the board until tomorrow, and the site's own mark (recs-signals) so its kind shows less */
  const hideLot = useCallback((lot: AuctionLot) => {
    let prev: SignalMark | null = null;
    try { prev = markLot('less', lot); } catch { prev = null; }
    touched.current.add(lot.id);
    setHidden(h => new Set(h).add(lot.id));
    setUndoable(u => new Map(u).set(lot.id, prev));
    const m = readDayMarks();
    if (!m.hidden.includes(lot.id)) { m.hidden.push(lot.id); writeDayMarks(m); }
  }, []);
  const undoHide = useCallback((id: string) => {
    try { unmarkLot(id, undoable.get(id) ?? null); } catch { /* the board still restores the row */ }
    setHidden(h => { const n = new Set(h); n.delete(id); return n; });
    setUndoable(u => { const n = new Map(u); n.delete(id); return n; });
    const m = readDayMarks();
    writeDayMarks({ ...m, hidden: m.hidden.filter(x => x !== id) });
  }, [undoable]);
  /** after a control changes the board: if the reader is down in the list, the
   *  new list starts right under the sticky row (never a lurch to the page top) */
  const settleBoard = useCallback(() => {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const bar = document.getElementById('narrow');
      const anchor = document.getElementById('board-top');
      if (!bar || !anchor) return;
      const stick = parseFloat(getComputedStyle(bar).top) || 0;
      const y = anchor.getBoundingClientRect().top;
      if (y < stick) window.scrollTo({ top: Math.max(0, window.scrollY + y - stick), behavior: 'instant' as ScrollBehavior });
    }));
  }, []);
  const changeTriage = useCallback((next: TriageFilters | ((prev: TriageFilters) => TriageFilters)) => {
    setShown(ROWS_PAGE);
    setTriage(next);
    settleBoard();
  }, [setTriage, settleBoard]);
  const changeSort = useCallback((s: BoardOrder) => { setSortMode(s); settleBoard(); }, [setSortMode, settleBoard]);
  const changeLane = useCallback((l: 'flags' | 'gap' | 'sleepers') => { setLane(l); settleBoard(); }, [settleBoard]);

  // ── INPUT CRAFT — j/k walks every board row on the page, enter opens
  // (native on the flag row's link, handled on the lane rows), c opens the comps, s watches.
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
      if (e.key !== 'j' && e.key !== 'k' && e.key !== 's' && e.key !== 'c') return;
      const rowEls = Array.from(document.querySelectorAll<HTMLElement>('[data-nav-row]'));
      if (!rowEls.length) return;
      const cur = rowEls.indexOf(document.activeElement as HTMLElement);
      if (e.key === 's' || e.key === 'c') {
        if (cur < 0) return;
        e.preventDefault();
        rowEls[cur].closest('.ray-value-rowwrap, .vd-lane-item')
          ?.querySelector<HTMLElement>(e.key === 's' ? '[data-save-btn]' : '[data-comps-btn]')?.click();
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
    const now = Date.now(), today = localToday();
    return liveLots
      .filter(l => isBeforeClose(l, today, now))
      .map(lot => ({ lot, g: gapRead(lot, now) }))
      .filter((x): x is { lot: AuctionLot; g: GapRead } => !!x.g);
  }, [liveLots]);
  const sleeperRows = useMemo(() => {
    const now = Date.now(), today = localToday();
    return liveLots
      .filter(l => isBeforeClose(l, today, now))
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
  // THE MARKET'S OWN BEST READS (Nov 30, critic 7). A market with no flag today used to say "none" and then list
  // other markets' flags. It still has reads: its live lots the engine valued, ordered by the SAME statistic a flag
  // is called on (value.flagRatio: comps against the house-adjusted ask; the flag bar is 1.3x), highest first. No new
  // measure and no new call: these are printed as reads ("comps 1.1x the ask"), in ink, never as flags.
  const nearRows = useMemo(() => {
    if (activeKey === 'all') return [];
    const now = Date.now(), today = localToday();
    const out: { lot: AuctionLot; r: number }[] = [];
    for (const lot of liveLots) {
      const v = lot.value;
      const r = v ? (v.flagRatio ?? v.compRatio) : null;
      if (typeof r !== 'number' || !isFinite(r) || r <= 0 || !isBeforeClose(lot, today, now)) continue;
      out.push({ lot, r });
    }
    // one row per thing: an object sold as several lots with one title (and one read) is listed once
    const seenKey = new Set<string>();
    return out.sort((a, b) => b.r - a.r).filter(({ lot }) => {
      const k = `${lot.auctionHouse}|${(lot.title || '').toLowerCase()}`;
      if (seenKey.has(k)) return false;
      seenKey.add(k);
      return true;
    }).slice(0, 6);
  }, [liveLots, activeKey]);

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
  const flipPath0 = useRef<string | null>(null);
  useEffect(() => {
    const path = window.location.pathname.replace(/\/+$/, '');
    const samePath = flipPath0.current == null || flipPath0.current === path;
    flipPath0.current = path;
    if (flipKey0.current === activeKey) return;
    flipKey0.current = activeKey;
    // a market that changes while the path stays put is the page arriving, not
    // a switch (a switch always moves the path) — the order, the filters and the place of a returned or shared
    // board must survive it
    if (samePath) return;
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
  // the board as SHOWN: "Not for me" rows leave (their Undo seat stays for
  // this visit), and "Hide reviewed" folds away what was reviewed before it
  const visibleDeals = useMemo(
    () => boardDeals.filter(d => (!hidden.has(d.lot.id) || undoable.has(d.lot.id))
      && !(hideSeen && seen.has(d.lot.id) && !touched.current.has(d.lot.id))),
    [boardDeals, hidden, undoable, hideSeen, seen]
  );
  // THE TRAIL: the call first, then the board exactly as filtered, sorted and shown
  const trailIds = useMemo(
    () => [...(callShown ? [callShown.lot.id] : []), ...visibleDeals.filter(d => !hidden.has(d.lot.id)).map(d => d.lot.id)],
    [callShown, visibleDeals, hidden]
  );
  const scopeDeals = crossMode ? allDeals : deals;
  const reviewedN = useMemo(
    () => scopeDeals.filter(d => seen.has(d.lot.id) || hidden.has(d.lot.id)).length,
    [scopeDeals, seen, hidden]
  );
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
    const rows = visibleDeals.slice(0, shown);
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
  }, [visibleDeals, shown]);
  const hasFlags = deals.length > 0;
  const coverage = ray.market?.markets?.[activeKey]?.n;

  // ── FLIP — a sort flip re-RANKS the same rows, so they should visibly
  // travel, not teleport. Animate only when the id set is unchanged (pure
  // reorder); data swaps, pagination and market flips stay instant.
  const boardRef = useRef<HTMLDivElement | null>(null);
  const flipPos = useRef<Map<string, number>>(new Map());
  const flipTimers = useRef<number[]>([]);
  const flipKey = visibleDeals.slice(0, shown).map(d => d.lot.id).join('|');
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
          el.style.transition = 'transform 240ms var(--ease-signature)';
        }
      });
      flipTimers.current.push(window.setTimeout(() => {
        for (const el of moved) el.style.transition = '';
      }, 300));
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
  // whether this scope has a record at all (lib/record-lead: a market with no replayed flags prints none)
  const recShown = useMemo(
    () => !!backtest && !!recordLead(backtest as Parameters<typeof recordLead>[0], recordScope(activeKey)),
    [backtest, activeKey]
  );

  // (r4) STILL READING: the first slice carried no flag for this scope and the
  // live book has not answered. The desk holds its place (ValueSkeleton's
  // board, the strip's bars) instead of concluding "none clears the bar".
  const reading = partial && !hasFlags && !crossMode && !loadError;
  // the stat strip — the flags, their median gap, the record, the next
  // hammer, the coverage. A cell with nothing to say in this scope is left
  // out (never a dash over another scope's count). ONE short line under each
  // figure; the full basis rides the cell's title.
  const dials = useMemo<Dial[]>(() => {
    // (r4) STILL READING: the first slice carried no flag for this scope and
    // the live book has not answered yet. "0 · none clears the bar" is a
    // conclusion the page cannot draw before the book lands, and the cells it
    // would print (and their wrapped lines) are not the ones that follow: the
    // strip holds the flags and the gap as bars until the count is known.
    const bar = (w: string) => <span className="vd-sk-t" aria-hidden="true">{w}</span>;
    const out: Dial[] = [
      {
        id: 'flags',
        k: 'Flags live',
        v: reading ? bar('000') : <CountUp to={deals.length} format={v => Math.round(v).toLocaleString()} animate={!fromCache} />,
        sub: reading ? bar('of 00,000 live') : hasFlags
          ? <>of {partial ? '—' : liveLots.length.toLocaleString()} live</>
          : allDeals.length > 0
            ? <>{allDeals.length.toLocaleString()} elsewhere</>
            : <>none clears the 1.3× bar</>,
        title: `Live lots in ${marketName} whose comps median clears the estimate by at least 1.3×`,
      },
    ];
    if (hasFlags) {
      out.push({
        id: 'gap',
        k: 'Median gap',
        v: gapMultiple(Math.round(summary.medianGap)),
        tone: 'up',
        sub: 'under comps',
        title: 'Under comps: the comps median over the ask, the median across the live flags',
      });
    } else if (reading) {
      out.push({ id: 'gap', k: 'Median gap', v: bar('0.0×'), sub: bar('under comps') });
    }
    if (backtest) {
      // lib/record-lead decides WHETHER this scope has a record (a market
      // with no replayed flags prints none) and, where the replay published
      // this market's own median, that scoped figure with its own label
      // (D3) ONE RECORD FIGURE: the edge at the hammer, on every scope that has a record. A market with replayed
      // flags of its own keeps its own median in the cell's basis line, never in place of the lead.
      const lead = recordLead(backtest as Parameters<typeof recordLead>[0], recordScope(activeKey));
      if (lead && rec) {
        const own = lead.scope ? `${marketName} flags ${fmtSignedPct(lead.pct)} vs estimate, all-in` : null;
        out.push({
          id: 'record',
          k: 'The record',
          v: ptsText(rec.edge),
          tone: rec.edge > 0 ? 'up' : rec.edge < 0 ? 'down' : undefined,
          // the basis alone: with the n beside it the line was cut ("at the hammer · n …") in a five-cell strip
          sub: <>{rec.ham ? 'at the hammer' : 'all-in'}</>,
          title: `The edge ${rec.ham ? 'at the hammer' : 'all-in'}: flagged against unflagged lots, median vs estimate · n ${backtest.flagged.n.toLocaleString()}${rec.scope ? ` · ${rec.scope}` : ''}${own ? ` · ${own}` : ''}`,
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
        // (r4) the time is the figure; the countdown joins the house on the line under it. As one
        // figure ("8:53 AM · in 7h 31m") it was cut off in every strip narrower than a wide desktop's.
        v: closeMs != null && closeMs > 0 && closeMs < 24 * 3600e3 && dU != null && dU <= 0
          ? <CloseClock iso={nextHammer.saleDateTime!} windowHours={24} tail={false} />
          : shortDate(day),
        sub: closeMs != null && closeMs > 0 && closeMs < 24 * 3600e3 && dU != null && dU <= 0
          ? <CloseClock iso={nextHammer.saleDateTime!} windowHours={24} clock={false} />
          : nextHammer.auctionHouse,
        title: `The next flagged lot to close${nextHammer.auctionHouse ? `, at ${nextHammer.auctionHouse}` : ''}`,
      });
    }
    if (coverage) {
      out.push({
        id: 'coverage',
        k: 'Coverage',
        v: <CountUp to={coverage} format={v => compactCount(Math.round(v))} animate={!fromCache} />,
        sub: <>sold lots read</>,
        title: `Sold ${activeLabel} lots the engine has read`,
      });
    }
    return out;
  }, [deals.length, hasFlags, allDeals.length, liveLots.length, summary.medianGap, nextHammer, backtest, rec, coverage, activeKey, activeLabel, marketName, fromCache, partial, reading]);

  // ── THE LANES AS TABS: one board, three lanes (the Flags; the Gap and the
  // Sleepers when they have anything to say in this scope). /value#gap and
  // /value#sleepers open their lane.
  const gapAvail = !partial && (gapRows.length > 0 || gapPool.length > 0);
  const slpAvail = sleeperRows.length > 0 || sleeperQueue > 0;
  const laneShown = lane === 'gap' && gapAvail ? 'gap' : lane === 'sleepers' && slpAvail ? 'sleepers' : 'flags';
  /** the lane tabs answer the arrow keys (Left/Right, Home/End), focus following the selection */
  const onTabKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
    const order = (['flags', ...(gapAvail ? ['gap'] : []), ...(slpAvail ? ['sleepers'] : [])]) as ('flags' | 'gap' | 'sleepers')[];
    const at = order.indexOf(laneShown);
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? order.length - 1
      : (at + (e.key === 'ArrowRight' ? 1 : -1) + order.length) % order.length;
    e.preventDefault();
    changeLane(order[to]);
    requestAnimationFrame(() => document.getElementById(`vd-tab-${order[to]}`)?.focus());
  };
  const [filtersOpen, setFiltersOpen] = useState(false);
  /** Filters opens its panel under the control row. Down in the list that row is pinned and
   *  the panel would open off-screen above it: bring the panel into view under the row. */
  const toggleFilters = () => {
    const opening = !filtersOpen;
    setFiltersOpen(opening);
    if (!opening) return;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const bar = document.getElementById('narrow');
      const panel = document.getElementById('vd-filters');
      if (!bar || !panel) return;
      const need = bar.getBoundingClientRect().bottom - panel.getBoundingClientRect().top;
      if (need <= 0) return;
      // scrolling up brings the phone's top bar back, which pushes the pinned row down by its height
      const navBack = document.documentElement.getAttribute('data-lx-nav') === 'hidden'
        ? (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--lx-nav-h')) || 52) : 0;
      window.scrollBy({ top: -(need + navBack), behavior: 'instant' as ScrollBehavior });
    }));
  };
  /** SEE THE COMPS from the board: the sheet opens over the list, the Filters panel (if open) folds away behind
   *  it, and the row the reader tapped stays exactly where it was — closing the sheet returns to the same place.
   *  The row's position is measured before and after (the panel, or the first "reviewed today" line, changes the
   *  height above it) and the difference is scrolled away under the sheet. */
  const openComps = (lot: AuctionLot) => {
    let anchor: HTMLElement | null = null;
    try { anchor = document.querySelector<HTMLElement>(`[data-flip-id="${CSS.escape(lot.id)}"]`); } catch { anchor = null; }
    anchor = anchor || document.getElementById('board-top');
    const before = anchor ? anchor.getBoundingClientRect().top : null;
    markSeen(lot.id);
    setModalLot(lot);
    if (filtersOpen) setFiltersOpen(false);
    if (!anchor || before == null) return;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const d = anchor!.getBoundingClientRect().top - before;
      if (Math.abs(d) > 1) window.scrollBy({ top: d, behavior: 'instant' as ScrollBehavior });
    }));
  };
  const [helpOpen, setHelpOpen] = useState(false);
  const [measOpen, setMeasOpen] = useState(false);
  const [recMeasOpen, setRecMeasOpen] = useState(false);
  // the closing-window chips' counts: the flags that pass every OTHER filter, per window
  const winCounts = useMemo(() => {
    const opts = { prevVisitDay, baselines };
    const base: TriageFilters = { ...triage, win: null };
    const out: Record<string, number> = { all: 0 };
    for (const w of WINDOWS) out[w.key] = 0;
    for (const d of deals) {
      if (!passesTriage(d.lot, base, opts)) continue;
      out.all++;
      for (const w of WINDOWS) if (passesTriage(d.lot, { ...base, win: w.key }, opts)) out[w.key]++;
    }
    return out;
  }, [deals, triage, prevVisitDay, baselines]);
  // the filters behind the "Filters" chip (everything but the closing window)
  const moreFilters = (triage.cat ? 1 : 0) + (triage.house ? 1 : 0) + (triage.minUsd || triage.maxUsd ? 1 : 0) + (triage.newOnly ? 1 : 0) + triage.fx.length;
  // "Closing next" reads as an agenda: today, this week, later
  const closeGroupOf = (lot: AuctionLot): 'today' | 'week' | 'later' => {
    const dU = daysUntil(trueSaleDay(lot) || lot.saleDate);
    return dU == null || dU > 7 ? 'later' : dU <= 0 ? 'today' : 'week';
  };
  const closeGroupN = useMemo(() => {
    const n = { today: 0, week: 0, later: 0 };
    for (const d of visibleDeals) if (!hidden.has(d.lot.id)) n[closeGroupOf(d.lot)]++;
    return n;
  }, [visibleDeals, hidden]);
  const GROUP_WORDS = { today: 'Closing today', week: 'This week', later: 'Later' } as const;

  // ONE FLAG CELL (the scoped board's and the all-markets fallback's): the
  // photo on a plate, the title, the green call in words, the estimate
  // against the comps, the close. ONE LOT, ONE NUMBER (r8): the comps figure
  // is lib/lot-face's — the modal's, the lot page's.
  const flagRow = (d: (typeof deals)[number], i: number) => {
    const conf = d.lot.value?.signal ? null : (d.lot.signal?.confidence ?? d.signal?.confidence);
    const face = lotFace(d.lot);
    const callText = flagWords(d.lot, d.signal!.pct);
    const comps = compsText(d.lot);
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
    const group = sortMode === 'closing' && !crossMode ? closeGroupOf(d.lot) : null;
    const prevGroup = group && i > 0 ? closeGroupOf(visibleDeals[i - 1].lot) : null;
    const saved = isSaved(d.lot.id);
    const wasSeen = seen.has(d.lot.id);
    // set aside this visit: the seat says so and offers the way back
    if (hidden.has(d.lot.id)) {
      return (
        <div key={d.lot.id} className="vd-seat" data-flip-id={d.lot.id} role="status">
          <span>Hidden for today · <b>{maker && !title.toLowerCase().includes(maker.toLowerCase()) ? `${maker} · ` : ''}{title}</b></span>
          <button type="button" className="vd-act" onClick={() => undoHide(d.lot.id)}>Undo</button>
        </div>
      );
    }
    return (
      <React.Fragment key={d.lot.id}>
      {group && group !== prevGroup && (
        <div className="vd-group" role="presentation">
          <span>{GROUP_WORDS[group]}</span><i>{closeGroupN[group].toLocaleString()}</i>
        </div>
      )}
      <div className="ray-value-rowwrap ray-enter-card" data-flip-id={d.lot.id} data-seen={wasSeen || undefined}
        style={{ '--enter-delay': `${Math.min(i, 8) * 40}ms` } as React.CSSProperties}>
        <Link
          href={lotHref(d.lot.id)}
          className="ray-value-row"
          data-nav-row
          onClick={() => leaveFor(d.lot.id, trailIds)}
        >
          {/* The plate — a quiet monogram always behind, the photo over it;
              on a hotlink-block the plate shows through, never a gap */}
          <span className="ray-value-row-thumb" aria-hidden="true" style={{ position: 'relative' }}>
            <span className="vd-thumb-letter">{(maker || title).charAt(0)}</span>
            {d.lot.imageUrl && (
              <PlateImg src={sizedImg(httpsImg(d.lot.imageUrl), 240)} alt="" referrerPolicy="no-referrer" loading={i < 3 ? 'eager' : 'lazy'} decoding="async" width={160} height={160}
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }} />
            )}
          </span>
          <span className="vd-row-main">
            {/* desktop: the maker in ink, the work under it; a lot with no maker leads with the work, its label under it */}
            <span className="ray-value-row-maker" style={{ display: 'block' }} title={maker ? undefined : title}>
              {maker || title}
              {maker ? <LabelSuffix lot={d.lot} /> : null}
            </span>
            <span className="ray-value-row-title" style={{ display: 'block' }} title={maker ? title : undefined}>{maker ? title : (labelLineOf(d.lot) || d.lot.auctionHouse)}</span>
            {/* the phone's title: the work, led by its maker where the title does not name them */}
            <span className="vd-row-mobtitle" title={title}>
              {maker && !title.toLowerCase().includes(maker.toLowerCase()) ? `${maker} · ` : ''}{title}
            </span>
            {/* (pass 19) a watched lot's My max — the desk row's and the lot page's words (desk/words myMaxText) */}
            {myMaxOf(d.lot.id) != null && (
              <span className="vd-row-max">{myMaxText(d.lot, myMaxOf(d.lot.id))}</span>
            )}
            {/* the phone's one line of meta: the estimate against the comps */}
            <span className="vd-row-mobline">
              {estText}{comps ? <> · comps {comps}</> : null}{wasSeen ? <i> · seen</i> : null}
            </span>
            {/* the phone's foot: the call as a green chip, the close on the right */}
            <span className="vd-row-mobfoot">
              <span className="lx-signal is-good">{callText}</span>
              <span className="vd-row-mobclose" data-soon={today || past || undefined}>
                {today
                  ? <>closes {iso && new Date(iso).getHours() >= 17 ? 'tonight' : 'today'}</>
                  : past ? <>closing now</> : <>closes {shortDate(day)}</>}
              </span>
            </span>
          </span>
          <span className="ray-value-cell vd-gapcell">
            <span className="lx-signal is-good">{callText}</span>
          </span>
          <span className="ray-value-cell ray-value-cell-num ray-value-cell-est">{estimateOnly(d.lot)}</span>
          <span className="ray-value-cell ray-value-cell-num">
            {comps ?? <span className="sr-only">not on file</span>}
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
                : shortDate(day)}
            </b>
            <i>{d.lot.auctionHouse}</i>
          </span>
          {/* row-hover leader — the certificate sentence, the same
              statistic the modal shows; mono only on the figure */}
          <span className="ray-value-leader" aria-hidden="true">
            {comps
              ? <>comps <b>{comps}</b> at the hammer against the {estimateOnly(d.lot)} estimate · <span className="up">{callText}</span>{face.value ? <> · {FACE_LABEL.value} <b>{face.value.text}</b></> : null}</>
              : <><span className="up">{callText}</span>{d.signal!.basis ? <> · {d.signal!.basis} sales</> : null}</>}
          </span>
        </Link>
        {/* TRIAGE IN PLACE — siblings of the row link: the evidence, the watch, the pass */}
        <div className="vd-acts">
          <button type="button" className="vd-act" data-comps-btn aria-haspopup="dialog"
            aria-label="See the comps" onClick={() => openComps(d.lot)}>
            <span className="vd-act-l">See the comps</span><span className="vd-act-s" aria-hidden="true">Comps</span>
          </button>
          <button type="button" className="vd-act vd-act-watch" data-save-btn aria-pressed={saved}
            aria-label={saved ? 'Watching' : 'Watch'} title={saved ? 'Watching: tap to stop' : 'Watch'}
            onClick={() => { toggle(d.lot.id, d.lot); markSeen(d.lot.id); if (!saved) watchToast(); }}>
            <svg width="11" height="13" viewBox="0 0 12 14" fill="none" aria-hidden="true">
              <path d="M1.6 1.6h8.8v10.6L6 9.1l-4.4 3.1V1.6Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" fill={saved ? 'currentColor' : 'none'} />
            </svg>
            <span className="vd-act-l">{saved ? 'Watching' : 'Watch'}</span>
          </button>
          <button type="button" className="vd-act vd-act-no" aria-label="Not for me" title="Not for me: hide it for today" onClick={() => hideLot(d.lot)}>
            <span className="vd-act-l">Not for me</span><span className="vd-act-s" aria-hidden="true">✕</span>
          </button>
        </div>
      </div>
      </React.Fragment>
    );
  };

  const nearIds = nearRows.map(x => x.lot.id);
  const nearBlock = !hasFlags && !partial && nearRows.length > 0 ? (
    <section className="vd-near ray-enter" aria-labelledby="vd-near-h">
      <div className="vd-near-head">
        <h2 id="vd-near-h" className="lx-h2 vd-other-h">Closest to a flag</h2>
        <p>The {MARKET_NOUN[activeKey] ?? activeLabel} lots whose comps sit highest against the ask. A flag needs 1.3× and solid evidence; these are reads, not calls.</p>
      </div>
      <ol className="vd-near-list">
        {nearRows.map(({ lot, r }) => {
          const maker = makerLineOf(lot).name || '';
          const title = craftTitle(lot.title, lot.auctionHouse);
          const comps = compsText(lot);
          const est = (lot.estimateLow || lot.estimateHigh) ? `est. ${estimateOnly(lot)}` : formatEstimate(lot);
          const day = closeDayOf(lot);
          return (
            <li key={lot.id}>
              <Link href={lotHref(lot.id)} className="vd-near-row" data-nav-row onClick={() => leaveFor(lot.id, nearIds)}>
                {lot.imageUrl ? (
                  <span className="vd-near-thumb" aria-hidden="true">
                    <PlateImg src={sizedImg(httpsImg(lot.imageUrl), 240)} alt="" referrerPolicy="no-referrer" loading="lazy" decoding="async" width={112} height={112} />
                  </span>
                ) : null}
                <span className="vd-near-main">
                  <span className="vd-near-title" title={title}>{maker && !title.toLowerCase().includes(maker.toLowerCase()) ? `${maker} · ` : ''}{title}</span>
                  <span className="vd-near-meta">{est}{comps ? <> · comps {comps}</> : null}{day ? <> · closes {shortDate(day)}</> : null}</span>
                </span>
                <span className="vd-near-read">
                  <span className="lx-chip">comps {r >= 10 ? Math.round(r) : r.toFixed(1)}× the ask</span>
                  {r >= 1.3 ? <span className="vd-near-why">held back: evidence too thin</span> : null}
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  ) : null;
  const orderWords = crossMode || sortMode === 'priority'
    ? 'what matters most: size, measured edge, evidence, closing time'
    : sortMode === 'odds' ? 'calibrated odds; the deepest gap breaks ties' : 'the soonest hammer';

  // the desk's first screen — what replaces the loading line (and, at
  // build, the one thing a first-paint step prints)
  const body = (
        <RayEntrance animate={!fromCache}>
          <div className="rail ray-enter vd-switch" style={{ paddingTop: 'var(--space-4)' }}><MarketSwitch compact /></div>

          {/* ════ THE HEADER: the title, one line, the key figures. ════ */}
          <section id="desk" className="rail ray-enter vd-room vd-top">
            <div className="vd-head">
              <div className="vd-head-words">
                <h1 className="lx-h1 vd-h1">The value desk</h1>
                <p className={`lx-lede vd-lede${loadError || hasFlags || reading || crossMode ? ' vd-lede--plain' : ''}`}>
                  {loadError || hasFlags || reading || crossMode
                    ? <>Live lots priced under where the {activeLabel === 'collectible' ? 'market' : `${activeLabel} market`} clears.</>
                    : partial
                        ? <>The engine abstains rather than force a thin call.</>
                        : <>
                            No {activeLabel === 'collectible' ? 'lot' : `${activeLabel} lot`} clears the bar today:{' '}
                            {appraisedCount > 0
                              ? <>{appraisedCount.toLocaleString()} live lots read, none flagged</>
                              : <>{liveLots.length.toLocaleString()} live lots here, none read yet</>}
                            {nextHammer && <>, next hammer {shortDate(trueSaleDay(nextHammer))}</>}.
                          </>}
                </p>
              </div>
              {!loadError && <div className="vd-head-figs">
                {/* THE PHONE'S STRIP IS ONE LINE (round 5): the three figures, and the method behind the chevron.
                    It was three cells and a link, 130px that pushed the first flag under the fold. */}
                <button type="button" className="vd-statline" aria-expanded={measOpen} aria-controls="vd-meas" onClick={() => setMeasOpen(v => !v)}
                  title="How this is measured">
                  <span className="vd-statline-t">
                    {reading
                      ? <span className="vd-sk-t" aria-hidden="true">000 flags · 0.0× median gap · +00 pts record</span>
                      : <>
                          <span><b>{deals.length.toLocaleString()}</b> {activeKey !== 'all' && !hasFlags ? `${MARKET_NOUN[activeKey] ?? activeLabel} ` : ''}{deals.length === 1 ? 'flag' : 'flags'}</span>
                          {!hasFlags && allDeals.length > 0 && <span><b>{allDeals.length.toLocaleString()}</b> in other markets</span>}
                          {hasFlags && <span><b className="is-good">{gapMultiple(Math.round(summary.medianGap))}</b> median gap</span>}
                          {recShown && rec && <span><b className={rec.edge > 0 ? 'is-good' : rec.edge < 0 ? 'is-bad' : undefined}>{ptsText(rec.edge)}</b> record</span>}
                        </>}
                  </span>
                  <span className="sr-only">How this is measured</span>
                  <svg className="vd-statline-chev" width="8" height="13" viewBox="0 0 8 13" fill="none" aria-hidden="true"><path d="M1.5 1.5l5 5-5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </button>
                <DialStrip dials={dials} />
                <button type="button" className="vd-helpbtn vd-measbtn" aria-expanded={measOpen} aria-controls="vd-meas" onClick={() => setMeasOpen(v => !v)}>
                  How this is measured
                </button>
              </div>}
            </div>
            {measOpen && !loadError && (
              <dl id="vd-meas" className="lx-note vd-meas">
                {dials.filter(d => d.title).map(d => (
                  <div key={d.id}><dt>{d.k}</dt><dd>{d.title}</dd></div>
                ))}
                <div><dt>The whole method</dt><dd><Link href="/receipts">The public record</Link> grades every call against what was paid.</dd></div>
              </dl>
            )}
          </section>

          {/* phase-2 failed: the ledger stands on the precomputed stamps —
              say what's missing instead of blanking the page */}
          {fullError && !loadError && (
            <div className="rail ray-enter vd-warn" role="status">
              <span>Part of the book didn&rsquo;t load, so some comps are missing.</span>
              <button type="button" className="lx-pill lx-pill--sm" onClick={() => retryFullLoad()}>Try again</button>
            </div>
          )}

          {/* ════ THE BOARD: the lanes as tabs, one sticky chip row (the closing
              window, the order, the filters), then the lots. ════ */}
          {reading && <ValueSkeleton part="board" />}
          <div className="vd-desk" style={reading ? { display: 'none' } : undefined}>
          {(gapAvail || slpAvail) && (
            <div className="rail ray-enter vd-tabs-wrap">
              <div className="lx-tabs" role="tablist" aria-label="Lanes" onKeyDown={onTabKey}>
                <button type="button" role="tab" id="vd-tab-flags" aria-controls="flags" tabIndex={laneShown === 'flags' ? 0 : -1} className="lx-tab" aria-selected={laneShown === 'flags'} data-empty={deals.length === 0 || undefined} onClick={() => changeLane('flags')}>
                  Flags{deals.length > 0 ? <> <i>{deals.length.toLocaleString()}</i></> : null}
                </button>
                {gapAvail && (
                  <button type="button" role="tab" id="vd-tab-gap" aria-controls="gap" tabIndex={laneShown === 'gap' ? 0 : -1} className="lx-tab" aria-selected={laneShown === 'gap'} data-empty={gapRows.length === 0 || undefined}
                    title={gapRows.length === 0 ? 'No lot is in the Gap today' : undefined} onClick={() => changeLane('gap')}>
                    The Gap{gapRows.length > 0 ? <> <i>{gapRows.length.toLocaleString()}</i></> : null}
                  </button>
                )}
                {slpAvail && (
                  <button type="button" role="tab" id="vd-tab-sleepers" aria-controls="sleepers" tabIndex={laneShown === 'sleepers' ? 0 : -1} className="lx-tab" aria-selected={laneShown === 'sleepers'} data-empty={sleeperRows.length === 0 || undefined}
                    title={sleeperRows.length === 0 ? 'No sleeper closes inside seven days' : undefined} onClick={() => changeLane('sleepers')}>
                    Sleepers{sleeperRows.length > 0 ? <> <i>{sleeperRows.length.toLocaleString()}</i></> : null}
                  </button>
                )}
              </div>
            </div>
          )}

          {!crossMode && hasFlags && (
            <div id="narrow" className="vd-bar vd-room">
              <div className="rail vd-bar-in">
                {/* built for a phone first: the closing window as four equal
                    segments, then the order (one labelled select) and Filters */}
                <div className="vd-ctl">
                  <div className="vd-seg" role="group" aria-label="Closing window">
                    <button type="button" aria-pressed={!triage.win} onClick={() => changeTriage(t => ({ ...t, win: null }))}>
                      All{laneShown === 'flags' ? <i>{winCounts.all.toLocaleString()}</i> : null}
                    </button>
                    {WINDOWS.map(w => (
                      <button key={w.key} type="button" aria-pressed={triage.win === w.key} title={w.label}
                        onClick={() => changeTriage(t => ({ ...t, win: t.win === w.key ? null : w.key }))}>
                        {w.key === '48h' ? '48h' : w.key === 'week' ? 'Week' : w.label}{laneShown === 'flags' ? <i>{(winCounts[w.key] ?? 0).toLocaleString()}</i> : null}
                      </button>
                    ))}
                  </div>
                  <div className="vd-ctl2">
                    {laneShown === 'flags' && (
                      <label className="vd-order">
                        <span>Sort</span>
                        <select aria-label="Board order" value={sortMode} onChange={e => changeSort(e.target.value as BoardOrder)}>
                          <option value="priority">Matters most</option>
                          <option value="odds">Odds</option>
                          <option value="closing">Closing next</option>
                        </select>
                      </label>
                    )}
                    {/* (Nov 30, critic 21) on a phone the closing window lives INSIDE Filters and the pill says which
                        one is on ("Filters · This week"): lanes, then this one row, then the flags */}
                    <button type="button" className="vd-filt" aria-expanded={filtersOpen} aria-controls="vd-filters" data-on={moreFilters > 0 || undefined} data-win={triage.win || undefined}
                      onClick={toggleFilters}>
                      Filters{triage.win ? <span className="vd-filt-win"> · {WINDOWS.find(w => w.key === triage.win)?.label}</span> : null}{moreFilters > 0 ? <i>{moreFilters}</i> : null}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
          {!crossMode && hasFlags && filtersOpen && (
            <div id="vd-filters" className="rail vd-filters">
              <TriageBar
                lots={flagLots}
                cats={activeKey === 'all' ? undefined : MARKET_CATS[activeKey]}
                // ONE TAXONOMY (critic 21): on the total market the market switch above IS the category control, so
                // the panel offers no second set of category names ("Entertainment & Music" under "Culture"). Inside
                // a market the chips are its own sub-categories, and say so.
                showSubs={activeKey !== 'all' || !!triage.cat}
                subsLabel={activeKey === 'all' ? 'Category' : `Category within ${MARKETS.find(m => m.key === activeKey)?.label ?? activeLabel}`}
                filters={triage}
                onChange={changeTriage}
                prevVisitDay={prevVisitDay}
                baselines={baselines}
                shown={dealsView.length}
                total={deals.length}
                label="Narrow the lanes"
              />
            </div>
          )}

          <div id="board-top" aria-hidden="true" />
          {laneShown === 'flags' && (
          <section id="flags" role={gapAvail || slpAvail ? 'tabpanel' : undefined} aria-labelledby={gapAvail || slpAvail ? 'vd-tab-flags' : undefined} className="ray-value-section rail vd-room vd-flags">
            <h2 className="sr-only">Flags</h2>
            {/* TODAY'S CALL — the first, larger card (DeskCall): pickCall's
                lot, lot-face's figures; the ledger sits behind "See the comps" */}
            {callShown && call && (
              <div id="call" className="ray-enter vd-room vd-callsec" style={{ '--enter-delay': '40ms' } as React.CSSProperties}>
                <DeskCall
                  key={call.lot.id}
                  call={call}
                  saved={isSaved(call.lot.id)}
                  seen={seen.has(call.lot.id)}
                  onToggleSave={watchToggle}
                  onSeeComps={openComps}
                  onOpen={id => leaveFor(id, trailIds)}
                />
              </div>
            )}

            {/* A MARKET WITH NO FLAGS OF ITS OWN (round 5): say so first, with the next step; the other markets'
                flags follow under their own heading. It listed 130 other-market rows under a selected "Watches". */}
            {crossMode && (
              <>
                <div className="vd-empty vd-none ray-enter" role="status">
                  <h2 className="vd-none-h">No {MARKET_NOUN[activeKey] ?? activeLabel} flags today</h2>
                  <p>
                    {partial
                      ? <>The live {MARKET_NOUN[activeKey] ?? activeLabel} lots are still being read.</>
                      : appraisedCount > 0
                        ? <>lectr could read {appraisedCount.toLocaleString()} of {liveLots.length.toLocaleString()} live {MARKET_NOUN[activeKey] ?? activeLabel} lots{'\u00a0'}· none clears the bar today. The rest have too few comparable sales to price.</>
                        : <>lectr could not read any of the {liveLots.length.toLocaleString()} live {MARKET_NOUN[activeKey] ?? activeLabel} lots yet: too few comparable sales to price them.</>}
                  </p>
                  <div className="vd-empty-links">
                    <Link href={`/${activeKey}#on-the-block`} className="lx-pill lx-pill--sm lx-pill--ink">Browse live {MARKET_NOUN[activeKey] ?? activeLabel} lots</Link>
                    <button type="button" className="lx-pill lx-pill--sm" onClick={() => setMarket('all')}>
                      See all {allDeals.length.toLocaleString()} {allDeals.length === 1 ? 'flag' : 'flags'}
                    </button>
                  </div>
                </div>
                {nearBlock}
                <h2 className="lx-h2 vd-other-h">Flags in other markets</h2>
              </>
            )}
            {(hasFlags || crossMode) && boardDeals.length > 0 && (
              <div className="vd-board-head ray-enter">
                <p>
                  <b>{boardDeals.length.toLocaleString()}</b> {callShown ? 'more ' : ''}{boardDeals.length === 1 ? 'flag' : 'flags'}
                  {isTriageActive(triage) && !crossMode ? <> of {deals.length.toLocaleString()}</> : null}
                  <span className="vd-board-order"> · by {orderWords}</span>
                </p>
                {/* /value bare resolves to the STORED market, so the switch
                    goes through setMarket (pushStates the bare path, flips storage) */}
                <button type="button" className="vd-helpbtn" aria-expanded={helpOpen} onClick={() => setHelpOpen(v => !v)}>How to read</button>
              </div>
            )}
            {helpOpen && (
              <div className="lx-note vd-lane-help">
                Each row is a live lot whose <Term k="comps">comps median</Term> clears its
                estimate by at least 1.3×; the gap is that multiple. <Term k="odds">Odds</Term> are the share of
                historical calls at that ratio which beat the high estimate. Tap a row to open the lot, and Next on
                the lot walks this board in order; See the comps opens the evidence here. On a keyboard j/k walk
                the rows, c opens the comps, s watches.
              </div>
            )}
            {/* the day's progress through the board, and the way to fold away what is done */}
            {(hasFlags || crossMode) && boardDeals.length > 0 && (reviewedN > 0 || hideSeen) && (
              <div className="vd-prog">
                <span className="vd-prog-bar" aria-hidden="true"><span style={{ transform: `scaleX(${Math.min(1, reviewedN / Math.max(1, scopeDeals.length))})` }} /></span>
                <span className="vd-prog-t"><b>{reviewedN.toLocaleString()}</b> of {scopeDeals.length.toLocaleString()} reviewed today</span>
                <button type="button" className="lx-chip vd-prog-chip" aria-pressed={hideSeen}
                  onClick={() => { touched.current = new Set(); setHideSeen(v => !v); }}>
                  Hide reviewed
                </button>
              </div>
            )}
            <div ref={boardRef} className="ray-enter vd-board">
              {visibleDeals.length > 0 && <div className="ray-value-head" aria-hidden="true">
                <span />
                <span className="kicker">Lot</span>
                <span className="kicker">The call</span>
                <span className="kicker" style={{ textAlign: 'right' }}>Estimate</span>
                <span className="kicker" style={{ textAlign: 'right' }} title="The median its comparable lots sold for, at the hammer (before buyer’s premium): the figure the call is measured on">Comps <i className="vd-colsub">at the hammer</i></span>
                <span className="kicker" style={{ textAlign: 'right' }}>Odds{uniformOdds != null && <> {uniformOdds}%</>}</span>
                <span className="kicker">Closes</span>
              </div>}
              {loadError ? (
                /* the book did not arrive: say that, and only that */
                <div className="vd-empty ray-enter" role="status">
                  <p>The live book didn&rsquo;t load, so there is nothing to show yet. The record is still readable.</p>
                  <div className="vd-empty-links">
                    <button type="button" className="lx-pill lx-pill--sm lx-pill--ink" onClick={() => retryFullLoad()}>Try again</button>
                    <Link href="/receipts" className="lx-pill lx-pill--sm">See the public record</Link>
                  </div>
                </div>
              ) : !hasFlags && !crossMode ? (
                /* zero flags and no other market's to show: abstention is
                   stated, the doors stay open */
                <div className="vd-empty ray-enter">
                  <p>
                    {partial ? <>The live lots are still being read.</> : appraisedCount > 0
                      ? <>lectr could read {appraisedCount.toLocaleString()} of {liveLots.length.toLocaleString()} live {activeKey === 'all' ? '' : `${MARKET_NOUN[activeKey] ?? activeLabel} `}lots{'\u00a0'}· none clears the bar today. A blank beats a wrong number.</>
                      : <>lectr could not read any of the {liveLots.length.toLocaleString()} live {activeKey === 'all' ? '' : `${MARKET_NOUN[activeKey] ?? activeLabel} `}lots yet: too few comparable sales to price them.</>}
                  </p>
                  <div className="vd-empty-links">
                    {activeKey !== 'all' && (
                      <button type="button" className="lx-pill lx-pill--sm lx-pill--ink" onClick={() => setMarket('all')}>Switch to all markets</button>
                    )}
                    <Link href={activeKey === 'all' ? '/' : `/analytics/${activeKey}`} className="lx-pill lx-pill--sm">
                      {activeKey === 'all' ? 'Browse everything live' : `The ${activeLabel} research desk`}
                    </Link>
                  </div>
                  {nearBlock}
                </div>
              ) : boardDeals.length === 0 ? (
                /* flags exist, the triage row cut them all: say which filters,
                   when the nearest flag hammers, and offer each filter back */
                <div className="vd-empty ray-enter">
                  <p>
                    {!isTriageActive(triage)
                      ? <>Today&rsquo;s call above is the only flag live in the {activeLabel} market.</>
                      : dealsView.length > 0
                        ? <>Only today&rsquo;s call passes these filters ({filterWords}).</>
                        : <>No flag passes these filters ({filterWords}){soonestOutsideWindow ? <>; the soonest that fits the rest hammers {shortDate(soonestOutsideWindow)}</> : null}.</>}
                  </p>
                  <div className="vd-empty-links">
                    {isTriageActive(triage) && (
                      <button type="button" className="lx-pill lx-pill--sm lx-pill--ink" onClick={() => changeTriage(TRIAGE_DEFAULTS)}>
                        Clear filters
                      </button>
                    )}
                    {relaxations.map(r => (
                      <button key={r.k} type="button" className="lx-pill lx-pill--sm" onClick={() => changeTriage(r.next)}>
                        {r.label} · {r.n} {r.n === 1 ? 'flag' : 'flags'}
                      </button>
                    ))}
                    {!isTriageActive(triage) && (
                      <Link href="/" className="lx-pill lx-pill--sm">See today&rsquo;s calls</Link>
                    )}
                  </div>
                </div>
              ) : visibleDeals.length === 0 ? (
                /* every row here is already reviewed and folded away */
                <div className="vd-empty ray-enter">
                  <p>Every flag here is reviewed. {reviewedN.toLocaleString()} of {scopeDeals.length.toLocaleString()} done today.</p>
                  <div className="vd-empty-links">
                    <button type="button" className="lx-pill lx-pill--sm lx-pill--ink" onClick={() => setHideSeen(false)}>Show reviewed</button>
                  </div>
                </div>
              ) : (
                visibleDeals.slice(0, shown).map(flagRow)
              )}
            </div>
            {visibleDeals.length > shown && (
              <div className="ray-enter vd-more">
                <button type="button" className="lx-pill" onClick={() => setShown(n => n + ROWS_PAGE)}>
                  Show {Math.min(ROWS_PAGE, visibleDeals.length - shown)} more
                  <i>{shown.toLocaleString()} of {visibleDeals.length.toLocaleString()}</i>
                </button>
              </div>
            )}
            {/* THE END OF THE BOARD is not a dead end: say it is all, offer the next step */}
            {visibleDeals.length > 0 && visibleDeals.length <= shown && (
              <div className="vd-end">
                <span>That is all {(visibleDeals.filter(d => !hidden.has(d.lot.id)).length + (callShown ? 1 : 0)).toLocaleString()}</span>
                {!crossMode && triage.win !== 'today' && (winCounts.today ?? 0) > 0
                  ? <button type="button" className="lx-pill lx-pill--sm" onClick={() => changeTriage(t => ({ ...t, win: 'today' }))}>See what closes today</button>
                  : !crossMode && isTriageActive(triage)
                    ? <button type="button" className="lx-pill lx-pill--sm" onClick={() => changeTriage(TRIAGE_DEFAULTS)}>See all {deals.length.toLocaleString()} flags</button>
                    : slpAvail && sleeperRowsView.length > 0
                      ? <button type="button" className="lx-pill lx-pill--sm" onClick={() => changeLane('sleepers')}>See the {sleeperRowsView.length.toLocaleString()} sleepers</button>
                      : <Link href="/" className="lx-pill lx-pill--sm">See today&rsquo;s calls</Link>}
              </div>
            )}
          </section>
          )}

          {/* ── THE GAP ── (its measurable inventory counts the whole live
              book: the lane waits for it) */}
          {laneShown === 'gap' && <SectionBoundary label="The Gap"><GapAnnex rows={gapRowsView} total={gapRows.length} measured={gapMeasured} validated={gapValidated} receipts={receipts} activeKey={activeKey} play={!ray.fromCache} isSaved={isSaved} onToggleSave={watchToggle} onOpen={leaveFor} onClear={() => changeTriage(TRIAGE_DEFAULTS)} onFlags={() => changeLane('flags')} flagsN={crossMode ? allDeals.length : dealsView.length} /></SectionBoundary>}

          {/* ── THE SLEEPERS ── */}
          {laneShown === 'sleepers' && <SectionBoundary label="The Sleepers"><SleepersAnnex rows={sleeperRowsView} total={sleeperRows.length} queued={sleeperQueue} receipts={receipts} activeLabel={activeLabel} play={!fromCache} isSaved={isSaved} onToggleSave={watchToggle} onOpen={leaveFor} onClear={() => changeTriage(TRIAGE_DEFAULTS)} onFlags={() => changeLane('flags')} flagsN={crossMode ? allDeals.length : dealsView.length} /></SectionBoundary>}

          </div>

          {partial && <ValueSkeleton part="below" />}
          {!partial && (<>
          {/* ════ THE RECORD, ONE BAND ════
              ONE lead figure (`rec`, above): the edge at the hammer, with its
              n, the markets it covers and the years. All-in is the labelled
              secondary. One chart (its caption says the set it draws). The
              graded flags, the settled calls and the fine print sit behind
              three disclosures. */}
          {backtest && rec && (
            <div id="record" className="vd-room vd-record">
              <section className="rail ray-enter" style={{ '--enter-delay': '60ms' } as React.CSSProperties}>
                <div className="vd-record-grid">
                  <div className="vd-record-lead">
                    <h2 className="lx-h2">The record</h2>
                    <div className="lx-stat lx-stat--lead">
                      <span className={`lx-stat-v${rec.edge > 0 ? ' is-good' : rec.edge < 0 ? ' is-bad' : ''}`}>{ptsText(rec.edge)}</span>
                      <span className="lx-stat-k">the edge {rec.ham ? 'at the hammer' : 'all-in'}, flagged over unflagged lots</span>
                      <span className="lx-stat-s">
                        n&nbsp;=&nbsp;{backtest.flagged.n.toLocaleString()} flags{rec.scope ? <> · {rec.scope}</> : null}
                      </span>
                      <button type="button" className="vd-helpbtn vd-measbtn" aria-expanded={recMeasOpen} aria-controls="vd-recmeas" onClick={() => setRecMeasOpen(v => !v)}>
                        How this is measured
                      </button>
                    </div>
                    {recMeasOpen && (
                      <p id="vd-recmeas" className="lx-note vd-recmeas">
                        Every flag the engine would have raised is replayed over history and scored on what the lot did next:
                        flagged lots {fmtSignedPct(rec.f)} against unflagged lots {fmtSignedPct(rec.u)}, the median {rec.ham ? 'hammer' : 'all-in price'} vs
                        the estimate. The edge is the difference. n&nbsp;=&nbsp;{backtest.flagged.n.toLocaleString()} flagged, {backtest.unflagged.n.toLocaleString()} unflagged.
                      </p>
                    )}
                    <div className="vd-record-pair">
                      {rec.ham && (
                        <div className="lx-stat" title={`Buyer's premium included: flagged ${fmtSignedPct(backtest.flagged.medianPerfPct)}, unflagged ${fmtSignedPct(backtest.unflagged.medianPerfPct)}`}>
                          <span className="lx-stat-v">{ptsText(rec.allInEdge)}</span>
                          <span className="lx-stat-k">the edge all-in</span>
                        </div>
                      )}
                      <div className="lx-stat" title={backtest.flagged.hammerBeatPct != null ? 'Of flagged lots, at the hammer' : 'Of flagged lots, all-in'}>
                        <span className="lx-stat-v">{Math.round(backtest.flagged.hammerBeatPct ?? backtest.flagged.beatHighPct)}%</span>
                        <span className="lx-stat-k">beat the high estimate · {backtest.unflagged.hammerBeatPct ?? backtest.unflagged.beatHighPct}% unflagged</span>
                      </div>
                    </div>
                    <Link href="/receipts" className="lx-pill lx-pill--ink vd-record-cta">See the full record</Link>
                  </div>
                  <div className="vd-record-chart">
                    <RecordByYear backtest={backtest} compact />
                  </div>
                </div>

                <div className="vd-discs">
                  {flagGraded && flagGraded.rows.length > 0 && (
                    <details id="graded" className="vd-disc">
                      <summary>
                        <span>The last {flagGraded.days} days</span>
                        <i>{flagGraded.hits} of {flagGraded.n} {flagGraded.n === 1 ? 'flag' : 'flags'} beat the high estimate</i>
                      </summary>
                      <div className="vd-disc-in">
                        {flagGraded.rows.map(r => {
                          const delta = r.ham > 0 && r.top > 0 ? Math.round((r.ham / r.top - 1) * 100) : null;
                          return (
                            <Link key={r.id} href={lotHref(r.id)} className="vd-tape-row"
                              onClick={() => { saveReturn(); setTrail(flagGraded.rows.map(x => x.id), 'The record', hereHref()); }}>
                              <span style={{ minWidth: 0 }}>
                                <span className="vd-tape-title">{r.t ? craftTitle(r.t) : r.id}</span>
                                <span className="vd-tape-maker">
                                  {r.ham > 0 ? <>hammer {fmtFace(r.ham)}</> : <>bought in</>} · high estimate {fmtFace(r.top)}{r.sd ? ` · ${shortDate(r.sd)}` : ''}
                                </span>
                              </span>
                              <span className={`lx-signal ${r.hit ? 'is-good' : 'is-bad'}`}>
                                {r.ham > 0 && delta != null ? fmtSignedPct(delta) : 'missed'}
                              </span>
                            </Link>
                          );
                        })}
                        <p className="lx-figure-cap">
                          {flagGraded.n > flagGraded.rows.length ? <>The {flagGraded.rows.length} newest of {flagGraded.n} graded. </> : null}Hammer basis, graded on the last value served before the sale. The high estimate is the house-adjusted top the odds are fit to. A bought-in lot is a miss.
                        </p>
                      </div>
                    </details>
                  )}
                  {settled && settled.length > 0 && (
                    <details id="tape" className="vd-disc">
                      <summary>
                        <span>Settled calls</span>
                        <i>logged before the hammer, graded at it</i>
                      </summary>
                      <div className="vd-disc-in">
                        {/* one row per LOT (Oct 9 r6): every call stays, stacked under the one realized price */}
                        {settledByLot.map(({ id, calls }) => {
                          const s0 = calls.find(c => c.t) || calls[0];
                          return (
                            <Link key={id} href={lotHref(id)} className="vd-tape-row"
                              onClick={() => { saveReturn(); setTrail(settledByLot.map(x => x.id), 'The record', hereHref()); }}>
                              <span style={{ minWidth: 0 }}>
                                <span className="vd-tape-title">{s0.t ? craftTitle(s0.t) : s0.h ? `${s0.h} lot (title not on file)` : 'Untitled lot'}</span>
                                <span className="vd-tape-maker">sold for {formatPrice(s0.r)} all-in{s0.sd ? ` · ${shortDate(s0.sd)}` : ''}{s0.h ? ` · ${s0.h}` : ''}</span>
                              </span>
                              <span className="vd-tape-cells">
                                {calls.map(s => {
                                  const delta = s.p > 0 ? Math.round((s.r / s.p - 1) * 100) : null;
                                  const kind = ({ card: 'comps call', vsbid: 'bid projection', gap: 'gap call', quiet: 'sleeper appraisal' } as Record<string, string>)[s.k] || s.k;
                                  return (
                                    <span key={s.k} className="vd-tape-vs">
                                      {kind} {formatPrice(s.p)}
                                      {delta != null && <> <span data-tone={Math.abs(delta) <= 30 ? 'up' : 'down'}>{fmtSignedPct(delta)}</span></>}
                                    </span>
                                  );
                                })}
                              </span>
                            </Link>
                          );
                        })}
                        <p className="lx-figure-cap">
                          Comps calls and bid projections, each against the price paid: green landed within 30% of it, red missed by more.
                        </p>
                      </div>
                    </details>
                  )}
                  <details className="vd-disc">
                    <summary>
                      <span>The fine print</span>
                      <i>the worst year, the year to date, what is counted</i>
                    </summary>
                    <div className="vd-disc-in vd-honesty">
                      {backtest.flagged.failToSellPct != null && backtest.above.failToSellPct != null ? (
                        <div className="vd-honesty-row">
                          <span>Failed to sell</span>
                          <span><b>{backtest.flagged.failToSellPct.toFixed(1)}%</b> of flagged lots · {backtest.above.failToSellPct}% of lots called &ldquo;above market&rdquo;</span>
                        </div>
                      ) : (
                        <div className="vd-honesty-row">
                          <span>&ldquo;Above market&rdquo; calls</span>
                          <span><b>{fmtSignedPct(backtest.above.medianPerfPct)}</b> all-in vs estimate: under both groups, so the ordering holds</span>
                        </div>
                      )}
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
                    </div>
                  </details>
                </div>
              </section>
            </div>
          )}

          {/* ════ HOW IT WORKS: the three lanes in one compact block, each
              in its own words (pickCall/comps ladder, lanes.ts). No
              thresholds invented, no new signal labels. ════ */}
          <section id="reads" className="rail ray-enter vd-room vd-how">
            <div id="engine" className="lx-sec-head vd-how-head">
              <div>
                <h2 className="lx-h2">How it works</h2>
                <p className="lx-sec-note">
                  A read is comps, not opinion: same maker, same form, size-banded; medians, never means. Where the data can&rsquo;t carry a call, the engine abstains.
                </p>
              </div>
              <Link href="/blog/how-we-built-the-pricing-engine" className="lx-pill lx-pill--sm">Read how it&rsquo;s built</Link>
            </div>
            <div className="vd-how-grid">
              <div className="lx-card vd-how-card">
                <h3>The Flags</h3>
                <p>Live lots whose comps median clears the estimate by at least 1.3&times;, ranked by calibrated odds and confidence-gated.</p>
                <span>Record: the certified replay above</span>
              </div>
              <div className="lx-card vd-how-card">
                <h3>The Gap</h3>
                <p>No-estimate lots whose projected close (the live bid times its room&rsquo;s close multiple) sits at least 25% under the value floor.</p>
                <span>Record: accruing on the forward tape</span>
              </div>
              <div className="lx-card vd-how-card">
                <h3>The Sleepers</h3>
                <p>Verified-fair lots with no printed bid yet, closing inside seven days; fairness is measured against the engine&rsquo;s own appraisal.</p>
                <span>Record: accruing on the forward tape</span>
              </div>
            </div>
          </section>

          </>)}

          {modalLot && !partial && (
            <ComparableModal
              lot={modalLot}
              allLots={marketLots}
              onClose={() => setModalLot(null)}
              saved={isSaved(modalLot.id)}
              onToggleSave={id => watchToggle(id, modalLot)}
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
        .terminal-shell {
          --lx-ground: var(--color-bg);
          --lx-raised: var(--color-bg-elevated, var(--color-bg));
          --lx-ink: var(--color-fg);
          --lx-ink-2: var(--color-text-secondary);
          --lx-ink-3: var(--color-text-muted);
          --lx-line: var(--hairline, rgba(28, 25, 23, 0.10));
          --lx-good: var(--color-up);
          --lx-bad: var(--color-down-text, var(--color-down));
        }

        /* ── rhythm ── */
        .vd-room { scroll-margin-top: 128px; }
        .vd-top { padding-top: var(--s-5); }
        .vd-sec { padding-block: 0 var(--s-7); }
        .vd-annex.vd-sec { padding-block: var(--s-4) var(--s-7); }

        /* ── THE HEADER: the title, one line, the figures in one tight strip ── */
        .vd-head { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--s-4); }
        .vd-h1 { font-size: 40px; letter-spacing: -0.025em; line-height: 1.08; }
        @media (min-width: 641px) { .vd-record .lx-h2, .vd-how .lx-h2 { font-size: 28px; letter-spacing: -0.02em; } }
        .vd-lede { margin-top: 8px; font-size: 16px; line-height: 1.45; max-width: 44ch; }
        /* (r4) the title beside the strip only where five cells have room for their figures: at 900 to 1179 the
           strip was 580px for five cells, and "8:53 AM" and "hammer · n 2,879" were cut. Below 1180 it sits under
           the title at the full width. */
        @media (min-width: 1180px) {
          .vd-head { grid-template-columns: minmax(0, 4fr) minmax(0, 8fr); gap: 32px; align-items: end; }
        }
        .vd-head-figs { min-width: 0; display: flex; flex-direction: column; align-items: flex-end; }
        .vd-head-figs .vd-stats { width: 100%; }
        .vd-measbtn { padding: 10px 0 2px; min-height: 44px; font-size: 12.5px; color: var(--lx-ink-2); }
        .vd-meas { margin: 6px 0 0; display: grid; gap: 8px; }
        .vd-meas > div { display: grid; grid-template-columns: minmax(0, 150px) minmax(0, 1fr); gap: 4px 16px; }
        .vd-meas dt { font-size: 13px; font-weight: 500; color: var(--lx-ink); }
        .vd-meas dd { margin: 0; font-size: 13px; line-height: 1.5; color: var(--lx-ink-2); }
        .vd-meas a { color: inherit; text-underline-offset: 3px; }
        .vd-recmeas { margin: 0; font-size: 13px; line-height: 1.55; }
        .vd-record-lead .vd-measbtn { padding: 4px 0 0; text-align: left; }
        @media (max-width: 640px) { .vd-meas > div { grid-template-columns: minmax(0, 1fr); } }
        .vd-stats {
          display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); grid-template-columns: none; gap: 0;
          border: 1px solid var(--lx-line); border-radius: var(--r-card); background: var(--lx-raised);
        }
        .vd-stats .lx-stat { padding: 14px 18px 13px; gap: 3px; border-left: 1px solid var(--lx-line); }
        .vd-stats .lx-stat:first-child { border-left: 0; }
        .vd-stats .lx-stat-k { font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .vd-stats .lx-stat-v { font-size: 24px; white-space: nowrap; overflow-wrap: normal; line-height: 1.15; }
        .vd-stats .lx-stat-s { font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: none; }
        @media (max-width: 899px) {
          .vd-stats .lx-stat:nth-child(n+5) { display: none; }
        }
        @media (min-width: 1180px) { .vd-head .vd-stats .lx-stat { padding-inline: 15px; } }
        @media (max-width: 640px) {
          .vd-top { padding-top: var(--s-4); }
          .vd-lede { font-size: 15px !important; margin-top: 6px; }
          .vd-head { gap: 14px; }
          .vd-stats .lx-stat:nth-child(n+4) { display: none; }
          .vd-stats { grid-auto-flow: row; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.3fr); }
          .vd-stats .lx-stat { padding: 11px 12px 10px; }
          .vd-board-order { display: none; }
          .vd-stats .lx-stat-k { font-size: 12px; }
          /* a narrow phone wraps the basis line at a word; it never cuts "live" to "li…" */
          .vd-stats .lx-stat-s { white-space: normal; overflow: visible; line-height: 1.3; }
        }

        /* ── THE DESK, HOLDING ITS PLACE (ValueSkeleton) ── */
        .vd-sk-t {
          color: transparent !important; -webkit-text-fill-color: transparent; user-select: none; border-radius: 6px;
          background: color-mix(in srgb, var(--lx-ink) 6%, transparent); -webkit-box-decoration-break: clone; box-decoration-break: clone;
        }
        .vd-sk .lx-tab { cursor: default; }
        .vd-sk .vd-seg button { cursor: default; }
        .vd-sk .vd-seg button:not([aria-pressed="true"]) { color: var(--lx-ink-3); }
        .vd-sk .vd-order, .vd-sk .vd-filt { cursor: default; color: var(--lx-ink-3); }
        .vd-sk-sel { flex: 1 1 0; min-width: 0; font-size: 13.5px; font-weight: 450; color: var(--lx-ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .vd-sk .vd-call-kicker::before { background: color-mix(in srgb, var(--lx-ink) 12%, transparent); }
        .vd-sk .vd-call-gap b, .vd-sk .vd-call-gap span { color: transparent; }
        .vd-sk .vd-call-img { border-color: transparent; background-color: color-mix(in srgb, var(--lx-ink) 5%, transparent); }
        .vd-sk .vd-call-ctas .lx-pill { border-color: transparent; background-color: color-mix(in srgb, var(--lx-ink) 5%, transparent); pointer-events: none; }
        .vd-sk .vd-call-ctas .lx-pill .vd-sk-t { background: none; }
        .vd-sk .vd-measbtn { display: inline-flex; align-items: center; text-decoration: none; border: 0; }
        .vd-sk-row { display: flex; align-items: center; gap: 14px; padding: 12px 0; border-bottom: 1px solid var(--lx-line); }
        .vd-sk-row .ray-value-row-thumb { border-color: transparent; background-color: color-mix(in srgb, var(--lx-ink) 5%, transparent); }
        .vd-sk-lines { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; }
        .vd-sk-below { padding-block: var(--s-7); }
        .vd-sk-below .vd-stats { margin-top: var(--s-5); }
        @media (min-width: 641px) and (max-width: 1179px) { .vd-sk-row { gap: 18px; padding: 14px 0 10px; } }
        @media (min-width: 1180px) { .vd-sk-row { padding: 10px 8px; } .vd-sk-row .ray-value-row-thumb { width: 56px; height: 56px; } }

        /* ── the lanes as tabs ── */
        .vd-tabs-wrap { padding-top: var(--s-5); }
        .vd-tabs-wrap .lx-tabs { gap: var(--s-5); }
        @media (max-width: 640px) { .vd-tabs-wrap { padding-top: var(--s-4); } }

        /* ── ONE sticky chip row: the closing window, the order, the filters ── */
        .vd-bar {
          position: sticky; top: var(--lx-top, 64px); z-index: 30;
          background: color-mix(in srgb, var(--lx-ground) 96%, transparent);
          -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px);
          transition: top 260ms cubic-bezier(0.2, 0.7, 0.2, 1), box-shadow .2s ease;
        }
        /* pinned: an opaque ground and a hairline, so rows pass cleanly under it */
        .vd-bar[data-stuck] { background: var(--lx-ground); box-shadow: 0 1px 0 var(--lx-line); }
        .vd-bar-in { padding-block: 8px; }
        /* PHONE FIRST: two tidy rows, nothing to scroll sideways. Row one is
           the closing window as four equal segments across the full width;
           row two is the order (one labelled select) and Filters with its count. */
        .vd-ctl { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
        .vd-seg {
          display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 2px; padding: 3px;
          border: 1px solid var(--lx-line); border-radius: 999px; background: var(--lx-raised);
        }
        .vd-seg button {
          display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-width: 0; height: 44px; padding: 0 6px;
          border: 0; border-radius: 999px; background: none; cursor: pointer; white-space: nowrap;
          font-family: var(--font-sans), sans-serif; font-size: 13.5px; font-weight: 450; color: var(--lx-ink-2);
          transition: background .16s ease, color .16s ease;
        }
        .vd-seg button i { font-style: normal; font-family: var(--font-mono), monospace; font-size: 11.5px; font-weight: 400; color: var(--lx-ink-3); font-variant-numeric: tabular-nums; }
        .vd-seg button[aria-pressed="true"] { background: var(--lx-ink); color: var(--lx-ground); }
        .vd-seg button[aria-pressed="true"] i { color: inherit; opacity: 0.7; }
        .vd-seg button:focus-visible, .vd-filt:focus-visible, .vd-order select:focus-visible { outline: 2px solid var(--lx-ink); outline-offset: 2px; }
        .vd-ctl2 { display: flex; align-items: stretch; gap: 8px; min-width: 0; }
        .vd-order {
          position: relative; flex: 1 1 0; min-width: 0; display: flex; align-items: center; gap: 8px; height: 44px; padding: 0 14px;
          border: 1px solid var(--lx-line); border-radius: 999px; background: var(--lx-raised);
          font-size: 13.5px; color: var(--lx-ink-3);
        }
        .vd-order::after {
          content: ''; flex: none; width: 7px; height: 7px; margin: -4px 2px 0 0;
          border-right: 1.5px solid var(--lx-ink-2); border-bottom: 1.5px solid var(--lx-ink-2); transform: rotate(45deg); pointer-events: none;
        }
        .vd-order select {
          flex: 1 1 0; min-width: 0; height: 100%; -webkit-appearance: none; appearance: none; border: 0; background: none; cursor: pointer;
          font-family: var(--font-sans), sans-serif; font-size: 13.5px; font-weight: 450; color: var(--lx-ink); text-overflow: ellipsis;
        }
        .vd-filt {
          flex: none; display: inline-flex; align-items: center; justify-content: center; gap: 8px; height: 44px; min-width: 104px; padding: 0 18px;
          border: 1px solid var(--lx-line); border-radius: 999px; background: var(--lx-raised); cursor: pointer;
          font-family: var(--font-sans), sans-serif; font-size: 13.5px; font-weight: 450; color: var(--lx-ink);
        }
        .vd-filt i {
          display: inline-flex; align-items: center; justify-content: center; min-width: 20px; height: 20px; padding: 0 6px; border-radius: 999px;
          background: var(--lx-ink); color: var(--lx-ground); font-style: normal; font-family: var(--font-mono), monospace; font-size: 11.5px;
        }
        .vd-filt[data-on], .vd-filt[aria-expanded="true"] { border-color: var(--lx-ink); }
        .vd-ctl2 > .vd-filt:only-child { flex: 1 1 0; }
        .vd-filters { padding-top: 4px; }
        .vd-filters .ray-triagebar { margin: 0 0 6px; padding: 12px 14px; border: 1px solid var(--lx-line); border-radius: var(--r-card); background: var(--lx-raised); }
        /* PHONE (critic 21): lanes, then ONE row (the order + Filters). The closing window moves inside the Filters
           panel (TriageBar's own window pills) and the pill names the one in force. */
        .vd-filt-win { font-weight: 400; color: var(--lx-ink-2); white-space: nowrap; }
        @media (max-width: 899px) {
          .vd-seg { display: none; }
          .vd-filt[data-win] { border-color: var(--lx-ink); }
        }
        /* desktop: the closing-window pills live in the segments above: not twice */
        @media (min-width: 900px) {
          .vd-filters .ray-triagebar-win { display: none; }
          .vd-filt-win { display: none; }
        }
        /* desktop: one row. The window on the left, the order and Filters on the right */
        @media (min-width: 900px) {
          .vd-bar-in { padding-block: 10px; }
          .vd-ctl { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
          .vd-seg { grid-template-columns: none; grid-auto-flow: column; grid-auto-columns: auto; }
          .vd-seg button { height: 36px; padding: 0 16px; font-size: 13px; }
          .vd-ctl2 { flex: none; }
          .vd-order { flex: none; height: 42px; }
          .vd-order select { flex: none; width: auto; padding-right: 6px; }
          .vd-filt { height: 42px; }
        }

        /* ── TODAY'S CALL: the first, larger card ── */
        .vd-callsec { margin-bottom: var(--s-5); }
        .vd-call { display: grid; grid-template-columns: 240px minmax(0, 1fr); gap: var(--s-6); align-items: center; padding: var(--s-5); }
        .vd-call-img {
          display: flex; align-items: center; justify-content: center; position: relative; width: 100%; aspect-ratio: 1 / 1;
          border-radius: 12px; overflow: hidden; background: var(--lx-plate, #fff); border: 1px solid var(--lx-line);
        }
        .vd-call-img img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; padding: 6px; }
        .vd-call-img .vd-thumb-letter { font-size: 40px; font-weight: 300; }
        .vd-call-main { min-width: 0; display: flex; flex-direction: column; gap: var(--s-3); }
        .vd-call-kicker { display: inline-flex; align-items: center; gap: 8px; }
        .vd-call-kicker::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--lx-good); }
        .vd-call-title {
          margin: 0; font-size: 22px; font-weight: 350; letter-spacing: -0.015em; line-height: 1.25; color: var(--lx-ink); max-width: 30ch;
          display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
        }
        .vd-call-gap { margin: 0; display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
        .vd-call-gap b {
          font-size: 52px; font-weight: var(--w-display); letter-spacing: -0.035em; line-height: 1;
          color: var(--lx-good); font-variant-numeric: tabular-nums;
        }
        .vd-call-gap span { font-size: 17px; color: var(--lx-good); }
        .vd-call-facts { margin: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--s-3) var(--s-5); padding-top: var(--s-3); border-top: 1px solid var(--lx-line); max-width: 620px; }
        .vd-call-facts > div { min-width: 0; }
        .vd-call-facts dt { font-size: var(--t-cap); color: var(--lx-ink-3); margin-bottom: 3px; }
        .vd-call-facts dd { margin: 0; font-family: var(--font-mono), monospace; font-size: 14px; color: var(--lx-ink); font-variant-numeric: tabular-nums; }
        .vd-call-facts dd i { display: block; margin-top: 2px; font-style: normal; font-family: var(--font-sans), sans-serif; font-size: 12px; color: var(--lx-ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .vd-call-ctas { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s-2); margin-top: var(--s-1); }
        .vd-call-save[aria-pressed="true"] { background: var(--lx-ink); color: var(--lx-ground); border-color: transparent; }
        a.vd-call-img { text-decoration: none; color: inherit; }
        @media (max-width: 899px) {
          .vd-call { grid-template-columns: 160px minmax(0, 1fr); gap: var(--s-5); }
          .vd-call-gap b { font-size: 40px; }
        }
        @media (max-width: 640px) {
          .vd-callsec { margin-bottom: var(--s-4); }
          .vd-call { grid-template-columns: 104px minmax(0, 1fr); gap: 12px 14px; padding: 14px; align-items: start; }
          .vd-call-main { display: contents; }
          .vd-call-img { grid-column: 1; grid-row: 1 / span 3; align-self: start; }
          .vd-call-img img { padding: 4px; }
          .vd-call-main > .lx-kicker { grid-column: 2; font-size: 12px; }
          .vd-call-title { grid-column: 2; font-size: 16px; font-weight: 450; line-height: 1.3; margin-top: -6px; }
          .vd-call-gap { grid-column: 2; margin-top: -4px; gap: 6px; }
          .vd-call-gap b { font-size: 28px; }
          .vd-call-gap span { font-size: 14px; }
          .vd-call-facts, .vd-call-ctas { grid-column: 1 / -1; }
          .vd-call-facts { gap: 0 12px; padding-top: 10px; }
          .vd-call-facts dt { font-size: 12px; }
          .vd-call-facts dd { font-size: 13px; }
          .vd-call-ctas { flex-wrap: nowrap; margin-top: 0; }
          .vd-call-ctas .lx-pill { flex: 1 1 0; padding: 0 10px; min-height: 44px; }
          .vd-call-ctas .lx-pill--ink { flex: 1.5 1 0; }
          .vd-call-ctas .vd-call-save { flex: 0 0 auto; padding: 0 16px; }
          /* a 360px phone: the three actions share the row whole (Watch poked past the card's edge) */
          .vd-call-ctas .lx-pill { min-width: 0; white-space: nowrap; }
          @media (max-width: 380px) { .vd-call-ctas { gap: 6px; } .vd-call-ctas .lx-pill { padding: 0 8px; font-size: 14px; } .vd-call-ctas .vd-call-save { padding: 0 12px; } }
        }

        /* ── the lane head inside a tab: its name is the tab; the line and "How to read" stay ── */
        .vd-lane-head { border-bottom: 0; padding-bottom: 0; margin-bottom: var(--s-4); align-items: center; }
        .vd-lane-name { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
        .vd-lane-count { font-family: var(--font-mono), monospace; font-size: var(--t-ui); }
        .vd-lane-tools { display: flex; align-items: center; gap: var(--s-2); flex-wrap: wrap; }
        .vd-lane-help { margin: 0 0 var(--s-4); max-width: 72ch; }
        @media (max-width: 640px) {
          .vd-lane-tools .lx-chip { min-height: 40px; padding: 0 14px; }
        }

        /* ── a market with none of its own: the note and the way out ── */

        /* ── THE FLAGS: image-forward lot cells ── */
        .vd-flags { padding-block: var(--s-3) var(--s-7); }
        .vd-board-head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--s-4); margin-bottom: var(--s-2); }
        .vd-board-head p { margin: 0; font-size: 13px; line-height: 1.4; color: var(--lx-ink-3); min-width: 0; }
        .vd-board-head p b { font-weight: 500; color: var(--lx-ink); font-variant-numeric: tabular-nums; }
        .vd-helpbtn {
          flex: none; background: none; border: 0; padding: 8px 0; min-height: 44px; cursor: pointer;
          font-family: var(--font-sans), sans-serif; font-size: 13px; color: var(--lx-ink-2);
          text-decoration: underline; text-decoration-color: var(--color-border-mid, var(--lx-line)); text-underline-offset: 3px;
        }
        .vd-helpbtn:hover { color: var(--lx-ink); }
        .vd-board { border-top: 1px solid var(--lx-line); }
        .vd-group {
          display: flex; align-items: baseline; gap: 8px; padding: 18px 0 8px; border-bottom: 1px solid var(--lx-line);
          font-size: 13px; font-weight: 500; color: var(--lx-ink);
        }
        .vd-group i { font-style: normal; font-family: var(--font-mono), monospace; font-size: 12px; font-weight: 400; color: var(--lx-ink-3); }
        .ray-value-row {
          display: grid;
          grid-template-columns: 80px minmax(0, 1fr);
          gap: 0 14px;
          align-items: center;
          width: 100%;
          min-height: 56px;
          padding: 12px 0;
          background: transparent;
          border: none;
          text-align: left;
          font-family: var(--font-sans), sans-serif;
          color: var(--color-fg);
          cursor: pointer;
          transition: background var(--duration-fast) var(--ease-signature);
        }
        .ray-value-row:active { background: var(--color-hover-item); }
        @media (hover: hover) { .ray-value-row:hover { background: var(--color-hover-item); } }
        .ray-value-row-thumb {
          width: 80px; height: 80px; border-radius: 12px; overflow: hidden;
          background: var(--lx-plate, #fff); border: 1px solid var(--lx-line);
          display: flex; align-items: center; justify-content: center; flex-shrink: 0;
        }
        .ray-value-row-thumb img { padding: 3px; display: block; }
        html:not([data-lectr-light]) .ray-value-row-thumb:not(:has(img)), html:not([data-lectr-light]) .vd-call-img:not(:has(img)) { background: var(--lx-raised); }
        html:not([data-lectr-light]) :is(.ray-value-row-thumb img, .vd-call-img img) { filter: brightness(0.94); }
        .vd-thumb-letter { font-family: var(--font-sans), sans-serif; font-weight: 300; font-size: 20px; line-height: 1; color: var(--lx-ink-3); opacity: 0.7; }
        .vd-row-main { min-width: 0; display: block; }
        .ray-value-row-maker { font-size: var(--t-body); font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .ray-value-row-title { font-size: var(--t-data); font-weight: 400; color: var(--color-text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 3px; }
        .vd-row-max { display: block; margin-top: 2px; font-size: var(--t-cap); color: var(--color-text-secondary); }
        .vd-row-mobtitle, .vd-row-mobline, .vd-row-mobfoot { display: none; }
        .ray-value-head { display: none; }
        .ray-value-cell { display: none; }
        /* phones and tablets: the title on two lines, ONE line of meta, then the call and the close
           (the seven-column ledger needs the full rail: under 1180px its Lot column collapsed) */
        @media (max-width: 1179px) {
          .ray-value-row .ray-value-row-maker, .ray-value-row .ray-value-row-title { display: none !important; }
          .vd-row-mobtitle {
            display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
            font-size: 15px; font-weight: 450; line-height: 1.3; letter-spacing: -0.005em; color: var(--color-fg);
          }
          .vd-row-mobline {
            display: block; margin-top: 3px; font-size: 12.5px; line-height: 1.4; color: var(--lx-ink-3);
            font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
          }
          .vd-row-mobfoot { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 7px; }
          .vd-row-mobfoot .lx-signal { min-height: 24px; padding: 0 9px; font-size: 12.5px; }
          .vd-row-mobclose { font-size: 12.5px; color: var(--lx-ink-3); white-space: nowrap; font-variant-numeric: tabular-nums; }
          .vd-row-mobclose[data-soon] { color: var(--lx-ink); font-weight: 500; }
          .vd-label-tail { display: none !important; }
          .ray-value-leader { display: none; }
        }
        /* desktop ledger (≥1180px): plate · lot · THE CALL · estimate · comps median · odds · closes */
        @media (min-width: 1180px) {
          .ray-value-row,
          .ray-value-head {
            grid-template-columns: 64px minmax(0, 1fr) 150px 100px 100px 62px 148px;
            gap: 0 16px;
          }
          .ray-value-row { padding: 10px 52px 10px 8px; }
          .ray-value-row-thumb { width: 64px; height: 64px; border-radius: 10px; }
          .ray-value-head {
            display: grid;
            align-items: baseline;
            width: 100%;
            padding: 12px 52px 10px 8px;
            border-bottom: 1px solid var(--lx-line);
          }
          .ray-value-head .kicker { font-size: var(--t-cap); letter-spacing: 0; text-transform: none; font-weight: 400; color: var(--lx-ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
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
          /* the call LEADS: the green chip, in words */
          .vd-gapcell { overflow: visible; }
          .vd-gapcell .lx-signal { font-size: 13px; min-height: 28px; }
          /* the close: the day or the clock in full, the house under it */
          .vd-closecell { white-space: normal; overflow: visible; }
          .vd-closecell b { display: block; font-weight: 400; color: var(--color-fg); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
          .vd-closecell i { display: block; margin-top: 2px; font-style: normal; font-family: var(--font-sans), sans-serif; font-size: 12px; letter-spacing: 0; color: var(--color-text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        }
        /* TRIAGE IN PLACE — the row is a link to the lot; its three actions sit beside it */
        .ray-value-rowwrap { position: relative; border-bottom: 1px solid var(--lx-line); }
        .ray-value-rowwrap > .ray-value-row { border-bottom: 0; text-decoration: none; }
        .vd-acts { display: flex; align-items: center; gap: 2px; margin: -4px 0 0; padding-bottom: 4px; min-width: 0; }
        .vd-act-no { margin-left: auto; margin-right: -10px; }
        .vd-row-mobline i { font-style: normal; }
        .vd-act {
          display: inline-flex; align-items: center; gap: 6px; min-height: 44px; padding: 0 10px; border: 0; border-radius: 999px; background: none; cursor: pointer;
          font-family: var(--font-sans), sans-serif; font-size: 13px; font-weight: 450; color: var(--lx-ink-2); white-space: nowrap;
          transition: color .16s ease, background .16s ease;
        }
        .vd-acts > .vd-act:first-child { margin-left: -10px; color: var(--lx-ink); text-decoration: underline; text-decoration-color: var(--color-border-mid, var(--lx-line)); text-underline-offset: 3px; }
        .vd-act:active { background: var(--color-hover-item); }
        @media (hover: hover) { .vd-act:hover { color: var(--lx-ink); background: var(--color-hover-item); } }
        .vd-act:focus-visible { outline: 2px solid var(--lx-ink); outline-offset: -2px; }
        .vd-act-watch[aria-pressed="true"] { color: var(--lx-ink); font-weight: 500; }
        .vd-act-no { color: var(--lx-ink-3); }
        .vd-act-s { display: none; }
        /* a reviewed row steps back quietly */
        .ray-value-rowwrap[data-seen] .vd-row-mobtitle,
        .ray-value-rowwrap[data-seen] .ray-value-row-maker { font-weight: 400; color: var(--lx-ink-2); }
        .ray-value-rowwrap[data-seen] .ray-value-row-thumb { opacity: 0.72; }
        .vd-seat {
          display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 52px; padding: 6px 0;
          border-bottom: 1px solid var(--lx-line); font-size: 13px; color: var(--lx-ink-3);
        }
        .vd-seat > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .vd-seat b { font-weight: 450; color: var(--lx-ink-2); }
        .vd-seat .vd-act { flex: none; color: var(--lx-ink); text-decoration: underline; text-underline-offset: 3px; }
        /* the day's progress */
        .vd-prog { display: flex; align-items: center; gap: 10px; min-height: 40px; margin-bottom: var(--s-2); }
        .vd-prog-bar { flex: none; width: 56px; height: 4px; border-radius: 4px; background: var(--lx-line); overflow: hidden; }
        .vd-prog-bar > span { display: block; width: 100%; height: 100%; border-radius: 4px; background: var(--lx-good); transform-origin: left center; transition: transform .24s ease; }
        .vd-prog-t { flex: 1 1 auto; min-width: 0; font-size: 13px; color: var(--lx-ink-3); font-variant-numeric: tabular-nums; }
        .vd-prog-t b { font-weight: 500; color: var(--lx-ink); }
        .vd-prog-chip { flex: none; min-height: 40px; padding: 0 14px; font-size: 13px; background: var(--lx-raised); color: var(--lx-ink); }
        .vd-prog-chip[aria-pressed="true"] { background: var(--lx-ink); color: var(--lx-ground); }
        /* the end of the board */
        .vd-end {
          display: flex; align-items: center; justify-content: center; gap: 12px; flex-wrap: wrap; margin-top: var(--s-5);
          font-size: 13.5px; color: var(--lx-ink-3); font-variant-numeric: tabular-nums;
        }
        @media (max-width: 640px) { .vd-end { flex-direction: column; gap: 10px; } .vd-end .lx-pill { width: 100%; min-height: 48px; } }
        @media (min-width: 1180px) {
          .ray-value-rowwrap > .ray-value-row { padding-right: 148px; }
          .ray-value-head { padding-right: 148px !important; }
          .vd-act-l { display: none; }
          .vd-act .vd-act-s { display: inline; }
          .vd-act-watch, .vd-act-no { width: 36px; justify-content: center; padding: 0; }
          .vd-act-watch[aria-pressed="true"] { background: var(--lx-ink); color: var(--lx-ground); }
          .vd-acts { position: absolute; top: 50%; right: 4px; transform: translateY(-50%); margin: 0; padding: 0; gap: 0; }
          .vd-acts > .vd-act:first-child { margin-left: 0; }
          .vd-act { min-height: 36px; padding: 0 9px; }
          .vd-act-no { margin: 0; }
        }
        @media (min-width: 641px) and (max-width: 1179px) {
          .ray-value-row { grid-template-columns: 96px minmax(0, 1fr); gap: 0 18px; padding: 14px 0 10px; }
          .ray-value-row-thumb { width: 96px; height: 96px; }
          .vd-row-mobtitle { font-size: 16px; max-width: 62ch; }
          .vd-row-mobline { font-size: 13px; }
          .vd-acts { padding-left: 114px; margin-top: -6px; padding-bottom: 6px; }
          .vd-row-mobfoot { margin-top: 9px; }
        }
        .ray-value-conf { font-size: 11px; letter-spacing: 0.5px; color: var(--color-text-faint); white-space: nowrap; }
        /* row-hover leader line — collapses to zero so it never shifts rest */
        .ray-value-leader {
          grid-column: 2 / -1;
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
        @media (hover: hover) and (min-width: 1180px) {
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
        .vd-more .lx-pill { gap: 10px; }
        @media (max-width: 640px) { .vd-more .lx-pill { width: 100%; min-height: 48px; } }

        /* ── the empty board ── */
        .vd-empty { padding: var(--s-6) var(--s-4); text-align: center; }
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
        .vd-lane-mob { grid-column: 2; display: block; min-width: 0; margin-top: -6px; }
        .vd-lane-mob .lx-signal { min-height: 24px; padding: 0 9px; font-size: 12.5px; }
        .vd-lane-mobline { display: block; margin-top: 5px; font-size: 12.5px; color: var(--lx-ink-3); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .vd-gap-grid, .vd-slp-grid { grid-template-columns: 72px minmax(0, 1fr); }
        .vd-lane-row .ray-value-row-thumb { width: 72px; height: 72px; grid-row: 1 / span 2; align-self: start; }
        .vd-lane-panel.glass { border-radius: var(--r-card); box-shadow: none; }
        @media (min-width: 900px) {
          .vd-lane-mob { margin-top: 0; }
          .vd-gap-grid { grid-template-columns: 56px minmax(0, 1fr) 96px 170px 90px 110px; gap: 16px; }
          .vd-slp-grid { grid-template-columns: 56px minmax(0, 1fr) 100px 100px 150px 110px; gap: 16px; }
          .vd-lane-row .ray-value-row-thumb { width: 56px; height: 56px; grid-row: auto; align-self: center; }
          .vd-lane-cols { display: grid; }
          .vd-cell { display: block; }
          .vd-lane-mob { display: none; }
        }
        .vd-lane-empty { font-size: var(--t-ui); line-height: 1.5; color: var(--color-text-secondary); margin: 0; padding: var(--s-5) var(--s-4); max-width: 90ch; }
        /* phones: the WORK first in ink, its maker on the muted line */
        @media (max-width: 899px) {
          .vd-lane-row > span:nth-child(2) { display: flex !important; flex-direction: column; }
          .vd-lane-row .ray-value-row-title {
            order: -1; font-size: var(--t-body); font-weight: 450; line-height: 1.3; color: var(--color-fg); margin-top: 0;
            white-space: normal; display: -webkit-box !important; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
          }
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
          transition: grid-template-rows 220ms var(--ease-signature);
        }
        .vd-lane-item[data-open] .vd-lane-detail { grid-template-rows: 1fr; }
        /* visibility keeps the collapsed detail's link/save OUT of the tab
           order and away from screen readers; the 340ms delay lets the
           collapse animation finish before the content vanishes */
        .vd-lane-detail-in { overflow: hidden; min-height: 0; visibility: hidden; transition: visibility 0s 220ms; }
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

        /* ── THE RECORD, ONE BAND: the faint raised ground, the lead figure, one chart ── */
        .vd-record { margin-top: var(--s-4); padding-block: var(--s-7); background: var(--lx-raised); border-block: 1px solid var(--lx-line); }
        .vd-record-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--s-5); }
        .vd-record-lead { display: flex; flex-direction: column; align-items: flex-start; gap: var(--s-4); min-width: 0; }
        .vd-record-lead .lx-stat--lead { gap: 6px; }
        .vd-record-lead .lx-stat--lead .lx-stat-v { font-size: 64px; letter-spacing: -0.04em; line-height: 1; }
        .vd-record-lead .lx-stat--lead .lx-stat-k { font-size: 15px; color: var(--lx-ink); }
        .vd-record-pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--s-5); width: 100%; padding-top: var(--s-4); border-top: 1px solid var(--lx-line); }
        .vd-record-pair .lx-stat { gap: 4px; }
        .vd-record-pair .lx-stat-v { font-size: 22px; }
        .vd-record-pair .lx-stat-k { font-size: 12.5px; }
        .vd-record-chart { min-width: 0; }
        @media (min-width: 900px) {
          .vd-record-grid { grid-template-columns: minmax(0, 4fr) minmax(0, 8fr); gap: 56px; align-items: center; }
        }
        @media (max-width: 640px) {
          .vd-record { padding-block: var(--s-6); }
          .vd-record-lead .lx-stat--lead .lx-stat-v { font-size: 32px !important; letter-spacing: -0.03em; }
          .vd-record-lead .lx-stat--lead .lx-stat-k { font-size: 14px; }
          .vd-record-lead { gap: 14px; }
          .vd-record-cta { width: 100%; order: 9; }
          .vd-record-grid { display: flex; flex-direction: column; }
        }
        /* the disclosures under the band (and anywhere a long read folds away) */
        .vd-discs { margin-top: var(--s-6); border-top: 1px solid var(--lx-line); }
        .vd-disc { border-bottom: 1px solid var(--lx-line); }
        .vd-disc > summary {
          display: flex; align-items: baseline; gap: 6px 14px; flex-wrap: wrap; min-height: 52px; padding: 14px 28px 14px 0; position: relative;
          cursor: pointer; list-style: none; font-size: 15px; color: var(--lx-ink);
        }
        .vd-disc > summary::-webkit-details-marker { display: none; }
        .vd-disc > summary i { font-style: normal; font-size: 13px; color: var(--lx-ink-3); }
        .vd-disc > summary::after {
          content: ''; position: absolute; right: 4px; top: 22px; width: 8px; height: 8px;
          border-right: 1.5px solid var(--lx-ink-2); border-bottom: 1.5px solid var(--lx-ink-2); transform: rotate(45deg);
          transition: transform .18s ease;
        }
        .vd-disc[open] > summary::after { transform: rotate(-135deg); top: 26px; }
        .vd-disc > summary:focus-visible { outline: 2px solid var(--lx-ink); outline-offset: 2px; }
        .vd-disc-in { padding: 0 0 var(--s-4); }
        .vd-honesty-row {
          display: flex; align-items: baseline; justify-content: space-between; gap: 4px var(--s-5); flex-wrap: wrap;
          padding: 10px 0; border-top: 1px solid var(--lx-line);
          font-size: var(--t-ui); color: var(--lx-ink-2);
        }
        .vd-honesty-row > span:last-child { font-family: var(--font-mono), monospace; font-size: 12.5px; font-variant-numeric: tabular-nums; color: var(--lx-ink-3); }
        .vd-honesty-row b { color: var(--lx-ink); font-weight: 600; }
        .vd-honesty-up { color: var(--lx-good); font-weight: 600; }
        .vd-honesty-down { color: var(--lx-bad); font-weight: 600; }

        /* the settled rows inside a disclosure */
        .vd-tape-row {
          display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 16px; align-items: center;
          padding: 10px 0; border-top: 1px solid var(--lx-line); color: inherit; text-decoration: none; min-height: 52px;
        }
        .vd-tape-title { display: block; font-size: 14.5px; font-weight: 450; color: var(--lx-ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .vd-tape-maker { display: block; margin-top: 2px; font-size: 12.5px; color: var(--lx-ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
        .vd-tape-cells { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
        .vd-tape-vs { display: block; font-size: 12.5px; line-height: 1.5; color: var(--lx-ink-3); }
        .vd-tape-vs [data-tone="up"] { color: var(--lx-good); font-weight: 600; }
        .vd-tape-vs [data-tone="down"] { color: var(--lx-bad); font-weight: 600; }
        @media (max-width: 640px) {
          .vd-tape-cells { grid-column: 1 / -1; text-align: left; white-space: normal; }
          .vd-tape-vs { display: inline; margin-right: 12px; }
        }

        /* ── HOW IT WORKS: three small cards ── */
        .vd-how { padding-block: var(--s-7); }
        .vd-how-head { border-bottom: 0; padding-bottom: 0; margin-bottom: var(--s-4); align-items: flex-end; }
        .vd-how-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--s-4); }
        .vd-how-card { display: flex; flex-direction: column; gap: 8px; padding: 20px; }
        .vd-how-card h3 { margin: 0; font-size: 17px; font-weight: 450; letter-spacing: -0.01em; color: var(--lx-ink); }
        .vd-how-card p { margin: 0; font-size: 14px; line-height: 1.5; color: var(--lx-ink-2); }
        .vd-how-card > span { margin-top: auto; padding-top: 6px; font-size: 12.5px; color: var(--lx-ink-3); }
        @media (max-width: 899px) {
          .vd-how-grid { grid-template-columns: minmax(0, 1fr); gap: 0; border: 1px solid var(--lx-line); border-radius: var(--r-card); background: var(--lx-raised); }
          .vd-how-card { border: 0; border-radius: 0; background: none; padding: 14px 16px; gap: 4px; border-top: 1px solid var(--lx-line); }
          .vd-how-card:first-child { border-top: 0; }
          .vd-how-card h3 { font-size: 15px; }
          .vd-how-card p { font-size: 13.5px; }
          .vd-how-card > span { display: none; }
          .vd-how { padding-block: var(--s-6); }
        }

        .vd-warn { display: flex; align-items: center; justify-content: space-between; gap: 10px 16px; flex-wrap: wrap; margin-top: var(--s-4); padding-block: 10px; border-block: 1px solid var(--lx-line); font-size: 13.5px; line-height: 1.45; color: var(--lx-ink-2); }
        .vd-warn > span { flex: 1 1 240px; min-width: 0; }
        @media (max-width: 899px) {
          .vd-how-head .lx-pill--sm, .vd-empty-links .lx-pill, .vd-detail-actions .lx-pill, .vd-end .lx-pill, .vd-warn .lx-pill, .vd-lane-tools .lx-chip { min-height: 44px; }
        }
        /* the empty lane: the Flags board's empty state, in the lane's panel */
        .vd-lane-emptybox { border: 1px solid var(--lx-line); border-radius: var(--r-card); background: var(--lx-raised); }
        .vd-empty p { text-wrap: pretty; }
        .vd-call-title, .vd-h1 { text-wrap: balance; }
        @media (max-width: 640px) {
          .vd-empty { padding: var(--s-5) var(--s-4); }
          .vd-empty-links .lx-pill { min-height: 44px; }
        }
        @media (prefers-reduced-motion: reduce) {
          .vd-bar, .vd-lane-detail, .vd-prog-bar > span, .vd-seg button, .vd-act, .ray-value-row, .ray-value-leader, .vd-disc > summary::after { transition: none !important; }
        }

        /* ── MOTION WITH INTENT (armed only when motion is welcome) ── */
        @media (prefers-reduced-motion: no-preference) {
          .vd-breathe { animation: vdBreathe 2.6s ease-in-out infinite; }
        }
        @keyframes vdBreathe { 0%, 100% { opacity: 1; } 50% { opacity: 0.68; } }

        /* ══ ROUND 5 (Nov 30) ══ */
        /* the phone's strip is one line (below); a desk keeps the cells */
        .vd-statline { display: none; }
        .vd-colsub { display: block; margin-top: 1px; font-style: normal; font-size: 11px; font-weight: 400; letter-spacing: 0; text-transform: none; color: var(--lx-ink-3); white-space: nowrap; }
        /* a lane with nothing in it today is quiet: its name, no "0" */
        .vd-desk .lx-tab[data-empty]:not([aria-selected="true"]) { color: var(--lx-ink-3); }
        /* a market with no flags of its own: the empty state first, then the other markets under their own head */
        .vd-none { margin: 0 0 var(--s-6); padding: var(--s-5); border: 1px solid var(--lx-line); border-radius: var(--r-card); background: var(--lx-raised); text-align: left; }
        .vd-none-h { margin: 0 0 6px; font-size: 20px; font-weight: 450; line-height: 1.2; letter-spacing: -0.015em; color: var(--lx-ink); }
        .vd-none p { margin: 0 0 var(--s-4); max-width: 60ch; font-size: var(--t-body); line-height: 1.5; color: var(--lx-ink-2); }
        .vd-none .vd-empty-links { justify-content: flex-start; }
        .vd-other-h { margin: 0 0 var(--s-2); font-size: 24px; letter-spacing: -0.02em; }
        /* the market's own best reads (no flag today): compact rows, the read as a neutral chip — never green */
        .vd-near { margin: 0 0 var(--s-7); text-align: left; }
        .vd-empty > .vd-near { margin: var(--s-6) 0 0; }
        .vd-near-head p { margin: 0 0 var(--s-3); max-width: 62ch; font-size: var(--t-data); line-height: 1.5; color: var(--lx-ink-3); }
        .vd-near-list { list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--lx-line); }
        .vd-near-row { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 4px 14px; padding: 12px 0; min-height: 56px; border-bottom: 1px solid var(--lx-line); color: inherit; text-decoration: none; }
        .vd-near-row:not(:has(.vd-near-thumb)) { grid-template-columns: minmax(0, 1fr) auto; }
        .vd-near-thumb { position: relative; width: 56px; height: 56px; border-radius: 10px; overflow: hidden; background: var(--lx-plate, #fff); border: 1px solid var(--lx-line); }
        .vd-near-thumb:empty { display: none; }
        .vd-near-row:has(.vd-near-thumb:empty) { grid-template-columns: minmax(0, 1fr) auto; }
        .vd-near-thumb img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; padding: 4px; box-sizing: border-box; }
        .vd-near-main { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
        .vd-near-title { font-size: var(--t-body); line-height: 1.3; color: var(--lx-ink); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
        .vd-near-meta { font-size: var(--t-data); color: var(--lx-ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .vd-near-read { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
        .vd-near-read .lx-chip { white-space: nowrap; font-variant-numeric: tabular-nums; }
        .vd-near-why { font-size: 12.5px; color: var(--lx-ink-3); white-space: nowrap; }
        @media (hover: hover) { .vd-near-row:hover .vd-near-title { text-decoration: underline; text-underline-offset: 3px; } }
        .vd-near-row:focus-visible { outline: 2px solid var(--lx-ink); outline-offset: 2px; border-radius: 8px; }
        @media (max-width: 700px) {
          .vd-near-row { grid-template-columns: auto minmax(0, 1fr); }
          .vd-near-row:not(:has(.vd-near-thumb)), .vd-near-row:has(.vd-near-thumb:empty) { grid-template-columns: minmax(0, 1fr); }
          .vd-near-read { grid-column: -2 / -1; flex-direction: row; align-items: center; flex-wrap: wrap; gap: 4px 10px; }
          .vd-near-meta { white-space: normal; }
        }
        @media (max-width: 640px) {
          .vd-switch { padding-top: 10px !important; }
          .vd-top { padding-top: 12px; }
          .vd-head { gap: 8px; }
          .vd-h1 { font-size: 26px !important; line-height: 1.15 !important; }
          /* the plain line under the title says what the title already says: read to AT only on a phone */
          .vd-lede--plain { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; }
          .vd-head-figs { align-items: stretch; }
          .vd-head-figs .vd-stats, .vd-head-figs .vd-measbtn { display: none; }
          .vd-statline {
            position: relative; display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; min-height: 40px; padding: 0 12px 0 14px;
            border: 1px solid var(--lx-line); border-radius: 12px; background: var(--lx-raised); color: var(--lx-ink-2); cursor: pointer;
            font-family: var(--font-sans), sans-serif; font-size: clamp(12px, 3.5vw, 13.5px); line-height: 1; text-align: left;
            -webkit-tap-highlight-color: transparent;
          }
          button.vd-statline::after { content: ''; position: absolute; inset: -3px 0; }
          .vd-statline:focus-visible { outline: 2px solid var(--lx-ink); outline-offset: 2px; }
          .vd-statline:active { background: color-mix(in srgb, var(--lx-ink) 5%, var(--lx-raised)); }
          .vd-statline-t { display: flex; align-items: baseline; min-width: 0; white-space: nowrap; overflow: hidden; }
          .vd-statline-t > span + span::before { content: '·'; margin: 0 0.5em; color: var(--lx-ink-3); }
          .vd-statline-t b { font-weight: 500; color: var(--lx-ink); font-variant-numeric: tabular-nums; }
          .vd-statline-t b.is-good { color: var(--lx-good); }
          .vd-statline-t b.is-bad { color: var(--lx-bad); }
          .vd-statline-chev { flex: none; color: var(--lx-ink-3); transition: transform .2s ease; }
          .vd-statline[aria-expanded="true"] .vd-statline-chev { transform: rotate(90deg); }
          span.vd-statline { cursor: default; }
          .vd-meas { margin-top: 10px; }
          .vd-tabs-wrap { padding-top: 6px !important; }
          .vd-none { padding: var(--s-4); margin-bottom: var(--s-5); }
          .vd-none-h { font-size: 18px; }
          .vd-other-h { font-size: 20px !important; }
        }
        @media (prefers-reduced-motion: reduce) { .vd-statline-chev { transition: none; } }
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
          <ValueSkeleton />
        </>
      ) : (
        body
      )}
      <Colophon record={null} />
    </div>
  );
}
