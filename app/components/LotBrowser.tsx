'use client';

/* ============================================================
   LOT BROWSER — the home feed's live-lot machinery, scoped to any
   pool of live lots: the "What matters" / "All lots" tabs, the
   FeedToolbar (search, sort pills, triage, Narrow facets, phone
   sheet), the ledger table / card grid / phone rows, folded
   near-duplicates, Show more, and the empty states.

   Lifted verbatim out of app/preview/terminal/TerminalHome.tsx
   (Oct 9) so the maker page browses its book with the exact same
   instrument the home feed uses. The CALLER owns the section and
   its heading, and the filter state (URL-synced via useUrlState);
   this component owns the view (table/grid), the page size and
   the pagination.
   ============================================================ */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { MARKETS, ARTIST_LABEL, type Market } from '../constants';
import { setTrail } from '../lib/lot-trail';
import { toast } from './Toast';
import type { AuctionLot } from '../types';
import { closeDayOf, formatDate, craftTitle, httpsImg, sizedImg, localToday, trueSaleDay, isClosedPending } from '../utils';
import LotCard, { lotSignal, confidenceMeter, SaveGlyph, LotCardSkeleton } from './LotCard';
import { callWords } from '../lib/call-figures';
import { feedRowPrice, estimateOnly } from '../lib/estimate-text';
import { fmtFace } from '../lib/lot-face';
import { rememberMakerPhotos, makerPhotoOf } from './maker-photo';
import ComparableModal from './ComparableModalLazy';
import FeedToolbar, { FeedFilters, FEED_DEFAULTS } from './FeedToolbar';
import { houseBaselines, type HouseBaselines } from '../lib/feed-filters';
import { reasonOf, closeMsOf } from '../lib/priority';
import { closeIsTimed } from '../lib/house-tz';
import { fpSlot } from '../lib/first-paint';
import { mattersList } from './home/matters';
import DecisionLine from './DecisionLine';
import { makerLineOf, labelTagOf, subColumnOf } from '../lib/lot-labels';
import { displayMakerOf } from '../lib/maker-subjects';
import { foldVariants, foldNote, foldQuery, crossSibs, crossNote } from '../lib/fold';
import type { Follow } from '../lib/follows';
import { recommend, recNote, type Taste } from '../lib/recs';
import { useReturnLoop, NewSincePicks, ClosingTonightPicks } from './PickStrips';
import { feedPass } from '../lib/lot-browser';
import { isFlagged, FLAG_SIGNAL } from '../lib/flags';
import { useLotModal } from '../lib/use-lot-modal';
import { cameBack } from '../lib/use-back-scroll';
import Flick from './Flick';
import { useFirstPaint, useWidthQuery } from './FirstPaint';
import { recordSignal } from '../lib/recs-signals';
import { useLogPicks, LOG_MAX_PER_PASS } from '../lib/pick-log';
import { PickFeedback, UndoSeat, usePickFeedback, withUndoSeat } from './PickFeedback';

const NOOP = () => {};

export type BelowSignal = { ids: Set<string>; pct: Map<string, number>; hasSig: Set<string> };

/** One shared below-market pass over a live pool. */
export function belowSignalOf(upcoming: AuctionLot[], compLots: AuctionLot[]): BelowSignal {
  const ids = new Set<string>();
  const pct = new Map<string, number>();
  const hasSig = new Set<string>();
  upcoming.forEach(l => {
    const s = lotSignal(l, compLots);
    if (s) hasSig.add(l.id);
    // the flag itself is the one published predicate (app/lib/flags) — the
    // comp read only supplies its magnitude
    if (isFlagged(l)) { ids.add(l.id); if (s && s.label === FLAG_SIGNAL) pct.set(l.id, s.pct); }
  });
  return { ids, pct, hasSig };
}

