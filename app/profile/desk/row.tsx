'use client';
/**
 * THE DESK ROW (THE DESK v4, Oct 29 2026) — one row grammar for every lot
 * the desk prints. Watching was a seven-column ledger, Today a tag · work ·
 * fact line, Your week its own soft cards: three designs for the same
 * object. "Think Robinhood — tons of data but easy to use and simple
 * beauty": every room now prints the SAME row, and only the figure on the
 * right changes with the room's question.
 *
 *   [photo]  Title — one line, ellipsis                        FIGURE
 *            maker · house · estimate (the sub-line)           figure sub
 *            [tag] meta facts (signal, Δ saved, overlap…)      [My max]
 *            projected close · worth up to · gap   (the decision line)
 *            ─ expansion (a watch's dossier) under the row ─
 *
 *   figure   the ONE number that answers the room: Watching = the live bid
 *            or the estimate (My max under it); Your week = the close
 *            clock; Today = the clock; For you / Budget = the estimate or
 *            the plan figure; Collection / Portfolio = the mark with its
 *            measured delta; History / Your calls = the hammer.
 *   action   one inline slot (I won it · Remove · Bid ↗ · Watch · Details ›).
 *
 * (pass 2) a row needs only a RowLot — id, title, house, photo — so an
 * archived save, a graded call or a pick's snapshot prints in the same
 * grammar as a live AuctionLot; `href` points a row somewhere other than
 * its lot (a name's page), `below` hangs an editor under the row.
 *
 * THE WHOLE ROW IS THE LINK to /lot?id= — the title is the <a>, stretched
 * over the row with a pseudo-element, so the DOM never nests a button in a
 * link (R5#2): every control (My max, Details, the action) sits above the
 * stretched link and keeps its own tap target (≥ 44px on a phone).
 *
 * INPUT CRAFT: the row is [data-nav-row]; j/k (../keys) focuses its
 * [data-nav-focus] control — the title link, always: Enter opens the lot,
 * Shift+Enter (or `o`) opens Details where the row has them. Tab walks the
 * title, then the row's controls, then the next row. The focus ring draws
 * on the row (.dk-row:has(:focus-visible)).
 *
 * THE ACCESSIBLE NAME (pass 6): the title link carries the row as one
 * sentence — the tag first, the title, the sub-line, then the figure with
 * its meaning ("estimate $2.3M–$3.45M" · "live bid $8K, 12 bids" ·
 * "hammered $1.3K, +12% vs estimate" · "closes 8:30 AM, in 14h"). A caller
 * whose sub or figure is a node passes the words (subText / figureText /
 * figureSubText); a string prop needs nothing more. The photo is
 * decorative (aria-hidden) when it is a photo; the initial that stands in
 * for a missing one is labelled.
 *
 * Styles: ../styles/row.css (imported by the profile layout).
 */
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import type { AuctionLot } from '../../types';
import { closeDayOf } from '../../utils';
import { craftTitle } from './title';
import { closeMsOf } from '../../lib/priority';
import { closeIsTimed } from '../../lib/house-tz';
import { displayMakerOf } from '../../lib/maker-subjects';
import { formatEstimate } from '../../lib/estimate-text';
import { imageOf } from '../../lib/house-images';
import { fromText } from './priced';
import { Thumb } from './thumb';
import { closeDays, hammerWord } from './derive';

export type RowTone = 'up' | 'down' | 'hot';

/** the least a row needs — a live AuctionLot, an archived save, a graded call's snapshot */
export type RowLot = { id: string; title: string; auctionHouse?: string | null; imageUrl?: string | null };

/** the maker / subject a RowLot files under (null for a snapshot that names none) */
export const rowWhoOf = (lot: RowLot): string | null => {
  try { return displayMakerOf(lot as unknown as AuctionLot)?.name ?? null; } catch { return null; }
};

