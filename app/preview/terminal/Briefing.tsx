'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { AuctionLot } from '../../types';
import { closeDayOf, formatPrice, httpsImg, sizedImg, craftTitle, localToday } from '../../utils';
import { setTrail } from '../../lib/lot-trail';
import { cameBack } from '../../lib/use-back-scroll';
import { lotFace } from '../../lib/lot-face';
import { makerLineOf } from '../../lib/lot-labels';
import { daysWord } from '../../components/Terminal';
import { callWords, compsAtHammerUsd } from '../../lib/call-figures';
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
  /** the photograph at row size (the phone's compact rows) */
  imgSmall: string | null;
  /** THE CALL IN WORDS, the one way every surface prints it ("2.6× under comps") — null on a lot with no call */
  call: string | null;
  /** the call's magnitude alone ("2.6×") — the first word of `call` */
  gap: string | null;
  /** the ask and what it is ("Estimate" / "Current bid") */
  ask: string | null;
  askLabel: string;
  /** THE COMPS FIGURE THE CALL WAS COMPUTED ON: the pool's median at the hammer, before buyer's premium
   *  (lib/call-figures). The lot page prints the same number; the all-in median sits behind "See the comps". */
  comps: string | null;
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
  // one call per lot: the lot page's own (lot-face), in the one grammar (lib/call-figures)
  const fc = face.call;
  const call = pct == null ? null : callWords('Below Market', fc && fc.label === 'Below Market' ? fc.pct : pct);
  const atHammer = compsAtHammerUsd(lot);
  return {
    id: lot.id,
    lot,
    // a call's page is prerendered at /lot/<id>; any other lot opens by query
    href: pct != null ? `/lot/${lot.id}` : `/lot?id=${encodeURIComponent(lot.id)}`,
    who: makerLineOf(lot).name || lot.auctionHouse || 'A live lot',
    what: craftTitle(lot.title, lot.auctionHouse),
    img: src ? sizedImg(src, 640) ?? null : null,
    imgLarge: src ? sizedImg(src, 1200) ?? null : null,
    imgSmall: src ? sizedImg(src, 240) ?? null : null,
    call,
    gap: call ? call.split(' ')[0] : null,
    ask,
    askLabel: hasEst ? 'Estimate' : 'Current bid',
    comps: atHammer != null ? formatPrice(atHammer) : null,
    house: lot.auctionHouse || null,
    closes: /^(today|tomorrow|in )/.test(day) ? day : null,
  };
}

/* ── THE MORNING CHECK (Nov 30 2026) ──────────────────────────────────────
   The calls are a path, not a shelf: the reader opens the first, decides,
   and the lot page's Next walks the rest (app/lib/lot-trail). The briefing
   remembers which calls were opened TODAY on this device so coming back shows
   where they are in the row, and says so when they are through.

   Storage: localStorage, one small record per day ({ d, ids }); every access
   guarded. A lot page that walks the trail may add its own id under the same
   key — the row re-reads it whenever the page is shown again. */
export const SEEN_KEY = 'lectr:calls-seen:v1';
const NONE: ReadonlySet<string> = new Set();

function readSeen(): string[] {
  try {
    const o = JSON.parse(window.localStorage.getItem(SEEN_KEY) || 'null') as { d?: string; ids?: unknown } | null;
    if (!o || o.d !== localToday() || !Array.isArray(o.ids)) return [];
    return o.ids.filter((x): x is string => typeof x === 'string').slice(0, 200);
  } catch { return []; }
}