// Ledger-table dressing: the days-to-hammer count (whole days from the reader's local day to the true
// sale day — "In 2d" is a promise to the user, so it runs on the user's clock,
// the same one the feed filter uses).
function daysToHammer(l: AuctionLot, todayDay: string): number | null {
  const day = trueSaleDay(l);
  if (!day) return null;
  const d = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${todayDay}T00:00:00Z`)) / 86_400_000);
  return Number.isFinite(d) ? d : null;
}

// The mobile feed's compact row — signal-less lots fold to one ruled line
// (thumb · maker · title · est/bid · date) instead of a full-bleed card.
// Tapping opens the same comps context the card offers.
// The row glow's verdict, from EVERY signal tier the engine publishes:
// 1. the comp signal (Below/Above Market), 2. the engine's value read vs
// estimate (below/above comparable market), 3. the live-bid read (bid below/
// above recent comps — the Goldin book, where most of the coverage lives).
// 'at market' / 'in line' stay quiet on purpose.
export function feedTone(lot: AuctionLot, belowIds: Set<string>, hasSig: Set<string>): 'up' | 'down' | undefined {
  if (belowIds.has(lot.id)) return 'up';
  if (hasSig.has(lot.id)) return 'down';
  const vs = lot.value?.signal?.label;
  if (vs === 'below comparable market') return 'up';
  if (vs === 'above comparable market') return 'down';
  const vb = lot.value?.vsBid?.label;
  if (vb === 'below recent comps') return 'up';
  if (vb === 'above recent comps') return 'down';
  return undefined;
}

/** (Nov 30) THE ROW'S CALL IN WORDS — every tier feedTone lights, said out
 *  loud for the system chip (.lx-signal): the comp signal with the engine's
 *  own magnitude; else the flag; else the engine's value read; else the
 *  live-bid read. A row used to carry a coloured ring and no words. */
export function feedCall(lot: AuctionLot, belowIds: Set<string>, hasSig: Set<string>): { good: boolean; text: string } | null {
  const sig = lotSignal(lot);
  if (sig) return { good: sig.label === FLAG_SIGNAL, text: callWords(sig.label, sig.pct) };
  const tone = feedTone(lot, belowIds, hasSig);
  if (!tone) return null;
  // the last tier is the live bid's read against recent comps — it says so
  const vs = lot.value?.signal?.label;
  const bidRead = !belowIds.has(lot.id) && !hasSig.has(lot.id) && vs !== 'below comparable market' && vs !== 'above comparable market';
  const up = tone === 'up';
  return { good: up, text: bidRead ? (up ? 'Bid under comps' : 'Bid over comps') : (up ? 'Under comps' : 'Over comps') };
}

// #5 · bid-velocity marker — the crawl-measured "moving now" read for live
// Goldin lots (delta bids added over the trailing window). Descriptive count,
// butter accent (attention, NOT up/down), never green/red.
function bidVel(lot: AuctionLot): { delta: number; hours: number } | null {
  const v = lot.bidVelocity;
  return v && v.delta > 0 && lot.status === 'upcoming' ? { delta: v.delta, hours: Math.round(v.hours) } : null;
}
// A blank Bids cell means one of two very different things, and the table used
// to print the same em-dash for both: this house publishes a live bid book and
// nobody has bid yet (→ 0), or the house never publishes one at all (→ not
// tracked). `housesWithBids` is derived from the pool itself, so a house that
// starts publishing is picked up on the next crawl with no code change.
// "Oct 14, 2026" is not enough for a timed online sale — the hour decides
// whether you are bidding or reading results. When the crawl parsed a real
// timestamp, the cell carries the exact close in the READER's zone, named.
function saleWhenTitle(lot: AuctionLot): string | undefined {
  const t = lot.saleDateTime ? Date.parse(lot.saleDateTime) : NaN;
  if (!Number.isFinite(t)) return lot.saleDate ? `Sale date ${lot.saleDate} — the house did not publish a close time` : undefined;
  return `Hammers ${new Date(t).toLocaleString(undefined, {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
    hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  })} · your local time`;
}
// (Oct 11) the printed hammer day is the reader's TRUE day — the one the
// "In" column, the closing windows and Closing tonight count on. The crawl's
// saleDate printed "Oct 9" beside "1d" for a 1:56 AM ET close on Oct 10.
function hammerDay(lot: AuctionLot): string {
  return closeDayOf(lot);
}
// (Nov 30) "Dec 3 · 4d" — the hammer day and the count to it share ONE cell;
// the year prints only when it is not the reader's current year
function whenDay(lot: AuctionLot, todayDay: string): string {
  const day = hammerDay(lot);
  if (!day) return '—';
  return formatDate(day, day.slice(0, 4) === todayDay.slice(0, 4)
    ? { month: 'short', day: 'numeric' }
    : { month: 'short', day: 'numeric', year: 'numeric' });
}
function whenIn(lot: AuctionLot, todayDay: string): string | null {
  if (isClosedPending(lot)) return 'closed';
  const dth = daysToHammer(lot, todayDay);
  return dth == null ? null : dth <= 0 ? 'today' : `${dth}d`;
}
function housePublishesBids(lot: AuctionLot, houses: Set<string>): boolean {
  return houses.has(String(lot.auctionHouse || ''));
}
function bidCellFace(lot: AuctionLot, houses: Set<string>): string {
  if (typeof lot.bidCount === 'number') return lot.bidCount.toLocaleString();
  if (bidVel(lot)) return '';                       // velocity carries the read
  return housePublishesBids(lot, houses) ? '0' : '—';
}
function bidCellTitle(lot: AuctionLot, houses: Set<string>): string {
  if (typeof lot.bidCount === 'number') {
    const v = bidVel(lot);
    const bw = lot.bidCount === 1 ? 'bid' : 'bids';
    return v ? `${lot.bidCount} ${bw} · ${v.delta} added in the last ${v.hours}h` : `${lot.bidCount} ${bw}`;
  }
  if (bidVel(lot)) return `${lot.auctionHouse} posts bid activity but not a running count`;
  return housePublishesBids(lot, houses)
    ? 'No bids yet'
    : `${lot.auctionHouse} does not publish a live bid count`;
}
function BidVelChip({ lot }: { lot: AuctionLot }) {
  const v = bidVel(lot);
  if (!v) return null;
  return (
    <span className="ray-bidvel" title={`${v.delta} ${v.delta === 1 ? 'bid' : 'bids'} added in the last ${v.hours}h`}>
      <span className="ray-bidvel-dot" aria-hidden />+{v.delta} {v.delta === 1 ? 'bid' : 'bids'} · {v.hours}h
    </span>
  );
}

/** the pick row (FeedRow stack) — thumb · maker/subject · title (1 line) ·
 *  reason (wraps) · price · hammer day */
function StackRow({ lot, onOpen, tone, note, est, decision }: { lot: AuctionLot; onOpen: () => void; tone?: 'up' | 'down'; note?: string | null; est: string; decision?: React.ReactNode }) {
  const maker = displayMakerOf(lot);
  const label = labelTagOf(lot);
  const title = craftTitle(lot.title, lot.auctionHouse);
  return (
    <button type="button" className="ray-feedrow ray-feedrow-stack" onClick={onOpen} aria-haspopup="dialog">
      <span className="ray-feedrow-thumb" data-tone={tone} aria-hidden>
        {(lot.title || '?').charAt(0)}
        {lot.imageUrl && (
          <img src={sizedImg(httpsImg(lot.imageUrl), 120)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer"
            style={{ background: 'transparent' }} onError={e => { e.currentTarget.style.display = 'none'; }} />
        )}
      </span>
      <span className="ray-feedrow-main">
        <span className="ray-feedrow-maker">
          {maker ? maker.name : title}
          {label && <span style={{ fontWeight: 400, fontSize: '12.5px', color: 'var(--color-text-muted)' }}> · {label}</span>}
        </span>
        {maker && <span className="ray-feedrow-title">{title}</span>}
        {note && <span className="ray-feedrow-note">{note}</span>}
        <span className="ray-feedrow-price">
          <b>{est}</b>
          {lot.saleDate ? <span className="ray-feedrow-day">· {formatDate(hammerDay(lot))}</span> : null}
          <BidVelChip lot={lot} />
        </span>
        {decision}
      </span>
    </button>
  );
}

export function FeedRow({ lot, onOpen, tone, note, onNote, feedback, decision, stack = false, call = null, hideMaker = false, href }: {
  lot: AuctionLot; onOpen: () => void;
  /** (Nov 30) the row IS a link to this address (a phone's list opens the lot
   *  page itself); `onOpen` still runs on a plain tap and does the routing */
  href?: string; tone?: 'up' | 'down'; note?: string | null; onNote?: () => void;
  /** (N2) a pick's decision line (components/DecisionLine) — under the note,
   *  never in place of it */
  decision?: React.ReactNode;
  /** a pick's "More like this / Not for me" (components/PickFeedback) — rides
   *  inside the row's hairline, under its text */
  feedback?: React.ReactNode;
  /** (Oct 11, /profile picks) the pick row: the reason is the one line that
   *  never truncates — it wraps; the price rides under the text in mono with
   *  the hammer day, so no right column eats 40% of a phone's width. A
   *  pseudo-maker gives way to the lot's subject (displayMakerOf). */
  stack?: boolean;
  /** (Nov 30) the row's call in words (feedCall) — the chip above the price */
  call?: { good: boolean; text: string } | null;
  /** (Nov 30) the list is one maker's (or one subject's) book: the name is
   *  the page's heading, not a word on every row */
  hideMaker?: boolean;
}) {
  const est = feedRowPrice(lot);
  if (stack) return <StackRow lot={lot} onOpen={onOpen} tone={tone} note={note} est={est} decision={decision} />;
  // (Nov 30, the upgrade) THE LOT CELL: a 76px plate (the photo whole, on
  // white), the title in ink on up to two lines, ONE quiet line (the house,
  // the close, then why the row is here), and on the right the price in mono
  // with the call — in words — under it. Never taller than ~96px.
  const label = labelTagOf(lot);
  const title = craftTitle(lot.title, lot.auctionHouse);
  const makerName = hideMaker ? '' : makerLineOf(lot).name;
  const today = localToday();
  // the photo: the lot's own; else the maker's latest sold photo in hand, marked as a stand-in (components/
  // maker-photo); else a SMALL quiet monogram plate (data-noimg), so a run of photo-less rows is not a wall of letters
  const standIn = makerPhotoOf(lot);
  const thumb = (
      <span className="ray-feedrow-thumb lx-plate" data-tone={tone} data-noimg={!lot.imageUrl && !standIn ? '' : undefined} data-standin={!lot.imageUrl && standIn ? '' : undefined} aria-hidden>
        <span className="lx-plate-mono">{(lot.title || '?').charAt(0)}</span>
        {(lot.imageUrl || standIn) && (
          <img
            // the resizer rung, not the 2880px master (Bonhams ships 600KB+
            // per lot; twenty of them painted white squares for seconds)
            src={sizedImg(httpsImg(lot.imageUrl || standIn), 240)}
            data-standin={lot.imageUrl && standIn ? sizedImg(httpsImg(standIn), 240) : undefined}
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
          />
        )}
      </span>
  );
  const lead = <span className="ray-feedrow-maker ray-feedrow-lead">{title}</span>;
  // the one meta line: house, then the close (unless the reason already
  // counts down), then the reason — or, with none, who made it
  const inWord = whenIn(lot, today);
  const when = note && /Closes|Sells/.test(note) ? null : inWord === 'closed' ? 'closed' : [whenDay(lot, today), inWord].filter(Boolean).join(' · ');
  const vel = bidVel(lot);
  const head = [lot.auctionHouse, when].filter(Boolean).join(' · ');
  const who = [makerName, label].filter(Boolean).join(' · ');
  const tail = note || [who, vel ? `+${vel.delta} ${vel.delta === 1 ? 'bid' : 'bids'} in ${vel.hours}h` : ''].filter(Boolean).join(' · ');
  // "$150K–$300K est." → the figure in mono, its unit as a quiet word
  const pm = /^(.*?)\s+(est\.|bid)$/.exec(est);
  const price = <b className="lx-lotrow-price">{pm ? pm[1] : est}{pm && <i>{pm[2]}</i>}</b>;
  const chip = call && <span className={`lx-signal ${call.good ? 'is-good' : 'is-bad'}`}>{call.text}</span>;
  // a pressable folded note: the row can't be ONE button any more (a
  // control inside a button is invisible to AT and unreachable by Tab), so
  // the row stays a pointer target and the title and the note are two
  // sibling buttons — same type, same places, no new chrome
  const row = note && onNote ? (
    <div className="ray-feedrow lx-lotrow" onClick={onOpen} style={feedback ? { borderBottom: 'none' } : undefined}>
      {thumb}
      <span className="ray-feedrow-main">
        <button type="button" aria-haspopup={href ? undefined : 'dialog'} onClick={e => { e.stopPropagation(); onOpen(); }}
          style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, background: 'none', border: 0, padding: 0, margin: 0, font: 'inherit', color: 'inherit', textAlign: 'left', cursor: 'pointer' }}>
          {lead}
        </button>
        <span className="lx-lotrow-line">
          <button
            type="button"
            className="ray-feedrow-why"
            style={{ cursor: 'pointer', background: 'none', border: 0, padding: 0, margin: 0, fontFamily: 'inherit', textAlign: 'left' }}
            onClick={e => { e.preventDefault(); e.stopPropagation(); onNote(); }}
          >
            {head ? `${head} · ` : ''}{note}
          </button>
          {price}
        </span>
        {chip}
        {decision}
      </span>
    </div>
  ) : href ? (
    // a real link: long-press / open-in-new-tab work; a plain tap routes in-app
    <Link className="ray-feedrow lx-lotrow" href={href} prefetch={false}
      onClick={e => { if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; e.preventDefault(); onOpen(); }}
      style={feedback ? { borderBottom: 'none' } : undefined}>
      {thumb}
      <span className="ray-feedrow-main">
        {lead}
        <span className="lx-lotrow-line">
          <span className="ray-feedrow-why">{[head, tail].filter(Boolean).join(' · ')}</span>
          {price}
        </span>
        {chip}
        {decision}
      </span>
    </Link>
  ) : (
    <button type="button" className="ray-feedrow lx-lotrow" onClick={onOpen} aria-haspopup="dialog"
      style={feedback ? { borderBottom: 'none' } : undefined}>
      {thumb}
      <span className="ray-feedrow-main">
        {lead}
        <span className="lx-lotrow-line">
          <span className="ray-feedrow-why">{[head, tail].filter(Boolean).join(' · ')}</span>
          {price}
        </span>
        {chip}
        {decision}
      </span>
    </button>
  );
  if (!feedback) return row;
  return <div style={{ borderBottom: '1px solid var(--hairline-soft)' }}>{row}{feedback}</div>;
}

// (W27) a first-paint step's reason: its clock-relative timing phrase is a
// slot the first-paint gate rewrites for the reader's clock (app/lib/
// first-paint FP_SLOT_JS kind 'r' — reasonOf's timing part)
const TIMING_RE = /^(?:Closes within the hour|Closes in \d+h|Closes tomorrow|Closes in \d+ days|Sells today|Sells tomorrow|Sells in \d+ days)$/;
function fpReason(lot: AuctionLot): string | null {
  const r = reasonOf(lot);
  if (!r) return r;
  const close = closeMsOf(lot);
  if (close == null) return r;
  const timed = closeIsTimed(lot);
  return r.split(' · ').map(part => (TIMING_RE.test(part)
    ? fpSlot('r', [close, timed ? 1 : 0, timed ? '' : (lot.saleDate || '').slice(0, 10)], part)
    : part)).join(' · ');
}

// the feed grid — global ray-* classes the reused LotCard renders into
// (page.tsx carried these in an inline style block; then TerminalHome).
// __html, not a text child: '+' / '>' combinators must not be escaped in SSR.
const GRID_CSS = `
  /* the photo grid: four cards across a desktop rail,
     three from a tablet to 1180, two on a phone; the phone LIST is one ruled column */
  .terminal-shell .ray-upcoming-grid, .ray-upcoming-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 36px 20px;
  }
  @media (max-width: 1180px) {
    .terminal-shell .ray-upcoming-grid, .ray-upcoming-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  }
  @media (max-width: 899px) {
    /* a tablet: three across (two made each photo 350px wide at 768) */
    .terminal-shell .ray-upcoming-grid, .ray-upcoming-grid { gap: 28px 14px; }
  }
  @media (max-width: 599px) {
    .terminal-shell .ray-upcoming-grid, .ray-upcoming-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px 12px; }
  }
  .terminal-shell .ray-upcoming-grid[data-layout=rows], .ray-upcoming-grid[data-layout=rows] { grid-template-columns: minmax(0, 1fr); gap: 0; }
  .ray-upcoming-grid > .ray-feed-empty { grid-column: 1 / -1; }