export interface DeskRowProps {
  lot: RowLot;
  /** where the row goes (default: the lot's page) */
  href?: string;
  /** the photo's fallback letter comes from this (default: the maker, else the title) */
  who?: string | null;
  /** the title (default: craftTitle — the house's noise trimmed) */
  title?: string;
  /** the sub-line (default: maker · house · estimate — rowSubOf) */
  sub?: React.ReactNode;
  /** the sub-line wraps (a pick's reason is its honesty payload, never cut); default: one line, ellipsis */
  wrap?: boolean;
  /** the small pill leading the meta line: why-now, the kind, the read */
  tag?: { text: React.ReactNode; tone?: RowTone } | null;
  /** facts after the tag on the meta line (the signal pill, Δ saved, an overlap) */
  meta?: React.ReactNode;
  /** the one figure, top right */
  figure?: React.ReactNode;
  /** what the figure is — the three money variants share one baseline and
   *  one sub style: an estimate range, a live bid ("N bids" under), a hammer
   *  (the lamp pill under); a clock or a mark keep the same seat */
  figureKind?: 'est' | 'bid' | 'hammer' | 'clock' | 'mark' | 'plan';
  /** the figure in words, for the accessible name (needed when `figure` is a node) */
  figureText?: string | null;
  /** the figure's sub in words (needed when `figureSub` is a node) */
  figureSubText?: string | null;
  /** the sub-line in words (needed when `sub` is a node) */
  subText?: string | null;
  /** the small line under the figure (bids, a countdown) */
  figureSub?: React.ReactNode;
  /** the pill under the figure (My max) */
  pill?: React.ReactNode;
  /** the decision / engine read (DecisionLine) — its own line */
  decision?: React.ReactNode;
  /** one inline action slot (I won it · Remove · Bid ↗) */
  action?: React.ReactNode;
  /** the photo's ring — the market's own ink, nothing else (thumb.tsx) */
  tone?: 'up' | 'down' | 'ink';
  /** an expanding row: the Details › control and what opens under the row (children) */
  expand?: { open: boolean; id: string; onToggle: () => void };
  /** the lot id a pick row carries (the retention tracker's pick_open) */
  pick?: string;
  /** the outer element — <li> inside a list */
  as?: 'div' | 'li';
  /** data-* / aria-* hooks for the outer element (data-flip-id, data-kind…) */
  attrs?: Record<string, string | number | undefined>;
  className?: string;
  /** the expansion (a dossier) — rendered under the row while expand.open */
  children?: React.ReactNode;
  /** always under the row, inside the item (an editor, a note) */
  below?: React.ReactNode;
  /** a 44px row (the results strip): 32px photo, the figure and the action on the row's one line */
  compact?: boolean;
  /** something other than the lot's photo in the photo slot (a sale's stack of lots) */
  photo?: React.ReactNode;
}

/** the default sub-line: maker · house · estimate (ONE "priced" rule — a
 *  one-sided estimate prints "from $X", ../priced) */
export function rowSubOf(lot: AuctionLot): string {
  return [displayMakerOf(lot)?.name, lot.auctionHouse, fromText(lot) ?? formatEstimate(lot)].filter(Boolean).join(' · ');
}

/** the price as a figure + sub pair: a two-sided estimate ("$2K–$3K" ·
 *  "estimate"), a live bid ("$8K" · "12 bids"), a one-sided estimate
 *  ("from $2K" · "estimate"), else the house's words, quiet (ONE "priced"
 *  rule, ../priced; the printed-bid gate, estimate-text) */
export function priceFigureOf(lot: AuctionLot): { fig: string; sub: string | null; quiet: boolean; kind: 'est' | 'bid' } {
  const from = fromText(lot);
  if (from) return { fig: from, sub: 'estimate', quiet: false, kind: 'est' };
  const t = formatEstimate(lot);
  if (/ est\.$/.test(t)) return { fig: t.replace(/ est\.$/, ''), sub: 'estimate', quiet: false, kind: 'est' };
  // the house's words with no number in them ("No reserve · opening bid",
  // "Estimate on request"): a short quiet figure, the rest under it — read
  // BEFORE the bid form ("opening bid" is not a live bid; pass 16: it printed
  // as kind 'bid', "live bid No reserve, opening bid" in the row's sentence)
  if (t.startsWith('No reserve')) return { fig: 'No reserve', sub: 'opening bid', quiet: true, kind: 'est' };
  if (t === 'Estimate on request') return { fig: 'On request', sub: 'estimate', quiet: true, kind: 'est' };
  if (t.includes(' bid')) { const [lead, ...rest] = t.split(' · '); return { fig: lead.replace(/ bid$/, ''), sub: rest[0] ?? 'live bid', quiet: false, kind: 'bid' }; }
  return { fig: t, sub: null, quiet: true, kind: 'est' };
}

