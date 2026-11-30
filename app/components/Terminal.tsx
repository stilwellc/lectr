'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useBookTotals } from '../lib/book';
import Link from 'next/link';
import { AuctionLot } from '../types';
import { Market } from '../constants';
import { makerLineOf } from '../lib/lot-labels';
import { craftTitle, formatDate, httpsImg, localToday, fmtSignedPct, isLiveUpcoming, trueSaleDay } from '../utils';
import { lotSignal, confidenceMeter, formatEstimate, estimateOnly } from './LotCard';
import { dealScore, callEdgeUsd, lotFitsMarket, signalMagnitude } from '../lib/comps';
import { lotFace, fmtFace, FACE_LABEL } from '../lib/lot-face';
import { compsAtHammerUsd } from '../lib/call-figures';
import { safeHref } from '../lib/safe-href';
import Flick from './Flick';
import CloseClock from './CloseClock';
import { toast } from './Toast';
import { useTheme } from './ThemeProvider';

/**
 * Ray Terminal — what survived the restructure: the call the product stands
 * behind (pickCall + CallPlate, now living in the board's right rail) and the
 * colophon. One seam grammar: 1px hairlines, no radii inside the terminal bands.
 */

export function daysWord(dateStr: string): string {
  // CALENDAR-DAY arithmetic against the reader's LOCAL day. The old
  // `new Date(dateStr) - Date.now()` parsed the date as UTC MIDNIGHT, so a
  // sale happening TODAY read "hammered 1d ago" for any US viewer after
  // ~8pm — both day-strings must be compared in the same frame.
  const day = (dateStr || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return 'scheduled';
  const days = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${localToday()}T00:00:00Z`)) / 86_400_000);
  if (days < 0) return `hammered ${-days}d ago`;
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  return `in ${days}d`;
}

/** Whole calendar days from the reader's LOCAL today to a sale day-string
 *  (negative = already past). Shares daysWord's same-frame arithmetic so a
 *  lot closing tonight can never read as tomorrow for a late-evening viewer. */
export function daysUntil(dateStr: string): number | null {
  const day = (dateStr || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  return Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${localToday()}T00:00:00Z`)) / 86_400_000);
}

/* ── today's call, as a matted catalogue plate ──────────────────────── */
const CONF_RANK: Record<string, number> = { 'very-high': 3, high: 2, medium: 1, low: 0 };

/** The call the product stands behind: highest-confidence tier first, never
    low — a headline pick backed by one thin comp would burn trust. Inside a
    vertical the call must also be that vertical's kind of object (a ring
    never headlines watches) — lotFitsMarket gates by form class. */
export function pickCall(lots: AuctionLot[], allLots: AuctionLot[], market: Market = 'all') {
  // the reader's LOCAL day — a UTC "today" drops lots that hammer tonight
  const today = localToday();
  // Today's call must be ACTIONABLE — only lots still open (saleDate today or
  // later). Results-pending lots have already hammered; they belong in the feed,
  // never headlining the call as if you could still bid.
  const deals = lots
    // isLiveUpcoming judges the TRUE sale day (saleDateTime-aware), the same
    // predicate the feed uses — a lot whose crawl-string saleDate is today but
    // whose true day already passed can no longer headline as the call.
    .filter(l => isLiveUpcoming(l, today) && !l.resultsPending
      // ACTIONABLE means the clock hasn't run out: a timed lot that closed
      // earlier TODAY still carries saleDate == today and slips day-level
      // guards — when we know the close time, the call requires it to be
      // in the future.
      && (!l.saleDateTime || Date.parse(l.saleDateTime) > Date.now()))
    .filter(l => market === 'all' || lotFitsMarket(l, market))
    .map(l => ({ lot: l, signal: lotSignal(l, allLots) }))
    .filter(d => d.signal && d.signal.label === 'Below Market' && CONF_RANK[d.signal.confidence || 'low'] >= 1)
    // THE ONE FLAGGED RANKING — dealScore (calibrated odds, then the capped
    // gap), the same order /value and the lander's wall print. Confidence
    // stays a GATE above (never low), not a second sort key.
    .sort((a, b) => dealScore(b.lot, b.signal!.pct) - dealScore(a.lot, a.signal!.pct));
  // (Nov 30) the headline is a call worth making: at least $500 of edge at the hammer when any flag has it (the
  // ranking already prefers size inside equal odds; this keeps a $100 lot off the front page on a thin day too)
  const sized = deals.filter(d => callEdgeUsd(d.lot) >= 500);
  const pool = sized.length ? sized : deals;
  // the photograph: the best-ranked lot that has one, within the top eight
  return pool.slice(0, 8).find(d => d.lot.imageUrl) || pool[0] || null;
}

/* The catalogue-plate layout, scoped to this component. Two ideas:
   — STACKED (mobile everywhere + the 396px board rail): the display:contents
     wrappers dissolve, so the DOM flows exactly as the pre-plate layout did
     (head, mat, maker, title, estimate, sigrow, CTA, countersign) and the
     rail's flex-fill CSS in globals keeps working untouched.
   — WIDE (the full-width .ray-board-belowrow panel at ≥900px): a two-column
     instrument — matted photograph (or monogram plate) left, the call as a
     ruled certificate with dotted-leader rows right. No dead ground.
   Injected via dangerouslySetInnerHTML: raw-text <style> children with
   quotes break hydration (see ray-site notes); innerHTML bypasses escaping. */
