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
import RayEntrance, { RayLoading } from '../components/RayEntrance';
import FirstPaintIsland, { useFirstPaint, useFirstPaintShown } from '../components/FirstPaint';
import CloseClock from '../components/CloseClock';
import CountUp from '../components/CountUp';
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
              <img src={sizedImg(httpsImg(lot.imageUrl), 240)} alt="" referrerPolicy="no-referrer" loading="lazy" decoding="async"
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }}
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
    <section id="gap" className="rail ray-enter vd-annex vd-room vd-sec" style={{ '--enter-delay': '80ms' } as React.CSSProperties}>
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
    <section id="sleepers" className="rail ray-enter vd-annex vd-room vd-sec" style={{ '--enter-delay': '100ms' } as React.CSSProperties}>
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
                      <img src={sizedImg(httpsImg(lot.imageUrl), 240)} alt="" referrerPolicy="no-referrer" loading="lazy" decoding="async"
                        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }}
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
      <span className="vd-call-img" aria-hidden={!(lot.imageUrl && imgOk) || undefined}>
        <span className="vd-thumb-letter">{(maker || title).charAt(0)}</span>
        {lot.imageUrl && imgOk && (
          <img src={sizedImg(httpsImg(lot.imageUrl), 640)} alt="" referrerPolicy="no-referrer" loading="lazy" decoding="async"
            onError={() => setImgOk(false)} />
        )}
      </span>
      <div className="vd-call-main">
        <span className="lx-kicker vd-call-kicker">Today&rsquo;s call · {confidenceMeter(signal!.confidence).word} confidence</span>
        <h2 className="vd-call-title">
          {maker && !title.toLowerCase().includes(maker.toLowerCase()) ? <>{maker} · </> : null}{title}
        </h2>
        <p className="vd-call-gap" title="Comparable sales cleared at that multiple of the ask">
          <b>{gapMultiple(Math.round(signal!.pct))}</b>
          <span>under comps</span>
        </p>
        <dl className="vd-call-facts">
          <div>
            <dt>Estimate</dt>
            <dd>{lot.estimateLow || lot.estimateHigh ? estimateOnly(lot) : formatEstimate(lot)}</dd>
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
                : shortDate(day)}
              {lot.auctionHouse ? <> <i>{lot.auctionHouse}</i></> : null}
            </dd>
          </div>
        </dl>
        <div className="vd-call-ctas">
          <button type="button" className="lx-pill lx-pill--ink" onClick={() => onSeeComps(lot)}>See the comps</button>
          <Link className="lx-pill" href={`/lot?id=${encodeURIComponent(lot.id)}`}>Open the lot</Link>
          <button type="button" className="lx-pill vd-call-save" data-save-btn aria-pressed={saved} onClick={() => onToggleSave(lot.id, lot)}>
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

  // the stat strip — the flags, their median gap, the record, the next
  // hammer, the coverage. A cell with nothing to say in this scope is left
  // out (never a dash over another scope's count). ONE short line under each
  // figure; the full basis rides the cell's title.
  const dials = useMemo<Dial[]>(() => {
    const out: Dial[] = [
      {
        id: 'flags',
        k: 'Flags live',
        v: <CountUp to={deals.length} format={v => Math.round(v).toLocaleString()} animate={!fromCache} />,
        sub: hasFlags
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
          title: lead.sub,
        });
      } else if (lead && rec) {
        out.push({
          id: 'record',
          k: 'The record',
          v: ptsText(rec.edge),
          tone: rec.edge > 0 ? 'up' : rec.edge < 0 ? 'down' : undefined,
          sub: <>{rec.ham ? 'hammer' : 'all-in'} · n&nbsp;{backtest.flagged.n.toLocaleString()}</>,
          title: `The edge ${rec.ham ? 'at the hammer' : 'all-in'}: flagged against unflagged lots, median vs estimate · n ${backtest.flagged.n.toLocaleString()}${rec.scope ? ` · ${rec.scope}` : ''}`,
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
  }, [deals.length, hasFlags, allDeals.length, liveLots.length, summary.medianGap, nextHammer, backtest, rec, coverage, activeKey, activeLabel, marketName, fromCache, partial]);

  // ── THE LANES AS TABS: one board, three lanes (the Flags; the Gap and the
  // Sleepers when they have anything to say in this scope). /value#gap and
  // /value#sleepers open their lane.
  const [lane, setLane] = useState<'flags' | 'gap' | 'sleepers'>('flags');
  useEffect(() => {
    const h = window.location.hash.slice(1);
    if (h === 'gap' || h === 'sleepers') setLane(h);
  }, []);
  const gapAvail = !partial && (gapRows.length > 0 || gapPool.length > 0);
  const slpAvail = sleeperRows.length > 0 || sleeperQueue > 0;
  const laneShown = lane === 'gap' && gapAvail ? 'gap' : lane === 'sleepers' && slpAvail ? 'sleepers' : 'flags';
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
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
    for (const d of boardDeals) n[closeGroupOf(d.lot)]++;
    return n;
  }, [boardDeals]);
  const GROUP_WORDS = { today: 'Closing today', week: 'This week', later: 'Later' } as const;

  // ONE FLAG CELL (the scoped board's and the all-markets fallback's): the
  // photo on a plate, the title, the green call in words, the estimate
  // against the comps, the close. ONE LOT, ONE NUMBER (r8): the comps figure
  // is lib/lot-face's — the modal's, the lot page's.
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
    const group = sortMode === 'closing' && !crossMode ? closeGroupOf(d.lot) : null;
    const prevGroup = group && i > 0 ? closeGroupOf(boardDeals[i - 1].lot) : null;
    return (
      <React.Fragment key={d.lot.id}>
      {group && group !== prevGroup && (
        <div className="vd-group" role="presentation">
          <span>{GROUP_WORDS[group]}</span><i>{closeGroupN[group].toLocaleString()}</i>
        </div>
      )}
      <div className="ray-value-rowwrap ray-enter-card" data-flip-id={d.lot.id}
        style={{ '--enter-delay': `${Math.min(i, 8) * 40}ms` } as React.CSSProperties}>
        <button
          type="button"
          className="ray-value-row"
          data-nav-row
          onClick={() => setModalLot(d.lot)}
          aria-haspopup="dialog"
        >
          {/* The plate — a quiet monogram always behind, the photo over it;
              on a hotlink-block the plate shows through, never a gap */}
          <span className="ray-value-row-thumb" aria-hidden="true" style={{ position: 'relative' }}>
            <span className="vd-thumb-letter">{(maker || title).charAt(0)}</span>
            {d.lot.imageUrl && (
              <img src={sizedImg(httpsImg(d.lot.imageUrl), 240)} alt="" referrerPolicy="no-referrer" loading="lazy" decoding="async"
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }}
                onError={e => e.currentTarget.remove()} />
            )}
          </span>
          <span className="vd-row-main">
            {/* desktop: the maker in ink, the work under it; a lot with no maker leads with the work, its label under it */}
            <span className="ray-value-row-maker" style={{ display: 'block' }}>
              {maker || title}
              {maker ? <LabelSuffix lot={d.lot} /> : null}
            </span>
            <span className="ray-value-row-title" style={{ display: 'block' }}>{maker ? title : (labelLineOf(d.lot) || d.lot.auctionHouse)}</span>
            {/* the phone's title: the work, led by its maker where the title does not name them */}
            <span className="vd-row-mobtitle">
              {maker && !title.toLowerCase().includes(maker.toLowerCase()) ? `${maker} · ` : ''}{title}
            </span>
            {/* (pass 19) a watched lot's My max — the desk row's and the lot page's words (desk/words myMaxText) */}
            {myMaxOf(d.lot.id) != null && (
              <span className="vd-row-max">{myMaxText(d.lot, myMaxOf(d.lot.id))}</span>
            )}
            {/* the phone's one line of meta: the estimate against the comps */}
            <span className="vd-row-mobline">
              {estText}{face.comps ? <> · comps {face.comps.text}</> : null}
            </span>
            {/* the phone's foot: the call as a green chip, the close on the right */}
            <span className="vd-row-mobfoot">
              <span className="lx-signal is-good">{gap} under comps</span>
              <span className="vd-row-mobclose" data-soon={today || undefined}>
                {today
                  ? <>closes {iso && new Date(iso).getHours() >= 17 ? 'tonight' : 'today'}</>
                  : <>{past ? 'hammered' : 'closes'} {shortDate(day)}</>}
              </span>
            </span>
          </span>
          <span className="ray-value-cell vd-gapcell">
            <span className="lx-signal is-good">{gap} under comps</span>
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
                : shortDate(day)}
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
            <svg width="11" height="13" viewBox="0 0 12 14" fill="none" aria-hidden="true">
              <path d="M1.6 1.6h8.8v10.6L6 9.1l-4.4 3.1V1.6Z"
                stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round"
                fill={isSaved(d.lot.id) ? 'currentColor' : 'none'} />
            </svg>
          </span>
        </button>
      </div>
      </React.Fragment>
    );
  };

  const orderWords = crossMode || sortMode === 'priority'
    ? 'what matters most: size, measured edge, evidence, closing time'
    : sortMode === 'odds' ? 'calibrated odds; the deepest gap breaks ties' : 'the soonest hammer';

  // the desk's first screen — what replaces the loading line (and, at
  // build, the one thing a first-paint step prints)
  const body = (
        <RayEntrance animate={!fromCache}>
          <div className="rail ray-enter" style={{ paddingTop: 'var(--space-4)' }}><MarketSwitch compact /></div>

          {/* ════ THE HEADER: the title, one line, the key figures. ════ */}
          <section id="desk" className="rail ray-enter vd-room vd-top">
            <div className="vd-head">
              <div className="vd-head-words">
                <h1 className="lx-h1 vd-h1">The value desk</h1>
                <p className="lx-lede vd-lede">
                  {hasFlags
                    ? <>Live lots priced under where the {activeLabel === 'collectible' ? 'market' : `${activeLabel} market`} clears.</>
                    : crossMode
                      ? <>No {marketName} flags today. Showing the {allDeals.length.toLocaleString()} live across all markets.</>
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
              <DialStrip dials={dials} />
            </div>
          </section>

          {/* phase-2 failed: the ledger stands on the precomputed stamps —
              say what's missing instead of blanking the page */}
          {fullError && (
            <div className="rail ray-enter" style={{ paddingTop: 12 }}>
              <button type="button" className="lx-pill lx-pill--sm" onClick={() => retryFullLoad()}>
                Part of the book didn&rsquo;t load, so comps depth is missing. Try again
              </button>
            </div>
          )}

          {/* ════ THE BOARD: the lanes as tabs, one sticky chip row (the closing
              window, the order, the filters), then the lots. ════ */}
          <div className="vd-desk">
          {(gapAvail || slpAvail) && (
            <div className="rail ray-enter vd-tabs-wrap">
              <div className="lx-tabs" role="tablist" aria-label="Lanes">
                <button type="button" role="tab" className="lx-tab" aria-selected={laneShown === 'flags'} onClick={() => setLane('flags')}>
                  Flags <i>{(crossMode ? allDeals.length : dealsView.length).toLocaleString()}</i>
                </button>
                {gapAvail && (
                  <button type="button" role="tab" className="lx-tab" aria-selected={laneShown === 'gap'} onClick={() => setLane('gap')}>
                    The Gap <i>{gapRowsView.length.toLocaleString()}</i>
                  </button>
                )}
                {slpAvail && (
                  <button type="button" role="tab" className="lx-tab" aria-selected={laneShown === 'sleepers'} onClick={() => setLane('sleepers')}>
                    Sleepers <i>{sleeperRowsView.length.toLocaleString()}</i>
                  </button>
                )}
              </div>
            </div>
          )}

          {!crossMode && hasFlags && (
            <div id="narrow" className="vd-bar vd-room">
              <div className="rail vd-bar-in">
                <div className="vd-chips">
                  <span className="vd-chipgroup" role="group" aria-label="Closing window">
                    <button type="button" className="lx-chip" aria-pressed={!triage.win} onClick={() => setTriage(t => ({ ...t, win: null }))}>
                      All{laneShown === 'flags' ? <> <i>{winCounts.all.toLocaleString()}</i></> : null}
                    </button>
                    {WINDOWS.map(w => (
                      <button key={w.key} type="button" className="lx-chip" aria-pressed={triage.win === w.key}
                        onClick={() => setTriage(t => ({ ...t, win: t.win === w.key ? null : w.key }))}>
                        <span className="vd-w-long">{w.label}</span><span className="vd-w-short">{w.key === '48h' ? '48h' : w.key === 'week' ? 'Week' : w.label}</span>{laneShown === 'flags' ? <> <i>{(winCounts[w.key] ?? 0).toLocaleString()}</i></> : null}
                      </button>
                    ))}
                  </span>
                  <span className="vd-chips-sep" aria-hidden="true" />
                  {laneShown === 'flags' && (
                    <>
                      <span className="vd-sort vd-chipgroup" role="group" aria-label="Board order">
                        <button type="button" className="lx-chip" aria-pressed={sortMode === 'priority'} onClick={() => setSortMode('priority')}>Matters most</button>
                        <button type="button" className="lx-chip" aria-pressed={sortMode === 'odds'} onClick={() => setSortMode('odds')}>Odds</button>
                        <button type="button" className="lx-chip" aria-pressed={sortMode === 'closing'} onClick={() => setSortMode('closing')}>Closing next</button>
                      </span>
                      <select className="lx-chip vd-sortsel" aria-label="Board order" value={sortMode}
                        onChange={e => setSortMode(e.target.value as BoardOrder)}>
                        <option value="priority">Sort: matters most</option>
                        <option value="odds">Sort: odds</option>
                        <option value="closing">Sort: closing next</option>
                      </select>
                    </>
                  )}
                  <button type="button" className="lx-chip vd-filterbtn" aria-expanded={filtersOpen} data-on={moreFilters > 0 || undefined}
                    onClick={() => setFiltersOpen(v => !v)}>
                    Filters{moreFilters > 0 ? <i>{moreFilters}</i> : null}
                  </button>
                </div>
              </div>
            </div>
          )}
          {!crossMode && hasFlags && filtersOpen && (
            <div className="rail vd-filters">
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
          )}

          {laneShown === 'flags' && (
          <section id="flags" className="ray-value-section rail vd-room vd-flags">
            {/* TODAY'S CALL — the first, larger card (DeskCall): pickCall's
                lot, lot-face's figures; the ledger sits behind "See the comps" */}
            {callShown && call && (
              <div id="call" className="ray-enter vd-room vd-callsec" style={{ '--enter-delay': '40ms' } as React.CSSProperties}>
                <DeskCall
                  key={call.lot.id}
                  call={call}
                  saved={isSaved(call.lot.id)}
                  onToggleSave={toggle}
                  onSeeComps={l => setModalLot(l)}
                />
              </div>
            )}

            {(hasFlags || crossMode) && boardDeals.length > 0 && (
              <div className="vd-board-head ray-enter">
                <p>
                  <b>{boardDeals.length.toLocaleString()}</b> {callShown ? 'more ' : ''}{boardDeals.length === 1 ? 'flag' : 'flags'}{crossMode ? ', all markets' : ''}
                  {isTriageActive(triage) && !crossMode ? <> of {deals.length.toLocaleString()}</> : null}
                  <span className="vd-board-order"> · by {orderWords}</span>
                </p>
                {/* /value bare resolves to the STORED market, so the switch
                    goes through setMarket (pushStates the bare path, flips storage) */}
                {crossMode
                  ? <button type="button" className="vd-helpbtn" onClick={() => setMarket('all')}>Switch to all markets</button>
                  : <button type="button" className="vd-helpbtn" aria-expanded={helpOpen} onClick={() => setHelpOpen(v => !v)}>How to read</button>}
              </div>
            )}
            {helpOpen && (
              <div className="lx-note vd-lane-help">
                Each row is a live lot whose <Term k="comps">comps median</Term> clears its
                estimate by at least 1.3×; the gap is that multiple. <Term k="odds">Odds</Term> are the share of
                historical calls at that ratio which beat the high estimate. Tap a row for the full comps case;
                j/k walk the rows, s saves.
              </div>
            )}
            <div ref={boardRef} className="ray-enter vd-board">
              <div className="ray-value-head" aria-hidden="true">
                <span />
                <span className="kicker">Lot</span>
                <span className="kicker">The call</span>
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
                  Show {Math.min(ROWS_PAGE, boardDeals.length - shown)} more
                  <i>{shown.toLocaleString()} of {boardDeals.length.toLocaleString()}</i>
                </button>
              </div>
            )}
          </section>
          )}

          {/* ── THE GAP ── (its measurable inventory counts the whole live
              book: the lane waits for it) */}
          {laneShown === 'gap' && <GapAnnex rows={gapRowsView} total={gapRows.length} measured={gapMeasured} validated={gapValidated} receipts={receipts} activeKey={activeKey} play={!ray.fromCache} isSaved={isSaved} onToggleSave={toggle} />}

          {/* ── THE SLEEPERS ── */}
          {laneShown === 'sleepers' && <SleepersAnnex rows={sleeperRowsView} total={sleeperRows.length} queued={sleeperQueue} receipts={receipts} activeLabel={activeLabel} play={!fromCache} isSaved={isSaved} onToggleSave={toggle} />}

          </div>

          {partial && <RayLoading />}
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
                    </div>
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
                            <Link key={r.id} href={`/lot/${encodeURIComponent(r.id)}`} className="vd-tape-row">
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
                            <Link key={id} href={`/lot/${encodeURIComponent(id)}`} className="vd-tape-row">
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
                      <div className="vd-honesty-row">
                        <span>The lead figure</span>
                        <span>flagged {fmtSignedPct(rec.f)} against unflagged {fmtSignedPct(rec.u)}, median {rec.ham ? 'hammer' : 'all-in price'} vs estimate · n&nbsp;{backtest.flagged.n.toLocaleString()} flagged, {backtest.unflagged.n.toLocaleString()} unflagged</span>
                      </div>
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
        .vd-lede { margin-top: 8px; font-size: 16px; line-height: 1.45; max-width: 44ch; }
        @media (min-width: 900px) {
          .vd-head { grid-template-columns: minmax(0, 4fr) minmax(0, 8fr); gap: 48px; align-items: end; }
        }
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
        @media (max-width: 640px) {
          .vd-top { padding-top: var(--s-4); }
          .vd-lede { font-size: 15px !important; margin-top: 6px; }
          .vd-head { gap: 14px; }
          .vd-stats .lx-stat:nth-child(n+4) { display: none; }
          .vd-stats { grid-auto-flow: row; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.3fr); }
          .vd-stats .lx-stat { padding: 11px 12px 10px; }
          .vd-board-order { display: none; }
          .vd-stats .lx-stat-k { font-size: 12px; }
        }

        /* ── the lanes as tabs ── */
        .vd-tabs-wrap { padding-top: var(--s-5); }
        .vd-tabs-wrap .lx-tabs { gap: var(--s-5); }
        @media (max-width: 640px) { .vd-tabs-wrap { padding-top: var(--s-4); } }

        /* ── ONE sticky chip row: the closing window, the order, the filters ── */
        .vd-bar {
          position: sticky; top: var(--lx-top, 64px); z-index: 30;
          background: color-mix(in srgb, var(--lx-ground) 90%, transparent);
          -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px);
        }
        .vd-bar-in { padding-block: 10px; }
        .vd-chips { display: flex; align-items: center; gap: 6px; overflow-x: auto; scrollbar-width: none; }
        .vd-chips::-webkit-scrollbar { display: none; }
        .vd-chipgroup { display: inline-flex; gap: 6px; flex: none; }
        .vd-chips .lx-chip { flex: none; min-height: 34px; padding: 0 13px; font-size: 13px; background: var(--lx-raised); color: var(--lx-ink); }
        .vd-chips .lx-chip[aria-pressed="true"] { background: var(--lx-ink); color: var(--lx-ground); }
        .vd-chips .lx-chip[aria-pressed="true"] i { opacity: 0.75; }
        .vd-w-short { display: none; }
        .vd-chips-sep { flex: none; width: 1px; height: 18px; margin-inline: 6px; background: var(--color-border-mid, var(--lx-line)); }
        .vd-sortsel {
          display: none; -webkit-appearance: none; appearance: none; padding-right: 28px !important;
          background-image: linear-gradient(45deg, transparent 50%, currentColor 50%), linear-gradient(135deg, currentColor 50%, transparent 50%);
          background-position: calc(100% - 15px) 52%, calc(100% - 11px) 52%;
          background-size: 4px 4px, 4px 4px; background-repeat: no-repeat;
        }
        .vd-filterbtn { margin-left: auto; }
        .vd-filterbtn[data-on], .vd-filterbtn[aria-expanded="true"] { border-color: var(--lx-ink) !important; }
        .vd-filters { padding-top: 4px; }
        .vd-filters .ray-triagebar { margin: 0 0 6px; padding: 12px 14px; border: 1px solid var(--lx-line); border-radius: var(--r-card); background: var(--lx-raised); }
        /* the closing-window pills live in the chip row above: not twice */
        .vd-filters .ray-triagebar-row:first-of-type > button.ray-toolbar-pill:not(:has(i)) { display: none; }
        @media (max-width: 899px) {
          .vd-sort { display: none; }
          .vd-sortsel { display: inline-flex; }
          .vd-filterbtn { margin-left: 0; }
        }
        @media (max-width: 640px) {
          .vd-bar-in { padding-block: 8px; }
          .vd-chips { margin-inline: calc(var(--gutter, 16px) * -1); padding-inline: var(--gutter, 16px); }
          .vd-chips .lx-chip { min-height: 38px; padding: 0 12px; }
          .vd-w-long { display: none; }
          .vd-w-short { display: inline; }
          .vd-chips-sep { margin-inline: 2px; }
        }

        /* ── TODAY'S CALL: the first, larger card ── */
        .vd-callsec { margin-bottom: var(--s-5); }
        .vd-call { display: grid; grid-template-columns: 240px minmax(0, 1fr); gap: var(--s-6); align-items: center; padding: var(--s-5); }
        .vd-call-img {
          display: flex; align-items: center; justify-content: center; position: relative; width: 100%; aspect-ratio: 1 / 1;
          border-radius: 12px; overflow: hidden; background: #fff; border: 1px solid var(--lx-line);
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
        .vd-call-save[aria-pressed="true"] { border-color: var(--lx-ink); }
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
        }

        /* ── the lane head inside a tab: its name is the tab; the line and "How to read" stay ── */
        .vd-lane-head { border-bottom: 0; padding-bottom: 0; margin-bottom: var(--s-4); align-items: center; }
        .vd-lane-name { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
        .vd-lane-count { font-family: var(--font-mono), monospace; font-size: var(--t-ui); }
        .vd-lane-tools { display: flex; align-items: center; gap: var(--s-2); flex-wrap: wrap; }
        .vd-sort { display: inline-flex; gap: 6px; }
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
          flex: none; background: none; border: 0; padding: 8px 0; cursor: pointer;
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
          border-bottom: 1px solid var(--lx-line);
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
          background: #fff; border: 1px solid var(--lx-line);
          display: flex; align-items: center; justify-content: center; flex-shrink: 0;
        }
        .ray-value-row-thumb img { padding: 3px; display: block; }
        html:not([data-lectr-light]) .ray-value-row-thumb:not(:has(img)), html:not([data-lectr-light]) .vd-call-img:not(:has(img)) { background: var(--lx-raised); }
        .vd-thumb-letter { font-family: var(--font-sans), sans-serif; font-weight: 300; font-size: 20px; line-height: 1; color: var(--lx-ink-3); opacity: 0.7; }
        .vd-row-main { min-width: 0; display: block; }
        .ray-value-row-maker { font-size: var(--t-body); font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .ray-value-row-title { font-size: var(--t-data); font-weight: 400; color: var(--color-text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 3px; }
        .vd-row-max { display: block; margin-top: 2px; font-size: var(--t-cap); color: var(--color-text-secondary); }
        .vd-row-mobtitle, .vd-row-mobline, .vd-row-mobfoot { display: none; }
        .ray-value-head { display: none; }
        .ray-value-cell { display: none; }
        /* phones: the title on two lines, ONE line of meta, then the call and the close */
        @media (max-width: 899px) {
          .ray-value-row .ray-value-row-maker, .ray-value-row .ray-value-row-title { display: none !important; }
          .vd-row-mobtitle {
            display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
            font-size: 15px; font-weight: 450; line-height: 1.3; letter-spacing: -0.005em; color: var(--color-fg);
            padding-right: 36px;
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
        /* desktop ledger (≥900px): plate · lot · THE CALL · estimate · comps median · odds · closes */
        @media (min-width: 900px) {
          .ray-value-row,
          .ray-value-head {
            grid-template-columns: 64px minmax(0, 1fr) 170px 124px 110px 60px 150px;
            gap: 0 20px;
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
          .vd-closecell b { display: block; font-weight: 400; color: var(--color-fg); white-space: nowrap; }
          .vd-closecell i { display: block; margin-top: 2px; font-style: normal; font-family: var(--font-sans), sans-serif; font-size: 12px; letter-spacing: 0; color: var(--color-text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        }
        /* row save — sibling of the row button */
        .ray-value-rowwrap { position: relative; }
        .ray-value-save {
          position: absolute; top: 4px; right: -10px;
          width: 44px; height: 44px;
          display: flex; align-items: center; justify-content: center;
          background: none; border: none; border-radius: 100px;
          cursor: pointer; padding: 0; z-index: 2; color: var(--lx-ink-3);
          transition: color var(--duration-fast) var(--ease-signature);
        }
        .ray-value-save:hover, .ray-value-save:focus-visible { color: var(--lx-ink); }
        .ray-value-save[data-saved="true"] { color: var(--lx-ink); }
        .ray-value-save:active .ray-value-save-glyph { transform: scale(0.92); }
        .ray-value-save-glyph { width: 30px; height: 30px; display: flex; align-items: center; justify-content: center; border-radius: 100px; }
        @media (min-width: 900px) {
          .ray-value-save { top: 50%; right: 4px; transform: translateY(-50%); }
          .ray-value-save-glyph { border: 1px solid var(--lx-line); }
          .ray-value-save[data-saved="true"] .ray-value-save-glyph { background: var(--lx-ink); color: var(--lx-ground); border-color: transparent; }
        }
        .ray-value-conf { font-size: 10px; letter-spacing: 0.5px; color: var(--color-text-faint); white-space: nowrap; }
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
