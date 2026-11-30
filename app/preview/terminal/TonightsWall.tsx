'use client';

import { useMemo, useState, useEffect } from 'react';
import type { AuctionLot } from '../../types';
import { makerLineOf } from '../../lib/lot-labels';
import { closeDayOf, formatPrice, httpsImg, sizedImg, craftTitle } from '../../utils';
import { lotFace } from '../../lib/lot-face';
import { daysWord } from '../../components/Terminal';
import styles from './style.module.css';

/* ============================================================
   CLOSING SOON (was "Tonight's wall") — the photographed lots
   that hammer next. A strip of small image cards: swipe on a
   phone, six across on a desk. Clicking a card opens the same
   comps modal as the feed.

   HONESTY RULES (kept): only lots whose image actually LOADS are
   shown — onError drops the card and the next candidate takes
   its place; under 3 live cards the strip stands down. A card
   with a call says it in words (`.lx-signal`), and every card
   says when it closes.
   ============================================================ */

export interface WallItem {
  lot: AuctionLot;
  /** below-market flag */
  flagged: boolean;
  /** the flag's real gap % */
  pct?: number;
  /** marks the Today's-Call lot */
  call?: boolean;
}

// R18 — the ONE signal grammar for home's gap text: comps sell at {X}× this
// ask. Below Market caps at the honest 5×+ floor (extreme ratios are where
// data faults live); Above Market reads as a sub-1× multiple, never a bare −%.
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
    // a range reads as an estimate on its own; one figure says what it is
    return formatPrice(lo) === formatPrice(hi) ? `${formatPrice(lo)} est.` : `${formatPrice(lo)}–${formatPrice(hi)}`;
  }
  if (lot.currentBid) return `${formatPrice(lot.currentBid)} bid`;
  return '';
}

export default function TonightsWall({
  items,
  onOpen,
  variant,
  title,
  note,
  pending = false,
}: {
  /** ranked candidates — MORE than the cap, so failures backfill */
  items: WallItem[];
  onOpen: (lot: AuctionLot) => void;
  variant: 'desktop' | 'mobile';
  title: string;
  /** one short line beside the title ("Next 48 hours") */
  note?: string | null;
  /** the book is still loading: hold the strip's place with skeletons */
  pending?: boolean;
}) {
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  // which photographs have landed: until one has, its plate carries the
  // maker's initial instead of standing blank (a host that hangs never errors)
  const [landed, setLanded] = useState<ReadonlySet<string>>(new Set());
  // six across on a desk; a swipe row of up to ten on a phone
  const cap = variant === 'mobile' ? 10 : 6;
  // AUCTION-NIGHT MODE — after 6pm LOCAL the strip re-ranks by soonest to
  // close. The clock is read post-mount so prerender and hydration agree.
  const [evening, setEvening] = useState(false);
  useEffect(() => { setEvening(new Date().getHours() >= 18); }, []);
  const shown = useMemo(() => {
    const live = items.filter((it) => it.lot.imageUrl && !failed.has(it.lot.id));
    if (evening) {
      return [...live].sort((a, b) => (a.lot.saleDate || '').localeCompare(b.lot.saleDate || '')).slice(0, cap);
    }
    return live.slice(0, cap);
  }, [items, failed, evening, cap]);

  if (pending) {
    return (
      <section className={styles.bfSec} aria-hidden>
        <div className={styles.bfHead}><h2 className="lx-h2">{title}</h2></div>
        <div className={styles.bfStrip}>
          {Array.from({ length: variant === 'mobile' ? 4 : 6 }, (_, i) => (
            <span key={i} className={styles.bfSoon} data-skeleton="true">
              <span className={`${styles.bfSoonPlate} ${styles.bfSkPlate} ray-sk`} />
              <span className={styles.bfSoonTitle}><span className={`${styles.bfSk} ray-sk`} style={{ width: '84%', height: 12 }} /></span>
              <span className={styles.bfSoonMeta}><span className={`${styles.bfSk} ray-sk`} style={{ width: '56%', height: 11 }} /></span>
            </span>
          ))}
        </div>
      </section>
    );
  }
  if (shown.length < 3) return null;

  const drop = (id: string) =>
    setFailed((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });

  return (
    <section className={styles.bfSec} aria-label={title}>
      <div className={styles.bfHead}>
        <h2 className="lx-h2">{title}</h2>
        {note && <span className={styles.bfHeadNote}>{note}</span>}
      </div>
      <div className={styles.bfStrip}>
        {shown.map((it) => {
          const name = makerLineOf(it.lot).name;
          const what = craftTitle(it.lot.title, it.lot.auctionHouse);
          const est = estLine(it.lot);
          const day = daysWord(closeDayOf(it.lot));
          const closes = /^(today|tomorrow|in )/.test(day) ? day : null;
          const label = name && !what.toLowerCase().startsWith(name.toLowerCase()) ? `${name} · ${what}` : what;
          const signal = it.flagged && it.pct != null ? callWords(it.lot, it.pct) : null;
          const when = closes ? closes.charAt(0).toUpperCase() + closes.slice(1) : null;
          return (
            <button
              key={it.lot.id}
              type="button"
              className={styles.bfSoon}
              onClick={() => onOpen(it.lot)}
              aria-haspopup="dialog"
              aria-label={[label, signal, when ? `closes ${closes}` : null, est || null].filter(Boolean).join(', ')}
            >
              <span className={styles.bfSoonPlate}>
                {!landed.has(it.lot.id) && <span className={styles.bfMono} aria-hidden>{(name || what || '?').trim().charAt(0).toUpperCase()}</span>}
                <img
                  src={sizedImg(httpsImg(it.lot.imageUrl!), 400)}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={() => drop(it.lot.id)}
                  onLoad={(e) => {
                    // some hosts return a 1px placeholder instead of erroring
                    if (e.currentTarget.naturalWidth < 4) { drop(it.lot.id); return; }
                    const id = it.lot.id;
                    setLanded((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
                  }}
                />
                {/* the call rides on the photograph: every card's words stay on one grid */}
                {signal && <span className={`lx-signal is-good ${styles.bfSoonSignal}`}>{signal}</span>}
              </span>
              <span className={styles.bfSoonTitle} title={label}>{label}</span>
              {/* two facts on one line; one that does not fit drops whole, never mid-figure */}
              <span className={styles.bfSoonMeta} title={[when, est, it.lot.auctionHouse].filter(Boolean).join(' · ') || undefined}>
                {when && <span>{when}</span>}
                {est && <span>{est}</span>}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
