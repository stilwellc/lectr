'use client';

import Link from 'next/link';
import type { AuctionLot } from '../../types';
import { closeDayOf, formatPrice, httpsImg, sizedImg, craftTitle } from '../../utils';
import { lotFace } from '../../lib/lot-face';
import { makerLineOf } from '../../lib/lot-labels';
import { daysWord } from '../../components/Terminal';
import { callWords } from './TonightsWall';
import styles from './style.module.css';

/* ============================================================
   THE DAILY BRIEFING (Nov 30 2026) — what a collector opening
   lectr each morning wants, in order: today's calls, what closes
   soon, the markets at a glance, the record in one line. Then
   the live book.

   This file holds the lot cards of the briefing: one lot as an
   image-forward card (a large photograph on a plate, the maker,
   the title, the call in green words, the ask against the comps
   median, when it closes). Every figure is lib/lot-face's — the
   same one the lot page and the comps modal print.
   ============================================================ */

export interface BriefLot {
  id: string;
  lot: AuctionLot;
  href: string;
  who: string;
  what: string;
  /** the photograph at card size, and at the desktop feature's size */
  img: string | null;
  imgLarge: string | null;
  /** the call's magnitude alone ("3.6×") — null on a lot with no call */
  gap: string | null;
  /** the ask and what it is ("Estimate" / "Current bid") */
  ask: string | null;
  askLabel: string;
  /** the comps median and its basis ("weighted · 8 sales") */
  comps: string | null;
  compsSub: string | null;
  house: string | null;
  /** "today" / "tomorrow" / "in 6 days" — null when the day is unknown */
  closes: string | null;
}

/** one lot's card facts. `pct` is the flag's gap when the lot is a call. */
export function briefOf(lot: AuctionLot, pct?: number | null): BriefLot {
  const face = lotFace(lot);
  const hasEst = !!(lot.estimateLow || lot.estimateHigh);
  const lo = lot.estimateLow || lot.estimateHigh || 0;
  const hi = lot.estimateHigh || lot.estimateLow || 0;
  const ask = hasEst
    ? (formatPrice(lo) === formatPrice(hi) ? formatPrice(lo) : `${formatPrice(lo)}–${formatPrice(hi)}`)
    : lot.currentBid ? formatPrice(lot.currentBid) : null;
  const day = daysWord(closeDayOf(lot));
  const src = lot.imageUrl ? httpsImg(lot.imageUrl) : null;
  return {
    id: lot.id,
    lot,
    // a call's page is prerendered at /lot/<id>; any other lot opens by query
    href: pct != null ? `/lot/${lot.id}` : `/lot?id=${encodeURIComponent(lot.id)}`,
    who: makerLineOf(lot).name || lot.auctionHouse || 'A live lot',
    what: craftTitle(lot.title, lot.auctionHouse),
    img: src ? sizedImg(src, 640) ?? null : null,
    imgLarge: src ? sizedImg(src, 1200) ?? null : null,
    gap: pct != null ? callWords(lot, pct).replace(/ under comps$/, '') : null,
    ask,
    askLabel: hasEst ? 'Estimate' : 'Current bid',
    comps: face.comps ? face.comps.text : null,
    compsSub: face.comps ? face.comps.sub : null,
    house: lot.auctionHouse || null,
    closes: /^(today|tomorrow|in )/.test(day) ? day : null,
  };
}

/** the photograph on its plate; a dead image hides itself and leaves the
 *  small monogram that sits under it */
function Plate({ item, large, tag, eager }: { item: BriefLot; large?: boolean; tag?: string | null; eager?: boolean }) {
  const src = large ? item.imgLarge || item.img : item.img;
  return (
    <span className={styles.bfPlate}>
      <span className={styles.bfMono} aria-hidden>{(item.who || '?').charAt(0)}</span>
      {src && (
        <img
          src={src}
          alt=""
          loading={eager ? undefined : 'lazy'}
          decoding="async"
          referrerPolicy="no-referrer"
          onError={(e) => { e.currentTarget.style.display = 'none'; }}
        />
      )}
      {tag && <span className={styles.bfTag}>{tag}</span>}
    </span>
  );
}

/** the call in half a second: the multiple, large and green, with its words */
function Gap({ gap }: { gap: string }) {
  return (
    <span className={styles.bfGap}>
      <b>{gap}</b> under comps
    </span>
  );
}

function Facts({ item, sub }: { item: BriefLot; sub?: boolean }) {
  if (!item.ask && !item.comps) return null;
  return (
    <span className={styles.bfFacts}>
      {item.ask && (
        <span className={styles.bfFact}>
          <span className={styles.bfFactK}>{item.askLabel}</span>
          <span className={styles.bfFactV}>{item.ask}</span>
        </span>
      )}
      {item.comps && (
        <span className={styles.bfFact} title={item.compsSub ? `Comps median, ${item.compsSub}` : undefined}>
          <span className={styles.bfFactK}>Comps median{sub && item.compsSub ? ` · ${item.compsSub}` : ''}</span>
          <span className={styles.bfFactV}>{item.comps}</span>
        </span>
      )}
    </span>
  );
}

/** ONE CALL — the card of the swipe row (phone) and of the 3-up (desktop) */
export function CallCard({ item, lead, eager }: { item: BriefLot; lead?: boolean; eager?: boolean }) {
  return (
    <a className={styles.bfCall} href={item.href} data-call={lead ? 'true' : undefined}>
      <Plate item={item} tag={lead ? 'Today’s call' : null} eager={eager} />
      <span className={styles.bfBody}>
        <span className={styles.bfWhoRow}>
          <span className={styles.bfWho}>{item.who}</span>
          {item.closes && <span className={styles.bfWhen}>{item.closes}</span>}
        </span>
        <span className={styles.bfWhat}>{item.what}</span>
        {item.gap && <Gap gap={item.gap} />}
        <Facts item={item} />
      </span>
    </a>
  );
}

