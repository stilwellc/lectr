'use client';

import { useState, useMemo, memo, type ReactNode } from 'react';
import Link from 'next/link';
import CloseClock from './CloseClock';
import { AuctionLot } from '../types';
import { labelLineOf } from '../lib/lot-labels';
import { displayMakerOf } from '../lib/maker-subjects';
import { usePlayerDossiers } from '../lib/use-player-dossiers';
import { closeDayOf, formatDate, craftTitle, formatPrice, httpsImg, sizedImg, localToday, isClosedPending } from '../utils';
import ComparableModal from './ComparableModalLazy';
import { useBackClose } from '../lib/use-lot-modal';
import { FORM_LABEL } from '../lib/comps';
import { callWords, compsAtHammerUsd } from '../lib/call-figures';
import { rememberMakerPhotos, makerPhotoOf, standInAlt } from './maker-photo';
import { safeHref } from '../lib/safe-href';
import { cardCompsHammer } from '../lib/verdict';
import { fmtFace, liveSignalOf } from '../lib/lot-face';
import { makerHref } from '../lib/entity/retired';
import { formatEstimate } from '../lib/estimate-text';
import { setTrail } from '../lib/lot-trail';
import { toast } from './Toast';

/** the list a card sits in, for the lot page's trail (app/lib/lot-trail) */
export type CardTrail = { ids: string[]; label: string; href?: string };

// stable empty-array identity — a fresh `[]` default each render would defeat
// the buySignal useMemo and the memo() wrapper below.
const EMPTY_LOTS: AuctionLot[] = [];

/** "live · Nh ago" — rendered ONLY when the intraday close-board overlay
    refreshed this lot's bid state recently (the bot runs ~4-hourly; past 6h
    the stamp would be claiming a liveness we no longer have). Mint dot =
    the nav's "new" verb grammar, not a signal ink. */
export function LiveStamp({ iso }: { iso?: string }) {
  if (!iso) return null;
  const ageH = (Date.now() - Date.parse(iso)) / 3.6e6;
  if (!(ageH >= 0) || ageH > 6) return null;
  const label = ageH < 1 ? `${Math.max(1, Math.round(ageH * 60))}m` : `${Math.round(ageH)}h`;
  return (
    <span className="ray-live-stamp" title={`Bid state refreshed by the intraday close board ${label} ago`}>
      <i aria-hidden />live · {label} ago
    </span>
  );
}

// the estimate / live-bid words moved to app/lib/estimate-text (pure — the
// feed row and the tests read them without the card's CSS); re-exported
export { estimateOnly, formatEstimate } from '../lib/estimate-text';

/** THE lot's live signal — ONE SOURCE (X5, Oct 11 2026): lot-face
 *  liveSignalOf — the build's stamp (null included: an abstention), else the
 *  engine's flag off the lot's own value (comps.engineFlagOf); the same read
 *  lot-face makes for call.text. Never a client-side recompute over whatever
 *  pool the page happens to hold (flags.ts law): the desk's signalById and
 *  lot-face used to be two sources that could disagree. `_allLots` stays in
 *  the signature for the callers; it is not read. */
export type LotSignal = { label: string; pct: number; basis?: number; kind?: 'edition' | 'form'; form?: string; confidence?: 'very-high' | 'high' | 'medium' | 'low' } | null;
export function lotSignal(lot: AuctionLot, _allLots?: readonly AuctionLot[]): LotSignal {
  return liveSignalOf(lot);
}

/** THE CALL IN WORDS (lectr-system `.lx-signal`): the engine's own magnitude
 *  (lot-face call.text — never re-derived here), then which side of its comps
 *  the ask sits on. "2.1× under comps" reads green, "27% over comps" red.
 *  Kept for callers that already hold the magnitude; a surface holding the signal prints callText(sig).  */
export function signalWords(magnitude: string, label: string): string {
  return `${magnitude} ${label === 'Below Market' ? 'under comps' : 'over comps'}`;
}
/** A lot's call in the one grammar (lib/call-figures callWords) — what the card, the row and the table print. */
export function callText(sig: { label: string; pct: number }): string {
  return callWords(sig.label, sig.pct);
}

/** Confidence as a compact meter: filled dots out of four. */
export function confidenceMeter(c?: string): { dots: string; word: string } {
  switch (c) {
    case 'very-high': return { dots: '●●●●', word: 'very high' };
    case 'high': return { dots: '●●●○', word: 'high' };
    case 'medium': return { dots: '●●○○', word: 'medium' };
    default: return { dots: '●○○○', word: 'low' };
  }
}