/** the calls the reader has opened today, and the way to add one */
export function useSeenCalls(): { seen: ReadonlySet<string>; markSeen: (id: string) => void } {
  const [seen, setSeen] = useState<ReadonlySet<string>>(NONE);
  useEffect(() => {
    const sync = () => {
      const ids = readSeen();
      setSeen(prev => (prev.size === ids.length && ids.every(i => prev.has(i)) ? prev : new Set(ids)));
    };
    sync();
    const onVis = () => { if (document.visibilityState === 'visible') sync(); };
    window.addEventListener('pageshow', sync);
    window.addEventListener('storage', sync);
    document.addEventListener('visibilitychange', onVis);
    // a page left open past midnight: the new day starts with nothing seen
    const tick = window.setInterval(onVis, 60_000);
    return () => {
      window.clearInterval(tick);
      window.removeEventListener('pageshow', sync);
      window.removeEventListener('storage', sync);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);
  const markSeen = useCallback((id: string) => {
    const ids = readSeen();
    if (!ids.includes(id)) ids.push(id);
    try { window.localStorage.setItem(SEEN_KEY, JSON.stringify({ d: localToday(), ids })); } catch { /* storage blocked: no ticks, the path still works */ }
    // the record is written now; the row re-draws a beat later — a link that
    // re-rendered inside its own click (the path's "Next call" moving on to
    // the following lot) would send the reader to the wrong lot
    window.setTimeout(() => setSeen(new Set(ids)), 60);
  }, []);
  return { seen, markSeen };
}

/** what a calls row needs to be a path: the whole list in order (the trail),
 *  what it is called, where it lives, and the reader's state on each call */
export interface CallsPath {
  /** every call, in the order shown — the lot page's Previous / Next */
  ids: string[];
  /** "Today's calls" / "Watches calls" */
  label: string;
  /** the page this row lives on ('/', '/watches') */
  href: string;
  seen: ReadonlySet<string>;
  markSeen: (id: string) => void;
  isWatching: (id: string) => boolean;
}

/** opening a call: the trail is this row, and the call is seen */
function openCall(path: CallsPath | undefined, id: string) {
  if (!path) return;
  setTrail(path.ids, path.label, path.href);
  path.markSeen(id);
}

const Tick = () => (
  <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden>
    <path d="M2.5 6.4l2.3 2.3 4.7-5.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** the photograph on its plate; a dead image hides itself and leaves the
 *  small monogram that sits under it */
function Plate({ item, large, tag, eager, seen, watching }: {
  item: BriefLot; large?: boolean; tag?: string | null; eager?: boolean; seen?: boolean; watching?: boolean;
}) {
  const src = large ? item.imgLarge || item.img : item.img;
  // how the photograph sits on its plate, read off the file once it lands:
  //   none   no photograph, or one that did not load (or a 1px placeholder) —
  //          the plate keeps its quiet monogram
  //   small  a thumbnail far smaller than the plate — shown at its own size,
  //          centred, never blown up into a blur
  //   wait   still not here after a few seconds — the monogram meanwhile
  const [fit, setFit] = useState<'none' | 'small' | 'wait' | null>(src ? null : 'none');
  const imgRef = useRef<HTMLImageElement>(null);
  const judge = useCallback((el: HTMLImageElement) => {
    const w = el.naturalWidth, h = el.naturalHeight;
    if (w < 4 || h < 4) { setFit('none'); return; }
    const box = el.parentElement?.getBoundingClientRect();
    // under half the plate on both sides: its own size reads better than a stretch
    setFit(box && box.width > 0 && w < box.width * 0.5 && h < box.height * 0.5 ? 'small' : null);
  }, []);
  useEffect(() => {
    setFit(src ? null : 'none');
    const el = imgRef.current;
    // a photograph that finished (or failed) before the page woke
    if (el && el.complete) { if (el.naturalWidth > 0) judge(el); else setFit('none'); return; }
    if (!el) return;
    // a host that neither answers nor fails: after a beat the plate shows its
    // monogram rather than standing blank (the photograph still lands over it)
    const t = window.setTimeout(() => { if (!el.complete) setFit(f => (f === null ? 'wait' : f)); }, 3500);
    return () => window.clearTimeout(t);
  }, [src, judge]);
  return (
    <span className={styles.bfPlate} data-fit={fit ?? undefined} data-empty={src ? undefined : 'true'}>
      <span className={styles.bfMono} aria-hidden>{(item.who || '?').trim().charAt(0).toUpperCase() || '?'}</span>
      {src && fit !== 'none' && (
        <img
          ref={imgRef}
          src={src}
          alt=""
          loading={eager ? undefined : 'lazy'}
          fetchPriority={eager && large ? 'high' : undefined}
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={(e) => judge(e.currentTarget)}
          onError={() => setFit('none')}
        />
      )}
      {tag && <span className={styles.bfTag}>{tag}</span>}
      {(seen || watching) && (
        <span className={styles.bfMarks}>
          {watching && <span className={styles.bfChip} data-kind="watching">Watching</span>}
          {seen && <span className={styles.bfChip} data-kind="seen"><Tick />Seen</span>}
        </span>
      )}
    </span>
  );
}

/** the call in half a second: the multiple, large and green, with its words */
function Gap({ call }: { call: string }) {
  const cut = call.indexOf(' ');
  return (
    <span className={styles.bfGap}>
      <b>{cut > 0 ? call.slice(0, cut) : call}</b>{cut > 0 ? call.slice(cut) : ''}
    </span>
  );
}

function Facts({ item }: { item: BriefLot }) {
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
        <span className={styles.bfFact} title="The median its comparable lots sold for, at the hammer (before buyer’s premium): the figure the call is measured on">
          <span className={styles.bfFactK}>Comps <span className={styles.bfFactS}>at the hammer</span></span>
          <span className={styles.bfFactV}>{item.comps}</span>
        </span>
      )}
    </span>
  );
}