`;

/** THE LIST'S LOADING FACE (globals P5): `count` placeholders in the layout the
 *  list will take — photo cards in the same grid, the phone's lot cells, or the
 *  desktop table's 76px rows — each at its final height, so nothing moves when
 *  the lots land. A page waiting on its book renders this where the list goes. */
export function LotListSkeleton({ layout = 'cards', count = 8 }: { layout?: 'cards' | 'rows' | 'table'; count?: number }) {
  const seats = Array.from({ length: count }, (_, i) => i);
  if (layout === 'cards') {
    return (
      <div className="ray-upcoming-grid" data-layout="cards" role="status" aria-label="Loading lots">
        <style dangerouslySetInnerHTML={{ __html: GRID_CSS }} />
        {seats.map(i => <LotCardSkeleton key={i} />)}
      </div>
    );
  }
  return (
    <div role="status" aria-label="Loading lots">
      {seats.map(i => layout === 'rows' ? (
        <div key={i} className="lx-lotrow-skel" aria-hidden="true">
          <span className="lx-plate lx-skel" />
          <span>
            <span className="lx-skel lx-skel-line lx-skel-t1" style={{ width: `${88 - (i % 3) * 14}%` }} />
            <span className="lx-skel lx-skel-line lx-skel-m" style={{ width: `${58 - (i % 2) * 12}%` }} />
          </span>
        </div>
      ) : (
        <div key={i} className="lx-lottable-skel" aria-hidden="true">
          <span className="lx-plate lx-skel" />
          <span>
            <span className="lx-skel lx-skel-line" style={{ width: `${52 - (i % 3) * 9}%` }} />
            <span className="lx-skel lx-skel-line" style={{ width: `${30 - (i % 2) * 6}%` }} />
          </span>
          <span className="lx-skel lx-skel-line" />
        </div>
      ))}
    </div>
  );
}

export interface LotBrowserProps {
  /** the live pool, in hammer order (isLiveUpcoming, sorted by trueSaleDay) */
  lots: AuctionLot[];
  /** the comps pool the signals, cards and modal read */
  compLots: AuctionLot[];
  filters: FeedFilters;
  /** a filter change; `reader` = the reader composed it (pages remember
   *  those), `fold` = a folded note opened its group */
  onFiltersChange: (next: FeedFilters, source: 'reader' | 'fold') => void;
  /** the toolbar's market (its refine rows key off it) */
  market: Market;
  onMarketReset?: () => void;
  /** precomputed below-market pass (home shares it with the wall/hero) */
  belowSignal?: BelowSignal;
  /** the reader's follows — named on the "For you" tab */
  follows?: Follow[];
  /** the reader's taste (app/lib/use-recs) — enables the "For you" tab: the
   *  same recommender as the profile's "Lots you may like" room */
  taste?: Taste | null;
  /** (Oct 11) what the For-you tab shows while the reader has no taste yet
   *  (home's quick start) — present → the tab shows even with no signals */
  youCold?: React.ReactNode;
  /** scoped to one maker's book: the maker lens hides, a saved search
   *  carries the maker; `named` = a real maker (art/design/watches), whose
   *  shortlist can't diversify across makers. `subj` = one subject's book
   *  (a player dossier): every lot is one "who", so the shortlist lifts the
   *  per-maker cap too */
  scope?: { maker?: string; subj?: string; named: boolean } | null;
  savedIds?: string[];
  isSaved?: (id: string) => boolean;
  onToggleSave?: (id: string, lot?: AuctionLot) => void;
  lastCrawl?: string | null;
  fromCache?: boolean;
  prevVisitDay?: string | null;
  baselines?: HouseBaselines;
  onResetView?: () => void;
  /** open a lot in the caller's modal; absent → the browser owns one */
  onOpenLot?: (lot: AuctionLot) => void;
  /** the section id a folded note scrolls back to */
  anchorId: string;
  /** remember how far the reader paged (Show more) for this view, per tab
   *  session — Back from a lot reopens the same rows (sessionStorage) */
  persistKey?: string;
  /** the rows only: no view tabs, no toolbar — the caller owns every filter
   *  (the /makers lots body: its search, lenses and triage drive `filters`) */
  bare?: boolean;
  /** rows per page (first page and each Show more) at every width; absent →
   *  24 on desktop, 12 under 900px (home). An entity page passes 12 so its
   *  live book scans in a screen and the sections below stay in reach */
  pageSize?: number;
  /** (r8) rows per page on a phone (640px and under), when it should scan
   *  shorter than `pageSize` — the entity page's 8 */
  phonePageSize?: number;
  /** (perf W13) the page painted from a first-screen slice (app/lib/
   *  first-screen): 'comps' — `lots` is the exact live list but `compLots`
   *  is a slice, so the comps modal opens once the book lands; 'lots' —
   *  `lots` is a slice too, so every count over it prints '—' as well */
  slice?: 'lots' | 'comps' | null;
  /** (Nov 30) what this list is called on the lot page's trail ("Back to
   *  Rolex", "3 of 24"). Absent → "Search" under a typed query, the maker's
   *  name on a maker's book, the page's own heading on a subject's book, the
   *  market's name on a market page, else "On the block" */
  trailLabel?: string;
}

export default function LotBrowser({
  lots: upcoming,
  compLots,
  filters: feedFilters,
  onFiltersChange,
  market,
  onMarketReset,
  belowSignal: belowSignalProp,
  follows = [],
  taste = null,
  youCold = null,
  scope = null,
  savedIds,
  isSaved: isSavedProp,
  onToggleSave,
  lastCrawl,
  fromCache = false,
  prevVisitDay = null,
  baselines: baselinesProp,
  onResetView,
  onOpenLot,
  anchorId,
  persistKey,
  bare = false,
  pageSize: pageSizeProp,
  phonePageSize,
  slice = null,
  trailLabel,
}: LotBrowserProps) {
  const router = useRouter();
  const countsPending = slice === 'lots';
  const crawlDay = (lastCrawl || new Date().toISOString()).slice(0, 10);
  const savedSet = useMemo(() => new Set(savedIds ?? []), [savedIds]);
  const isSaved = isSavedProp ?? ((id: string) => savedSet.has(id));
  // passed through as-is: a stable callback keeps the memoized cards still
  const toggle = onToggleSave ?? NOOP;
  const isSavedRef = useRef(isSaved);
  isSavedRef.current = isSaved;
  const baselines = useMemo(() => baselinesProp ?? houseBaselines(upcoming), [baselinesProp, upcoming]);

  // the comps modal: the caller's (home shares one with the wall + board),
  // or this browser's own, joined to history the same way
  const [ownLot, setOwnLot] = useLotModal<AuctionLot>();
  const setTableLot = onOpenLot ?? setOwnLot;

  // 24-card pages on desktop, 12 under 900px (or the caller's `pageSize` at
  // every width) — matchMedia, SSR-safe default.
  // The visible count belongs to one filter state: any filter change starts
  // the reader back on one page (keyed, so no effect round-trip).
  const filterSig = useMemo(() => JSON.stringify(feedFilters), [feedFilters]);
  const widePage = pageSizeProp ?? 24;
  const narrowPage = Math.min(12, widePage);
  const phonePage = Math.min(phonePageSize ?? narrowPage, narrowPage);
  // (W27) the width-driven state starts where its mount effects would land
  // it whenever this render can know the width: a browser mount that is not
  // a hydration (the feed mounts once its data is in — it used to paint the
  // 24-card grid and flip to the ledger table a frame later), or a first-
  // paint step at its viewport class (components/FirstPaint). A hydration
  // keeps the SSR defaults and the effects below, as before.
  const fp = useFirstPaint();
  const mq = useWidthQuery(fp);
  const firstPage = !mq ? widePage : mq('(max-width: 640px)') ? phonePage : mq('(max-width: 899px)') ? narrowPage : widePage;
  const [pageSize, setPageSize] = useState(firstPage);
  const visKey = persistKey ? `lectr-lb-vis:${persistKey}` : null;
  // (Nov 30) RETURNING: the depth the reader paged to is read back in the
  // FIRST render whenever this is a browser mount that is not a hydration
  // (the feed mounts once its data is in), so Back paints the same rows at
  // once and the scroll lands without a jump; a hydration reads it in the
  // effect below, as before.
  const [vis, setVis] = useState<{ sig: string; n: number }>(() => {
    if (mq && !fp && visKey) {
      try {
        const v = JSON.parse(sessionStorage.getItem(visKey) || 'null');
        if (v && typeof v.sig === 'string' && typeof v.n === 'number') return v;
      } catch { /* storage blocked */ }
    }
    return { sig: '', n: firstPage };
  });
  const visibleUpcoming = vis.sig === filterSig ? vis.n : pageSize;
  useEffect(() => {
    if (!visKey) return;
    try {
      const v = JSON.parse(sessionStorage.getItem(visKey) || 'null');
      if (v && typeof v.sig === 'string' && typeof v.n === 'number') setVis(v);
    } catch { /* storage blocked */ }
  }, [visKey]);
  const showMore = () => {
    const next = { sig: filterSig, n: visibleUpcoming + pageSize };
    setVis(next);
    if (visKey) try { sessionStorage.setItem(visKey, JSON.stringify(next)); } catch { /* storage blocked */ }
  };
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 899px)');
    const mqPhone = window.matchMedia('(max-width: 640px)');
    const apply = () => {
      const size = mqPhone.matches ? phonePage : mq.matches ? narrowPage : widePage;
      setPageSize(size);
      // only the untouched first page follows the width: a depth the reader
      // paged to (or Back restored — sig set) stays. (W20: a phone's 2 pages
      // = 24 rows equalled the desktop page size and was cut back to 12 on
      // every Back, so the reader's row was gone)
      setVis(v => (v.sig === '' ? { ...v, n: size } : v));
    };
    apply();
    mq.addEventListener('change', apply);
    mqPhone.addEventListener('change', apply);
    return () => { mq.removeEventListener('change', apply); mqPhone.removeEventListener('change', apply); };
  }, [phonePage, narrowPage, widePage]);

  // The layout choice persists — read after mount (SSR renders the default).
  // A stored preference always wins; with none, desktop (≥900px) earns the
  // ledger table by default while mobile keeps the cards.
  const [feedView, setFeedView] = useState<'grid' | 'table'>(() => {
    if (!mq) return 'grid';
    if (!fp) {
      try {
        const v = localStorage.getItem('ray-feedview');
        if (v === 'grid' || v === 'table') return v;
      } catch { /* storage blocked — the width default */ }
    }
    return mq('(min-width: 900px)') ? 'table' : 'grid';
  });
  useEffect(() => {
    try {
      const v = localStorage.getItem('ray-feedview');
      if (v === 'grid' || v === 'table') { setFeedView(v); return; }
    } catch { /* storage blocked — fall through to the width default */ }
    if (typeof window !== 'undefined' && window.matchMedia?.('(min-width: 900px)').matches) {
      setFeedView('table');
    }
  }, []);
  const handleView = (v: 'grid' | 'table') => {
    setFeedView(v);
    try { localStorage.setItem('ray-feedview', v); } catch { /* storage blocked */ }
  };
  // Below 640px force the card view (persisted preference survives for desktop).
  const [narrowView, setNarrowView] = useState(() => !!mq && mq('(max-width: 639px)'));
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)');
    const apply = () => setNarrowView(mq.matches);
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, []);
  // (Nov 30) A PHONE HAS TWO VIEWS TOO: a two-column photo grid (the default
  // where the reader browses a market: home and the market pages) and the
  // list, one ruled column of lot cells (the default on one maker's or one
  // subject's book, where the list is a ledger among the page's sections).
  // Its own remembered choice: a desktop's table preference never follows
  // the reader onto a phone.
  const PHONE_VIEW_DEFAULT: 'list' | 'grid' = scope ? 'list' : 'grid';
  const [phoneView, setPhoneView] = useState<'list' | 'grid'>(() => {
    if (mq && !fp) {
      try {
        const v = localStorage.getItem('ray-feedview-m');
        if (v === 'grid' || v === 'list') return v;
      } catch { /* storage blocked — the default */ }
    }
    return PHONE_VIEW_DEFAULT;
  });
  useEffect(() => {
    try {
      const v = localStorage.getItem('ray-feedview-m');
      if (v === 'grid' || v === 'list') setPhoneView(v);
    } catch { /* storage blocked */ }
  }, []);
  // a bare browser sits inside a ledger: the table on desktop, the list on a phone
  const layout: 'table' | 'cards' | 'rows' = narrowView
    ? (bare || phoneView === 'list' ? 'rows' : 'cards')
    : bare || feedView === 'table' ? 'table' : 'cards';
  // what the toolbar's two-way switch shows as chosen, and what it sets
  const effectiveView: 'grid' | 'table' = layout === 'cards' ? 'grid' : 'table';
  const pickView = (v: 'grid' | 'table') => {
    if (!narrowView) { handleView(v); return; }
    const pv = v === 'grid' ? 'grid' : 'list';
    setPhoneView(pv);
    try { localStorage.setItem('ray-feedview-m', pv); } catch { /* storage blocked */ }
  };
  const rowsView = layout === 'rows';

  // Which houses publish a live bid book at all — measured, not hardcoded.
  const housesWithBids = useMemo(() => {
    const s = new Set<string>();
    for (const l of upcoming) if (typeof l.bidCount === 'number') s.add(String(l.auctionHouse || ''));
    return s;
  }, [upcoming]);

  // (r7, QA2 Q4) the ON-THE-BLOCK pool every count reads: a results-pending
  // lot whose sale has closed still lists (sunk, dressed "results pending")
  // but counts in no tab, chip, facet or flag — the same isOnBlock /makers,
  // the nav and /value count with
  const onBlock = useMemo(() => {
    const now = Date.now();
    return upcoming.some(l => isClosedPending(l, now)) ? upcoming.filter(l => !isClosedPending(l, now)) : upcoming;
  }, [upcoming]);
  const countOf = useCallback((arr: readonly AuctionLot[]) => {
    if (onBlock === upcoming) return arr.length;
    const now = Date.now();
    let n = 0;
    for (const l of arr) if (!isClosedPending(l, now)) n++;
    return n;
  }, [onBlock, upcoming]);
  // the maker stand-in photos (components/maker-photo): read once per pool, from the lots already in hand
  rememberMakerPhotos(compLots);
  const ownBelow = useMemo(
    () => (belowSignalProp ? null : belowSignalOf(onBlock, compLots)),
    [belowSignalProp, onBlock, compLots]
  );
  const belowSignal = belowSignalProp ?? ownBelow!;
  const belowIds = belowSignal.ids;

  // Every lot passing search + lenses + triage, in the chosen order.
  const scoped = !!scope;
  const feedAll = useMemo(
    () => feedPass(upcoming, feedFilters, {
      belowIds, belowPct: belowSignal.pct, prevVisitDay, baselines, crawlDay, pageSize, scoped,
    }),
    [upcoming, feedFilters, belowSignal, belowIds, pageSize, crawlDay, prevVisitDay, baselines, scoped]
  );

  // The feed the reader sees. "What matters" (the default tab, Matters-most
  // order only) is the capped shortlist of whatever is filtered: ≥$2.5K,
  // closes ≤7d, has evidence; ≤5/category, ≤3/sale, ≤2/maker (a named
  // maker's own page lifts the maker cap — the whole pool is one maker).
  // "For you" (Oct 8): only once the reader follows something (maker,
  // player, category, house) — signed in or not (app/lib/follows)
  // (a feed scoped to one subject row by ?subj= is one "who" as well)
  const whoCap = scope?.named || scope?.subj || feedFilters.subj ? Infinity : undefined;
  const youTaste = !!taste && taste.seeds.length > 0;
  const youAvail = youTaste || !!youCold;
  const youTab = youAvail && feedFilters.tab === 'you';
  // the For-you tab before any signal: the quick start stands in for the rows
  const youColdOn = youTab && !youTaste;
  const wantTop = !youTab && feedFilters.sort === 'priority' && (feedFilters.tab ?? 'top') !== 'all';
  const top = useMemo(
    // seated by the shortlist, printed in score order (components/home/matters)
    () => (wantTop || scoped ? mattersList(feedAll, Date.now(), 20, { who: whoCap }) : null),
    [wantTop, scoped, feedAll, whoCap]
  );
  // a scoped book with nothing that clears the shortlist bar opens on every
  // lot instead of an empty "What matters" (and that tab steps aside)
  const topAvailable = !scoped || (top?.length ?? 0) > 0;
  const topTab = wantTop && topAvailable;
  // Oct 9 — near-duplicates FOLD: the same card in several grades at one
  // house (the Munson rookie ×11 at REA), or the same lot title at one house
  // (wax packs ×5), shows once — its best-priority copy — with the others
  // named on the reason line; pressing that line searches the feed for the
  // whole group (app/lib/fold). Off when the reader asked for something by
  // name (a text query or a maker): then every copy is the answer.
  // For you: "More like this / Not for me" — this device only (recs-signals)
  const fb = usePickFeedback();
  // a term typed in the feed's search, once the reader pauses on it (terms
  // only, on this device — app/lib/recs-signals)
  const typedQ = feedFilters.query.trim();
  useEffect(() => {
    if (typedQ.length < 3) return;
    const t = setTimeout(() => recordSignal('search', typedQ), 1500);
    return () => clearTimeout(t);
  }, [typedQ]);
  const foldOn = !feedFilters.query.trim() && (scoped || !feedFilters.maker);
  const fold = useMemo(() => (foldOn ? foldVariants(feedAll) : null), [feedAll, foldOn]);
  // "For you" — the ONE recommender (app/lib/recs), over whatever the
  // toolbar filtered; each pick keeps its reason for the note line
  const youRecs = useMemo(
    () => (youTab && youTaste && taste ? recommend(feedAll, taste, { n: 20 }) : null),
    // the stated price range rides inside the taste (useTaste → recs' stated band)
    [youTab, youTaste, taste, feedAll]
  );
  // the return loop above the picks: new since the last visit, closing tonight
  const loop = useReturnLoop(feedAll, youTab ? taste : null, { prevVisitDay, baselines });
  // the For-you picks on screen, noted on this device with what lectr said
  // then — the profile's "How your picks did" reads them back (app/lib/pick-log)
  useLogPicks(useMemo(() => (youRecs ? youRecs.slice(0, Math.min(visibleUpcoming, LOG_MAX_PER_PASS)).map(r => ({ lot: r.lot as AuctionLot, rec: r })) : null), [youRecs, visibleUpcoming]), 'h');
  const youNote = useMemo(() => new Map((youRecs ?? []).map(r => [r.lot.id, { full: recNote(r), short: recNote(r, { short: true }) }])), [youRecs]);
  // (Nov 30) "Matters most" LEADS WITH WHAT MATTERS: under that order the
  // flagged lots (the one published predicate, belowIds) are pinned first,
  // each group keeping its own priority order. A flag used to sit sixth
  // under five unflagged rows.
  const listed = useMemo(() => {
    const base = topTab ? (top ?? []) : fold ? fold.reps : feedAll;
    if (feedFilters.sort !== 'priority' || !belowIds.size) return base;
    const flagged: AuctionLot[] = [];
    const rest: AuctionLot[] = [];
    for (const l of base) (belowIds.has(l.id) ? flagged : rest).push(l);
    return flagged.length && rest.length ? [...flagged, ...rest] : base;
  }, [feedAll, topTab, top, fold, feedFilters.sort, belowIds]);
  const feed = useMemo(
    () => (youTab ? (youRecs ?? []).map(r => r.lot) : listed),
    [youTab, youRecs, listed]
  );
  // one maker's (or one subject's) book: the name is the page's heading
  const hideMaker = !!(scope?.named || scope?.subj);
  // the reason line: the shortlist's "why it's here", then the folded copies
  // at this house ("Also PSA 8, PSA 6"), then the same card live at another
  // house ("Also live at REA · $220 bid" — the live lot's own bid)
  const liveById = useMemo(() => new Map(upcoming.map(l => [l.id, l])), [upcoming]);
  const alsoOf = (lot: AuctionLot): string | null => {
    const g = fold?.group.get(lot.id);
    const sameHouse = g ? g.members.filter(m => m.id !== lot.id && m.auctionHouse === lot.auctionHouse) : [];
    const elsewhere = new Map<string, AuctionLot>();
    if (g) for (const m of g.members) if (m.auctionHouse !== lot.auctionHouse) elsewhere.set(m.id, m);
    for (const s of crossSibs(lot)) { const o = liveById.get(s.id); if (o) elsewhere.set(o.id, o); }
    return [
      g && sameHouse.length ? foldNote(lot, sameHouse, g.kind) : null,
      elsewhere.size ? crossNote(lot, Array.from(elsewhere.values())) : null,
    ].filter(Boolean).join(' · ') || null;
  };
  // `short` = a one-line phone row: the For-you reason leads with its fact
  const noteOf = (lot: AuctionLot, short = false): string | null =>
    [youTab ? (short ? youNote.get(lot.id)?.short : youNote.get(lot.id)?.full) ?? null : topTab ? (fp ? fpReason(lot) : reasonOf(lot)) : null, alsoOf(lot)].filter(Boolean).join(' · ') || null;
  // pressing a folded note → the whole group, by the feed's own search (one
  // stable callback per group member so memoized cards don't re-render)
  const filtersRef = useRef(feedFilters);
  filtersRef.current = feedFilters;
  const changeRef = useRef(onFiltersChange);
  changeRef.current = onFiltersChange;
  const foldOpeners = useMemo(() => {
    const m = new Map<string, () => void>();
    if (!fold) return m;
    fold.group.forEach((g, id) => {
      const q = foldQuery(g.members);
      if (!q) return;
      m.set(id, () => {
        changeRef.current({ ...filtersRef.current, query: q, tab: 'all' }, 'fold');
        document.getElementById(anchorId)?.scrollIntoView({ behavior: 'smooth' });
      });
    });
    return m;
  }, [fold, anchorId]);
  // lots (not cards) still to come below the fold of the page — a folded
  // card carries its copies, so "remaining" stays a count of lots
  const remainingLots = useMemo(() => {
    if (!fold || topTab || youTab) return feed.length - visibleUpcoming;
    let shown = 0;
    for (const l of feed.slice(0, visibleUpcoming)) shown += fold.group.get(l.id)?.members.length ?? 1;
    return feedAll.length - shown;
  }, [fold, topTab, youTab, feed, feedAll, visibleUpcoming]);

  const feedKey = useMemo(() => {
    const f = feedFilters;
    return `${f.vertical}|${f.maker}|${f.sport}|${f.category}|${f.belowOnly}|${f.sort}|${f.saleDay ?? ''}|${f.win}|${f.cat}|${f.sub}|${f.house}|${f.minUsd}|${f.maxUsd}|${f.newOnly}|${f.fx.join(",")}|${f.tab}`;
  }, [feedFilters]);
  // a deep link to this book (`#<anchorId>` — /makers' "+N more on the
  // block", the compare tray's live list) mounts after the lots load, long
  // after the browser's own fragment scroll gave up: land it once we exist,
  // clearing the sticky nav (its own height, measured) so the heading shows
  useEffect(() => {
    // (a Back is use-back-scroll's to land — the reader's own place wins)
    if (window.location.hash !== `#${anchorId}` || cameBack()) return;
    const go = () => {
      const el = document.getElementById(anchorId);
      if (!el) return;
      const nav = document.querySelector('nav, header');
      const pad = Math.min(120, (nav?.getBoundingClientRect().bottom ?? 64)) + 8;
      window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - pad) });
    };
    const raf = requestAnimationFrame(go);
    const t = window.setTimeout(go, 450); // after the chart wells settle
    return () => { cancelAnimationFrame(raf); window.clearTimeout(t); };
  }, [anchorId]);

  // (Oct 11) INPUT CRAFT — the /makers ledger's keys on the live book:
  // '/' finds, j / k walk the rows (the table's title buttons, the phone
  // rows), Enter opens the comps (the focused control is a real button),
  // s saves the row in hand. Off while typing, inside any dialog or menu,
  // and on a bare browser (its page owns the keys).
  useEffect(() => {
    if (bare) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (t?.closest?.('[role="dialog"],[role="menu"],[role="listbox"]')) return;
      if (document.querySelector('[aria-modal="true"], .ray-ck-overlay')) return;
      const root = document.getElementById(anchorId);
      if (!root) return;
      if (e.key === '/') {
        const q = root.querySelector<HTMLInputElement>('.ray-toolbar-search input');
        if (!q) return;
        e.preventDefault();
        q.focus();
        return;
      }
      const rows = Array.from(root.querySelectorAll<HTMLElement>('.ray-feedtable .t-title, .ray-feedrow'));
      const cur = rows.indexOf(document.activeElement as HTMLElement);
      if (e.key === 's' && cur >= 0) {
        const save = rows[cur].closest('tr')?.querySelector<HTMLButtonElement>('.ray-tbl-save');
        if (save) { e.preventDefault(); save.click(); }
        return;
      }
      if ((e.key !== 'j' && e.key !== 'k') || !rows.length) return;
      e.preventDefault();
      const next = cur < 0 ? 0 : e.key === 'j' ? Math.min(rows.length - 1, cur + 1) : Math.max(0, cur - 1);
      rows[next].focus({ preventScroll: true });
      // clear the pinned toolbar: land the row under it, not behind it
      const bar = root.querySelector('.ray-toolbar')?.getBoundingClientRect();
      const r = rows[next].getBoundingClientRect();
      const top = Math.max(64, bar ? bar.bottom : 64) + 8;
      // 'instant': a held key repeats faster than a smooth scroll settles
      const by = r.top < top ? r.top - top : r.bottom > window.innerHeight - 8 ? r.bottom - window.innerHeight + 8 : 0;
      if (by) window.scrollTo({ top: window.scrollY + by, behavior: 'instant' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [bare, anchorId]);

  const handleFilters = (next: FeedFilters) => {
    // the shortlist only exists in Matters-most order: any other sort is "All lots"
    if (next.sort !== 'priority' && next.tab === 'top') next = { ...next, tab: 'all' };
    onFiltersChange(next, 'reader');
  };

  // THE TRAIL (app/lib/lot-trail): a lot opened from this list carries the
  // list with it — its ids in the order shown, its name, and this address —
  // so the lot page offers Previous / Next and "Back to <name>".
  const trailRef = useRef<() => { ids: string[]; label: string; href: string }>(() => ({ ids: [], label: '', href: '' }));
  trailRef.current = () => {
    const h1 = scoped && !trailLabel && !scope?.maker ? (document.querySelector('h1')?.textContent || '').trim() : '';
    const label = feedFilters.query.trim() ? 'Search'
      : trailLabel
      || (scope?.maker && ARTIST_LABEL[scope.maker])
      || (h1 && h1.length <= 40 ? h1 : '')
      || (youTab ? 'For you' : market !== 'all' ? (MARKETS.find(m => m.key === market)?.label || 'On the block') : 'On the block');
    return {
      ids: feed.slice(0, visibleUpcoming).map(l => l.id),
      label,
      href: `${window.location.pathname}${window.location.search}#${anchorId}`,
    };
  };
  const trailOf = useCallback(() => trailRef.current(), []);
  const lotHref = (lot: AuctionLot) => `/lot?id=${encodeURIComponent(lot.id)}`;
  // A PHONE OPENS THE LOT ITSELF: one tap from the list to the lot page (its
  // Previous / Next walk this list). A desktop keeps the comps sheet over the
  // list — the trail is set either way, so its "lot page" link carries it.
  const openLot = (lot: AuctionLot) => {
    const t = trailRef.current();
    setTrail(t.ids, t.label, t.href);
    if (narrowView) router.push(lotHref(lot));
    else setTableLot(lot);
  };
  // WATCH (one word per action) answers at once: the mark fills in place and
  // the toast names the next step
  const watch = useCallback((id: string, lot?: AuctionLot) => {
    const was = isSavedRef.current(id);
    toggle(id, lot);
    if (toggle !== NOOP) { if (was) toast('Removed from your desk'); else toast('Watching', '/profile', 'View on your desk'); }
  }, [toggle]);
  const filtered = feedAll.length < onBlock.length;

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: GRID_CSS }} />
      {!bare && <>
      {/* (Nov 30) text tabs (lectr-system .lx-tabs): the view switch is ink
          and a rule, not a third ink-filled pill above the list */}
      <div className="lx-tabs ray-feed-tabs" role="tablist" aria-label="Feed view">
        {topAvailable && (
          <button
            role="tab"
            aria-selected={topTab}
            className="lx-tab"
            data-active={topTab}
            onClick={() => handleFilters({ ...feedFilters, sort: 'priority', tab: 'top' })}
          >
            What matters {topTab && <i>{feed.length}</i>}
          </button>
        )}
        {youAvail && (
          <button
            role="tab"
            aria-selected={youTab}
            className="lx-tab"
            data-active={youTab}
            onClick={() => handleFilters({ ...feedFilters, sort: 'priority', tab: 'you' })}
            title={!youTaste ? 'Tell lectr what you collect — picks from the live book' : follows.length ? `Picked from your desk and what you follow: ${follows.map(f => f.label).join(', ')}` : 'Picked from the lots on your desk'}
          >
            For you {youTab && youTaste && <i>{feed.length}</i>}
          </button>
        )}
        <button
          role="tab"
          aria-selected={!topTab && !youTab}
          className="lx-tab"
          data-active={!topTab && !youTab}
          onClick={() => handleFilters({ ...feedFilters, tab: 'all' })}
        >
          All lots <i>{countsPending ? '—' : countOf(feedAll).toLocaleString()}</i>
        </button>
      </div>

      {/* For you before any signal: the quick start IS the tab — the sort,
          filter rows and the "N lots" count do nothing for it, so they step
          aside and the quick start sits right under the tabs (Oct 11) */}
      {!youColdOn && <FeedToolbar
        lots={onBlock}
        belowIds={belowIds}
        filters={feedFilters}
        onChange={handleFilters}
        shown={countOf(fold && !topTab && !youTab ? feedAll : feed)}
        total={onBlock.length}
        market={market}
        onMarketReset={onMarketReset}
        view={effectiveView}
        onViewChange={pickView}
        pageSize={pageSize}
        showToggle
        prevVisitDay={prevVisitDay}
        baselines={baselines}
        onResetView={onResetView}
        scopeMaker={scope?.maker ?? null}
        scopeSubj={scope?.subj ?? null}
        // a tab that shows a picked subset names it — "What matters 20" over
        // "9,667 lots" read as if the tab held the whole book
        countLabel={(youTab && youTaste) || topTab ? <>{feed.length.toLocaleString()} picked from {countsPending ? '—' : onBlock.length.toLocaleString()} lots</> : null}
        pending={countsPending}
      />}
      </>}

      {youTab && loop && feed.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))', gap: '0 28px', marginBottom: 26 }}>
          <ClosingTonightPicks loop={loop} max={narrowView ? 2 : 3} />
          <NewSincePicks loop={loop} max={narrowView ? 2 : 3} />
        </div>
      )}
      {youColdOn ? (
        <div className="ray-feed-rekey">{youCold}</div>
      ) : layout === 'table' && feed.length > 0 ? (
        <div key={feedKey} className="ray-feed-rekey ray-feedtable-scroll" style={{ overflowX: 'auto' }}>
          {/* (Nov 30) a column with nothing in it is not shown: on most pages the Signal and Bids columns were a full
              column of dashes. They come back the moment one visible row has a call or a bid. The table is on the
              system grammar (lectr-system .lx-table): sentence-case heads, the title in ink over ONE quiet line,
              figures right-aligned in mono, the hammer day and the count to it in one cell. */}
          <table className="ray-feedtable lx-table"
            data-nosig={feed.slice(0, visibleUpcoming).every(l => !feedCall(l, belowIds, belowSignal.hasSig)) ? 'true' : undefined}
            data-nobids={feed.slice(0, visibleUpcoming).every(l => !((l.bidCount ?? 0) > 0)) ? 'true' : undefined}>
            <thead>
              <tr>
                <th><span className="sr-only">Image</span></th>
                <th>Lot</th>
                <th>Closes</th>
                <th className="num t-col-bids">Bids</th>
                <th className="num">Estimate / bid</th>
                <th className="t-col-sig">Signal</th>
                <th><span className="sr-only">Watch</span></th>
              </tr>
            </thead>
            <tbody>
              {(youTab ? withUndoSeat(feed.slice(0, visibleUpcoming).map(lot => ({ lot })), fb.undo) : feed.slice(0, visibleUpcoming).map(lot => ({ lot }))).map((it, i) => {
                // For you: a "Not for me" pick leaves its Undo in its seat
                if ('undoSeat' in it) {
                  return <tr key={`undo-${it.undoSeat.id}`}><td></td><td colSpan={6}><UndoSeat undo={it.undoSeat} onUndo={fb.undoIt} /></td></tr>;
                }
                const lot = it.lot;
                const sig = lotSignal(lot, compLots);
                const call = feedCall(lot, belowIds, belowSignal.hasSig);
                const today = localToday();
                const inWord = whenIn(lot, today);
                // on one maker's book the name is the page's heading, not a word on every row
                const makerLine = hideMaker ? null : makerLineOf(lot);
                return (
                  // the whole row stays clickable as a POINTER
                  // convenience; the accessible open-modal control is
                  // the real button on the title cell (a tr with
                  // role="button" erased the nested maker link + save
                  // button for AT and ignored Space — B3 finding 6)
                  <tr
                    key={lot.id}
                    data-lot-row={lot.id}
                    data-pick={youTab || undefined}
                    onClick={() => openLot(lot)}
                    style={{ cursor: 'pointer' }}
                  >
                    <td className="t-thumb">
                      <span className="thumb-plate lx-plate" data-tone={feedTone(lot, belowIds, belowSignal.hasSig)} style={{ position: 'relative' }}>
                        {/* monogram under the photo — decoration, never a column */}
                        <span aria-hidden="true">{(lot.title || '?').charAt(0)}</span>
                        {lot.imageUrl && (
                          <img
                            className="thumb"
                            // the resizer rung, not the 2880px master — and
                            // NO opaque background: .thumb's elevated fill
                            // painted a blank square over the monogram for
                            // the seconds a 600KB Bonhams master took to land
                            // (the four white Patek squares on the block)
                            src={sizedImg(httpsImg(lot.imageUrl), 240)}
                            alt={craftTitle(lot.title, lot.auctionHouse)}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            style={{ position: 'absolute', inset: 0, background: 'transparent' }}
                            ref={el => { if (el && el.complete && el.naturalWidth === 0) el.style.display = 'none'; }}
                            onError={e => { e.currentTarget.style.display = 'none'; }}
                          />
                        )}
                      </span>
                    </td>
                    <td className="t-work">
                      {/* THE TITLE, in ink — a REAL button (Enter + Space
                          for free), row semantics intact for AT */}
                      <button
                        type="button"
                        className="t-title"
                        onClick={e => { e.stopPropagation(); openLot(lot); }}
                        aria-label={`Comps for ${craftTitle(lot.title, lot.auctionHouse)}`}
                        style={{ display: 'block', width: '100%', background: 'none', border: 0, padding: 0, fontFamily: 'inherit', textAlign: 'left', cursor: 'pointer' }}
                      >
                        {craftTitle(lot.title, lot.auctionHouse)}
                      </button>
                      {(() => {
                        // THE ONE SECONDARY LINE: the maker (a link to its
                        // book), then — on For you and What matters — the
                        // pick's reason, else the folded copies
                        const n = youTab || topTab ? noteOf(lot, true) : alsoOf(lot);
                        const mk = makerLine && makerLine.name ? makerLine : null;
                        const open = foldOpeners.get(lot.id);
                        return (
                          <span className="t-sub">
                            {mk && (
                              <Link href={mk.href} className="t-mk" onClick={e => e.stopPropagation()}>
                                {mk.name}
                              </Link>
                            )}
                            {mk ? ' · ' : null}
                            {lot.auctionHouse}
                            {/* with no reason to print, the line names the category */}
                            {!n && subColumnOf(lot) ? ` · ${subColumnOf(lot)}` : null}
                            {n ? ' · ' : null}
                            {n && (open
                              ? <button type="button" className="t-fold" onClick={e => { e.stopPropagation(); open(); }} style={{ background: 'none', border: 0, padding: 0, font: 'inherit', color: 'inherit', textAlign: 'left', cursor: 'pointer' }}>{n}</button>
                              : n)}
                          </span>
                        );
                      })()}
                      {youTab && <DecisionLine lot={lot} estimate={false} when={false} style={{ fontSize: 12, marginTop: 2 }} />}
                      {youTab && <PickFeedback lot={lot} mark={fb.marks.get(lot.id)} onMark={fb.mark} at={i} tight />}
                    </td>
                    <td className="t-date" title={fp ? undefined /* a reader-zone clock: the page's own render adds it (W27) */ : saleWhenTitle(lot)}>
                      {whenDay(lot, today)}{inWord && <span className="t-days"> · {inWord}</span>}
                    </td>
                    <td className="num t-bids t-col-bids" title={bidCellTitle(lot, housesWithBids)}>
                      {bidCellFace(lot, housesWithBids)}
                      {bidVel(lot) && <span className="ray-bidvel-sub">+{bidVel(lot)!.delta}/{bidVel(lot)!.hours}h</span>}
                    </td>
                    <td className="num t-est">
                      {/* the lot page's money words (lot-face fmtFace — the cards
                          read them too): "$6.9K–$9.2K", never a table-only
                          "$7K–$9K" over a lot page that says otherwise. The
                          cell prints WHICH figure it is: "est." or "bid". */}
                      {lot.estimateLow && lot.estimateHigh
                        ? <>{estimateOnly(lot)} <span className="t-unit">est.</span></>
                        // no estimate (Goldin, REA, NFL): the live bid is the only
                        // price on the lot — the same "$402 bid" face the cards print
                        : (lot.currentBid || 0) > 0 ? <>{fmtFace(lot.currentBid as number)} <span className="t-unit">bid</span></> : '—'}
                    </td>
                    <td className="t-sig t-col-sig">
                      {call
                        ? <>
                            <span className={`lx-signal ${call.good ? 'is-good' : 'is-bad'}`} title={sig ? `${confidenceMeter(sig.confidence).word} confidence` : undefined}>{call.text}</span>
                          </>
                        : <span className="t-none" aria-hidden="true">—</span>}
                    </td>
                    <td style={{ width: 44 }}>
                      <button
                        className="ray-save-btn ray-tbl-save"
                        onClick={e => { e.stopPropagation(); watch(lot.id, lot); }}
                        aria-label={isSaved(lot.id) ? 'Watching — stop watching this lot' : 'Watch this lot'}
                        data-lx-tip={isSaved(lot.id) ? 'Watching' : 'Watch'}
                        data-lx-tip-side="left"
                        aria-pressed={isSaved(lot.id)}
                        data-on={isSaved(lot.id) || undefined}
                      >
                        <SaveGlyph on={isSaved(lot.id)} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
      <div className="ray-upcoming-grid" data-layout={rowsView ? 'rows' : 'cards'} key={feedKey}>
        {feed.length === 0 ? (
          <div className="ray-feed-empty">
            <Flick size={28} draw style={{ color: 'var(--color-text-faint)' }} />
            {youTab ? (
              <>
                <p>Nothing on the block matches your desk{follows.length ? ` or what you follow (${follows.map(f => f.label).slice(0, 3).join(', ')}${follows.length > 3 ? '…' : ''})` : ''}{feedAll.length < countOf(onBlock) ? ' inside these lenses' : ''}.</p>
                <button className="lx-pill lx-pill--sm" onClick={() => handleFilters({ ...feedFilters, tab: 'top' })}>
                  See what matters
                </button>
              </>
            ) : topTab && feedAll.length > 0 ? (
              <>
                <p>Nothing here clears the shortlist bar ($2.5K+, closing this week, with an estimate or engine value).</p>
                <button className="lx-pill lx-pill--sm" onClick={() => handleFilters({ ...feedFilters, tab: 'all' })}>
                  See all {feedAll.length.toLocaleString()} lots
                </button>
              </>
            ) : (
              <>
                <p>Nothing on the block matches {feedFilters.query.trim() ? <>&ldquo;{feedFilters.query.trim()}&rdquo;</> : 'these filters'}.</p>
                <button className="lx-pill lx-pill--sm" onClick={() => handleFilters(FEED_DEFAULTS)}>
                  Clear filters
                </button>
              </>
            )}
          </div>
        ) : (
          (youTab ? withUndoSeat(feed.slice(0, visibleUpcoming).map(lot => ({ lot })), fb.undo) : feed.slice(0, visibleUpcoming).map(lot => ({ lot }))).map((it, i) => {
            // For you: a "Not for me" pick leaves its Undo in its seat
            if ('undoSeat' in it) {
              return (
                <div key={`undo-${it.undoSeat.id}`} className={rowsView ? 'ray-feeditem-row' : 'ray-feeditem-card'} style={{ minWidth: 0 }}>
                  <UndoSeat undo={it.undoSeat} onUndo={fb.undoIt} row={rowsView} />
                </div>
              );
            }
            const lot = it.lot;
            return (
            // ≤640px: EVERY lot folds to a compact ruled row — the
            // engine's verdict shows as a quiet glow behind the
            // thumb (green = below market, red = reads rich). No
            // same-sale run folding: it applied only to Goldin runs
            // (inconsistent + fragile under re-sorts); pagination +
            // the maker-diversity cap own volume now.
            rowsView ? (
              <div
                key={lot.id}
                data-lot-row={lot.id}
                data-pick={youTab || undefined}
                className={fromCache ? 'ray-feeditem-row' : 'ray-feed-rekey ray-feeditem-row'}
                style={{ animationDelay: fromCache ? undefined : `${Math.min(i, 10) * 40}ms`, minWidth: 0 }}
              >
                <FeedRow
                  lot={lot}
                  onOpen={() => openLot(lot)}
                  href={lotHref(lot)}
                  tone={feedTone(lot, belowIds, belowSignal.hasSig)}
                  note={noteOf(lot, true)}
                  onNote={foldOpeners.get(lot.id)}
                  call={feedCall(lot, belowIds, belowSignal.hasSig)}
                  hideMaker={hideMaker}
                  // the row's right column prints the hammer day
                  decision={youTab ? <DecisionLine lot={lot} estimate={false} when={false} /> : undefined}
                  feedback={youTab ? <PickFeedback lot={lot} mark={fb.marks.get(lot.id)} onMark={fb.mark} at={i} inset /> : undefined}
                />
              </div>
            ) : (
              <div
                key={lot.id}
                data-lot-row={lot.id}
                data-pick={youTab || undefined}
                className={fromCache ? 'ray-feeditem-card' : 'ray-feed-rekey ray-feeditem-card'}
                style={{ animationDelay: fromCache ? undefined : `${Math.min(i, 10) * 40}ms`, minWidth: 0, ...(youTab ? { display: 'grid', gridTemplateRows: 'minmax(0, 1fr) auto' } : null) }}
              >
                <LotCard
                  lot={lot}
                  showArtist={!hideMaker}
                  allLots={compLots}
                  saved={isSaved(lot.id)}
                  onToggleSave={toggle}
                  trail={trailOf}
                  openHref={narrowView ? lotHref(lot) : undefined}
                  lastCrawl={lastCrawl || undefined}
                  note={noteOf(lot)}
                  onNote={foldOpeners.get(lot.id)}
                  decision={youTab ? <DecisionLine lot={lot} estimate={false} /> : undefined}
                />
                {youTab && <PickFeedback lot={lot} mark={fb.marks.get(lot.id)} onMark={fb.mark} at={i} />}
              </div>
            )
            );
          })
        )}
      </div>
      )}

      {!onOpenLot && ownLot && !slice && (
        <ComparableModal lot={ownLot} allLots={compLots} onClose={() => setOwnLot(null)} />
      )}

      {visibleUpcoming < feed.length && (
        <div style={{ display: 'flex', justifyContent: 'center', marginTop: 28 }}>
          <button className="ray-show-more" onClick={showMore}>
            Show more <i>{remainingLots.toLocaleString()} left</i>
          </button>
        </div>
      )}
      {/* THE END OF THE LIST is not a dead end: it says so, and offers the one
          most useful next step (the whole book from a shortlist; the filters
          off when they are on; else the value desk) */}
      {!bare && !youColdOn && feed.length > 0 && visibleUpcoming >= feed.length && (feed.length >= 6 || filtered || topTab || youTab) && (
        <div className="lx-listend">
          <span>{feed.length === 1 ? 'That is the only one' : `That is all ${feed.length.toLocaleString()}`}</span>
          {(topTab || youTab) && !countsPending && countOf(feedAll) > feed.length ? (
            <button type="button" className="lx-pill lx-pill--sm" onClick={() => { handleFilters({ ...feedFilters, tab: 'all' }); document.getElementById(anchorId)?.scrollIntoView({ block: 'start' }); }}>
              See all {countOf(feedAll).toLocaleString()} lots
            </button>
          ) : filtered && !scoped ? (
            <button type="button" className="lx-pill lx-pill--sm" onClick={() => { handleFilters(FEED_DEFAULTS); document.getElementById(anchorId)?.scrollIntoView({ block: 'start' }); }}>
              Clear filters
            </button>
          ) : (
            <Link href="/value" className="lx-pill lx-pill--sm">See the value desk</Link>
          )}
        </div>
      )}
    </>
  );
}