/** THE CARD'S CLOSE, in two words: "Today", "Tomorrow", "In 4d", else the
 *  day ("Dec 18"). Calendar days on the reader's own clock (closeDayOf is the
 *  reader's true hammer day — the one the table and the windows count on). */
export function closeWord(lot: AuctionLot): string | null {
  const day = closeDayOf(lot);
  if (!day || !/^\d{4}-\d{2}-\d{2}/.test(day)) return null;
  const today = localToday();
  const d = Math.round((Date.parse(`${day.slice(0, 10)}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  if (!Number.isFinite(d)) return null;
  if (d <= 0) return 'Today';
  if (d === 1) return 'Tomorrow';
  if (d <= 21) return `In ${d}d`;
  return formatDate(day, day.slice(0, 4) === today.slice(0, 4) ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
}

/** The watch mark — one bookmark, drawn once (cards, rows, the table). */
export function SaveGlyph({ on }: { on: boolean }) {
  return (
    <svg width="12" height="14" viewBox="0 0 12 14" fill="none" aria-hidden="true">
      <path
        d="M1.6 1.3h8.8v11.2L6 9.6l-4.4 2.9V1.3Z"
        fill={on ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** THE CARD'S LOADING FACE (lectr-system .lx-skel; globals P5): the card's own
 *  boxes — the square plate, a two-line title, the meta line, the price — at
 *  the final card's exact heights and gaps, so a grid waiting on its lots
 *  holds its shape and nothing moves when they land. */
export function LotCardSkeleton() {
  return (
    <div className="lx-lotcard lx-lotcard-skel" aria-hidden="true">
      <div className="lx-plate lx-skel" />
      <div className="lx-lotcard-body">
        <span className="lx-skel lx-skel-line lx-skel-t1" style={{ width: '88%' }} />
        <span className="lx-skel lx-skel-line lx-skel-t2" style={{ width: '62%' }} />
        <span className="lx-skel lx-skel-line lx-skel-m" style={{ width: '54%' }} />
        <span className="lx-skel lx-skel-line lx-skel-p" style={{ width: '36%' }} />
      </div>
    </div>
  );
}

/**
 * LotCard — THE photo card (Nov 30 rebuild). One face at every width:
 *   the plate   a square white ground, the photo set inside it whole
 *               (contain), the watch button on its corner (44px of tap);
 *   the call    the system chip, in words, when the engine made one;
 *   the title   up to two lines, in ink;
 *   one line    the maker (a link to its book) and the house;
 *   the foot    the price in mono on the left, the close on the right.
 * A lot with no photo wears the same card over a quiet monogram, so a grid
 * never breaks into rows. Styles: globals.css (the upgrade block, .lx-lotcard).
 */
function LotCard({
  lot,
  showArtist: showArtistProp = false,
  allLots = EMPTY_LOTS,
  saved = false,
  onToggleSave,
  lastCrawl,
  note,
  onNote,
  decision,
  trail,
  openHref,
}: {
  lot: AuctionLot;
  showArtist?: boolean;
  allLots?: AuctionLot[];
  saved?: boolean;
  onToggleSave?: (lotId: string, lot?: AuctionLot) => void;
  /** the last crawl's ISO date — lets the card mark lots first seen today */
  lastCrawl?: string;
  /** optional one-line "why it's here" (the shortlist's reasonOf) */
  note?: string | null;
  /** makes the note line itself pressable (the feed's folded grades: it
   *  searches the feed for the whole group) — same type, no new chrome */
  onNote?: () => void;
  /** (N2) a pick's decision line (components/DecisionLine) — rides under
   *  the note, in the stacked row's price-line type */
  decision?: ReactNode;
  /** accepted and ignored: every card gives a pseudo-maker's slot to the
   *  lot's subject (maker-subjects.displayMakerOf) */
  subjectMaker?: boolean;
  /** (Nov 30) the list this card sits in — recorded as the trail the moment
   *  the lot is opened, so the lot page offers Previous / Next and "Back to
   *  <label>". A function is read at the tap (a list passes one stable getter
   *  to every card instead of a fresh object per render). */
  trail?: CardTrail | (() => CardTrail);
  /** the card opens this address (the lot page) instead of the comps sheet —
   *  a phone's list goes straight to the lot */
  openHref?: string;
}) {
  const [modalOpen, setModalOpen] = useState(false);
  // a hotlink-blocked or dead image leaves the plate on its quiet monogram
  const [imgFailed, setImgFailed] = useState(false);

  // firstSeen ships from the crawler diff — read defensively: older data
  // files (and lots crawled before the stamp existed) don't carry it.
  const firstSeen = (lot as AuctionLot & { firstSeen?: string }).firstSeen;
  // "New today" means TODAY: firstSeen === lastCrawl says only "new as of the
  // last crawl", and a crawl that stalled kept every lot from that edition
  // "new" for days. Same freshness gate as bid velocity — the crawl stamp
  // must be today's date-slice, or a full ISO within 24h. Stale → nothing.
  const isNewToday = Boolean(
    firstSeen && lastCrawl && crawlIsFresh(lastCrawl) && firstSeen.slice(0, 10) === lastCrawl.slice(0, 10)
  );

  // the clean sub + facet badges ("PSA 10 · Rookie", "Apollo · Signed · Flown") — app/lib/lot-labels
  const catLabel = useMemo(() => labelLineOf(lot), [lot]);
  const isUpcoming = lot.status === 'upcoming';
  // A concluded lot that never sold — bought_in (failed to meet reserve) or an
  // unresolved result. It must NOT speak formatEstimate() in the price slot
  // (a stale range reads as a live ask) nor a bare date in the meta.
  const isNoSale = lot.status === 'bought_in' || lot.status === 'unknown-result';

  // A resultsPending lot with a PAST sale date must not speak in the future
  // tense. "Today" is the crawl day — the data's clock — falling back to the
  // client clock when no crawl stamp is passed.
  const todayIso = (lastCrawl || new Date().toISOString()).slice(0, 10);
  const isPastPending = isUpcoming && !!lot.resultsPending && !!lot.saleDate && (lot.saleDate.slice(0, 10) < todayIso || isClosedPending(lot));

  // pseudo-makers ("Sports Cards", "Pokémon") give way to the card's player / Pokémon (app/lib/lot-labels)
  usePlayerDossiers();
  const maker = !lot.artist ? null : displayMakerOf(lot);
  // no name to print (a pseudo-maker with no subject) → the title takes the head
  const showArtist = showArtistProp && !!maker;
  const makerLabel = maker ? maker.name : '';
  const titleText = craftTitle(lot.title, lot.auctionHouse);
  // "Pablo Picasso / Pablo Picasso" — when the crafted title IS the maker
  // label, the name prints once (as the title) and the meta line is the house
  const titleDupesMaker = showArtist && !!lot.artist && titleText === makerLabel;

  const buySignal = useMemo(() => {
    if (!isUpcoming) return null;
    return lotSignal(lot, allLots);
  }, [lot, allLots, isUpcoming]);

  // The realized band precomputed at build time (soldCompBand over the full
  // corpus). It carries NO label and NO pct — it is descriptive only, and
  // never lights the red/green call.
  const soldComp = lot.soldComp ?? null;

  // Goldin sports CARDS carry a live bid but NO house estimate: a comp value
  // from past sales of that exact card (else that player's cards), tinted by
  // the vs-bid read. The figure is the comps' HAMMER (verdict.cardCompsHammer:
  // one basis, one source).
  const cardCompsHammerUsd = isUpcoming ? cardCompsHammer(lot) : null;
  const cardComp =
    isUpcoming && lot.value && cardCompsHammerUsd != null
      ? {
          value: cardCompsHammerUsd,
          tone:
            lot.value.vsBid?.label === 'below recent comps'
              ? ('up' as const)
              : lot.value.vsBid?.label === 'above recent comps'
              ? ('down' as const)
              : undefined,
          conf: lot.value.confidence,
        }
      : null;

  // Stretched primary action — keeps save as a sibling control, not a
  // descendant.
  const leaveTrail = () => {
    const t = typeof trail === 'function' ? trail() : trail;
    if (t && t.ids.length) setTrail(t.ids, t.label, t.href);
  };
  const primaryAction = openHref ? (
    <Link className="lx-lotcard-open" href={openHref} prefetch={false} onClick={leaveTrail} aria-label={`Open ${titleText}`} />
  ) : isUpcoming ? (
    <button
      className="lx-lotcard-open"
      onClick={() => { leaveTrail(); setModalOpen(true); }}
      aria-label={`View comparable sales for ${titleText}`}
    />
  ) : safeHref(lot.url) ? (
    <a
      className="lx-lotcard-open"
      href={safeHref(lot.url)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`View ${titleText} at ${lot.auctionHouse}`}
    />
  ) : null; // faulted URL: the card still reads, it just isn't a dead link

  // the photo: the lot's own; failing that, the maker's latest sold photo already in hand (a marked stand-in); else
  // the quiet monogram
  rememberMakerPhotos(allLots);
  const [standInFailed, setStandInFailed] = useState(false);
  const ownPhoto = lot.imageUrl && !imgFailed ? lot.imageUrl : null;
  const standIn = !ownPhoto && !standInFailed ? makerPhotoOf(lot) ?? null : null;
  const noImage = !ownPhoto && !standIn;
  // the call's basis: one quiet sentence behind the chip (title), never three lines under it
  // (D2) the one comps figure a call may print: the pool median at the hammer (lib/call-figures)
  const callComps = buySignal ? compsAtHammerUsd(lot) : null;
  const callBasis = buySignal
    ? `${buySignal.kind === 'edition'
        ? `${buySignal.basis} sales of this edition`
        : `Comps median vs ask · ${buySignal.basis} ${(buySignal.form ? (FORM_LABEL as Record<string, string>)[buySignal.form] : null) || 'comps'}`}${callComps != null ? ` · Comps ${fmtFace(callComps)} at the hammer` : ''} · ${confidenceMeter(buySignal.confidence).word} confidence`
    : undefined;
  const when = isPastPending ? 'result pending' : isNoSale ? null : isUpcoming ? closeWord(lot) : formatDate(closeDayOf(lot));

  return (
    <>
      <div className="ray-lot-card ray-card-compact lx-lotcard" data-noimg={noImage || undefined}>
        {primaryAction}
        <div className="ray-lot-img lx-plate" data-loading={!noImage || undefined} data-standin={standIn ? '' : undefined}>
          {/* the monogram: the plate's face while the photo loads, and the
              permanent one when it never arrives (houses hotlink-block) */}
          <span className="lx-plate-mono" aria-hidden="true">{(lot.title || '?').charAt(0)}</span>
          {(ownPhoto || standIn) && (
            <img
              key={ownPhoto ? 'own' : 'standin'}
              // a square plate in a 170–330px column: 640 is 2x the widest
              src={sizedImg(httpsImg(ownPhoto || standIn), 640)}
              alt={ownPhoto ? titleText : standInAlt(lot)}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              // cache hits never fire onLoad/onError — check complete at
              // attach; complete with zero naturalWidth is a cached failure
              ref={(el) => {
                if (!el || !el.complete) return;
                if (el.naturalWidth > 0) {
                  el.setAttribute('data-loaded', 'true');
                  el.parentElement?.removeAttribute('data-loading');
                } else if (ownPhoto) {
                  setImgFailed(true);
                } else {
                  setStandInFailed(true);
                }
              }}
              onLoad={(e) => { e.currentTarget.setAttribute('data-loaded', 'true'); e.currentTarget.parentElement?.removeAttribute('data-loading'); }}
              onError={() => { if (ownPhoto) setImgFailed(true); else setStandInFailed(true); }}
            />
          )}
          {/* the close, on the plate's corner: "In 4d", "Today · 7:15 PM" */}
          {when && (
            <span className="lx-lotcard-when" data-soon={when === 'Today' || undefined}>
              {when}
              {isUpcoming && !isPastPending && lot.saleDateTime && <CloseClock iso={lot.saleDateTime} windowHours={24} tail={false} prefix=" · " />}
            </span>
          )}
          {/* freshness, on the lot itself: shown only on the day it first appeared */}
          {isNewToday && <span className="ray-newchip lx-lotcard-new">New today</span>}
          {onToggleSave && (
            <button
              className="ray-save-btn lx-lotcard-save"
              data-on={saved || undefined}
              onClick={(e) => {
                e.preventDefault(); e.stopPropagation();
                onToggleSave(lot.id, lot);
                // the action answers at once, with its next step (components/Toast)
                if (saved) toast('Removed from your desk'); else toast('Watching', '/profile', 'View on your desk');
              }}
              aria-label={saved ? 'Watching — stop watching this lot' : 'Watch this lot'}
              aria-pressed={saved}
              data-lx-tip={saved ? 'Watching' : 'Watch'}
              data-lx-tip-side="left"
            >
              <span><SaveGlyph on={saved} /></span>
            </button>
          )}
        </div>

        <div className="lx-lotcard-body">
          {/* The intelligence leads: the call, in words. */}
          {buySignal && (
            <span className={`lx-signal ${buySignal.label === 'Below Market' ? 'is-good' : 'is-bad'}`} title={callBasis}>
              {callText(buySignal)}
            </span>
          )}
          <h3 className="ray-lot-title">{titleText}</h3>
          <div className="lx-lotcard-meta">
            {showArtist && lot.artist && !titleDupesMaker && (
              <>
                {/* the maker's own book — an internal link, above the stretched card action */}
                <Link
                  href={maker?.href ?? makerHref(lot.artist)}
                  className="ray-lot-maker"
                  onClick={e => e.stopPropagation()}
                >
                  {makerLabel}
                </Link>
                {' · '}
              </>
            )}
            {lot.auctionHouse}
            {catLabel && (!showArtist || titleDupesMaker) ? ` · ${catLabel}` : ''}
            {isUpcoming && lot.overlayAt && <> · <LiveStamp iso={lot.overlayAt} /></>}
          </div>
          {note && (
            <div className="lx-lotcard-note">
              {onNote ? (
                <button type="button" onClick={e => { e.preventDefault(); e.stopPropagation(); onNote(); }}>
                  {note}
                </button>
              ) : note}
            </div>
          )}
          {decision && <div className="lx-lotcard-decision">{decision}</div>}
          {/* a lot with no call: what similar objects fetched, as ONE neutral
              line (never a directional read) */}
          {isUpcoming && !buySignal && !cardComp && soldComp && soldComp.n >= 3 && (
            <div
              className="lx-lotcard-read"
              title={`Similar sold ${formatPrice(soldComp.low)}–${formatPrice(soldComp.high)} · ${confidenceMeter(soldComp.confidence).word} confidence`}
            >
              Similar sold ~{formatPrice(soldComp.median)} · {soldComp.n} sales
            </div>
          )}
          {/* bid-only card: the comp value as a secondary read, tinted by the
              vs-bid call (up = bid below comps, down = above) */}
          {cardComp && (
            <div className="lx-lotcard-read" data-tone={cardComp.tone} title={`${confidenceMeter(cardComp.conf).word} confidence`}>
              {cardComp.conf === 'low' ? 'Player cards ~' : 'Comps ~'}{fmtFace(cardComp.value)}
            </div>
          )}
          <div className="lx-lotcard-foot">
            <span className="ray-lot-est">{isNoSale ? 'Bought in' : formatEstimate(lot)}</span>
          </div>
          {isUpcoming && lot.bidVelocity && lot.bidVelocity.delta > 0 && (
            <span className="ray-lot-bidvel" title={`${lot.bidVelocity.delta} ${lot.bidVelocity.delta === 1 ? 'bid' : 'bids'} added in the last ${Math.round(lot.bidVelocity.hours)}h`}>+{lot.bidVelocity.delta} {lot.bidVelocity.delta === 1 ? 'bid' : 'bids'} · {Math.round(lot.bidVelocity.hours)}h</span>
          )}
        </div>
      </div>
      {modalOpen && (
        <BackClosableModal
          lot={lot}
          allLots={allLots}
          onClose={() => setModalOpen(false)}
          saved={saved}
          onToggleSave={onToggleSave}
        />
      )}
    </>
  );
}

// memo pays off on the save-toggle and pagination re-renders (lot/allLots/
// stats are memoized upstream, onToggleSave is useCallback'd). It does NOT
// fix typing in the feed search: the grid is keyed by feedKey, which includes
// the query, so every keystroke remounts the cards outright — that's the
// parent's key strategy, not reconciliation.
export default memo(LotCard);

/** The velocity freshness gate, for crawl stamps: a date-only stamp counts
 *  only on its own day (localToday); a full ISO counts within 24h. Exported
 *  so every "today"/"new" caption reads the same clock. */
export function crawlIsFresh(stamp: string | undefined | null, nowMs = Date.now()): boolean {
  if (!stamp) return false;
  if (stamp.slice(0, 10) === localToday()) return true;
  if (stamp.length <= 10) return false;
  const t = Date.parse(stamp);
  return !isNaN(t) && nowMs - t < 86_400_000 && nowMs >= t;
}

/** the card's own comps modal, joined to history while it is open: Back
 *  closes it instead of leaving the page (R4 P2-3 — the feed's rows already
 *  did this through useLotModal; a card opens its own) */
function BackClosableModal(props: React.ComponentProps<typeof ComparableModal>) {
  useBackClose(props.onClose);
  return <ComparableModal {...props} />;
}