/** ONE CALL — the card of the swipe row (phone) and of the 3-up (desktop) */
export function CallCard({ item, lead, eager, path, place }: {
  item: BriefLot; lead?: boolean; eager?: boolean;
  /** the row this card belongs to — opening it starts the walk there */
  path?: CallsPath;
  /** "2 of 7" — the card's place on the path */
  place?: string | null;
}) {
  const seen = !!path && path.seen.has(item.id);
  const watching = !!path && path.isWatching(item.id);
  return (
    <a
      className={styles.bfCall}
      href={item.href}
      data-call={lead ? 'true' : undefined}
      data-call-id={item.id}
      data-seen={seen ? 'true' : undefined}
      onClick={() => openCall(path, item.id)}
    >
      <Plate item={item} tag={lead ? (place ? `Today’s call · ${place}` : 'Today’s call') : place} eager={eager} seen={seen} watching={watching} />
      <span className={styles.bfBody}>
        <span className={styles.bfWhoRow}>
          <span className={styles.bfWho}>{item.who}</span>
          {item.closes && <span className={styles.bfWhen}><span className={styles.bfSr}>Closes </span>{item.closes.charAt(0).toUpperCase() + item.closes.slice(1)}</span>}
        </span>
        <span className={styles.bfWhat}>{item.what}</span>
        {item.call && <Gap call={item.call} />}
        <Facts item={item} />
      </span>
    </a>
  );
}

/** A CALL AS A COMPACT ROW — the phone's second and third calls: the photograph (64px), the title, the call as a
 *  green chip, when it closes. The whole row is the link. */
export function CallMini({ item, path }: { item: BriefLot; path?: CallsPath }) {
  const seen = !!path && path.seen.has(item.id);
  const watching = !!path && path.isWatching(item.id);
  const [ok, setOk] = useState(true);
  const title = item.who && !item.what.toLowerCase().startsWith(item.who.toLowerCase()) ? `${item.who} · ${item.what}` : item.what;
  return (
    <a className={styles.bfMini} href={item.href} data-call-id={item.id} data-seen={seen ? 'true' : undefined} onClick={() => openCall(path, item.id)}>
      <span className={styles.bfMiniPlate}>
        {!(item.imgSmall && ok) && <span className={styles.bfMono} aria-hidden>{(item.who || '?').trim().charAt(0).toUpperCase() || '?'}</span>}
        {item.imgSmall && ok && (
          <img src={item.imgSmall} alt="" width={64} height={64} loading="lazy" decoding="async" referrerPolicy="no-referrer"
            onError={() => setOk(false)} onLoad={(e) => { if (e.currentTarget.naturalWidth < 4) setOk(false); }} />
        )}
      </span>
      <span className={styles.bfMiniBody}>
        <span className={styles.bfMiniTitle}>{title}</span>
        <span className={styles.bfMiniFoot}>
          {item.call && <span className={`lx-signal is-good ${styles.bfMiniSignal}`}>{item.call}</span>}
          <span className={styles.bfMiniWhen}>
            {watching ? 'Watching' : seen ? 'Seen' : null}
            {(watching || seen) && item.closes ? ' · ' : null}
            {item.closes && <><span className={styles.bfSr}>closes </span>{watching || seen ? item.closes : item.closes.charAt(0).toUpperCase() + item.closes.slice(1)}</>}
          </span>
        </span>
      </span>
    </a>
  );
}
/** a compact row's place while the book loads */
export function MiniSkeleton() {
  return (
    <span className={styles.bfMini} data-skeleton="true" aria-hidden>
      <span className={`${styles.bfMiniPlate} ray-sk`} />
      <span className={styles.bfMiniBody}>
        <span className={styles.bfMiniTitle}><Sk w="78%" h={13} /></span>
        <span className={styles.bfMiniFoot}><Sk w={132} h={24} r={999} /><Sk w={56} h={11} /></span>
      </span>
    </span>
  );
}