/** the live bid's sub: "12 bids", or "live bid" when the house gives no count */
export const bidsSubOf = (lot: Pick<AuctionLot, 'bidCount'>): string =>
  typeof lot.bidCount === 'number' && lot.bidCount > 0 ? `${lot.bidCount} ${lot.bidCount === 1 ? 'bid' : 'bids'}` : 'live bid';

/** the lot's own URL on the desk */
export const lotHref = (lot: Pick<RowLot, 'id'>) => `/lot?id=${encodeURIComponent(lot.id)}`;

/** the figure as a sentence part: its kind names what the number is */
export function figureWordsOf(kind: DeskRowProps['figureKind'], fig: string | null, sub: string | null): string | null {
  if (!fig) return null;
  const tail = sub ? `, ${sub}` : '';
  switch (kind) {
    case 'est': return `estimate ${fig}`;
    case 'bid': return `live bid ${fig}${tail}`;
    case 'hammer': return `hammered ${fig}${tail}`;
    case 'clock': return `closes ${fig}${tail}`;
    case 'mark': return `marked ${fig}${tail}`;
    case 'plan': return `plan ${fig}${tail}`;
    default: return `${fig}${tail}`;
  }
}
const textOf = (x: React.ReactNode): string | null => (typeof x === 'string' || typeof x === 'number' ? String(x) : null);

export function DeskRow({ lot, href, who, title, sub, wrap = false, tag, meta, figure, figureKind, figureText, figureSub, figureSubText, subText, pill, decision, action, tone, expand, pick, as = 'div', attrs, className, children, below, compact, photo }: DeskRowProps) {
  const Outer = as;
  const t = title ?? craftTitle(lot.title, lot.auctionHouse);
  const letterOf = who === undefined ? rowWhoOf(lot) : who;
  // the row as one sentence: tag · title · sub-line · the figure with its meaning
  const name = [
    tag ? textOf(tag.text) : null,
    t,
    subText === undefined ? textOf(sub) : subText,
    figureWordsOf(figureKind, figureText === undefined ? textOf(figure) : figureText, figureSubText === undefined ? textOf(figureSub) : figureSubText),
  ].filter(Boolean).join('. ');
  const showMeta = !!tag || meta != null;
  const hasRight = figure != null || figureSub != null;
  return (
    <Outer className={`dk-item${className ? ` ${className}` : ''}`} {...attrs}>
      <div className="dk-row" data-nav-row data-pick={pick} data-open={expand?.open || undefined} data-expand={expand ? '' : undefined} data-compact={compact || undefined}>
        {/* the photo through imageOf: an RR Auction lot gets its preview from its id */}
        {photo ? <span className="dk-photo" aria-hidden="true">{photo}</span> : <Thumb src={imageOf({ id: lot.id, imageUrl: lot.imageUrl ?? null })} label={letterOf || lot.title} size={compact ? 32 : 56} tone={tone} />}
        <div className="dk-main">
          <Link href={href ?? lotHref(lot)} className="dk-title" data-nav-focus="" title={t} aria-label={name}>{t}</Link>
          {sub != null && sub !== '' && <span className="dk-sub" data-wrap={wrap || undefined}>{sub}</span>}
          {showMeta && (
            <span className="dk-meta">
              {tag && <span className="ck-tag" data-tone={tag.tone}>{tag.text}</span>}
              {meta}
            </span>
          )}
        </div>
        {/* the decision is the row's own grid child: under the lines on a desk,
            the full width under the row on a phone (row.css) */}
        {decision && <div className="dk-decision">{decision}</div>}
        {hasRight && (
          <div className="dk-right">
            {figure != null && <span className="dk-fig" data-fig={figureKind}>{figure}</span>}
            {figureSub != null && <span className="dk-figsub">{figureSub}</span>}
          </div>
        )}
        {/* the controls share one line — under the figure on a desk, the full
            width under the row on a phone (row.css): the pill, the action, Details › */}
        {(pill != null || action != null || expand) && (
          <div className="dk-acts">
            {pill != null && <span className="dk-pill">{pill}</span>}
            {action != null && <span className="dk-act">{action}</span>}
            {expand && (
              <button type="button" className="dk-expand" aria-expanded={expand.open} aria-controls={expand.id}
                aria-label={`${expand.open ? 'Close' : 'Open'} details for ${t}`} onClick={expand.onToggle}>
                <span className="dk-expand-t">{expand.open ? 'Close' : 'Details'}</span><span aria-hidden className="dk-expand-chev">›</span>
              </button>
            )}
          </div>
        )}
      </div>
      {expand?.open && children}
      {below}
    </Outer>
  );
}

