'use client';

import { useState, useMemo, useInsertionEffect, memo, type ReactNode } from 'react';
import Link from 'next/link';
import CloseClock from './CloseClock';
import { AuctionLot } from '../types';
import { labelLineOf } from '../lib/lot-labels';
import { displayMakerOf } from '../lib/maker-subjects';
import { usePlayerDossiers } from '../lib/use-player-dossiers';
import { closeDayOf, houseColors, formatDate, craftTitle, formatPrice, httpsImg, sizedImg, localToday, isClosedPending } from '../utils';
import ComparableModal from './ComparableModalLazy';
import { useBackClose } from '../lib/use-lot-modal';
import Flick from './Flick';
import { FORM_LABEL, signalMagnitude } from '../lib/comps';
import { safeHref } from '../lib/safe-href';
import { cardCompsHammer } from '../lib/verdict';
import { lotFace, fmtFace, liveSignalOf } from '../lib/lot-face';
import { makerHref } from '../lib/entity/retired';
import { formatEstimate } from '../lib/estimate-text';
import { addLotToCalendar } from '../lib/remind';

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
 *  the ask sits on. "2.1× under comps" reads green, "−27% over comps" red. */
export function signalWords(magnitude: string, label: string): string {
  return `${magnitude} ${label === 'Below Market' ? 'under comps' : 'over comps'}`;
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

// The card's static CSS, injected into <head> exactly once — the home grid
// mounts 48+ cards (and remounts them all on every feedKey rekey), so a
// per-instance <style> multiplies into dozens of identical nodes and repeats
// the style recalc each time. useInsertionEffect runs before paint, so the
// first card still lays out at the right height with no flash.
const LOT_CARD_STYLE_ID = 'ray-lot-card-style';
const LOT_CARD_CSS = `
  .ray-lot-img { height: 200px; }
  .ray-lot-img img {
    opacity: 0;
    transition: opacity 400ms var(--ease-signature);
  }
  .ray-lot-img img[data-loaded=true] { opacity: 1; }
  /* hotlink-blocked or dead images stay invisible — the serif
     initial sits in flow behind and reads instead */
  .ray-lot-img img[data-error=true] { opacity: 0; }
  .ray-save-btn:hover { opacity: 0.85; }
  .ray-lot-card .ray-save-btn { width: 32px; height: 32px; }
  .ray-lot-maker { position: relative; z-index: 2; }
  .ray-lot-maker:hover { text-decoration: underline; }
  /* the call: the system chip with words, then its basis in one quiet line */
  .ray-lot-sig { display: flex; flex-direction: column; align-items: flex-start; gap: 5px; margin-bottom: 8px; }
  .ray-lot-sig-ctx { font-size: var(--t-cap, 12.5px); line-height: 1.4; color: var(--color-text-muted); }
  @media (max-width: 900px) {
    /* compact mobile card: shorter image, 44px touch target on save */
    .ray-lot-img { height: 140px; }
    .ray-lot-card .ray-save-btn { width: 44px; height: 44px; }
  }
`;
function useLotCardStyles() {
  useInsertionEffect(() => {
    if (document.getElementById(LOT_CARD_STYLE_ID)) return;
    const el = document.createElement('style');
    el.id = LOT_CARD_STYLE_ID;
    el.textContent = LOT_CARD_CSS;
    document.head.appendChild(el);
  }, []);
}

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
  /** (Oct 11) a pick card: a collection lot's pseudo-maker ("Autographs",
   *  "Entertainment & Icons") gives way to its subject, or the maker slot is
   *  left out — never a category printed as a maker (maker-subjects.displayMakerOf).
   *  (Oct 11) every card does this now; the prop is accepted and ignored */
  subjectMaker?: boolean;
}) {
  useLotCardStyles();
  const [modalOpen, setModalOpen] = useState(false);
  const [reminded, setReminded] = useState(false);
  // hotlink-blocked/dead images flip the card into the compact row layout —
  // a 140-200px well showing a monogram letter is burned space, not a photo
  const [imgFailed, setImgFailed] = useState(false);
  const color = houseColors[lot.auctionHouse] || 'var(--color-text-secondary)';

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

  function handleAddToCalendar(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    // one handler for every Remind me (app/lib/remind) — a malformed
    // saleDate mints no file and never throws
    if (!addLotToCalendar(lot)) return;
    // brief confirmation so the user knows the .ics fired (esp. desktop download)
    setReminded(true);
    setTimeout(() => setReminded(false), 2500);
  }
  // the clean sub + facet badges ("PSA 10 · Rookie", "Apollo · Signed · Flown") — app/lib/lot-labels
  const catLabel = useMemo(() => labelLineOf(lot), [lot]);
  const isUpcoming = lot.status === 'upcoming';
  // A concluded lot that never sold — bought_in (failed to meet reserve) or an
  // unresolved result. It must NOT speak formatEstimate() in the price slot
  // (a stale range reads as a live ask) nor a bare date in the meta. Mirrors
  // LotPage's "bought in" wording.
  const isNoSale = lot.status === 'bought_in' || lot.status === 'unknown-result';

  // A resultsPending lot with a PAST sale date must not speak in the future
  // tense ("hammers Jul 7" on a Jul 17 page) or offer a reminder for an
  // auction that already happened. "Today" is the crawl day — the data's
  // clock — falling back to the client clock when no crawl stamp is passed.
  const todayIso = (lastCrawl || new Date().toISOString()).slice(0, 10);
  const isPastPending = isUpcoming && !!lot.resultsPending && !!lot.saleDate && (lot.saleDate.slice(0, 10) < todayIso || isClosedPending(lot));

  // "Pablo Picasso / Pablo Picasso" — when the crafted title IS the maker
  // label and the maker line already renders, the title says nothing twice.
  // pseudo-makers ("Sports Cards", "Pokémon") give way to the card's player / Pokémon (app/lib/lot-labels)
  usePlayerDossiers();
  // (Oct 11) every card now: makerLineOf itself gives a pseudo-maker's slot to
  // the subject (app/lib/lot-labels); the `subjectMaker` prop is now the default
  const maker = !lot.artist ? null : displayMakerOf(lot);
  // no name to print (a pseudo-maker with no subject) → the title takes the head
  const showArtist = showArtistProp && !!maker;
  const makerLabel = maker ? maker.name : '';
  const titleText = craftTitle(lot.title, lot.auctionHouse);
  const titleDupesMaker = showArtist && !!lot.artist && titleText === makerLabel;

  const buySignal = useMemo(() => {
    if (!isUpcoming) return null;
    return lotSignal(lot, allLots);
  }, [lot, allLots, isUpcoming]);

  // The desktop verdict ring around the photo — same tiers as the mobile
  // feed rows: comp signal, then the engine's value read, then the bid read.
  const cardTone = useMemo<'up' | 'down' | undefined>(() => {
    if (!isUpcoming) return undefined;
    if (buySignal) return buySignal.label === 'Below Market' ? 'up' : 'down';
    const vs = lot.value?.signal?.label;
    if (vs === 'below comparable market') return 'up';
    if (vs === 'above comparable market') return 'down';
    const vb = lot.value?.vsBid?.label;
    if (vb === 'below recent comps') return 'up';
    if (vb === 'above recent comps') return 'down';
    return undefined;
  }, [buySignal, lot, isUpcoming]);

  // The realized band precomputed at build time (soldCompBand over the full
  // corpus). It rides on the lot like `signal` does, so the card grid never
  // has to touch the 10MB sold-archive. It carries NO label and NO pct — it is
  // descriptive only, and never lights the red/green call row.
  const soldComp = lot.soldComp ?? null;

  // Goldin sports CARDS carry a live bid but NO house estimate. build-market §3
  // simulates a value from past sales of that EXACT card (else that player's
  // cards) and stamps it as value.basis === 'card-comp' — a comp value, never
  // the hedonic engine's signal (value.signal is always null on these). Show it
  // as a secondary "comps ~$Y" read under the bid, tinted by the vs-bid call
  // (the photo glow ring already fires from value.vsBid via cardTone). Non-card
  // engine values (basis 'hedonic'/absent) are untouched — they render through
  // buySignal / LotValueBlock as before.
  // (Oct 6 2026, wave 3) the figure is the comps' HAMMER — the bid under it
  // is a hammer bid (verdict.cardCompsHammer: one basis, one source)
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

  // Stretched primary action — keeps save/remind as sibling controls, not
  // descendants. Shared by both faces (photo card / compact row).
  const primaryAction = isUpcoming ? (
    <button
      onClick={() => setModalOpen(true)}
      aria-label={`View comparable sales for ${lot.title}`}
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 1,
        background: 'transparent',
        border: 'none',
        padding: 0,
        cursor: 'pointer',
        borderRadius: 'var(--r-card)',
      }}
    />
  ) : safeHref(lot.url) ? (
    <a
      href={safeHref(lot.url)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`View ${lot.title} at ${lot.auctionHouse}`}
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 1,
        borderRadius: 'var(--r-card)',
      }}
    />
  ) : null; // faulted URL: the card still reads, it just isn't a dead link

  // No photograph (or the house hotlink-blocked it) → the card renders as a
  // COMPACT ROW: no image well, title/maker/est/signal in ~72px. Photographed
  // lots keep the full card.
  const noImage = !lot.imageUrl || imgFailed;

  const rowContent = (
    <div className="ray-lot-card glass glass-quiet glass-noblur" style={{
      overflow: 'hidden',
      cursor: 'pointer',
      height: '100%',
      display: 'flex',
      alignItems: 'center',
      gap: 12,
      padding: '12px 16px',
      minHeight: 72,
      minWidth: 0, // when the card is itself a grid item (expanded runs)
    }}>
      {primaryAction}
      <div style={{ flex: 1, minWidth: 0, zIndex: 'auto' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, minWidth: 0 }}>
          {showArtist && lot.artist && (
            <Link
              href={maker?.href ?? makerHref(lot.artist)}
              className="ray-lot-maker"
              onClick={e => e.stopPropagation()}
              style={{ fontSize: 14, letterSpacing: '-0.01em', color: 'var(--color-fg)', fontWeight: 500, textDecoration: 'none', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}
            >
              {makerLabel}
            </Link>
          )}
          {!titleDupesMaker && (
            <span className="ray-lot-title" style={{
              fontFamily: 'var(--font-sans), sans-serif',
              fontSize: showArtist ? 13 : 14,
              fontWeight: showArtist ? 400 : 500,
              color: showArtist ? 'var(--color-text-secondary)' : 'var(--color-fg)',
              letterSpacing: '-0.01em',
              lineHeight: 1.4,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              minWidth: 0,
            }}>
              {titleText}
            </span>
          )}
        </div>
        <div style={{ fontSize: 12.5, color: 'var(--color-text-muted)', letterSpacing: 0, marginTop: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {isNewToday && <span className="ray-newchip" style={{ marginRight: 6 }}>New today</span>}
          {lot.auctionHouse}
          {catLabel ? ` · ${catLabel}` : ''}
          {isPastPending
            ? ` · hammered ${formatDate(closeDayOf(lot))} · result pending`
            : isNoSale
            ? ` · bought in`
            : <> · {isUpcoming ? 'hammers ' : ''}{formatDate(closeDayOf(lot))}{isUpcoming && lot.saleDateTime && <CloseClock iso={lot.saleDateTime} windowHours={24} prefix=" · " />}{isUpcoming && lot.overlayAt && <> · <LiveStamp iso={lot.overlayAt} /></>}</>}
          {/* the compact face carries the note on its meta line */}
          {note && <> · {onNote ? (
            <button
              type="button"
              onClick={e => { e.preventDefault(); e.stopPropagation(); onNote(); }}
              style={{ position: 'relative', zIndex: 2, background: 'none', border: 0, padding: 0, font: 'inherit', color: 'inherit', letterSpacing: 'inherit', cursor: 'pointer' }}
            >
              {note}
            </button>
          ) : note}</>}
        </div>
        {decision}
      </div>
      <div style={{ flexShrink: 0, textAlign: 'right', zIndex: 'auto' }}>
        {buySignal && (
          // (Nov 30) the call is the system chip, with words, above the price
          <span className={`lx-signal ${buySignal.label === 'Below Market' ? 'is-good' : 'is-bad'}`} style={{ marginBottom: 4 }}>
            {signalWords(lotFace(lot).call?.text ?? signalMagnitude(buySignal.label, buySignal.pct), buySignal.label)}
          </span>
        )}
        {cardComp && (
          <div
            style={{
              fontSize: 12,
              letterSpacing: '-0.01em',
              color:
                cardComp.tone === 'up'
                  ? 'var(--color-up)'
                  : cardComp.tone === 'down'
                  ? 'var(--color-down-text)'
                  : 'var(--color-text-muted)',
              fontWeight: 600,
            }}
          >
            {cardComp.conf === 'low' ? 'player cards ~' : 'comps ~'}{fmtFace(cardComp.value)}
          </div>
        )}
        <span className="ray-lot-est" style={{ display: 'block' }}>{isNoSale ? 'Bought in' : formatEstimate(lot)}</span>
        {isUpcoming && lot.bidVelocity && lot.bidVelocity.delta > 0 && (
          <span className="ray-lot-bidvel" title={`${lot.bidVelocity.delta} ${lot.bidVelocity.delta === 1 ? 'bid' : 'bids'} added in the last ${Math.round(lot.bidVelocity.hours)}h`}>+{lot.bidVelocity.delta} {lot.bidVelocity.delta === 1 ? 'bid' : 'bids'} · {Math.round(lot.bidVelocity.hours)}h</span>
        )}
      </div>
      {onToggleSave && (
        <button
          className="ray-save-btn"
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); onToggleSave(lot.id, lot); }}
          style={{
            flexShrink: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: saved ? 'var(--color-fg)' : 'var(--color-bg-elevated)',
            border: 'none',
            borderRadius: 'var(--r-pill)',
            cursor: 'pointer',
            padding: 0,
            zIndex: 2,
          }}
          aria-label={saved ? 'Remove from saved' : 'Save lot'}
          data-lx-tip={saved ? 'Saved' : 'Save lot'}
          data-lx-tip-side="left"
        >
          <svg width="12" height="14" viewBox="0 0 12 14" fill="none" aria-hidden="true">
            <path
              d="M1 1.5C1 1.22386 1.22386 1 1.5 1H10.5C10.7761 1 11 1.22386 11 1.5V12.5C11 12.6894 10.8862 12.8625 10.7096 12.9472C10.533 13.0319 10.3239 13.0136 10.1646 12.8994L6 9.91421L1.83541 12.8994C1.67614 13.0136 1.46698 13.0319 1.29037 12.9472C1.11377 12.8625 1 12.6894 1 12.5V1.5Z"
              fill={saved ? 'var(--color-bg)' : 'var(--color-text-faint)'}
              stroke={saved ? 'var(--color-bg)' : 'var(--color-text-faint)'}
              strokeWidth="0.8"
            />
          </svg>
        </button>
      )}
    </div>
  );

  const cardContent = (
    <div className="ray-lot-card ray-card-compact glass glass-quiet glass-noblur" style={{
      overflow: 'hidden',
      cursor: 'pointer',
      height: '100%',
      display: 'flex',
      flexDirection: 'column',
    }}>
      {primaryAction}
      {/* zIndex auto keeps the stretched link (z1) clickable above this
          content while save/remind buttons (z2) stay above the link —
          overrides the .glass > * z-index:2 rule. */}
      <div className="ray-lot-img" data-tone={cardTone} style={{
        position: 'relative',
        zIndex: 'auto',
        width: '100%',
        background: `linear-gradient(135deg, var(--color-bg-elevated) 0%, var(--color-bg) 100%)`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}>
        {/* the matted plate — the honest fallback while the image loads,
            and the permanent face when it never arrives (many houses
            hotlink-block via CORP/ORB). The img paints over it. */}
        <div
          className="ray-lot-plate"
          aria-hidden={lot.imageUrl ? 'true' : undefined}
          style={{ '--plate-ink': color } as React.CSSProperties}
        >
          <span className="ray-lot-plate-letter">{lot.title.charAt(0)}</span>
          <span className="ray-lot-plate-rule" />
        </div>
        {lot.imageUrl && (
          <img
            // .ray-lot-img is a full-bleed 200 px-tall well in a ~290–420 px
            // grid column (140 px tall on mobile). object-fit: cover on a
            // square master needs the COLUMN width, so 640 ≈ 2× the widest
            // real column — not a thumbnail size.
            src={sizedImg(httpsImg(lot.imageUrl), 640)}
            alt={lot.title}
            // the grid mounts 48 cards a page — lazy-load so below-fold house
            // photography doesn't race the phase-2 data stream at first paint
            loading="lazy"
            decoding="async"
            // cache hits never fire onLoad/onError — check complete at
            // attach; complete with zero naturalWidth is a cached failure.
            // A failure flips the whole card into the compact row layout.
            ref={(el) => {
              if (!el || !el.complete) return;
              if (el.naturalWidth > 0) {
                el.setAttribute('data-loaded', 'true');
              } else {
                setImgFailed(true);
              }
            }}
            onLoad={(e) => e.currentTarget.setAttribute('data-loaded', 'true')}
            onError={() => setImgFailed(true)}
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
          />
        )}
        {/* freshness, on the lot itself: stamped by the crawler diff, shown
            only on the day it first appeared */}
        {isNewToday && (
          <span className="ray-newchip" style={{ position: 'absolute', top: 6, left: 6, zIndex: 2 }}>
            New today
          </span>
        )}
        {/* the old corner pill died in the committee review — the signal row
            below leads with the number itself, once, unmissably */}
        {onToggleSave && (
          <button
            className="ray-save-btn"
            onClick={(e) => { e.preventDefault(); e.stopPropagation(); onToggleSave(lot.id, lot); }}
            style={{
              position: 'absolute',
              top: 6,
              right: 6,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: saved ? 'var(--color-fg)' : 'rgba(0,0,0,0.5)',
              border: 'none',
              borderRadius: 'var(--r-pill)',
              cursor: 'pointer',
              padding: 0,
              zIndex: 2,
            }}
            aria-label={saved ? 'Remove from saved' : 'Save lot'}
            data-lx-tip={saved ? 'Saved' : 'Save lot'}
            data-lx-tip-side="left"
          >
            <svg width="12" height="14" viewBox="0 0 12 14" fill="none" aria-hidden="true">
              <path
                d="M1 1.5C1 1.22386 1.22386 1 1.5 1H10.5C10.7761 1 11 1.22386 11 1.5V12.5C11 12.6894 10.8862 12.8625 10.7096 12.9472C10.533 13.0319 10.3239 13.0136 10.1646 12.8994L6 9.91421L1.83541 12.8994C1.67614 13.0136 1.46698 13.0319 1.29037 12.9472C1.11377 12.8625 1 12.6894 1 12.5V1.5Z"
                // the unsaved disc is always dark (rgba 0,0,0,.5): the glyph is white on it in both modes
                fill={saved ? 'var(--color-bg)' : '#fff'}
                stroke={saved ? 'var(--color-bg)' : '#fff'}
                strokeWidth="0.8"
              />
            </svg>
          </button>
        )}
      </div>

      <div style={{ padding: '13px 2px 4px', flex: 1, display: 'flex', flexDirection: 'column', zIndex: 'auto' }}>

        {showArtist && lot.artist && (
          <div style={{ marginBottom: 2 }}>
            {/* the maker's own book — an internal link, above the stretched
                card action (the house URL stays on the card's primary action
                only, never on the name) */}
            <Link
              href={maker?.href ?? makerHref(lot.artist)}
              className="ray-lot-maker"
              onClick={e => e.stopPropagation()}
              style={{
                fontSize: 15,
                letterSpacing: '-0.01em',
                color: 'var(--color-fg)',
                fontWeight: 500,
                textDecoration: 'none',
              }}
            >
              {makerLabel}
            </Link>
          </div>
        )}
        {!titleDupesMaker && (
          <h3 className="ray-lot-title" style={{
            fontFamily: 'var(--font-sans), sans-serif',
            fontSize: showArtist ? 14 : 15,
            fontWeight: showArtist ? 400 : 500,
            color: showArtist ? 'var(--color-text-secondary)' : 'var(--color-fg)',
            letterSpacing: '-0.01em',
            margin: '0 0 3px',
            lineHeight: 1.4,
            flex: 1,
          }}>
            {titleText}
          </h3>
        )}
        <div style={{ fontSize: 12.5, color: 'var(--color-text-muted)', letterSpacing: 0, marginBottom: 10 }}>
          {lot.auctionHouse}
          {catLabel ? ` · ${catLabel}` : ''}
          {isPastPending
            ? ` · hammered ${formatDate(closeDayOf(lot))} · result pending`
            : isNoSale
            ? ` · bought in`
            : <> · {isUpcoming ? 'hammers ' : ''}{formatDate(closeDayOf(lot))}{isUpcoming && lot.saleDateTime && <CloseClock iso={lot.saleDateTime} windowHours={24} prefix=" · " />}{isUpcoming && lot.overlayAt && <> · <LiveStamp iso={lot.overlayAt} /></>}</>}
        </div>
        {note && (
          <div style={{ fontSize: 12.5, color: 'var(--color-text-muted)', letterSpacing: 0, marginTop: -4, marginBottom: 10, ...(onNote ? { position: 'relative' as const, zIndex: 2 } : null) }}>
            {onNote ? (
              <button
                type="button"
                onClick={e => { e.preventDefault(); e.stopPropagation(); onNote(); }}
                style={{ background: 'none', border: 0, padding: 0, font: 'inherit', color: 'inherit', letterSpacing: 'inherit', textAlign: 'left', cursor: 'pointer' }}
              >
                {note}
              </button>
            ) : note}
          </div>
        )}
        {decision && <div style={{ marginTop: note ? -6 : -4, marginBottom: 10 }}>{decision}</div>}
        <div style={{ marginTop: 'auto' }}>
          {/* The intelligence leads — the number IS the card's rank. */}
          {buySignal && (
            // (Nov 30) the system chip, in words; its basis and confidence
            // in one quiet line under it (the dots are spelled out)
            <div className="ray-lot-sig">
              <span className={`lx-signal ${buySignal.label === 'Below Market' ? 'is-good' : 'is-bad'}`}>
                {signalWords(lotFace(lot).call?.text ?? signalMagnitude(buySignal.label, buySignal.pct), buySignal.label)}
              </span>
              <span className="ray-lot-sig-ctx">
                {buySignal.kind === 'edition'
                  ? <>{buySignal.basis} sales of this edition</>
                  : <>comps median vs ask · {buySignal.basis} {(buySignal.form ? (FORM_LABEL as Record<string, string>)[buySignal.form] : null) || 'comps'}</>}
                {' · '}{confidenceMeter(buySignal.confidence).word} confidence
              </span>
            </div>
          )}
          {/* Goldin sports/science lots carry no estimate and no signal — no
              red/green call is possible or honest. When a realized band exists
              (>=3 comparable sold), show it as a NEUTRAL row: a description of
              what similar objects have fetched, never a directional call. */}
          {isUpcoming && !buySignal && soldComp && soldComp.n >= 3 && (
            <div
              className="ray-comprow"
              style={{
                display: 'flex',
                alignItems: 'baseline',
                flexWrap: 'wrap',
                gap: 6,
                fontSize: 12.5,
                letterSpacing: '-0.01em',
                color: 'var(--color-text-muted)',
                marginBottom: 6,
              }}
            >
              <span>
                Similar sold {formatPrice(soldComp.low)}–{formatPrice(soldComp.high)} · median {formatPrice(soldComp.median)} · {soldComp.n} sales
              </span>
              <span
                style={{ color: 'var(--color-text-faint)', letterSpacing: '0.06em' }}
                title={`${confidenceMeter(soldComp.confidence).word} confidence`}
                aria-label={`${confidenceMeter(soldComp.confidence).word} confidence`}
              >
                {confidenceMeter(soldComp.confidence).dots}
              </span>
            </div>
          )}
          {/* bid-only card: the simulated comp value as a secondary read, tinted
              by the vs-bid call (up = bid below comps, down = above). */}
          {cardComp && (
            <div
              data-tone={cardComp.tone}
              style={{
                fontSize: 12.5,
                letterSpacing: '-0.01em',
                marginBottom: 6,
                color:
                  cardComp.tone === 'up'
                    ? 'var(--color-up)'
                    : cardComp.tone === 'down'
                    ? 'var(--color-down-text)'
                    : 'var(--color-text-muted)',
                fontWeight: 600,
              }}
            >
              {cardComp.conf === 'low' ? 'player cards ~' : 'comps ~'}{fmtFace(cardComp.value)}
              <span style={{ color: 'var(--color-text-faint)', fontWeight: 400, letterSpacing: '0.06em', marginLeft: 6 }}>
                {confidenceMeter(cardComp.conf).dots}
              </span>
            </div>
          )}
          <span className="ray-lot-est">{isNoSale ? 'Bought in' : formatEstimate(lot)}</span>
          {isUpcoming && lot.bidVelocity && lot.bidVelocity.delta > 0 && (
            <span className="ray-lot-bidvel" title={`${lot.bidVelocity.delta} ${lot.bidVelocity.delta === 1 ? 'bid' : 'bids'} added in the last ${Math.round(lot.bidVelocity.hours)}h`}>+{lot.bidVelocity.delta} {lot.bidVelocity.delta === 1 ? 'bid' : 'bids'} · {Math.round(lot.bidVelocity.hours)}h</span>
          )}
        </div>

        {isUpcoming && (
          <div className="ray-lot-footer">
            {/* no reminder for a hammer that already fell */}
            {!isPastPending && (
            <button
              onClick={handleAddToCalendar}
              className="ray-lot-remind"
              aria-label={`Add ${lot.title} auction to calendar`}
            >
              {reminded ? (
                <svg width="11" height="11" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                  <path d="M2.5 7.5l3 3 6-7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
                </svg>
              ) : (
                <svg width="11" height="11" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                  <rect x="1" y="2" width="12" height="11" rx="2" stroke="currentColor" strokeWidth="1.25" fill="none"/>
                  <line x1="4" y1="1" x2="4" y2="4" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round"/>
                  <line x1="10" y1="1" x2="10" y2="4" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round"/>
                  <line x1="1" y1="6" x2="13" y2="6" stroke="currentColor" strokeWidth="1.25"/>
                </svg>
              )}
              {reminded ? 'Added to calendar' : 'Remind me'}
            </button>
            )}
            <span className="ray-lot-comps" aria-hidden="true" style={isPastPending ? { marginLeft: 'auto' } : undefined}>
              Comps <Flick size={10} />
            </span>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {noImage ? rowContent : cardContent}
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