/** THE FEATURE — the desktop hero's right column: one lot, its photograph
 *  large. With a call it is today's call; on a market with no call it is the
 *  lot that closes next, and says so. */
export function FeatureCard({ item, label, path, onOpen }: {
  item: BriefLot; label: string;
  /** the calls row this feature leads (a call) */
  path?: CallsPath;
  /** a feature that is not a call (the lot closing next) records its own trail */
  onOpen?: () => void;
}) {
  const onPath = !!path && path.ids.includes(item.id);
  const seen = onPath && path!.seen.has(item.id);
  const watching = !!path && path.isWatching(item.id);
  const place = onPath && path!.ids.length > 1 ? `${label} · ${path!.ids.indexOf(item.id) + 1} of ${path!.ids.length}` : label;
  return (
    <a
      className={styles.bfFeature}
      href={item.href}
      data-call={item.gap ? 'true' : undefined}
      data-seen={seen ? 'true' : undefined}
      onClick={() => (onPath ? openCall(path, item.id) : onOpen?.())}
    >
      <Plate item={item} large tag={place} eager seen={seen} watching={watching} />
      <span className={styles.bfFeatureBody}>
        <span className={styles.bfFeatureName}>
          <span className={styles.bfWho}>{item.who}</span>
          <span className={styles.bfWhat}>{item.what}</span>
          {(item.house || item.closes) && (
            <span className={styles.bfHouse}>{[item.house !== item.who ? item.house : null, item.closes ? `Closes ${item.closes}` : null].filter(Boolean).join(' · ')}</span>
          )}
        </span>
        <span className={styles.bfFeatureCall}>
          {item.call && <Gap call={item.call} />}
          <span className="lx-pill lx-pill--ink">Open the lot</span>
        </span>
        <Facts item={item} />
      </span>
    </a>
  );
}

/** a card's place while the book is still loading — the same boxes as the
 *  card it stands for, line for line, so nothing moves when the lot lands */
const Sk = ({ w, h, r }: { w: number | string; h: number; r?: number }) => (
  <span className={`${styles.bfSk} ray-sk`} style={{ width: w, height: h, borderRadius: r }} />
);
export function CallSkeleton({ feature }: { feature?: boolean }) {
  if (feature) {
    return (
      <span className={styles.bfFeature} data-skeleton="true" aria-hidden>
        <span className={`${styles.bfPlate} ${styles.bfSkPlate} ray-sk`} />
        <span className={styles.bfFeatureBody}>
          <span className={styles.bfFeatureName}>
            <span className={styles.bfWho}><Sk w={150} h={15} /></span>
            <span className={styles.bfWhat}><Sk w="84%" h={12} /></span>
            <span className={styles.bfHouse}><Sk w="44%" h={11} /></span>
          </span>
          <span className={styles.bfFeatureCall}><Sk w={132} h={44} r={999} /></span>
          <span className={styles.bfFacts}>
            <span className={styles.bfFact}>
              <span className={styles.bfFactK}><Sk w={64} h={11} /></span>
              <span className={styles.bfFactV}><Sk w={84} h={14} /></span>
            </span>
            <span className={styles.bfFact}>
              <span className={styles.bfFactK}><Sk w={96} h={11} /></span>
              <span className={styles.bfFactV}><Sk w={56} h={14} /></span>
            </span>
          </span>
        </span>
      </span>
    );
  }
  return (
    <span className={styles.bfCall} data-skeleton="true" aria-hidden>
      <span className={`${styles.bfPlate} ${styles.bfSkPlate} ray-sk`} />
      <span className={styles.bfBody}>
        <span className={styles.bfWhoRow}><span className={styles.bfWho}><Sk w={128} h={13} /></span></span>
        <span className={styles.bfWhat}><Sk w="82%" h={12} /></span>
        <span className={styles.bfGap}><Sk w="58%" h={24} /></span>
        <span className={styles.bfFacts}>
          <span className={styles.bfFact}>
            <span className={styles.bfFactK}><Sk w={56} h={11} /></span>
            <span className={styles.bfFactV}><Sk w={44} h={13} /></span>
          </span>
          <span className={styles.bfFact}>
            <span className={styles.bfFactK}><Sk w={86} h={11} /></span>
            <span className={styles.bfFactV}><Sk w={50} h={13} /></span>
          </span>
        </span>
      </span>
    </span>
  );
}

