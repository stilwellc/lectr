'use client';

import { useMemo, useState, useEffect } from 'react';
import type { AuctionLot } from '../../types';
import { makerLineOf } from '../../lib/lot-labels';
import { closeDayOf, formatPrice, httpsImg, sizedImg, craftTitle } from '../../utils';
import { lotFace } from '../../lib/lot-face';
import { callWords as callWordsOf } from '../../lib/call-figures';
import { daysWord } from '../../components/Terminal';
import styles from './style.module.css';

/* ============================================================
   CLOSING SOON (was "Tonight's wall") — the photographed lots
   that hammer next. Six small image cards across on a desk; on
   a phone three compact rows and "See all closing" (it was a
   sideways row). Clicking one opens the same comps modal as the
   feed.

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

/** THE CALL IN WORDS — what the system's `.lx-signal` prints on a card: "3.6× under comps". One grammar
 *  (lib/call-figures callWords), on the lot page's own call (lib/lot-face) so a card and its page agree. */
function callWords(lot: AuctionLot, pct: number): string {
  const c = lotFace(lot).call;
  return callWordsOf('Below Market', c && c.label === 'Below Market' ? c.pct : pct);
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
  onSeeAll,
}: {
  /** the phone's "See all closing": the live book below, soonest first */
  onSeeAll?: () => void;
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
  // six across on a desk; three compact rows on a phone
  const mobile = variant === 'mobile';
  const cap = mobile ? 3 : 6;
  // AUCTION-NIGHT MODE — after 6pm LOCAL the strip re-ranks by soonest to
  // close. The clock is read post-mount so prerender and hydration agree.
  const [evening, setEvening] = useState(false);
  useEffect(() => { setEvening(new Date().getHours() >= 18); }, []);
  // ONE ROW PER THING (Nov 30, critic 18): an edition sold as several lots ("KAWS · TENSION: one plate" three
  // times over) used to fill the strip with identical rows. Lots that read the same here (maker + title, same
  // house) are one row, "3 lots · KAWS · TENSION: one plate", opening the first; the places freed go to other lots.
  const { shown, groupN } = useMemo(() => {
    const live = items.filter((it) => it.lot.imageUrl && !failed.has(it.lot.id));
    const ordered = evening ? [...live].sort((a, b) => (a.lot.saleDate || '').localeCompare(b.lot.saleDate || '')) : live;
    const n = new Map<string, number>();
    const first: WallItem[] = [];
    const keyOf = (it: WallItem) => `${it.lot.auctionHouse}|${makerLineOf(it.lot).name || ''}|${craftTitle(it.lot.title, it.lot.auctionHouse)}`.toLowerCase();
    for (const it of ordered) {
      const k = keyOf(it);
      if (!n.has(k)) first.push(it);
      n.set(k, (n.get(k) || 0) + 1);
    }
    const top = first.slice(0, cap);
    return { shown: top, groupN: new Map(top.map(it => [it.lot.id, n.get(keyOf(it)) || 1])) };
  }, [items, failed, evening, cap]);

  if (pending) {
    return (
      <section className={styles.bfSec} aria-hidden>
        <div className={styles.bfHead}><h2 className="lx-h2">{title}</h2></div>
        {mobile ? (
          <div className={styles.bfMinis}>
            {Array.from({ length: 3 }, (_, i) => (
              <span key={i} className={styles.bfMini} data-skeleton="true">
                <span className={`${styles.bfMiniPlate} ray-sk`} />
                <span className={styles.bfMiniBody}>
                  <span className={styles.bfMiniTitle}><span className={`${styles.bfSk} ray-sk`} style={{ width: '78%', height: 13 }} /></span>
                  <span className={styles.bfMiniFoot}><span className={`${styles.bfSk} ray-sk`} style={{ width: 120, height: 11 }} /></span>
                </span>
              </span>
            ))}
          </div>
        ) : <div className={styles.bfStrip}>
          {Array.from({ length: 6 }, (_, i) => (
            <span key={i} className={styles.bfSoon} data-skeleton="true">
              <span className={`${styles.bfSoonPlate} ${styles.bfSkPlate} ray-sk`} />
              <span className={styles.bfSoonTitle}><span className={`${styles.bfSk} ray-sk`} style={{ width: '84%', height: 12 }} /></span>
              <span className={styles.bfSoonMeta}><span className={`${styles.bfSk} ray-sk`} style={{ width: '56%', height: 11 }} /></span>
            </span>
          ))}
        </div>}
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
      <div className={mobile ? styles.bfMinis : styles.bfStrip}>
        {shown.map((it) => {
          const name = makerLineOf(it.lot).name;
          const what = craftTitle(it.lot.title, it.lot.auctionHouse);
          const est = estLine(it.lot);
          const day = daysWord(closeDayOf(it.lot));
          const closes = /^(today|tomorrow|in )/.test(day) ? day : null;
          const many = groupN.get(it.lot.id) || 1;
          const label = `${many > 1 ? `${many} lots · ` : ''}${name && !what.toLowerCase().startsWith(name.toLowerCase()) ? `${name} · ${what}` : what}`;
          const signal = it.flagged && it.pct != null ? callWords(it.lot, it.pct) : null;
          const when = closes ? closes.charAt(0).toUpperCase() + closes.slice(1) : null;
          if (mobile) {
            // the phone's row: the photograph (64px), the title, the call as a chip (or the estimate), when it closes
            return (
              <button
                key={it.lot.id}
                type="button"
                className={styles.bfMini}
                onClick={() => onOpen(it.lot)}
                aria-haspopup="dialog"
                aria-label={[label, signal, when ? `closes ${closes}` : null, est || null].filter(Boolean).join(', ')}
              >
                <span className={styles.bfMiniPlate}>
                  <img
                    src={sizedImg(httpsImg(it.lot.imageUrl!), 240)}
                    alt="" width={64} height={64} loading="lazy" decoding="async" referrerPolicy="no-referrer"
                    onError={() => drop(it.lot.id)}
                    onLoad={(e) => { if (e.currentTarget.naturalWidth < 4) drop(it.lot.id); }}
                  />
                </span>
                <span className={styles.bfMiniBody}>
                  <span className={styles.bfMiniTitle}>{label}</span>
                  <span className={styles.bfMiniFoot}>
                    {signal
                      ? <span className={`lx-signal is-good ${styles.bfMiniSignal}`}>{signal}</span>
                      : est ? <span className={styles.bfMiniEst}>{est}</span> : null}
                    {when && <span className={styles.bfMiniWhen}>{when}</span>}
                  </span>
                </span>
              </button>
            );
          }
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
      {mobile && onSeeAll && (
        <div className={styles.bfMiniMore}>
          <button type="button" className="lx-pill" onClick={onSeeAll}>See all closing</button>
        </div>
      )}
    </section>
  );
}