/* ── THE CLOCK FIGURE — the close as the row's figure (Today, Your week).
   One clock: the caller's `now` (desk.now, a frozen capture) or a 30-second
   tick of its own, minutes never seconds (CloseClock's convention). ── */

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const clockText = (ms: number) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const mdText = (ms: number) => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** "in 3h 40m" / "in 12m" / "closing now" (inside the hour past the close) / null */
export function countdownOf(closeMs: number, now: number): string | null {
  const ms = closeMs - now;
  if (ms <= 0) return ms > -3_600_000 ? 'closing now' : null;
  const h = Math.floor(ms / 3_600_000), m = Math.floor((ms % 3_600_000) / 60_000);
  if (h >= 48) return null;
  return h > 0 ? `in ${h}h ${m}m` : `in ${m}m`;
}

export interface CloseFigureRead { main: string; sub: string | null; soon: boolean }

/** the close, read for the figure slot: today = the clock (a house that
 *  published no hour: "Today · time TBC"), tomorrow / the weekday / the date
 *  further out, the hour under it when the house gave one */
export function closeFigureOf(lot: AuctionLot, now: number): CloseFigureRead {
  const days = closeDays(lot);
  const ms = closeMsOf(lot);
  const timed = ms != null && closeIsTimed(lot);
  if (isNaN(days)) return { main: 'scheduled', sub: null, soon: false };
  if (days < 0) return { main: 'result pending', sub: null, soon: false };
  if (days === 0) {
    if (timed) return { main: clockText(ms!), sub: countdownOf(ms!, now), soon: true };
    return { main: 'Today', sub: 'time TBC', soon: true };
  }
  if (days === 1) return { main: 'Tomorrow', sub: timed ? clockText(ms!) : null, soon: false };
  const day = new Date(`${closeDayOf(lot)}T12:00:00`);
  if (days < 7) return { main: WD[day.getDay()], sub: timed ? clockText(ms!) : mdText(day.getTime()), soon: false };
  return { main: mdText(day.getTime()), sub: timed ? clockText(ms!) : hammerWord(days), soon: false };
}

/** a 30-second clock for rows that have no `now` of their own */
export function useRowNow(given?: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (given != null) return;   // the caller's clock ticks for us
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [given]);
  return given ?? now;
}

/** the close as a figure + sub pair, ready for DeskRow */
export function CloseFigure({ lot, now }: { lot: AuctionLot; now?: number }) {
  const n = useRowNow(now);
  const r = closeFigureOf(lot, n);
  return <span className="dk-clock" data-soon={r.soon || undefined} title={r.soon ? 'hammers today, on your clock' : undefined}>{r.main}</span>;
}
export function CloseFigureSub({ lot, now }: { lot: AuctionLot; now?: number }) {
  const n = useRowNow(now);
  const r = closeFigureOf(lot, n);
  return r.sub ? <>{r.sub}</> : null;
}
