'use client';

import { useMemo, useState, useEffect } from 'react';
import type { AuctionLot } from '../../types';
import { makerLineOf, labelTagOf } from '../../lib/lot-labels';
import { closeDayOf, formatPrice, httpsImg, sizedImg, craftTitle, localToday } from '../../utils';
import { lotFace } from '../../lib/lot-face';
import { useInView } from './hooks';
import styles from './style.module.css';

/* ============================================================
   TONIGHT'S WALL (M6) — the gallery's front row. Five
   photographed upcoming lots (Today's-Call lot first, then the
   next best by signal-with-image), each hung on a warm mat plate
   (#1C1A14, object-fit: contain — never crop artwork). Flagged
   lots wear the verdict ring the feed already speaks. Clicking a
   plate opens the same comps modal as the feed (setTableLot).

   HONESTY RULE: only lots whose image actually LOADS hang here —
   onError drops the plate and the next candidate backfills. A
   monogram wall is never shown; under 3 live plates the row
   stands down entirely.

   Desktop: a full-width row of five, plates rising 12px in an
   80ms stagger. Phone: a two-column grid of four (it was a
   sideways strip whose second card was cut at the screen edge),
   plates rising as the grid enters view.

   Nov 30 2026: every card prints the lot's title; a card with a
   call wears the system's `.lx-signal` in words; the subhead only
   claims "under comparables" when a shown lot is flagged.
   ============================================================ */

export interface WallItem {
  lot: AuctionLot;
  /** below-market flag — wears the verdict ring */
  flagged: boolean;
  /** the flag's real gap %, for the R18 signal grammar */
  pct?: number;
  /** marks the Today's-Call lot (leads the wall) */
  call?: boolean;
}

// R18 — the ONE signal grammar for home's gap text: comps sell at {X}× this
// ask. Below Market caps at the honest 5×+ floor (extreme ratios are where
// data faults live); Above Market reads as a sub-1× multiple, never a bare −%.
// gapMultiple is exported so the platform cells' Today's-Call ColorCell
// prints the exact figure the wall speaks — one formatter, one cap.
export function gapMultiple(pct: number): string {
  return pct > 400 ? '5×+' : `${(pct / 100 + 1).toFixed(1)}×`;
}
/** THE CALL IN WORDS — what the system's `.lx-signal` prints on a card:
 *  "3.6× under comps". The magnitude is lib/lot-face's (the lot page's, the
 *  modal's), with the wall's own capped multiple as the fallback. */
export function callWords(lot: AuctionLot, pct: number): string {
  const c = lotFace(lot).call;
  const mag = c && c.label === 'Below Market' ? c.text : gapMultiple(pct);
  return `${mag.replace(/^[+−-]/, '')} under comps`;
}

function estLine(lot: AuctionLot): string {
  if (lot.estimateLow || lot.estimateHigh) {
    const lo = lot.estimateLow || lot.estimateHigh!;
    const hi = lot.estimateHigh || lot.estimateLow!;
    return formatPrice(lo) === formatPrice(hi) ? `est ${formatPrice(lo)}` : `est ${formatPrice(lo)}–${formatPrice(hi)}`;
  }
  if (lot.currentBid) return `bid ${formatPrice(lot.currentBid)}`;
  return '';
}