/** THE PATH BAR — under the cards: where the reader is in today's calls and
 *  the one next step. Not started: "Review all 7 calls" opens the first.
 *  Under way: "Next call" opens the first one not yet seen. Through: it says
 *  so and offers the value desk. */
function PathBar({ items, path, allHref }: { items: BriefLot[]; path: CallsPath; allHref: string }) {
  const n = items.length;
  if (!n) return null;
  const seenN = items.reduce((k, it) => k + (path.seen.has(it.id) ? 1 : 0), 0);
  const next = items.find(it => !path.seen.has(it.id)) || null;
  return (
    <div className={styles.bfPath} data-done={next ? undefined : 'true'} role="group" aria-label="Your place in today’s calls">
      <span className={styles.bfPathRead}>
        {n > 1 && (
          <span className={styles.bfTicks} aria-hidden data-n={n}>
            {items.map(it => <i key={it.id} data-on={path.seen.has(it.id) ? 'true' : undefined} />)}
          </span>
        )}
        <span className={styles.bfPathText} aria-live="polite">
          {!next ? (n === 1 ? 'You’ve seen today’s call' : `All ${n} calls seen`) : seenN === 0 ? (n === 1 ? '1 call today' : `${n} calls, strongest first`) : `${seenN} of ${n} seen`}
        </span>
      </span>
      {next ? (
        <a className={`lx-pill lx-pill--ink ${styles.bfPathGo}`} href={next.href} data-path-go="true" onClick={() => openCall(path, next.id)}>
          {seenN === 0 ? (n === 1 ? 'Open the call' : `Review all ${n} calls`) : 'Next call'}
        </a>
      ) : (
        <Link className={`lx-pill lx-pill--ink ${styles.bfPathGo}`} href={allHref}>Open the value desk</Link>
      )}
    </div>
  );
}

const ROW_X = 'lectr:calls-x:';

/** TODAY'S CALLS — three across on a desk. On a phone (`stack`): the first call as a full card, the next two as
 *  compact rows, then the path bar ("Review all N calls") — it was a sideways row that hid six of seven calls.
 *  `skip` leaves out the leading card when the hero already carries it. */