/** THE FEATURE — the desktop hero's right column: one lot, its photograph
 *  large. With a call it is today's call; on a market with no call it is the
 *  lot that closes next, and says so. */
export function FeatureCard({ item, label }: { item: BriefLot; label: string }) {
  return (
    <a className={styles.bfFeature} href={item.href} data-call={item.gap ? 'true' : undefined}>
      <Plate item={item} large tag={label} eager />
      <span className={styles.bfFeatureBody}>
        <span className={styles.bfFeatureName}>
          <span className={styles.bfWho}>{item.who}</span>
          <span className={styles.bfWhat}>{item.what}</span>
          {(item.house || item.closes) && (
            <span className={styles.bfHouse}>{[item.house, item.closes ? `closes ${item.closes}` : null].filter(Boolean).join(' · ')}</span>
          )}
        </span>
        <span className={styles.bfFeatureCall}>
          {item.gap && <Gap gap={item.gap} />}
          <span className="lx-pill lx-pill--ink">Open the lot</span>
        </span>
        <Facts item={item} sub />
      </span>
    </a>
  );
}

/** a card's place while the book is still loading */
export function CallSkeleton({ feature }: { feature?: boolean }) {
  return (
    <span className={feature ? styles.bfFeature : styles.bfCall} data-skeleton="true" aria-hidden>
      <span className={`${styles.bfPlate} ray-sk`} />
      <span className={feature ? styles.bfFeatureBody : styles.bfBody}>
        <span className="ray-sk" style={{ width: '46%', height: 15 }} />
        <span className="ray-sk" style={{ width: '82%', height: 13 }} />
        <span className="ray-sk" style={{ width: '58%', height: 24, marginTop: 4 }} />
      </span>
    </span>
  );
}

/** TODAY'S CALLS — a swipe row on a phone, three across on a desk.
 *  `skip` leaves out the leading card when the hero already carries it. */
export function CallsRow({
  items, pending, total, onOpenAll, noneLine, title, skip = 0, cap,
}: {
  items: BriefLot[];
  /** the book is still loading: hold the row's place with skeletons */
  pending: boolean;
  /** flagged lots in the live book — the head's "See all N" */
  total: number;
  onOpenAll: () => void;
  /** what to say when the market has no call today (one honest line) */
  noneLine: string;
  title: string;
  skip?: number;
  cap: number;
}) {
  const shown = items.slice(skip, skip + cap);
  const empty = !pending && items.length === 0;
  if (!pending && !empty && shown.length === 0) return null;
  return (
    <section className={styles.bfSec} aria-label={title}>
      {!empty && (
        <div className={styles.bfHead}>
          <h2 className="lx-h2">{title}</h2>
          {total > 0 && (
            <button type="button" className={styles.bfMore} onClick={onOpenAll}>
              See all {total.toLocaleString('en-US')}
            </button>
          )}
        </div>
      )}
      {empty ? (
        <p className={styles.bfNone}>{noneLine}</p>
      ) : (
        <div className={styles.bfCalls} data-n={Math.min(3, Math.max(1, shown.length || 3))}>
          {shown.map((it, i) => (
            <CallCard key={it.id} item={it} lead={skip === 0 && i === 0} eager={i < 2} />
          ))}
          {pending && Array.from({ length: Math.max(0, Math.min(cap, 3) - shown.length) }, (_, i) => <CallSkeleton key={`sk${i}`} />)}
        </div>
      )}
    </section>
  );
}

/** THE RECORD, IN ONE LINE — the figure, what it is, and the door to the
 *  whole record. Never a card of statistics on this page. */
export function RecordLine({ edge, basis, onPersonalize }: {
  /** flagged less unflagged, in points (hammer basis) */
  edge: number;
  /** "4,123 calls, art + design, 2006–2026" */
  basis: string;
  onPersonalize?: () => void;
}) {
  return (
    <div className={styles.bfRecord}>
      <Link href="/analytics" className={styles.bfRecordLink}>
        <span className={styles.bfRecordFig}>+{edge} pts</span>
        <span className={styles.bfRecordText}>
          <span className={styles.bfRecordLead}>Flagged lots hammered {edge} points above unflagged ones.</span>
          <span className={styles.bfRecordBasis}>{basis}</span>
        </span>
        <span className={styles.bfRecordGo}>The record</span>
      </Link>
      {onPersonalize && (
        <a href="#on-the-block" className={styles.bfPersonal} onClick={(e) => { e.preventDefault(); onPersonalize(); }}>
          Tell lectr what you collect
        </a>
      )}
    </div>
  );
}

/** THE DESK'S OTHER ROOMS — four doors in one compact ledger (it was four
 *  cards of prose, a screen and a half on a phone). */
export function DeskLinks({ rows }: { rows: { href: string; name: string; fig: string; what: string }[] }) {
  return (
    <nav className={styles.bfDoors} aria-label="The rest of the desk">
      {rows.map((r) => (
        <Link key={r.href} href={r.href} className={styles.bfDoor}>
          <span className={styles.bfDoorName}>{r.name}</span>
          <span className={styles.bfDoorWhat}><b>{r.fig}</b> {r.what}</span>
        </Link>
      ))}
    </nav>
  );
}