const CALLPLATE_CSS = `
.lectr-cp-body,.lectr-cp-fig,.lectr-cp-cert{display:contents}
.lectr-cp-leaders{display:none}
.lectr-cp-mono{display:flex;align-items:center;justify-content:center;background:var(--color-bg-elevated)}
.lectr-cp-monorules{position:absolute;top:10px;left:12px;right:12px;height:5px;background:linear-gradient(to bottom,var(--color-fg) 0,var(--color-fg) 2px,transparent 2px,transparent 4px,var(--cream-hair, rgba(242,238,227,0.28)) 4px,var(--cream-hair, rgba(242,238,227,0.28)) 5px)}
.lectr-cp-monoglyph{font-size:40px;font-weight:500;color:var(--color-text-faint);letter-spacing:0.02em;line-height:1}
/* COMPACT density — no image plate: microcap head, maker/title, the dotted-
   leader certificate rows (always visible, every width), band slot, CTA. */
.lectr-cp-compact{display:block;padding:22px 24px 20px}
.lectr-cp-compact .lectr-cp-head{position:relative;margin-bottom:12px;padding-top:9px;border-top:2px solid var(--color-fg);font-size:12.5px;font-weight:400;letter-spacing:0;text-transform:none;color:var(--color-text-muted)}
.lectr-cp-compact .lectr-cp-head::before{content:"";position:absolute;top:2px;left:0;right:0;border-top:1px solid var(--hairline)}
.lectr-cp-compact .lectr-cp-band{margin:2px -10px 0}
.lectr-cp-compact .lectr-cp-leaders{display:block;margin-top:14px;border-top:2px dotted var(--hairline);padding-top:4px}
.lectr-cp-compact .lectr-cp-row{display:flex;align-items:baseline;gap:10px;padding:10px 0;font-size:13.5px}
.lectr-cp-compact .lectr-cp-k{color:var(--color-text-muted)}
.lectr-cp-compact .lectr-cp-fill{flex:1;border-bottom:2px dotted var(--cream-hair, rgba(242,238,227,0.28));transform:translateY(-3px)}
.lectr-cp-compact .lectr-cp-v{font-weight:600;font-variant-numeric:tabular-nums;color:var(--color-fg);white-space:nowrap}
.lectr-cp-compact .lectr-cp-v.up{color:var(--color-up)}
.lectr-cp-compact .lectr-cp-sub{font-size:11.5px;font-weight:500;color:var(--color-text-muted);margin-right:2px;white-space:nowrap}
.lectr-cp-compact .lectr-cp-dots{font-size:10px;letter-spacing:1px;color:var(--color-text-muted);margin-right:7px}
/* the leader key never breaks; on a phone a long sub wraps under itself
   instead of crushing the key ("The / gap") */
.lectr-cp-compact .lectr-cp-k{white-space:nowrap}
@media (max-width:599px){.lectr-cp-compact .lectr-cp-sub{white-space:normal;text-align:right;min-width:0;line-height:1.35}}
/* the compact plate's photograph — an elevated mat beside the certificate.
   Mobile: mat above the leaders; ≥900px: a right column. No image → the
   grid collapses to the single text column (never a dominant empty frame). */
.lectr-cpc-grid{display:flex;flex-direction:column}
/* phone: the photograph leads, as on the full plate — head, mat, certificate */
.lectr-cpc-fig{order:-1;margin:2px 0 16px}
.lectr-cpc-mat{background:var(--color-bg-elevated);border:1px solid var(--hairline);border-radius:12px;padding:14px}
.lectr-cpc-img{height:200px;display:flex;align-items:center;justify-content:center;overflow:hidden;border-radius:6px}
.lectr-cpc-img img{max-width:100%;max-height:100%;object-fit:contain;display:block}
.lectr-cpc-cap{margin-top:10px;border-top:2px dotted var(--hairline);padding-top:8px;font-size:11.5px;color:var(--color-text-muted)}
@media (min-width:900px){
  .lectr-cp-compact .lectr-cpc-grid{display:grid;grid-template-columns:minmax(0,1fr) 36%;column-gap:34px;align-items:stretch}
  .lectr-cp-compact .lectr-cpc-grid.lectr-cpc-noimg{display:block}
  .lectr-cpc-main{grid-column:1;grid-row:1;min-width:0}
  .lectr-cpc-fig{grid-column:2;grid-row:1;margin:0;min-width:0;display:flex}
  .lectr-cpc-mat{flex:1;display:flex;flex-direction:column}
  .lectr-cpc-img{flex:1;height:auto;min-height:280px}
}
/* FULL density, image failed: never a dominant empty frame — the monogram
   plate shrinks to a modest square at every presentation. */
.lectr-cp.lectr-cp-noimg .ray-plate-img{height:140px}
@media (min-width:900px){
  .ray-board-belowrow .lectr-cp{padding:20px 24px 18px}
  .ray-board-belowrow .lectr-cp .lectr-cp-body{display:grid;grid-template-columns:42% minmax(0,1fr);grid-template-rows:auto 1fr;column-gap:36px}
  .ray-board-belowrow .lectr-cp .lectr-cp-fig{display:block;grid-column:1;grid-row:1/span 2;min-width:0}
  .ray-board-belowrow .lectr-cp .lectr-cp-cert{display:flex;flex-direction:column;grid-column:2;grid-row:2;min-width:0}
  .ray-board-belowrow .lectr-cp .lectr-cp-head{grid-column:2;grid-row:1;position:relative;margin-bottom:12px;padding-top:9px;border-top:2px solid var(--color-fg);font-size:12.5px;font-weight:400;letter-spacing:0;text-transform:none;color:var(--color-text-muted)}
  .ray-board-belowrow .lectr-cp .lectr-cp-head::before{content:"";position:absolute;top:2px;left:0;right:0;border-top:1px solid var(--hairline)}
  .ray-board-belowrow .lectr-cp .ray-plate-mat{padding:18px;margin-bottom:0}
  .ray-board-belowrow .lectr-cp .ray-plate-img{height:320px;background:var(--color-bg-elevated)}
  .ray-board-belowrow .lectr-cp .ray-plate-img img{object-fit:contain}
  .ray-board-belowrow .lectr-cp .ray-plate-cap{margin-top:12px;border-top:2px dotted var(--hairline);padding-top:9px;font-size:11.5px;color:var(--color-text-muted)}
  .ray-board-belowrow .lectr-cp .lectr-cp-monoglyph{font-size:64px}
  .ray-board-belowrow .lectr-cp .lectr-cp-est{display:none}
  .ray-board-belowrow .lectr-cp .ray-sigrow{display:none}
  .ray-board-belowrow .lectr-cp .lectr-cp-leaders{display:block;margin-top:14px;border-top:2px dotted var(--hairline);padding-top:4px}
  .ray-board-belowrow .lectr-cp .lectr-cp-row{display:flex;align-items:baseline;gap:10px;padding:10px 0;font-size:13.5px}
  .ray-board-belowrow .lectr-cp .lectr-cp-k{color:var(--color-text-muted)}
  .ray-board-belowrow .lectr-cp .lectr-cp-fill{flex:1;border-bottom:2px dotted var(--cream-hair, rgba(242,238,227,0.28));transform:translateY(-3px)}
  .ray-board-belowrow .lectr-cp .lectr-cp-v{font-weight:600;font-variant-numeric:tabular-nums;color:var(--color-fg);white-space:nowrap}
  .ray-board-belowrow .lectr-cp .lectr-cp-v.up{color:var(--color-up)}
  .ray-board-belowrow .lectr-cp .lectr-cp-sub{font-size:11.5px;font-weight:500;color:var(--color-text-muted);margin-right:2px;white-space:nowrap}
  .ray-board-belowrow .lectr-cp .lectr-cp-dots{font-size:10px;letter-spacing:1px;color:var(--color-text-muted);margin-right:7px}
  .ray-board-belowrow .lectr-cp .ray-deckcall-cta{margin-top:auto;padding-top:14px;border-top:2px dotted var(--hairline)}
  /* wide plate, image failed: reflow text-first — the monogram becomes a
     ~140px side square and the certificate column takes the width */
  .ray-board-belowrow .lectr-cp.lectr-cp-noimg .lectr-cp-body{grid-template-columns:176px minmax(0,1fr)}
  .ray-board-belowrow .lectr-cp.lectr-cp-noimg .ray-plate-img{height:140px}
  .ray-board-belowrow .lectr-cp.lectr-cp-noimg .lectr-cp-monoglyph{font-size:40px}
}
`;