export function CallsRow({
  items, pending, total, allHref, noneLine, noneAction, title, titleHold = false, skip = 0, cap, path, stack = false,
}: {
  /** the phone's composition: one card, then compact rows */
  stack?: boolean;
  items: BriefLot[];
  /** the book is still loading: hold the row's place with skeletons */
  pending: boolean;
  /** flagged lots in the live book — the head's "See all N" */
  total: number;
  /** the value desk, already scoped to this market: where "See all N" goes */
  allHref: string;
  /** what to say when the market has no call today (one honest line) */
  noneLine: string;
  /** …and the one next step from there */
  noneAction?: { label: string; href: string; onClick?: () => void } | null;
  title: string;
  /** the title is not settled yet (the page before its book): a bar holds it */
  titleHold?: boolean;
  skip?: number;
  cap: number;
  path: CallsPath;
}) {
  const shown = items.slice(skip, skip + (stack ? 1 : cap));
  const minis = stack ? items.slice(skip + 1, skip + 3) : [];
  const empty = !pending && items.length === 0;

  // RETURNING: Back from a lot lands the swipe row where it was left. The
  // offset is kept per page in sessionStorage as the row settles, and put
  // back once — only on a history traversal, never on a fresh visit.
  const rowRef = useRef<HTMLDivElement>(null);
  const back = useRef<boolean | null>(null);
  const restored = useRef(false);
  useEffect(() => {
    if (back.current === null) { try { back.current = cameBack(); } catch { back.current = false; } }
    const el = rowRef.current;
    if (!el || pending || shown.length === 0) return;
    const slot = `${ROW_X}${window.location.pathname}`;
    if (!restored.current) {
      restored.current = true;
      if (back.current) {
        try {
          const x = Number(window.sessionStorage.getItem(slot));
          if (Number.isFinite(x) && x > 0) {
            const put = () => { el.scrollLeft = x; };
            put();
            requestAnimationFrame(put);
          }
        } catch { /* storage blocked: the row starts at its first card */ }
      }
    }
    let t = 0;
    const save = () => { try { window.sessionStorage.setItem(slot, String(Math.round(el.scrollLeft))); } catch { /* blocked */ } };
    const onScroll = () => { window.clearTimeout(t); t = window.setTimeout(save, 140); };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.clearTimeout(t); el.removeEventListener('scroll', onScroll); };
  }, [pending, shown.length]);

  if (!pending && !empty && shown.length === 0) return null;
  const n = items.length;
  return (
    <section className={styles.bfSec} aria-label={title} data-calls="true">
      {!empty && (
        <div className={styles.bfHead}>
          <h2 className="lx-h2">{titleHold ? <Sk w={196} h={18} /> : title}</h2>
          {total > 0 && (
            <Link href={allHref} className={styles.bfMore} aria-label={`See all ${total.toLocaleString('en-US')} flagged ${total === 1 ? 'lot' : 'lots'} on the value desk`}>
              {total === 1 ? 'The value desk' : `See all ${total.toLocaleString('en-US')}`}
            </Link>
          )}
        </div>
      )}
      {empty ? (
        <div className={styles.bfNone}>
          <p>{noneLine}</p>
          {noneAction && (
            <Link
              href={noneAction.href}
              className="lx-pill lx-pill--sm"
              onClick={noneAction.onClick ? (e) => { e.preventDefault(); noneAction.onClick!(); } : undefined}
            >
              {noneAction.label}
            </Link>
          )}
        </div>
      ) : (
        <>
          <div ref={rowRef} className={styles.bfCalls} data-stack={stack ? 'true' : undefined} data-n={stack ? 1 : Math.min(3, Math.max(1, shown.length || 3))}>
            {shown.map((it, i) => (
              <CallCard
                key={it.id}
                item={it}
                lead={skip === 0 && i === 0}
                eager={i < 2}
                path={path}
                place={n > 1 ? `${skip + i + 1} of ${n}` : null}
              />
            ))}
            {pending && Array.from({ length: Math.max(0, (stack ? 1 : Math.min(cap, 3)) - shown.length) }, (_, i) => <CallSkeleton key={`sk${i}`} />)}
          </div>
          {stack && (minis.length > 0 || pending) && (
            <div className={styles.bfMinis}>
              {minis.map(it => <CallMini key={it.id} item={it} path={path} />)}
              {pending && Array.from({ length: Math.max(0, 2 - minis.length) }, (_, i) => <MiniSkeleton key={`msk${i}`} />)}
            </div>
          )}
          {pending
            ? (
              <div className={styles.bfPath} data-skeleton="true" aria-hidden>
                <span className={styles.bfPathRead}>
                  <span className={styles.bfTicks}>{Array.from({ length: 7 }, (_, i) => <i key={i} />)}</span>
                  <span className={styles.bfPathText}><Sk w={148} h={12} /></span>
                </span>
                <span className={`lx-pill ${styles.bfPathGo} ${styles.bfPathHold} ray-sk`} />
              </div>
            )
            : <PathBar items={items} path={path} allHref={allHref} />}
        </>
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
      <Link href="/receipts" className={styles.bfRecordLink}>
        <span className={styles.bfRecordFig}>+{edge} {edge === 1 ? 'pt' : 'pts'}</span>
        <span className={styles.bfRecordText}>
          <span className={styles.bfRecordLead}>Flagged lots hammered {edge} {edge === 1 ? 'point' : 'points'} above unflagged ones.</span>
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
          <span className={styles.bfDoorWhat}>{r.fig && <><b>{r.fig}</b>{' '}</>}{r.what}</span>
        </Link>
      ))}
    </nav>
  );
}