export default function TonightsWall({
  items,
  onOpen,
  variant,
  play,
}: {
  /** ranked candidates (call lot first) — MORE than 5, so failures backfill */
  items: WallItem[];
  onOpen: (lot: AuctionLot) => void;
  variant: 'desktop' | 'mobile';
  play: boolean;
}) {
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  // five across on a desk; four (two rows of two) on a phone — never a lone card
  const cap = variant === 'mobile' ? 4 : 5;
  // #6 · AUCTION-NIGHT MODE — after 6pm LOCAL the wall re-ranks by soonest to
  // close (the room tonight). Clock is read post-mount so the static prerender
  // and hydration agree (a Date() in render would mismatch).
  const [evening, setEvening] = useState(false);
  useEffect(() => { setEvening(new Date().getHours() >= 18); }, []);
  const shown = useMemo(() => {
    const live = items.filter((it) => it.lot.imageUrl && !failed.has(it.lot.id));
    if (evening) {
      // soonest-closing first, but keep today's call in the lead
      return [...live].sort((a, b) => {
        if (a.call !== b.call) return a.call ? -1 : 1;
        return (a.lot.saleDate || '').localeCompare(b.lot.saleDate || '');
      }).slice(0, cap);
    }
    return live.slice(0, cap);
  }, [items, failed, evening, cap]);
  // "closes today" is a promise about the READER's day — judged on the local
  // calendar (localToday), never toISOString's UTC day, which rolls to
  // tomorrow every US evening and tags tomorrow's lots "today" (B3 finding 5).
  // Evaluated inside the evening gate only, so the SSR path stays inert.
  const closesToday = (it: WallItem) => evening && closeDayOf(it.lot).slice(0, 10) <= localToday();
  const [stripRef, seen] = useInView<HTMLDivElement>();

  // plates rise shortly after arrival (no entrance-clock coupling)
  const base = 0;

  if (shown.length < 3) return null;

  const drop = (id: string) =>
    setFailed((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });

  const mobile = variant === 'mobile';
  // the subhead says only what the shown cards bear out: "under comparables"
  // is claimed when a shown lot carries a call, and denied when none does
  const anyCall = shown.some((it) => it.flagged && it.pct != null);
  const note = evening
    ? (anyCall
      ? 'Closing soonest first. A card with a call is priced under where its comparables sold.'
      : 'The lots closing soonest tonight. None of them is flagged under its comparables.')
    : (anyCall
      ? 'Hammering in the next 48 hours, flagged lots first. A card with a call is priced under where its comparables sold.'
      : 'Hammering in the next 48 hours. None of these lots is flagged under its comparables.');
  return (
    <div
      ref={stripRef}
      className={mobile ? styles.wallStrip : styles.wall}
      data-anim={play ? 'true' : undefined}
      data-seen={seen ? 'true' : undefined}
    >
      <div className="lx-sec-head">
        <div>
          <span className="lx-kicker">The front row</span>
          <h2 className="lx-h2">Tonight&rsquo;s wall</h2>
          <p className="lx-sec-note">{note}</p>
        </div>
      </div>
      <div className={styles.wallRow}>
        {shown.map((it, i) => {
          const title = craftTitle(it.lot.title, it.lot.auctionHouse);
          const est = estLine(it.lot);
          const tag = labelTagOf(it.lot);
          const bids = it.lot.bidVelocity && it.lot.bidVelocity.delta > 0
            ? ` · +${it.lot.bidVelocity.delta} ${it.lot.bidVelocity.delta === 1 ? 'bid' : 'bids'}` : '';
          return (
            <button
              key={it.lot.id}
              type="button"
              className={styles.wallPlate}
              data-tone={it.flagged ? 'up' : undefined}
              style={{ ['--wall-i' as string]: i, ['--wall-base' as string]: `${base}ms` }}
              onClick={() => onOpen(it.lot)}
              aria-haspopup="dialog"
            >
              <span className={styles.wallMat}>
                <img
                  src={sizedImg(httpsImg(it.lot.imageUrl!), 400)}
                  alt={title}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={() => drop(it.lot.id)}
                  onLoad={(e) => {
                    // some hosts return a 1px placeholder instead of erroring
                    if (e.currentTarget.naturalWidth < 4) drop(it.lot.id);
                  }}
                />
              </span>
              <span className={styles.wallMeta}>
                <span className={styles.wallMaker}>{makerLineOf(it.lot).name}</span>
                <span className={styles.wallTitle}>{title}</span>
                <span className={styles.wallEst}>
                  {/* the label's lead word (app/lib/lot-labels) — five Rolexes
                      read GMT / Chronograph / Diver instead of five "Rolex" */}
                  {[est, tag].filter(Boolean).join(' · ')}
                </span>
                {it.flagged && it.pct != null && (
                  <span className={`lx-signal is-good ${styles.wallSignal}`}>{callWords(it.lot, it.pct)}</span>
                )}
                {(it.call || closesToday(it)) && (
                  <span className={styles.wallCloses}>
                    {[it.call ? 'Today\u2019s call' : null, closesToday(it) ? `${it.call ? 'closes' : 'Closes'} today${bids}` : null].filter(Boolean).join(' · ')}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