/** One dotted-leader certificate row: label — dotted fill — value. */
function LeaderRow({ k, v, up, sub, children }: {
  k: string; v?: string; up?: boolean; sub?: string; children?: ReactNode;
}) {
  return (
    <div className="lectr-cp-row">
      <span className="lectr-cp-k">{k}</span>
      <span className="lectr-cp-fill" aria-hidden />
      {sub && <span className="lectr-cp-sub">{sub}</span>}
      <span className={`lectr-cp-v${up ? ' up' : ''}`}>{children ?? v}</span>
    </div>
  );
}

export function CallPlate({
  lots,
  allLots,
  market = 'all',
  isSaved,
  onToggleSave,
  density = 'full',
  band,
  onSeeComps,
}: {
  lots: AuctionLot[];
  allLots: AuctionLot[];
  market?: Market;
  isSaved?: (id: string) => boolean;
  onToggleSave?: (id: string, lot?: AuctionLot) => void;
  /** 'compact' drops the image plate: microcap head, maker/title, the
      dotted-leader rows, an optional band slot, and the CTA row. */
  density?: 'full' | 'compact';
  /** compact only — a PriceBand (or similar) strip slotted under the title */
  band?: ReactNode;
  /** compact only — when provided, the primary CTA reads "See the comps"
      and opens the caller's modal instead of linking to /value */
  onSeeComps?: (lot: AuctionLot) => void;
}) {
  const call = useMemo(() => pickCall(lots, allLots, market), [lots, allLots, market]);
  // a hotlink-blocked photograph must never unmount the column — the fallback
  // flips this state and the monogram plate takes the mat instead
  const [failedImgId, setFailedImgId] = useState<string | null>(null);

  if (!call) return null;
  const { lot, signal } = call;
  const meter = confidenceMeter(signal!.confidence);
  const saved = isSaved ? isSaved(lot.id) : false;
  const imgOk = !!lot.imageUrl && failedImgId !== lot.id;
  const makerName = makerLineOf(lot).name;
  const monogram = (makerName.trim() || craftTitle(lot.title, lot.auctionHouse)).charAt(0).toUpperCase();
  const saleDay = trueSaleDay(lot) || lot.saleDate;
  // CLOSING-TIME SALIENCE — a call that closes today/tonight names the urgency
  // instead of a bare date. Same LOCAL-day arithmetic daysWord uses; the call
  // is already gated ACTIONABLE (pickCall drops closed lots), so ≤0 means it
  // hammers today. "tonight" when the house's own close time is this evening.
  const closeD = daysUntil(saleDay);
  const closesTonight = !!lot.saleDateTime && new Date(lot.saleDateTime).getHours() >= 17;
  const closingWord = closeD != null && closeD <= 0 ? (closesTonight ? 'closes tonight' : 'closes today') : null;
  const caption = `${lot.lotNumber ? `Lot ${lot.lotNumber} · ` : ''}${lot.auctionHouse} · ${closingWord ? closingWord : `hammers ${formatDate(saleDay)}`}`;
  // ONE LOT, ONE NUMBER (r8): every figure on the plate is lib/lot-face's —
  // the same objects the comps modal, the lot page and the ledger print.
  // (The plate used to rebuild a comps median from estMid × (1 + pct) when
  // the signal carried none — a number the engine never made.)
  const face = lotFace(lot);
  const compsHammer = compsAtHammerUsd(lot);
  const gapText = face.call ? face.call.text : signalMagnitude(signal!.label, signal!.pct);
  const gapSub = face.call?.derivation ?? 'comps over ask';
  const leaders = (
    <>
      {/* a FLAG is read against the estimate — the Ask row prints that, not
          the live bid (formatEstimate's bid form on a one-sided estimate
          printed "$200 bid" over a 4.0× read against the $300 estimate) */}
      <LeaderRow k="Ask" v={lot.estimateLow || lot.estimateHigh ? `${estimateOnly(lot)} est.` : formatEstimate(lot)} />
      {/* (Nov 30, D2) the comps figure beside a call is the one the call was computed on — the pool's median at the hammer */}
      <LeaderRow k="Comps" v={compsHammer != null ? fmtFace(compsHammer) : face.comps ? face.comps.text : '—'} sub={compsHammer != null ? 'at the hammer' : face.comps ? `all-in · ${face.comps.sub}` : undefined} />
      <LeaderRow k="The gap" v={gapText} up sub={gapSub} />
      {face.value && (
        <LeaderRow k={FACE_LABEL.value} v={face.value.text} sub={`${FACE_LABEL.valueSub} · ${FACE_LABEL.range} ${face.value.range}`} />
      )}
    </>
  );

  const saveBtn = onToggleSave && (
    <button
      className="ray-save-btn"
      onClick={e => { e.preventDefault(); e.stopPropagation(); onToggleSave(lot.id, lot); if (saved) toast('Removed from your desk'); else toast('Watching', '/profile', 'View on your desk'); }}
      aria-label={saved ? 'Watching — stop watching this lot' : 'Watch this lot'}
      aria-pressed={saved}
      data-lx-tip={saved ? 'Watching' : 'Watch'}
      data-lx-tip-side="left"
      // position/zIndex: on the full-density plate the button must ride ABOVE
      // the stretched /value link overlay (a sibling, never a descendant —
      // button-inside-link is invalid interactive nesting)
      style={{ position: 'relative', zIndex: 2, width: 44, height: 44, margin: '-14px -12px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'none', border: 'none', borderRadius: 'var(--r-pill)', cursor: 'pointer', padding: 0 }}
    >
      <span style={{ width: 30, height: 30, display: 'flex', alignItems: 'center', justifyContent: 'center', background: saved ? 'var(--color-fg)' : 'var(--color-bg-elevated)', borderRadius: 'var(--r-pill)' }}>
        <svg width="10" height="12" viewBox="0 0 12 14" fill="none" aria-hidden="true">
          <path d="M1 1.5C1 1.22386 1.22386 1 1.5 1H10.5C10.7761 1 11 1.22386 11 1.5V12.5C11 12.6894 10.8862 12.8625 10.7096 12.9472C10.533 13.0319 10.3239 13.0136 10.1646 12.8994L6 9.91421L1.83541 12.8994C1.67614 13.0136 1.46698 13.0319 1.29037 12.9472C1.11377 12.8625 1 12.6894 1 12.5V1.5Z" fill={saved ? 'var(--color-bg)' : 'var(--color-text-faint)'} />
        </svg>
      </span>
    </button>
  );

  // COMPACT — /value's call hero: same pickCall, same numbers, one component.
  // The photograph rides an elevated mat beside the certificate (right column
  // ≥900px, above the leaders on a phone); a hotlink-blocked house drops the
  // mat and the plate reflows to the single text column — never an empty frame.
  if (density === 'compact') {
    return (
      <div className="glass lit lectr-cp lectr-cp-compact">
        <style dangerouslySetInnerHTML={{ __html: CALLPLATE_CSS }} />
        <div className="ray-panel-k lectr-cp-head" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span>Today&rsquo;s call · best odds, deepest gap</span>
          {saveBtn}
        </div>
        <div className={`lectr-cpc-grid${imgOk ? '' : ' lectr-cpc-noimg'}`}>
          <div className="lectr-cpc-main">
            <div className="ray-call-artist">{makerName}</div>
            <div className="ray-call-title">{craftTitle(lot.title, lot.auctionHouse)}</div>
            {band && <div className="lectr-cp-band">{band}</div>}
            <div className="lectr-cp-leaders">
              {leaders}
              <LeaderRow k="Confidence">
                <span className="lectr-cp-dots" aria-hidden>{meter.dots}</span>{meter.word}
              </LeaderRow>
              <LeaderRow k={closingWord ? 'Closing' : 'Hammers'} sub={lot.auctionHouse}>
                {closingWord
                  ? <span style={{ color: 'var(--color-fg)', fontWeight: 600 }}>
                      {closingWord}
                      {lot.saleDateTime && <> · <CloseClock iso={lot.saleDateTime} windowHours={24} /></>}
                    </span>
                  : `${formatDate(saleDay)} · ${daysWord(saleDay)}`}
              </LeaderRow>
            </div>
            <div className="ray-call-ctas" style={{ marginTop: 16 }}>
              {onSeeComps ? (
                <button className="ray-call-btn ray-call-btn-primary" onClick={() => onSeeComps(lot)}>
                  See the comps
                </button>
              ) : (
                <Link className="ray-call-btn ray-call-btn-primary" href="/value">See how we called it</Link>
              )}
              {/* the in-app certificate before the house exit — the app's transport
                  form (/lot self-canonicalizes to /lot/<id>), mirroring the modal */}
              <Link className="ray-call-btn ray-call-btn-quiet" href={`/lot?id=${encodeURIComponent(lot.id)}`}>
                Open the lot page <Flick size={10} style={{ marginLeft: 5 }} />
              </Link>
              {/* scheme-allowlisted (safe-href) — a faulted URL drops the house
                  exit; the lot-page CTA above still carries the journey */}
              {safeHref(lot.url) && (
                <a className="ray-call-btn ray-call-btn-quiet" href={safeHref(lot.url)} target="_blank" rel="noopener noreferrer">
                  {lot.auctionHouse ? `At ${lot.auctionHouse}` : 'At the house'} <Flick size={10} style={{ marginLeft: 5 }} />
                </a>
              )}
            </div>
          </div>
          {imgOk && (
            <div className="lectr-cpc-fig">
              <div className="lectr-cpc-mat">
                <div className="lectr-cpc-img">
                  <img
                    src={httpsImg(lot.imageUrl)}
                    alt={craftTitle(lot.title, lot.auctionHouse)}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={() => setFailedImgId(lot.id)}
                    // cache hits never fire onError — complete with zero
                    // naturalWidth at attach is a cached failure
                    ref={el => { if (el && el.complete && el.naturalWidth === 0) setFailedImgId(lot.id); }}
                  />
                </div>
                <div className="lectr-cpc-cap">{caption}</div>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    // LotCard's stretched-action pattern: the panel is a positioned <div>,
    // the /value navigation is a stretched sibling <Link> overlay (z1), and
    // the save <button> floats above it (z2) — interactive controls are
    // siblings, never nested (B4-5: button-inside-link is invalid HTML and
    // undefined for keyboard/AT).
    <div className={`ray-board-panel ray-deckcall lectr-cp${imgOk ? '' : ' lectr-cp-noimg'}`} style={{ position: 'relative' }}>
      <Link
        href="/value"
        aria-label="Today's call — see how we called it"
        style={{ position: 'absolute', inset: 0, zIndex: 1, borderRadius: 'inherit' }}
      />
      <style dangerouslySetInnerHTML={{ __html: CALLPLATE_CSS }} />
      <div className="lectr-cp-body">
        <div className="ray-panel-k lectr-cp-head" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span>Today&rsquo;s call · best odds, deepest gap</span>
          {saveBtn}
        </div>

        {/* the plate: photograph on the elevated mat — or, when the house
            blocks the hotlink, the maker's monogram on the same ground */}
        <div className="lectr-cp-fig">
          <div className="ray-plate-mat">
            {imgOk ? (
              <div className="ray-plate-img">
                <img
                  src={httpsImg(lot.imageUrl)}
                  alt={craftTitle(lot.title, lot.auctionHouse)}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  onError={() => setFailedImgId(lot.id)}
                  // cache hits never fire onError — complete with zero
                  // naturalWidth at attach is a cached failure
                  ref={el => { if (el && el.complete && el.naturalWidth === 0) setFailedImgId(lot.id); }}
                />
              </div>
            ) : (
              <div className="ray-plate-img lectr-cp-mono">
                <span className="lectr-cp-monorules" aria-hidden />
                <span className="lectr-cp-monoglyph">{monogram}</span>
              </div>
            )}
            <div className="ray-plate-cap">{caption}</div>
          </div>
        </div>

        {/* the certificate */}
        <div className="lectr-cp-cert">
          <div className="ray-deckcall-maker">{makerName}</div>
          <div className="ray-deckcall-title">{craftTitle(lot.title, lot.auctionHouse)}</div>

          {/* wide plate: the call as dotted-leader rows */}
          <div className="lectr-cp-leaders">
            {leaders}
            <LeaderRow k="Confidence">
              <span className="lectr-cp-dots" aria-hidden>{meter.dots}</span>{meter.word}
            </LeaderRow>
            <LeaderRow k={closingWord ? 'Closing' : 'Hammers'}>
              {closingWord
                ? <span style={{ color: 'var(--color-fg)', fontWeight: 600 }}>{closingWord}</span>
                : `${formatDate(saleDay)} · ${daysWord(saleDay)}`}
            </LeaderRow>
          </div>

          {/* stacked plate (mobile + rail): the current lines, untouched */}
          <div className="lectr-cp-est" style={{ fontSize: 12.5, color: 'var(--color-text-muted)', marginTop: 4 }}>{formatEstimate(lot)}</div>
          <div className="ray-sigrow" data-tone="up" style={{ marginTop: 9 }}>
            <span className="ray-sigrow-pct" style={{ fontSize: 26 }}>{gapText}</span>
            <span className="ray-sigrow-ctx">
              {face.call?.derivation ?? 'comps over ask'} · {face.comps ? face.comps.sub : `${signal!.basis} sales`}
              <span className="ray-sigrow-dots" title={`${meter.word} confidence`}>{meter.dots}</span>
            </span>
          </div>

          <div className="ray-deckcall-cta">See how we called it <Flick size={13} /></div>
          <img
            src="/brand/lectr-ink-nav.png"
            alt=""
            style={{ height: 18, width: 'auto', opacity: 0.55, display: 'block', marginLeft: 'auto', marginTop: 10 }}
          />
        </div>
      </div>
    </div>
  );
}

/* ── the colophon ───────────────────────────────────────────────────── */
/**
 * THE FLOOR AT CLOSE — the footer is the identity's closing statement. The
 * sign gets its one display-scale moment: the mark writes itself in its own
 * light when the reader arrives, over the provenance the whole product
 * stands on. One gesture, then quiet.
 */
/** The colophon self-serves its provenance so the facts print on EVERY page,
 *  not only the ones that thread props — but through the shared book module,
 *  so it can never disagree with the figure in the body copy above it. */
function useColophonMeta(): { lots: number; lastCrawl: string; houses: number } | null {
  // always read: the HOUSE count has exactly one source (meta.json sources via
  // book.ts) — pages used to pass their own (a hardcoded 7 on /ref vs 18
  // elsewhere). One fetch per session, module-cached, so this costs nothing.
  const totals = useBookTotals();
  return totals ? { lots: totals.totalLots, lastCrawl: totals.lastCrawl, houses: totals.sources } : null;
}

/* NORTH STAR FOOTER (docs/NORTHSTAR_UI.md) — the ink vault flattens onto the
   page ground: ONE top hairline, the thesis restated in light-weight Inter
   (authority through lightness), and the machined channels re-set as the
   plain multi-column list grammar — gray column labels over ink links.
   Injected after globals so equal-specificity rules win by order; the
   light-mode `inherit` resets unwind the vault's porcelain-on-dark token
   flips so the footer reads in page ink in both modes. The colophon stamp,
   the mono spec line (instrument register) and the one butter Starling
   channel all stay. */
const NS_CLOSE_CSS = `
.ray-close { background: none; border-top: 1px solid var(--hairline); }
.ray-close-in { padding-block: 72px 36px; }
/* (Nov 30) ONE grid, no dead half: the thesis holds the left column, then
   three equal columns — markets, the product, and the ledger of what is on
   file. The two-column list left about 40% of the footer's width empty. */
.ray-close-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(0, 3fr);
  gap: 40px 56px;
  align-items: start;
}
.ray-close-thesis {
  margin: 0;
  font-family: var(--font-sans), sans-serif;
  font-size: clamp(26px, 1.5vw + 14px, 36px);
  font-weight: 330;
  letter-spacing: -0.02em;
  line-height: 1.12;
  color: var(--color-fg);
  max-width: 13ch;
  text-wrap: balance;
}
.ray-close-lines {
  margin-top: 6px;
  border-top: none;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 32px 40px;
}
.ray-close-line { display: block; min-height: 0; border-bottom: none; padding: 0; min-width: 0; }
.ray-close-line-k {
  font-family: var(--font-sans), sans-serif;
  font-size: var(--t-label, 13px);
  font-weight: 400;
  letter-spacing: 0;
  text-transform: none;
  color: var(--color-text-muted);
  display: block;
  padding: 0 0 8px;
}
.ray-close-line-links { display: flex; flex-direction: column; align-items: flex-start; column-gap: 0; }
.ray-close-line-links a {
  display: inline-flex; align-items: center; min-height: 32px; padding: 0;
  font-size: 14.5px; font-weight: 400; letter-spacing: 0; color: var(--color-fg);
}
.ray-close-line-links a:hover { color: var(--color-text-secondary); text-decoration-color: var(--color-border-mid); }
.ray-close-line-links a:focus-visible, .ray-close-facts a:focus-visible { outline: 2px solid var(--color-fg); outline-offset: 2px; border-radius: 4px; }
/* the ledger: label left, figure right, a dotted rule between rows */
.ray-close-facts { margin: 0; padding: 0; display: flex; flex-direction: column; }
.ray-close-facts > div {
  display: flex; align-items: baseline; justify-content: space-between; gap: 12px;
  min-height: 32px; padding: 6px 0; border-bottom: 1px dotted var(--color-border-mid);
}
.ray-close-facts > div:last-child { border-bottom: none; }
.ray-close-facts > .ray-close-fact-wide { flex-direction: column; align-items: flex-start; gap: 2px; }
.ray-close-fact-wide dd { text-align: left; }
.ray-close-facts dt { font-size: 14px; color: var(--color-text-muted); white-space: nowrap; }
.ray-close-facts dd {
  margin: 0; min-width: 0; text-align: right;
  font-family: var(--font-mono), monospace; font-size: 13px; font-variant-numeric: tabular-nums; color: var(--color-fg);
}
.ray-close-facts dd small { display: block; margin-top: 2px; font-family: var(--font-sans), sans-serif; font-size: 12.5px; color: var(--color-text-muted); }
.ray-close-facts a { color: inherit; text-decoration: underline; text-decoration-color: var(--color-border-mid); text-underline-offset: 3px; }
.ray-close-facts a:hover { text-decoration-color: var(--color-fg); }
.ray-close-facts .up { color: var(--color-up); font-weight: 500; }
.ray-close-facts .down { color: var(--color-down-text, var(--color-down)); font-weight: 500; }
.ray-close-base { margin-top: 56px; padding-top: 0; color: var(--color-text-faint); font-size: 12.5px; flex-wrap: wrap; gap: 12px 24px; }
.ray-close-stamp { flex-wrap: wrap; row-gap: 10px; }
.ray-close-theme {
  display: inline-flex; align-items: center; gap: 8px; min-height: 36px; padding: 0 13px;
  border: 1px solid var(--color-border-mid); border-radius: 999px; background: transparent;
  color: var(--color-text-secondary); font-family: inherit; font-size: 12.5px; line-height: 1; white-space: nowrap; cursor: pointer;
  transition: background 150ms ease, color 150ms ease;
}
.ray-close-theme:hover { background: var(--color-hover-item); color: var(--color-fg); }
.ray-close-theme:active { transform: scale(0.98); }
.ray-close-theme:focus-visible { outline: 2px solid var(--color-fg); outline-offset: 2px; }
.ray-close-theme i { font-style: normal; color: var(--color-text-muted); }
@media (max-width: 720px) { .ray-close-theme { min-height: 44px; padding: 0 16px; font-size: 13.5px; } }
@media (max-width: 980px) {
  .ray-close-grid { grid-template-columns: minmax(0, 1fr); gap: 32px; }
  .ray-close-thesis { max-width: 20ch; }
  .ray-close-lines { margin-top: 0; }
}
@media (max-width: 720px) {
  /* THE PHONE FOOTER (Nov 30): the tab bar and its More sheet carry the
     rooms, so the footer is the thesis, the markets on one wrapping line,
     and the ledger of what is on file as a two-column grid. One screen's
     third, not a screen and a half. */
  .ray-close-in { padding-block: 32px 20px; }
  .ray-close-grid { gap: 20px; }
  .ray-close-lines { grid-template-columns: minmax(0, 1fr); gap: 18px; }
  .ray-close-desk { display: none; }
  .ray-close-line-k { padding-bottom: 2px; }
  .ray-close-line-links { flex-direction: row; flex-wrap: wrap; column-gap: 18px; }
  .ray-close-line-links a { min-height: 36px; font-size: 14.5px; }
  /* one ruled column: label left, figure right (two columns left an odd third fact beside an empty cell) */
  .ray-close-facts > div { min-height: 40px; border-bottom: none; border-top: 1px solid var(--hairline); }
  .ray-close-facts dd a { font-family: var(--font-sans), sans-serif; font-size: 13.5px; }
  .ray-close-base { margin-top: 18px; gap: 6px; }
  .ray-close-method span + span { display: none; }
}
html[data-lectr-light] .ray-close {
  background: none;
  border-top-color: var(--hairline);
  --color-fg: inherit;
  --color-text-secondary: inherit;
  --color-text-muted: inherit;
  --color-text-faint: inherit;
  --hairline: inherit;
  --color-border: inherit;
  --color-border-mid: inherit;
  --lw-06: inherit;
  --lw-10: inherit;
  --color-butter: inherit;
  --color-butter-text: inherit;
  --color-hover-item: inherit;
}
html[data-lectr-light] .ray-close .ray-close-thesis { color: var(--color-fg); }
`;

const SPEC_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function specDate(iso: string): string | null {
  const t = new Date(iso);
  if (isNaN(t.getTime())) return null;
  return `${SPEC_MONTHS[t.getUTCMonth()]} ${t.getUTCDate()}`;
}

/**
 * Colophon — THE MAKER'S PLATE (Aug 2026 redesign; "HIGH HIGH end").
 *
 * The footer as one engraved object: the thesis set once at monument scale
 * (the site's ONE earned Fraunces display moment), the provenance CUT beneath
 * it as an engraved mono spec line — the corpus facts finally printed, with
 * the record as the line's own citation — then the links flattened into
 * labeled machined channels, and the signature reduced from billboard to
 * maker's stamp: small, bottom-left, signed after the work. Chosen from a
 * three-concept exploration (plate / floor-closes / colophon-page); the
 * tape's figure-over-word ink and the earned mint delta grafted in.
 *
 * Butter appears exactly once — the Starling channel (the one outbound
 * product link). The footer carries no lamp.
 */
export function Colophon({ lotCount, houseCount, record, lastCrawl }: {
  /** corpus facts — optional; the colophon self-serves meta.json when absent */
  lotCount?: number;
  houseCount?: number;
  /** the crawl stamp — when a page already holds it (useRayData) the
      colophon prints it and never re-fetches meta.json */
  lastCrawl?: string;
  /** the backtest's flagged record — the spec line prints it when passed;
      otherwise the line ends in a quiet SEE THE RECORD citation */
  record?: { n: number; medianPerfPct: number; hammerMedianPct?: number | null } | null;
}) {
  const [inView, setInView] = useState(false);
  // (perf W13) the signature mark (~80KB of script raster: the cream PNG plus
  // its light-mode ink swap) is fetched only as the footer approaches — it
  // used to download in the first second of every page, against the slow
  // phone's first screen, for a mark that is clipped until the footer is read
  const [near, setNear] = useState(false);
  const ref = useRef<HTMLElement | null>(null);
  const meta = useColophonMeta();
  const { theme, toggleTheme } = useTheme();
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setInView(true); setNear(true); return; }
    const io = new IntersectionObserver(
      entries => { if (entries.some(e => e.isIntersecting)) { setInView(true); io.disconnect(); } },
      { threshold: 0.2 }
    );
    const pre = new IntersectionObserver(
      entries => { if (entries.some(e => e.isIntersecting)) { setNear(true); pre.disconnect(); } },
      { rootMargin: '800px 0px' }
    );
    io.observe(el);
    pre.observe(el);
    return () => { io.disconnect(); pre.disconnect(); };
  }, []);

  const lots = meta?.lots || lotCount || null;
  const crawl = lastCrawl || meta?.lastCrawl;
  // the crawl stamp is a UTC instant; the reader's own calendar day is set
  // after mount (the server's render is UTC — at 8pm in New York it read
  // tomorrow's date)
  const [localRead, setLocalRead] = useState<string | null>(null);
  useEffect(() => {
    if (!crawl) return;
    const t = new Date(crawl);
    // a date-only stamp names its own day; a full instant is read in the reader's zone
    if (!isNaN(t.getTime()) && crawl.length > 10) setLocalRead(`${SPEC_MONTHS[t.getMonth()]} ${t.getDate()}`);
  }, [crawl]);
  const read = localRead || (crawl ? specDate(crawl) : null);
  const houses = meta?.houses || houseCount || null;

  return (
    <footer className={`ray-close${inView ? ' ray-close-on' : ''}`} ref={ref}>
      <style dangerouslySetInnerHTML={{ __html: NS_CLOSE_CSS }} />
      <div className="rail ray-close-in">
        <div className="ray-close-grid">
          {/* the monument — the argument, set once, at the close */}
          <p className="ray-close-thesis">Every estimate, read against every hammer.</p>

          {/* (Nov 30) three columns: markets, the product, and the ledger of
              what is on file (the facts the mono spec line used to print) */}
          <div className="ray-close-lines">
            <div className="ray-close-line" style={{ '--row-i': 0 } as React.CSSProperties}>
              <span className="ray-close-line-k">Markets</span>
              <span className="ray-close-line-links">
                <Link href="/">Total market</Link>
                <Link href="/art">Art</Link>
                <Link href="/design">Design</Link>
                <Link href="/watches">Watches</Link>
                <Link href="/sports">Sports</Link>
                <Link href="/tcg">TCG</Link>
                <Link href="/science">Science</Link>
                <Link href="/culture">Pop Culture</Link>
              </span>
            </div>
            <div className="ray-close-line ray-close-desk" style={{ '--row-i': 1 } as React.CSSProperties}>
              <span className="ray-close-line-k">The desk</span>
              <span className="ray-close-line-links">
                <Link href="/value">Value</Link>
                <Link href="/receipts">The record</Link>
                <Link href="/makers">Makers</Link>
                <Link href="/analytics">Analytics</Link>
                <Link href="/profile">Desk</Link>
                <Link href="/about">How it works</Link>
                <Link href="/blog">Notes from the desk</Link>
              </span>
            </div>
            {/* (Nov 29) the "Partner site" row is gone: its link opened a password page for every visitor */}
            <div className="ray-close-line ray-close-ledger" style={{ '--row-i': 2 } as React.CSSProperties}>
              <span className="ray-close-line-k">On file</span>
              <dl className="ray-close-facts">
                {lots ? <div><dt>Lots on file</dt><dd>{lots.toLocaleString()}</dd></div> : null}
                {houses ? <div><dt>Houses read</dt><dd>{houses}</dd></div> : null}
                {read ? <div><dt>Last read</dt><dd>{read}</dd></div> : null}
                <div className={record && record.n > 500 ? 'ray-close-fact-wide' : undefined}>
                  <dt>The record</dt>
                  <dd>
                    {record && record.n > 500 ? (
                      // (r8) the record's lead basis (lib/record-lead): hammer first
                      <Link href="/receipts">
                        {record.hammerMedianPct != null ? (
                          <>
                            <span className={record.hammerMedianPct > 0 ? 'up' : record.hammerMedianPct < 0 ? 'down' : undefined}>{fmtSignedPct(record.hammerMedianPct)}</span> median hammer vs estimate
                            <small>flagged lots · all-in {fmtSignedPct(record.medianPerfPct)} · {record.n.toLocaleString()} replays</small>
                          </>
                        ) : (
                          <>
                            <span className={record.medianPerfPct > 0 ? 'up' : record.medianPerfPct < 0 ? 'down' : undefined}>{fmtSignedPct(record.medianPerfPct)}</span> median vs estimate, all-in
                            <small>flagged lots · {record.n.toLocaleString()} replays</small>
                          </>
                        )}
                      </Link>
                    ) : (
                      <Link href="/receipts">See the record</Link>
                    )}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </div>

        {/* the imprint — the maker signs last, small, next to the edition line */}
        <div className="ray-close-base">
          <span className="ray-close-stamp">
            {near && <img src="/brand/lectr-ink-lg.png" alt="" className="ray-close-mark" width={411} height={264} loading="lazy" decoding="async" />}
            <span suppressHydrationWarning>© {new Date().getFullYear()} lectr · auction intelligence</span>
            {/* the theme, where a desktop reader looks for it (a phone also has it in the More sheet) */}
            <button type="button" className="ray-close-theme" onClick={toggleTheme} aria-pressed={theme === 'dark'} suppressHydrationWarning>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="8" />
                <path d="M12 4a8 8 0 0 0 0 16Z" fill="currentColor" stroke="none" />
              </svg>
              Dark mode
              <i aria-hidden="true">{theme === 'dark' ? 'On' : 'Off'}</i>
            </button>
          </span>
          <span className="ray-close-method">
            <span>Comps: same maker, same form, size-banded — medians, never means.</span>
            <span>Data from public auction results.</span>
          </span>
        </div>
      </div>
    </footer>
  );
}
