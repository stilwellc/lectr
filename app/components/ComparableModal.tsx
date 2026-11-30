'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AuctionLot } from '../types';
import { marketOf } from '../constants';
import { makerLineOf, labelLineOf, drillLabelOf } from '../lib/lot-labels';
import { closeDayOf, houseColors, categoryColors, formatDate, craftTitle, httpsImg, sizedImg, cleanText } from '../utils';
import { contextComps, isSportsScienceObject, FORM_LABEL, signalMagnitude, type Form } from '../lib/comps';
import { enginePoolOf } from '../lib/engine-pool';
import { callStory, lotFace, fmtFace, liveBidUsd, medianRowId, valueSentence, FACE_LABEL, splitOtherWorks, otherWorksLabel, otherWorksCount, formNoun } from '../lib/lot-face';
import { callWords, compsAtHammerUsd, compsAllInUsd } from '../lib/call-figures';
import { FIGURES_CSS } from './lotpage-css';
import { rungView, valueRowFlags, yearsText } from '../lib/card-record';
import { latestExactSale } from '../lib/exact-sale';
import { lotHammerFromAllIn } from '../lib/premiums';
import type { SoldComp } from '../types';
import { drillRowFor, drillSlugFor } from '../lib/submarkets';
import { signedPct, dirOf } from './SubMarketDirectory';
import { loadCompEvidence, evRowsToLots } from '../lib/comp-evidence';
import { safeHref } from '../lib/safe-href';
import { useLearnVisit } from '../lib/recs-signals';
import { medianSorted } from '../lib/stats';
import { calibratedBand, bandPathOf, type BandCalibration } from '../lib/value-band';
import type { MarketData, Backtest } from '../hooks/useRayData';
import { useSoldArchive, retryArchiveLoad, useFullLots } from '../hooks/useRayData';
// One formatter, one string: the card and the modal must print the same
// estimate for the same lot (the modal's old local copy produced
// "$500–$500 EUR" where the card said "$500 est.").
import { formatEstimate } from './LotCard';
import { CopyLinkButton, dayText, saleNameWhole, marksOf, PositionBar } from './LotPage';
import Flick from './Flick';
// hotlinked photo that unmounts on failure so the monogram plate under it shows
import PlateImg from './PlateImg';
import '../northstar-pages.css';
import PriceBand from './PriceBand';

// (Nov 30 2026) THE SHEET LEADS WITH THE DECISION: the call in the one grammar, three figures (Ask, Walk-away,
// Comps at the hammer) on one bar, then the sales. Everything this block prints (the odds, the lectr value, the
// all-in walk-away, the calibration, the sub-market) is how that was measured, and sits behind the
// "How this is measured" disclosure; the one line that stays out is the exact item's last sale.
// ── LotValueBlock — the engine's under/over-valued read + the exact-item moment.
// Reads the build-time `value` stamped on upcoming lots (app/lib/value.ts). Only
// makes a claim the temporal holdout validated: a DIRECTIONAL "trading below/
// above comparable market" call (not a fabricated price), and — where a genuine
// repeat sale exists — "this exact item last sold for $Z".
// (W23) the face formatter — "last sold for $8K" sat over the same sale's
// "$8.3K" row in the list under it
const usd = fmtFace;
function LotValueBlock({ lot, allLots, market, backtest, part }: { lot: AuctionLot; allLots: AuctionLot[]; market: MarketData | null; backtest: Backtest | null; part: 'exact' | 'how' }) {
  const v = (lot as AuctionLot & { value?: NonNullable<AuctionLot['value']> }).value;
  // ×5 ESTIMATE-BAND SANITY (mirrors scripts/build-upcoming.ts): a compRatio
  // outside [1/5, 5] is a data fault the build killed at the source — never
  // resurrect the directional call here.
  const evSane = !v || v.compRatio == null || (v.compRatio <= 5 && v.compRatio >= 1 / 5);
  const dir = v && evSane ? v.signal : null;
  const under = dir && dir.label === 'below comparable market';
  const over = dir && dir.label === 'above comparable market';
  const exactLot = v?.exact ? allLots.find(l => l.id === v.exact!.id) : null;
  // (r9, QA4 B3) the LATEST sale of the same model in the engine's pool, not
  // the first-matched one (lib/exact-sale; the engine picks it too from r9);
  // null = the title names no single identity in the pool — no claim
  const exact = useMemo(() => {
    if (!v?.exact || !exactLot) return null;
    const ids = new Set(v.poolIds || []);
    return latestExactSale(v.exact, exactLot, allLots.filter(l => ids.has(l.id)));
  }, [v, exactLot, allLots]);
  const face = lotFace(lot);
  // A2-5: a Today's-Call lot can carry the crawl-stamped `signal` without the
  // build's `value` stamp — the SAME engine statistic, measured pre-outcome.
  // The directional line, the calibration disclosure and the sub-market link
  // must not vanish with the stamp: fall back to `signal` where honest.
  const sig = !v && lot.status === 'upcoming' ? lot.signal : null;
  const confidence = v?.confidence ?? sig?.confidence ?? null;
  const drow = drillRowFor(lot, market);
  const dslug = drillSlugFor(lot);
  // the band served lots now wear is calibration.valueBand[path][tier] (Sep 2026;
  // keyed .e/.n first — app/lib/value-band.ts); band on older data
  const calBand = confidence ? calibratedBand(backtest?.calibration as BandCalibration | undefined, confidence, bandPathOf(lot), marketOf(lot.artist)) : null;
  if (part === 'exact') {
    return v && exact ? (
      <p className="cm-exact">
        {exact.cls === 'physicalMatch' ? 'This exact item' : 'This model'} last sold for{' '}
        <b>{usd(exact.realizedUsd)}</b>{' '}
        <span>· {formatDate(exact.saleDate, { month: 'short', year: 'numeric' })}</span>
      </p>
    ) : null;
  }
  const allIn = compsAllInUsd(lot);
  if (!v && !sig && !calBand && !(drow && dslug)) return null;
  return (
    <details className="cm-how">
      <summary>How this is measured</summary>
      <div className="ray-lv cm-how-body">
      {v && dir && (
        <div style={{ fontSize: 13.5 }}>
          {/* the lamp: green only for a real below-market call; 'above' is
              a buyer's caution, not a down market — ink, never red */}
          <span style={{ color: under ? 'var(--color-up)' : over ? 'var(--color-fg)' : 'var(--color-text-secondary)', fontWeight: 500 }}>
            {under ? 'Trading below' : over ? 'Trading above' : 'At'} comparable market
          </span>
          {/* (Oct 6 2026, wave 3) the beat rate prints only on a below call
              with calibrated odds — on above / at reads it is not the rate
              the sentence claims (suppressed, not reworded) */}
          <span style={{ color: 'var(--color-text-muted)' }}>{under && dir.beatRatePct > 0 ? ` · comparable sales carry a ${dir.beatRatePct}% rate of beating estimates like this` : over && dir.beatRatePct > 0 ? ` · only ${dir.beatRatePct}% of lots priced like this beat their estimate` : ''} · {v.n} sales</span>
        </div>
      )}
      {/* no value stamp, but the crawl-stamped card signal exists — the same
          comps-median-vs-ask read the card and the /value ledger print */}
      {!dir && sig && (
        <div style={{ fontSize: 13.5 }}>
          <span style={{ color: sig.label === 'Below Market' ? 'var(--color-up)' : 'var(--color-fg)', fontWeight: 500 }}>
            Trading {sig.label === 'Below Market' ? 'below' : 'above'} comparable market
          </span>
          <span style={{ color: 'var(--color-text-muted)' }}>
            {' '}· {callWords(sig.label, sig.pct)}{sig.basis ? ` · ${sig.basis} sales` : ''}
          </span>
        </div>
      )}
      {v && !dir && v.estimateUsd != null && face.value && (
        <div style={{ fontSize: 13.5 }}>
          {/* (r8) lot-face's value — the plate's, the lot page's, the stats
              strip's: expected hammer + likely range, one format */}
          <span style={{ color: 'var(--color-fg)', fontWeight: 500 }}>
            {valueSentence(face.value)}
          </span>
          {/* card-comp value: a point estimate from same-card / same-player sales
              (build-market §3), so it reads "from N same-card sales" not a band */}
          <span style={{ color: 'var(--color-text-muted)' }}> · {v.confidence} confidence · {face.card?.basis ?? `from ${v.n} comparable sales`}{v.vsBid ? ` · bid ${v.vsBid.pct >= 0 ? '+' : ''}${v.vsBid.pct}% vs comps` : ''}</span>
        </div>
      )}
      {/* (r9, QA4 B2) the lot page's max bid and same-card record, from the
          same lot-face — the modal and the page print one card value.
          (W23) a directional call shows its max bid too: the walk-away is
          the decision, and the lot page's read cell prints it — the modal
          showed "+84% below market" over a $12K bid and no number to stop at */}
      {v && face.value && lot.status === 'upcoming' && (face.maxBid || (face.card && face.card.n > 0)) && (
        <div style={{ fontSize: 13.5, marginTop: 4, color: 'var(--color-text-muted)' }}>
          {face.maxBid && (
            // (Nov 30) one name for it, the lot page's: the walk-away
            <span>Walk-away <b style={{ color: 'var(--color-fg)', fontWeight: 500 }}>{face.maxBid.text}</b> · the most lectr would bid · {fmtFace(face.maxBid.allIn)} all-in</span>
          )}
          {face.maxBid && face.card && face.card.n > 0 && ' · '}
          {face.card && face.card.n > 0 && (
            <span>This card <b style={{ color: 'var(--color-fg)', fontWeight: 500 }}>{face.card.text ?? '—'}</b> · {face.card.sub}</span>
          )}
        </div>
      )}

      {/* the comps median as buyers paid it: here only, and labelled all-in */}
      {allIn != null && face.comps && (
        <div style={{ fontSize: 13.5, marginTop: 4, color: 'var(--color-text-muted)' }}>
          {FACE_LABEL.comps}, all-in <b style={{ color: 'var(--color-fg)', fontWeight: 500 }}>{fmtFace(allIn)}</b> · {face.comps.listSub} · premium included
        </div>
      )}
      {/* #13 · CALIBRATION PROOF at the decision point: the honest conformal
          coverage for this confidence tier — how tightly calls like this have
          landed against lectr's own value across the full replay. Never a
          promise; a measured band. */}
      {calBand && confidence && (() => {
        // any confidence-tiered read, not only directional flags — and not
        // only value-stamped lots (the signal's tier is the same tier).
        // COVERAGE BASIS: bandCoverage is in-sample by construction; the
        // engine's bandCoverageOOS (held-out) wins where it exists, and the
        // figure always names its basis — never a bare "70% of the time".
        const cal = backtest?.calibration as unknown as {
          bandCoverage?: Record<string, number | null>;
          bandCoverageOOS?: Record<string, number | null>;
          n?: number;
        } | undefined;
        const oos = cal?.bandCoverageOOS?.[confidence];
        const ins = cal?.bandCoverage?.[confidence];
        const cov = oos != null ? { pct: oos, basis: 'out-of-sample' } : ins != null ? { pct: ins, basis: 'in-sample' } : null;
        return (
          <div style={{ fontSize: 12, color: 'var(--color-text-faint)', marginTop: 6 }}>
            Calibration · {confidence}-confidence reads have landed within{' '}
            <b style={{ color: 'var(--color-text-muted)', fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>{calBand.lo.toFixed(2)}×–{calBand.hi.toFixed(2)}×</b>{' '}
            of lectr&rsquo;s value{cov ? `, ${cov.pct}% of the time (${cov.basis})` : ' — coverage not yet measured'}{cal?.n != null ? ` · n ${cal.n.toLocaleString()}` : ''}
          </div>
        );
      })()}

      {/* #16 · SUB-MARKET CONTEXT: where this lot trades, and how that market
          is moving — the flagship taxonomy read, at the bid-decision moment. */}
      {(() => {
        if (!drow || !dslug) return null;
        const pct = drow.readType === 'index' && drow.index ? drow.index.changePct
          : drow.readType === 'demand' ? drow.demandNow : null;
        // SIGNED-SIGNAL LAW: the glyph and the ink agree; a rounded 0 is
        // flat — no sign, no color (a real measured market delta only)
        const d = pct == null ? undefined : dirOf(pct);
        const tone = d === 'up' ? 'var(--color-up)' : d === 'down' ? 'var(--color-down-text)' : 'var(--color-text-muted)';
        return (
          <div style={{ fontSize: 12, marginTop: 6 }}>
            <a href={`/sub/${dslug.slug.replace(':', '/')}`} style={{ color: 'var(--color-text-muted)', textDecoration: 'none' }}>
              Sub-market · <b style={{ color: 'var(--color-fg)', fontWeight: 500 }}>{drillLabelOf(drow.slug, drow.label)}</b>
              {pct != null && drow.readType === 'index' && drow.index && (
                <> · <span style={{ color: tone, fontFamily: 'var(--font-mono), monospace' }}>{signedPct(pct)}</span> {drow.index.horizon} verified</>
              )}
              {pct != null && drow.readType === 'demand' && (
                <> · <span style={{ color: tone, fontFamily: 'var(--font-mono), monospace' }}>{signedPct(pct)}</span> vs estimate</>
              )}
              {' '}<Flick size={9} />
            </a>
          </div>
        );
      })()}
      </div>
    </details>
  );
}

// ── CardCompsBlock — the same-card / same-player evidence behind a bid-only
// card's simulated value (build-market §3). The exact-card sale history and the
// grade ladder ride on the lot itself (lot.cardComps) — no archive fetch — so
// the reader can see WHAT the value was built from. The value.poolIds (the
// exact sale ids used) are stamped in the data and inspectable there; here we
// render the human-readable same-card sales the join produced.
function CardCompsBlock({ lot }: { lot: AuctionLot }) {
  const cc = (lot as AuctionLot & { cardComps?: NonNullable<AuctionLot['cardComps']> }).cardComps;
  const v = (lot as AuctionLot & { value?: NonNullable<AuctionLot['value']> }).value;
  if (!v || v.basis !== 'card-comp' || !cc) return null;
  const sales = (cc.lastSales || []).filter(s => s.p > 0);
  const ladder = cc.gradeLadder || [];
  if (!sales.length && !ladder.length) return null;
  // (W17) the rows the value read, marked; the rungs dated; all-in vs hammer said
  const used = valueRowFlags(lot, sales);
  const card = lotFace(lot).card;
  return (
    <div style={{ margin: '4px 0 2px' }}>
      {sales.length > 0 && (
        <div style={{ marginBottom: ladder.length ? 10 : 0 }}>
          <div style={{ fontSize: 12, letterSpacing: '-0.01em', color: 'var(--color-text-muted)', fontWeight: 500, marginBottom: 6 }}>
            This exact card — latest sales, all-in{card?.head ? <span style={{ color: 'var(--color-text-faint)', fontWeight: 400 }}> · {card.head}</span> : null}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {sales.map((s, i) => (
              <div key={i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: 'var(--color-text-secondary)' }}>
                <span style={{ color: 'var(--color-text-faint)' }}>{s.d ? formatDate(s.d, { month: 'short', year: 'numeric' }) : '—'}{used[i] ? ' · in the last year · in the value' : ''}</span>
                <span style={{ color: 'var(--color-fg)', fontWeight: 500 }}>{fmtFace(s.p)}</span>
              </div>
            ))}
          </div>
          {card?.window === 'year' && card.allTime && card.n < cc.n && (
            <div style={{ fontSize: 12, color: 'var(--color-text-faint)', marginTop: 4 }}>All-time: {card.allTime}</div>
          )}
          {card?.note && (
            <div style={{ fontSize: 12, color: 'var(--color-text-faint)', marginTop: 4 }}>{card.note}</div>
          )}
        </div>
      )}
      {ladder.length > 0 && (
        <div>
          <div style={{ fontSize: 12, letterSpacing: '-0.01em', color: 'var(--color-text-muted)', fontWeight: 500, marginBottom: 6 }}>
            Grade ladder — same card, by grade{ladder.some(r => typeof r.rn === 'number') ? ' · last-year median where it sold, else all-time' : ' · all-time medians'}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {ladder.map((r, i) => {
              const rv = rungView(r, fmtFace);
              return (
                <span key={i} title={rv.meta} style={{ fontSize: 12.5, color: 'var(--color-text-secondary)', border: '1px solid var(--hairline)', borderRadius: 6, padding: '3px 8px' }}>
                  {r.g} <b style={{ color: 'var(--color-fg)', fontWeight: 500 }}>{fmtFace(rv.price)}</b>
                  <span style={{ color: 'var(--color-text-faint)' }}> · {rv.basis === 'year' ? `${r.rn} in 12 mo` : `${r.n}${typeof r.rn === 'number' && r.y0 != null ? ` in ${yearsText(r.y0, r.y1 ?? r.y0)}` : ' all-time'}`}</span>
                </span>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// (W27) PriceBand moved to ./PriceBand (the /value desk draws it without
// shipping this modal); re-exported for importers that read it from here
export { PriceBand };

/**
 * ArchiveLoader — the phase-3 sold-archive is the 10MB tier, and `useSoldArchive`
 * fetches on mount (by contract). Hooks can't be called conditionally, so we
 * isolate the trigger in a child that the modal renders ONLY for sports/science
 * object lots. Art/watch/design modals never mount this, never pay the 10MB.
 * Renders nothing; reports the merged corpus + load flag up via a callback.
 */
function ArchiveLoader({ onState }: { onState: (s: { allLotsWithArchive: AuctionLot[]; archiveLoaded: boolean; archiveError: boolean }) => void }) {
  const { allLotsWithArchive, archiveLoaded, archiveError } = useSoldArchive();
  useEffect(() => {
    onState({ allLotsWithArchive, archiveLoaded, archiveError });
  }, [allLotsWithArchive, archiveLoaded, archiveError, onState]);
  return null;
}

export default function ComparableModal({
  lot,
  allLots,
  onClose,
  saved = false,
  onToggleSave,
}: {
  lot: AuctionLot;
  allLots: AuctionLot[];
  onClose: () => void;
  saved?: boolean;
  // the full lot rides along (account.tsx toggle(lotId, lot)): without it the
  // watchlist entry saves bare AND a signed-out save dies after the OAuth
  // round-trip (the lectr-pending-save stash only writes `if (lot)`).
  onToggleSave?: (lotId: string, lot?: AuctionLot) => void;
}) {
  const router = useRouter();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  // on-device memory (app/lib/recs-signals): opening comps leans "Lots you
  // may like" toward this lot's kind — never sent anywhere
  useLearnVisit('comps', lot.id, () => ({ lot }));

  // Opening comps is a full-corpus interaction: the sold pool the modal maps
  // (poolIds → allLots) lives in the phase-2 history. On the lean home lander
  // that isn't loaded yet, so kick it here — idempotent, and pages that already
  // mount useFullLots() are unaffected. The frozen call still renders instantly
  // from lot.value; the comparable-sales rows fill in as the corpus lands.
  // fullLoaded/fullError gate the CLIENT-computed read below: a "0 comparable
  // sales (no call)" verdict must never print against a still-loading corpus.
  const { fullLoaded, fullError, market, backtest } = useFullLots();

  // Bottom-sheet drag (under 900px): the handle tracks the finger, and a
  // decisive pull down dismisses — the native sheet gesture.
  const touchStartY = useRef<number | null>(null);
  const [dragY, setDragY] = useState(0);
  const onHandleTouchStart = (e: React.TouchEvent) => {
    touchStartY.current = e.touches[0].clientY;
  };
  const onHandleTouchMove = (e: React.TouchEvent) => {
    if (touchStartY.current === null) return;
    const dy = e.touches[0].clientY - touchStartY.current;
    setDragY(Math.max(0, dy));
  };
  const onHandleTouchEnd = () => {
    if (dragY > 80) onClose();
    else setDragY(0);
    touchStartY.current = null;
  };

  // Close on Escape
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  // Focus management: move focus into the dialog on open, trap Tab inside
  // the panel, and restore focus to the triggering element on close.
  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    // preventScroll (r7, QA2 Q14): the panel is mid-entrance (translated)
    // when it takes focus, and a plain focus() scrolled the PAGE under the
    // overlay to "reveal" it — the feed jumped ~1,300px, and Back from the
    // lot page then restored that jumped position
    closeBtnRef.current?.focus({ preventScroll: true });

    const trapTab = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !panelRef.current) return;
      const focusables = Array.from(
        panelRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      const inside = active instanceof Node && panelRef.current.contains(active);
      if (e.shiftKey) {
        if (active === first || !inside) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !inside) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', trapTab);
    return () => {
      window.removeEventListener('keydown', trapTab);
      previouslyFocused?.focus({ preventScroll: true });
    };
  }, []);

  // Lock body scroll — restore the PRIOR value (not ''), so stacked overlays
  // don't leave the page scrollable when the inner one closes.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  // ONE LOT, ONE NUMBER: the card signal is stamped from the BACKTESTED engine
  // (lot.value) at build time — so when the engine made the call, the modal
  // renders the ENGINE's numbers (same median, same pct, poolIds resolved to
  // rows). An engine-declined lot gets NO call (Oct 6 2026, wave 3: the
  // client signalWithPool fallback is gone); 'at comparable market' means the
  // engine looked and called it fair — no call, no client second-guessing.
  const called = useMemo(() => {
    const ev = (lot as AuctionLot & { value?: { signal?: { label: string } | null; compRatio?: number | null; flagRatio?: number | null; compValueUsd?: number; n?: number; confidence?: string; poolIds?: string[] } | null }).value;
    // ×5 ESTIMATE-BAND SANITY (mirrors scripts/build-upcoming.ts): a compRatio
    // outside [1/5, 5] is a data fault the build killed at the source — the
    // modal must never resurrect it. Treat it as no engine call and fall
    // through to the uncalled-lot path.
    const evSane = !ev || ev.compRatio == null || (ev.compRatio <= 5 && ev.compRatio >= 1 / 5);
    if (ev && ev.signal && ev.compRatio != null && evSane) {
      if (ev.signal.label.startsWith('at')) return null;
      const below = ev.signal.label.startsWith('below');
      const byId = new Map(allLots.map(l => [l.id, l]));
      // sold-with-price only: a pool id resolving to a relisted/faulted lot
      // must never feed a `priceUsd!` read ($NaN stats, cx="NaN%" dots)
      const pool = (ev.poolIds || [])
        .map(id => byId.get(id))
        .filter((x): x is AuctionLot => !!x && x.status === 'sold' && !!x.priceUsd);
      return {
        signal: {
          label: (below ? 'Below Market' : 'Above Market') as 'Below Market' | 'Above Market',
          // (Oct 6 2026) the SAME ratio the lot card prints — the flag
          // ratio the signal was called on (comps.engineFlagOf), not the raw
          pct: Math.round((below ? (ev.flagRatio ?? ev.compRatio) - 1 : 1 - (ev.flagRatio ?? ev.compRatio)) * 100),
          basis: ev.n || pool.length,
          // (r8) lot-face's comps median — the plate's and the lot page's
          med: lotFace(lot).comps?.med,
          kind: 'form' as 'form' | 'edition',
          form: ((lot as { formKey?: string }).formKey || 'unknown') as Form,
          confidence: (ev.confidence === 'high' ? 'high' : ev.confidence === 'medium' ? 'medium' : 'low') as 'high' | 'medium' | 'low',
        },
        pool,
      };
    }
    // (Oct 6 2026, wave 3) NO FALLBACK READ: when the engine declined, the
    // client never makes a directional call of its own — 'no read' renders
    return null;
  }, [lot, allLots]);

  // ONE LOT, ONE NUMBER (r8): the strip's figures are lib/lot-face's
  const face = useMemo(() => lotFace(lot), [lot]);

  // (r7, QA2 Q3 — one lot, one number) the engine VALUED the lot without a
  // below / above call ("at comparable market", or a flag it held back):
  // its pool and its median are the lot's comps — the lot page's exact read
  // (app/lib/engine-pool). Before r7 this modal re-ranked same-maker sales
  // of its own (Phillips NY080426-83: "15 comps, median $40K" beside the
  // engine's 13-sale $56.9K).
  const valued = useMemo(() => {
    if (called) return null;
    const ep = enginePoolOf((lot as AuctionLot & { value?: Parameters<typeof enginePoolOf>[0] }).value);
    if (!ep) return null;
    const byId = new Map(allLots.map(l => [l.id, l]));
    const pool = ep.ids.map(id => byId.get(id)).filter((x): x is AuctionLot => !!x && x.status === 'sold' && !!x.priceUsd);
    return { pool, med: ep.med, n: ep.n };
  }, [lot, allLots, called]);

  // EVIDENCE FALLBACK: the engine's pool draws on the corpus-only tier, so
  // poolIds often resolve to ZERO on-wire rows — and the section would then
  // contradict its own header ("8 sales" … "no comparable sales"). The build
  // ships the pool's actual rows in comp-evidence.json; fetch them lazily
  // whenever the engine made the call but the client corpus can't show it.
  // undefined = still loading · null = fetched, nothing there
  const [evRows, setEvRows] = useState<AuctionLot[] | null | undefined>(undefined);
  // engine call with an unresolvable pool, OR a crawl-stamped signal with no
  // call at all (its fallback pool also lives in the full corpus) — both have
  // build-shipped evidence. Sports/science objects keep their archive band.
  // (r8) a PARTLY resolved pool fetches too: the rows are the pool behind
  // the median, all of it ("4 comparable lots · 1 shown" with three in the
  // evidence file)
  const poolIdN = enginePoolOf((lot as AuctionLot & { value?: Parameters<typeof enginePoolOf>[0] }).value)?.ids.length ?? 1;
  const needEvidence = (!!called && called.pool.length < poolIdN)
    || (!!valued && valued.pool.length < poolIdN)
    || (!called && !valued && !isSportsScienceObject(lot) && lot.status === 'upcoming' && !!lot.signal && (lot.signal.basis || 0) > 0);
  useEffect(() => {
    if (!needEvidence) { setEvRows(null); return; }
    let live = true;
    setEvRows(undefined);
    loadCompEvidence().then(map => {
      if (!live) return;
      const rows = map?.[String(lot.id)];
      setEvRows(rows && rows.length ? evRowsToLots(rows, lot) : null);
    });
    return () => { live = false; };
  }, [needEvidence, lot]);

  // A bid-only sports CARD valued by the §3 card-comp estimator. Its evidence
  // is the same-card sales / grade ladder rendered by CardCompsBlock in the
  // header (the poolIds — sold-card ids — aren't in the client corpus, so the
  // generic same-artist comps section would show a false "no comps found").
  // Suppress that section for these lots; the card block IS the proof surface.
  const isCardComp = (lot as AuctionLot & { value?: { basis?: string } | null }).value?.basis === 'card-comp';

  // The Goldin sold-archive is the 10MB tier — only sports/science object lots
  // (with no estimate-based call) can build a realized band, and only they need
  // the archive to fill the comp pool. Fetch on demand via <ArchiveLoader>
  // (mounted below, only when wantsArchive); block the band until it lands so
  // the pool isn't computed against a truncated corpus. Watches are also
  // `object` but their frozen `called` path never touches the archive.
  // (Nov 29) OFF. The band that needed the archive is gone (`band` below is a constant null and bandPoolLots is read
  // nowhere), but the loader was still mounted for every sports/science object lot: it downloaded the sold archive
  // (15 shards, ~3.6 MB each compressed), held the comp rows on a skeleton until it landed, and when it failed printed
  // "couldn't be loaded" over comps that had already resolved. Nothing here reads it, so nothing here fetches it.
  const wantsArchive: boolean = false && lot.category === 'object' && isSportsScienceObject(lot);
  const [archive, setArchive] = useState<{ allLotsWithArchive: AuctionLot[]; archiveLoaded: boolean; archiveError: boolean }>({
    allLotsWithArchive: allLots,
    archiveLoaded: false,
    archiveError: false,
  });
  const archiveLoaded = wantsArchive ? archive.archiveLoaded : true;
  const archiveFailed = wantsArchive && archive.archiveError && !archive.archiveLoaded;
  const bandPoolLots = wantsArchive && archive.archiveLoaded ? archive.allLotsWithArchive : allLots;

  // No call, and this is a Goldin sports/science object → a descriptive
  // realized band (median, range, n) — NEVER a below/above-market call.
  // Goldin publishes no estimates, so there is nothing to call against.
  // (Oct 6 2026, wave 4) the modal computes no realized band of its own —
  // the client soldCompBand over the loaded slice is gone; the lot page's
  // build-time pack carries the band
  const band = null as SoldComp | null;

  // No frozen engine call and no realized band yet, while the phase-2 corpus
  // is still downloading: the client read is running against a truncated pool,
  // so a confident "0 comparable sales (no call)" would contradict the card
  // glow. Show the loading state instead (LotPage's compsPending pattern).
  const compsPending = (!called && !valued && !band && !fullLoaded && !fullError)
    || (needEvidence && evRows === undefined);

  const comparables = useMemo(() => {
    const engine = called ?? valued;
    if (engine) {
      // the call's own pool, most recent first — this IS the statistic.
      // When the on-wire corpus can't resolve the ids, the build-shipped
      // evidence rows are the same pool (deep-corpus sales), not a substitute.
      // resolved rows completed by the evidence rows, both held to the
      // engine's pool ids (r8)
      const ids = face.comps && face.comps.ids.length ? new Set(face.comps.ids) : null;
      const seen = new Set(engine.pool.map(r => r.id));
      const poolRows = [...engine.pool, ...(evRows || []).filter(r => !seen.has(r.id) && (!ids || ids.has(r.id)))];
      const byDate = [...poolRows].sort((a, b) => new Date(b.saleDate).getTime() - new Date(a.saleDate).getTime());
      // (W29) the engine's other works list after the comparables
      const { same, other } = splitOtherWorks(byDate, face.comps?.other);
      return (other.length ? [...same, ...other] : byDate).map(l => ({ lot: l, score: 1 }));
    }
    if (band) {
      // the realized band's own pool, most recent first — no similarity score,
      // no ranking against an estimate that doesn't exist
      return [...band.pool]
        .sort((a, b) => new Date(b.saleDate).getTime() - new Date(a.saleDate).getTime())
        .map(l => ({ lot: l, score: 1 }));
    }
    // context only: gated comps ranked by similarity — comps.contextComps,
    // behind the engine's pool guards (floor ≥3, dispersion, ×5 estimate
    // scale). A pool that fails them is no pool: the rows come back empty and
    // the "no comparable sales clear the gates" state renders — never a
    // $135K "median" under a $9.3M painting.
    const ctx = contextComps(lot, allLots).rows;
    // crawl-stamped signal with no client-derivable pool: the build-shipped
    // evidence rows ARE its pool (deep-corpus sales, most recent first)
    if (!ctx.length && evRows?.length) {
      return [...evRows]
        .sort((a, b) => new Date(b.saleDate).getTime() - new Date(a.saleDate).getTime())
        .map(l => ({ lot: l, score: 1 }));
    }
    return ctx.map(l => ({ lot: l, score: 1 }));
  }, [lot, allLots, called, valued, band, evRows, face]);

  const compStats = useMemo(() => {
    if (comparables.length === 0) return null;
    // the realized band is descriptive: its own median/range/n, no call
    if (band) {
      return { median: band.median, low: band.low, high: band.high, total: band.n };
    }
    const prices = comparables.map(c => c.lot.priceUsd!).sort((a, b) => a - b);
    const low = prices[0];
    const high = prices[prices.length - 1];
    // when a call exists, the median is the CALL's median — never re-derived.
    // The comps-vs-ask read itself is the ENGINE's (called.signal.label/pct)
    // — this modal computes no ratio of its own, so it can never color a
    // pure-premium 1.0–1.3 band green against the engine's own threshold.
    const median = called?.signal.med ?? valued?.med ?? medianSorted(prices);
    return { median, low, high, total: prices.length };
  }, [comparables, called, valued, band]);

  // PROOF SURFACE HONESTY: when the printed median is the ENGINE's number
  // (called.signal.med) and it differs >10% from the median of the pool the
  // reader can actually see below, calling it "Median" is a self-contradiction
  // — label it "lectr value" (the LotValueBlock term) instead.
  const medianLabel = useMemo(() => {
    // (r8) the engine's median is the WEIGHTED median of these very rows —
    // labelled as what it is (it was relabelled "lectr value" when it
    // differed from the rows' plain median: a second number's name)
    if ((called || valued) && face.comps) return `${FACE_LABEL.comps} · ${face.comps.listSub} · all-in realized`;
    if (!compStats || comparables.length === 0) return 'Median';
    const prices = comparables.map(c => c.lot.priceUsd).filter((p): p is number => !!p).sort((a, b) => a - b);
    if (prices.length === 0) return 'Median';
    const poolMed = medianSorted(prices);
    return poolMed > 0 && Math.abs(compStats.median - poolMed) / poolMed > 0.1 ? 'Median of the pool' : 'Median';
  }, [compStats, comparables, called, valued, face]);
  // the engine's value cell (r8): the SAME object the plate prints — never
  // the min/max of whichever rows resolved
  const engineValue = (called || valued) && !band ? face.value : null;
  const medId = (called || valued) && face.comps ? medianRowId(comparables.map(c => c.lot), face.comps.med) : null;
  // (W29) the engine's other works (value.otherWorkIds), set apart under
  // their own caption; the call's / pool's count is the comparables only
  const otherIdSet = new Set((called || valued) && !band && face.comps ? face.comps.other : []);
  const sameRows = otherIdSet.size ? comparables.filter(c => !otherIdSet.has(c.lot.id)) : comparables;
  const otherRows = otherIdSet.size ? comparables.filter(c => otherIdSet.has(c.lot.id)) : [];
  const sameN = otherRows.length && face.comps ? face.comps.sameN : null;

  // THE LEAD: the call in words (call-figures callWords, the cards' own string), or the lectr value when the
  // engine valued the lot without a call; neutral when the live bid is at or past the walk-away.
  const engineRead = !!(called || valued) && !band;
  const live = lot.status === 'upcoming';
  const walkUsd = live && face.maxBid && face.maxBid.hammer > 0 ? face.maxBid.hammer : null;
  const bidUsd = live ? liveBidUsd(lot) : null;
  const noRoom = bidUsd != null && walkUsd != null && bidUsd >= walkUsd;
  const estMidUsd = (() => {
    const lo = lot.estLowUsd ?? lot.estimateLow ?? lot.estHighUsd ?? lot.estimateHigh ?? null;
    const hi = lot.estHighUsd ?? lot.estimateHigh ?? lo;
    return lo && hi ? (lo + hi) / 2 : null;
  })();
  const askUsd = face.call?.askAdj ?? (estMidUsd ? Math.round(estMidUsd) : null);
  const marks = live || engineRead
    ? marksOf({
        ask: askUsd, askAdjusted: !!(face.call?.askAdj && estMidUsd && Math.abs(face.call.askAdj / estMidUsd - 1) >= 0.005),
        walk: walkUsd, bid: null, bidCap: '', comps: engineRead ? compsAtHammerUsd(lot) : null,
      })
    : [];
  const story = engineRead && live ? callStory(face, compsAtHammerUsd(lot) ?? face.call?.compsHammer ?? null) : null;
  type Lead = { tone: 'good' | 'bad' | 'ink'; big: string; sub: string };
  const lead: Lead | null = called && !band
    ? ((): Lead => {
        const words = callWords(called.signal.label, called.signal.pct);
        const basis = `${face.comps?.n || called.signal.basis} sales · ${called.signal.confidence} confidence`;
        if (noRoom && called.signal.label === 'Below Market') {
          return { tone: 'ink', big: bidUsd! > walkUsd! ? 'Bid past the walk-away' : 'Bid at the walk-away', sub: `Against the estimate the lot reads ${words} · ${basis}` };
        }
        return { tone: called.signal.label === 'Below Market' ? 'good' : 'bad', big: words, sub: `${called.signal.label === 'Below Market' ? 'Comps sold over the ask' : 'Comps sold under the ask'} · ${basis}` };
      })()
    : engineValue
      ? { tone: 'ink', big: engineValue.text, sub: `${FACE_LABEL.value} · ${FACE_LABEL.range} ${engineValue.range} · no call` }
      : null;

  const houseColor = houseColors[lot.auctionHouse] || 'var(--color-text-secondary)';
  // the home feed's label line (app/lib/lot-labels): "Pokémon · Vintage ·
  // PSA 10", "Wristwatches · GMT" — never the medium enum's "Object"
  const catLabel = labelLineOf(lot) || null;
  const catColor = categoryColors[lot.category] || 'var(--color-text-faint)';
  const maker = makerLineOf(lot);

  // one comps row (W29: the comparables and the other works share it)
  const renderRow = (comp: AuctionLot, i: number) => {
    const compHouseColor = houseColors[comp.auctionHouse] || 'var(--color-text-secondary)';
    const estMid = lot.estimateLow && lot.estimateHigh
      ? (lot.estimateLow + lot.estimateHigh) / 2
      : null;
    // (r8) on the call's own basis when there is one: the comp's
    // hammer over the house-adjusted ask — the median row then
    // reads exactly the call's ratio
    const askAdj = face.call?.askAdj ?? null;
    const ratio = comp.priceUsd && askAdj
      ? lotHammerFromAllIn(lot, comp.priceUsd) / askAdj
      : estMid && comp.priceUsd
        ? comp.priceUsd / estMid
        : null;

    // the sold lot's own page on lectr (the lot page's rule for a comp row:
    // its house link is there); a row with no id keeps the house's page —
    // scheme-allowlisted, undefined renders a non-navigating row
    const rowLink = comp.id
      ? { href: `/lot?id=${encodeURIComponent(String(comp.id))}` }
      : { href: safeHref(comp.url), target: '_blank', rel: 'noopener noreferrer' };
    return (
      <a
        key={comp.id}
        {...rowLink}
        onClick={comp.id ? (e => {
          if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          router.push(rowLink.href!);
        }) : undefined}
        className="comp-modal-row"
        data-median={comp.id === medId ? '' : undefined}
        style={{
          display: 'block',
          padding: '10px 12px',
          borderRadius: 12,
          textDecoration: 'none',
          color: 'inherit',
          // the median row is visibly marked: a faint wash (and the word, beside its price)
          background: comp.id === medId ? 'color-mix(in srgb, var(--color-fg) 5%, transparent)' : undefined,
          transition: 'background var(--duration-fast) var(--ease-signature)',
        }}
      >
        <div className="comp-modal-row-inner">
          {/* Thumbnail — matte plate always behind, photo overlays;
              on a hotlink-block the plate shows through, never a gap */}
          <div className="comp-modal-thumb" style={{
            position: 'relative',
            borderRadius: 10,
            overflow: 'hidden',
            flexShrink: 0,
            background: 'var(--color-bg-elevated)',
            border: '1px solid var(--hairline)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}>
            <span style={{ fontFamily: 'var(--font-sans), sans-serif', fontWeight: 400, fontSize: 18, lineHeight: 1, color: 'var(--color-text-faint)' }}>
              {(craftTitle(comp.title) || '?').charAt(0)}
            </span>
            {comp.imageUrl && (
              // .comp-modal-thumb is 52×52 (44×44 on the sheet) —
              // 160 is 3× the largest box, still ~1/150th the master
              <PlateImg src={sizedImg(httpsImg(comp.imageUrl), 160)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }} />
            )}
          </div>

          {/* Info */}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="comp-modal-row-title" title={craftTitle(comp.title)}>
              {craftTitle(comp.title)}
            </div>
            <div className="comp-modal-meta" style={{
              fontSize: 12.5,
              color: 'var(--color-text-faint)',
            }}>
              <span style={{ color: compHouseColor, fontWeight: 500 }}>{comp.auctionHouse}</span>
              <span>&middot;</span>
              <span>{formatDate(comp.saleDate, { month: 'short', year: 'numeric' })}</span>
              {comp.medium && (
                <>
                  <span>&middot;</span>
                  <span style={{
                    maxWidth: 140,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}>{cleanText(comp.medium)}</span>
                </>
              )}
              {comp.dimensions && (
                <span className="comp-modal-meta-dims">
                  <span>&middot; </span>
                  {comp.dimensions}
                </span>
              )}
            </div>
          </div>

          {/* Price + ratio */}
          <div className="comp-modal-price" style={{ flexShrink: 0 }}>
            <div style={{
              fontSize: 14,
              fontWeight: 500,
              color: 'var(--color-fg)',
            }}>
              {comp.priceUsd ? fmtFace(comp.priceUsd) : '—'}
            </div>
            {ratio !== null && (
              <div style={{
                fontSize: 12.5,
                color: 'var(--color-text-secondary)',
                fontWeight: 500,
              }}>
                {/* a sale over the ask is a multiple of it ("2.3× the ask"); one under it, a share ("25% under the ask") */}
                {Math.round(Math.abs(ratio - 1) * 100) === 0
                  ? (askAdj ? <>at <span className="comp-modal-long">the </span>ask</> : 'at est.')
                  : ratio >= 1
                    ? <>{signalMagnitude('Below Market', Math.round((ratio - 1) * 100))} {askAdj ? <><span className="comp-modal-long">the </span>ask</> : 'est.'}</>
                    : <>{Math.min(99, Math.round((1 - ratio) * 100))}% under {askAdj ? <><span className="comp-modal-long">the </span>ask</> : 'est.'}</>}
              </div>
            )}
            {/* the weighted median IS one of these sales: the row is washed and tagged (the lot page's tag) */}
            {comp.id === medId && <span className="comp-modal-medtag">{otherIdSet.has(comp.id) ? 'Median · other work' : 'Median'}</span>}
          </div>
        </div>
      </a>
    );
  };

  // Portal to <body>: the card grid animates with transforms, and a transformed
  // ancestor traps fixed/z-indexed descendants beneath the sticky toolbar.
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      onClick={onClose}
      role="presentation"
      className="comp-modal-overlay terminal-shell"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        background: 'rgba(0, 0, 0, 0.7)',
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
        padding: 0,
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      {/* __html, not a text child: this CSS carries quotes (content: '',
          attribute selectors) which React would escape in SSR text while the
          browser leaves <style> raw text undecoded — a hydration mismatch
          whenever this ships in prerendered HTML. */}
      <style dangerouslySetInnerHTML={{ __html: `
        @keyframes compModalFade { from { opacity: 0; } to { opacity: 1; } }
        @keyframes compModalRise { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: none; } }
        @media (prefers-reduced-motion: no-preference) {
          .comp-modal-overlay { animation: compModalFade 160ms cubic-bezier(0.22, 0.9, 0.24, 1) both; }
        }
        /* desktop only — under 901px the .ray-sheet bottom-sheet entrance owns the motion */
        @media (min-width: 901px) and (prefers-reduced-motion: no-preference) {
          .comp-modal-panel { animation: compModalRise 220ms cubic-bezier(0.22, 0.9, 0.24, 1) backwards; }
        }
        ${FIGURES_CSS}
        /* THE LEAD: the call, three figures, one bar */
        .cm-lead { padding: 20px 28px 6px; border-bottom: 1px solid var(--color-border); }
        .cm-call { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 12px; margin: 0 0 16px; }
        .cm-call b { font-size: 24px; font-weight: 500; letter-spacing: -0.02em; line-height: 1.15; color: var(--lx-ink); font-variant-numeric: tabular-nums; }
        .cm-call[data-tone=good] b { color: var(--lx-good); }
        .cm-call[data-tone=bad] b { color: var(--lx-bad); }
        .cm-call span { font-size: 13px; line-height: 1.4; color: var(--lx-ink-3); }
        .cm-lead .lp-g.is-comps, .cm-lead .lp-g.is-ask { background: var(--color-bg); }
        .cm-lead .lp-bar-mark .lp-g.is-bid { box-shadow: none; }
        .cm-lead .lp-bar-cap { margin-bottom: 12px; }
        .cm-nums + .cm-nums, .cm-nums:last-child { margin-bottom: 14px; }
        .cm-exact { margin: 0 0 12px; font-size: 13.5px; line-height: 1.4; color: var(--lx-ink); }
        .cm-exact b { font-weight: 500; }
        .cm-exact span { color: var(--lx-ink-3); }
        .cm-how { border-top: 1px solid var(--color-border); }
        .cm-how > summary { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 44px; cursor: pointer; list-style: none; font-size: 13px; color: var(--lx-ink-2); }
        .cm-how > summary::-webkit-details-marker { display: none; }
        .cm-how > summary::after { content: ""; flex: none; width: 7px; height: 7px; margin-right: 4px; border-right: 1.5px solid currentColor; border-bottom: 1.5px solid currentColor; transform: translateY(-2px) rotate(45deg); }
        .cm-how[open] > summary::after { transform: translateY(2px) rotate(-135deg); }
        .cm-how > summary:hover { color: var(--lx-ink); }
        .cm-how > summary:focus-visible { outline: 2px solid var(--lx-ink); outline-offset: 2px; border-radius: 6px; }
        .cm-how-body { padding: 0 0 14px; line-height: 1.5; }
        .cm-how-body > div { margin-top: 6px !important; }
        .cm-how-body > div:first-child { margin-top: 0 !important; }
        .cm-basis { margin: 0 0 12px; font-size: 12.5px; line-height: 1.4; color: var(--color-text-faint); }
        .comp-modal-row[href]:hover { background: var(--color-bg-elevated) !important; }
        .comp-modal-row[href]:active { opacity: .6; }
        .comp-modal-panel a:focus-visible, .comp-modal-panel button:focus-visible { outline: 2px solid var(--color-fg); outline-offset: 2px; }
        .comp-modal-close:active, .comp-modal-panel .ray-save-btn:active { transform: scale(0.94); }
        /* a long comp title: two lines, cut at a word — the whole of it is the row's own page */
        .comp-modal-row-title { font-family: var(--font-sans), sans-serif; font-size: 14px; font-weight: 450; letter-spacing: -0.005em; line-height: 1.3; margin-bottom: 3px; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; text-wrap: pretty; }
        .comp-modal-price { font-family: var(--font-mono), monospace; font-variant-numeric: tabular-nums; }
        .comp-modal-medtag { display: inline-flex; align-items: center; margin-top: 5px; padding: 2px 8px; border-radius: 999px; background: var(--color-fg); color: var(--color-bg); font-family: var(--font-sans), sans-serif; font-size: 11px; font-weight: 450; line-height: 1.4; }
        .comp-modal-price > div + div { font-family: var(--font-sans), sans-serif; }
        /* the one toast answers from inside the sheet too (Copy link): over the scrim, clear of the foot bar */
        .lx-toast-host { z-index: 1100 !important; }
        .comp-modal-row:not([href]) { cursor: default; }
        .comp-modal-close:hover { color: var(--color-fg) !important; }
        .comp-modal-panel {
          width: 100%;
          max-width: 720px;
          max-height: calc(100vh - 40px);
          border-radius: 20px 20px 0 0;
          overflow: auto;
        }
        .comp-modal-header {
          display: flex;
          gap: 0;
        }
        .comp-modal-tools { position: sticky; top: 0; z-index: 4; height: 0; display: flex; flex-direction: row-reverse; justify-content: flex-start; align-items: flex-start; gap: 8px; padding: 0 12px; pointer-events: none; }
        .comp-modal-tools > button { pointer-events: auto; margin-top: 12px; }
        /* an ink scrim: the page behind steps back, whatever its theme */
        .comp-modal-overlay { background: rgba(20, 18, 16, 0.5) !important; -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px); }
        .comp-modal-img {
          width: 200px;
          min-height: 200px;
        }
        .comp-modal-header-info { padding: 28px 132px 28px 28px; }
        .comp-modal-comps { padding: 24px 28px 32px; }
        /* the photograph: contain, on a white plate (the lot page's) */
        .comp-modal-img { background: #fff !important; border-right: 1px solid var(--color-border); }
        .comp-modal-img img { object-fit: contain !important; padding: 14px; box-sizing: border-box; }
        /* dark: the plate and the photograph dim together (the lot page's rule) */
        html:not([data-lectr-light]) .comp-modal-img { filter: brightness(.88); border-color: transparent !important; }
        /* the actions: the lectr-system pills */
        .comp-modal-ctas { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 16px; align-self: stretch; }
        .comp-modal-ctas .lx-pill, .comp-modal-ctas .lectr-lot-copy { min-height: 40px; padding: 0 16px; font-size: 14px; }
        .comp-modal-bar { display: none; }
        html:not([data-lectr-light]) .comp-modal-bar { background: #121316 !important; }
        .comp-modal-row { border-bottom: 1px solid var(--hairline); border-radius: 0 !important; padding: 10px 0 !important; }
        .comp-modal-row[data-median] { border-radius: 12px !important; border-bottom-color: transparent; margin-inline: -10px; padding-inline: 10px !important; }
        .comp-modal-thumb img { object-fit: contain !important; }
        .comp-modal-row-inner {
          display: flex;
          align-items: center;
          gap: 14px;
        }
        .comp-modal-meta {
          display: flex;
          flex-wrap: wrap;
          gap: 4px;
          align-items: center;
        }
        .comp-modal-meta-dims { display: inline; }
        .comp-modal-thumb {
          width: 52px;
          height: 52px;
        }
        .comp-modal-price { text-align: right; }
        .comp-modal-maker:hover { text-decoration: underline !important; }
        /* the sheet's drag handle only exists as a gesture surface on the
           bottom-sheet presentation — desktop hides it */
        .comp-modal-handle { display: none; }
        @media (min-width: 901px) {
          .comp-modal-panel {
            align-self: center;
            border-radius: 20px;
            margin: 20px;
            max-height: calc(100vh - 40px);
          }
        }
        @media (max-width: 900px) {
          .comp-modal-handle {
            display: flex;
            justify-content: center;
            padding: 10px 0 2px;
            touch-action: none;
          }
          .comp-modal-handle::before {
            content: '';
            width: 40px;
            height: 4px;
            border-radius: 100px;
            background: var(--color-border-mid);
          }
          /* a full-height sheet: the whole screen under a short lip of scrim */
          .comp-modal-panel { height: calc(100dvh - 10px) !important; max-height: calc(100dvh - 10px) !important; border-radius: 18px 18px 0 0 !important; }
          .comp-modal-header { flex-direction: column !important; }
          .comp-modal-img { width: 100% !important; height: min(30vh, 240px) !important; min-height: auto !important; border-right: 0; border-bottom: 1px solid var(--color-border); }
          .comp-modal-header-info { padding: 16px 16px 18px !important; }
          .comp-modal-row-title { font-size: 14px; }
          .comp-modal-comps { padding: 20px 16px 28px !important; min-height: 34vh; }
          .cm-lead { padding: 16px 16px 4px; }
          .cm-call b { font-size: 21px; }
          .cm-lead .lp-v-nums { display: flex; justify-content: space-between; gap: 8px 10px; }
          .cm-lead .lp-v-nums[data-n="1"], .cm-lead .lp-v-nums[data-n="2"] { justify-content: flex-start; gap: 8px 40px; }
          .cm-lead .lp-v-num-v { font-size: 18px; }
          .cm-lead .lp-v-num-k { font-size: 12px; }
          .cm-lead .lp-bar-cap > span:first-child { display: none; }
          .comp-modal-row-inner { gap: 12px !important; }
          .comp-modal-thumb { width: 48px !important; height: 48px !important; }
          /* the actions ride a bar pinned to the foot of the sheet */
          .comp-modal-ctas > .comp-modal-cta-main { display: none; }
          .comp-modal-ctas .lx-pill, .comp-modal-ctas .lectr-lot-copy { min-height: 44px; }
          .comp-modal-bar { display: flex; gap: 8px; position: sticky; bottom: 0; z-index: 3; padding: 10px 16px calc(10px + env(safe-area-inset-bottom, 0px)); background: var(--color-bg); border-top: 1px solid var(--color-border); }
          .comp-modal-bar .lx-pill { min-height: 48px; }
          .comp-modal-bar .lx-pill--ink { flex: 1 1 auto; min-width: 0; font-size: 15.5px; overflow: hidden; text-overflow: ellipsis; }
          .comp-modal-meta-dims { display: none !important; }
          .comp-modal-price { min-width: 60px; }
          /* a phone prints "2.3× vs ask" (the strip above names the ask) so a row's house and date stay on one line */
          .comp-modal-long { display: none; }
          .lx-toast-host { bottom: calc(78px + env(safe-area-inset-bottom, 0px)) !important; }
        }
        /* (Nov 30, item 22) THE SHEET OPENS ON THE CALL. The photograph is a thumbnail beside the title (one compact
           row that names the lot), then the call, the three figures and the sales; the ways on and Copy link follow
           the evidence. */
        .comp-modal-header { align-items: center; padding: 18px 124px 16px 28px; gap: 14px; }
        .comp-modal-img { width: 64px !important; height: 64px !important; min-height: 0 !important; border: 1px solid var(--color-border) !important; border-radius: 12px; }
        .comp-modal-img img { padding: 5px !important; }
        .comp-modal-img > div { font-size: 22px !important; }
        .comp-modal-header-info { padding: 0 !important; min-width: 0; }
        .comp-modal-header-info > div:first-child { margin-bottom: 2px !important; min-width: 0; }
        .comp-modal-header-info .nsp-modal-title { margin: 0 0 3px; font-size: 17px; font-weight: 450; letter-spacing: -0.01em; line-height: 1.25; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
        .comp-modal-header-info .comp-modal-maker, .comp-modal-header-info .cm-head-year { display: none; }
        .comp-modal-header-info .cm-head-est { font-size: 13px !important; font-weight: 400 !important; color: var(--lx-ink-2) !important; margin: 0 !important; }
        .comp-modal-header-info .cm-head-when { display: none; }
        .cm-story { margin: -6px 0 16px; font-size: 14.5px; line-height: 1.45; color: var(--lx-ink); max-width: 62ch; text-wrap: pretty; }
        .comp-modal-foot { padding: 4px 28px 26px; }
        .comp-modal-foot .comp-modal-ctas { margin-top: 0; }
        @media (max-width: 900px) {
          .comp-modal-header { flex-direction: row !important; padding: 6px 112px 14px 16px; gap: 12px; }
          .comp-modal-img { width: 56px !important; height: 56px !important; border-bottom: 1px solid var(--color-border) !important; }
          .comp-modal-header-info { padding: 0 !important; }
          .comp-modal-header-info .nsp-modal-title { font-size: 15.5px; }
          .cm-story { font-size: 14px; margin: -4px 0 14px; }
          .comp-modal-foot { padding: 0 16px 20px; }
          .comp-modal-comps { min-height: 0; }
        }
      ` }} />
      {/* Mounted only for sports/science objects — its mount triggers the
          10MB sold-archive fetch. Renders nothing. */}
      {wantsArchive && <ArchiveLoader onState={setArchive} />}
      <div
        ref={panelRef}
        onClick={e => e.stopPropagation()}
        className="comp-modal-panel glass ray-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={`Comparable sales for ${lot.title}`}
        style={{
          position: 'relative',
          transform: dragY > 0 ? `translateY(${dragY}px)` : undefined,
          transition: touchStartY.current === null ? 'transform 200ms var(--ease-signature)' : 'none',
        }}
      >
        {/* Bottom-sheet drag handle — swipe down to dismiss (under 900px) */}
        <div
          className="comp-modal-handle"
          aria-hidden="true"
          onTouchStart={onHandleTouchStart}
          onTouchMove={onHandleTouchMove}
          onTouchEnd={onHandleTouchEnd}
        />

        {/* the two round tools ride the top of the sheet as it scrolls: a
            zero-height sticky row (they were floats, and a float cut the
            header's hairline short of the panel's edge) */}
        <div className="comp-modal-tools">
        {/* Close button */}
        <button
          ref={closeBtnRef}
          className="comp-modal-close"
          onClick={onClose}
          aria-label="Close"
          style={{
            flex: 'none',
            background: 'var(--color-bg-elevated)',
            border: '1px solid var(--color-border)',
            borderRadius: 100,
            width: 44,
            height: 44,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            color: 'var(--color-text-secondary)',
            padding: 0,
            zIndex: 2,
            boxShadow: 'var(--ring-shadow)',
            transition: 'color var(--duration-fast) var(--ease-signature)',
          }}
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
            <path d="M2.5 2.5l9 9M11.5 2.5l-9 9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        </button>

        {/* Watch — a lot can be watched without leaving the comps */}
        {onToggleSave && (
          <button
            className="ray-save-btn"
            onClick={() => onToggleSave(lot.id, lot)}
            aria-label={saved ? 'Watching. Stop watching' : 'Watch this lot'}
            title={saved ? 'Watching' : 'Watch'}
            aria-pressed={saved}
            style={{
              flex: 'none',
              background: saved ? 'var(--color-fg)' : 'var(--color-bg-elevated)',
              border: saved ? 'none' : '1px solid var(--color-border)',
              borderRadius: 100,
              width: 44,
              height: 44,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              padding: 0,
              zIndex: 2,
              boxShadow: 'var(--ring-shadow)',
            }}
          >
            <svg width="12" height="14" viewBox="0 0 12 14" fill="none" aria-hidden="true">
              <path
                d="M1 1.5C1 1.22386 1.22386 1 1.5 1H10.5C10.7761 1 11 1.22386 11 1.5V12.5C11 12.6894 10.8862 12.8625 10.7096 12.9472C10.533 13.0319 10.3239 13.0136 10.1646 12.8994L6 9.91421L1.83541 12.8994C1.67614 13.0136 1.46698 13.0319 1.29037 12.9472C1.11377 12.8625 1 12.6894 1 12.5V1.5Z"
                // an outline until the lot is watched (a filled mark on an unwatched lot read as "already watching")
                fill={saved ? 'var(--color-bg)' : 'none'}
                stroke={saved ? 'var(--color-bg)' : 'var(--color-text-secondary)'}
                strokeWidth="1.1"
              />
            </svg>
          </button>
        )}
        </div>

        {/* Header: image + lot info */}
        <div className="comp-modal-header" style={{
          borderBottom: '1px solid var(--color-border)',
        }}>
          <div className="comp-modal-img" style={{
            position: 'relative',
            flexShrink: 0,
            background: `linear-gradient(135deg, var(--color-bg-elevated) 0%, var(--color-bg) 100%)`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
          }}>
            {/* serif-initial plate always behind, photo overlays — on a
                hotlink-block the plate shows through, never an empty well
                (the comp-row thumbs' exact pattern) */}
            <div style={{
              fontFamily: 'var(--font-sans), sans-serif',
              fontSize: 56,
              fontWeight: 300,
              letterSpacing: '-0.02em',
              color: 'var(--color-text-faint)',
              opacity: 0.3,
            }}>
              {lot.title.charAt(0)}
            </div>
            {lot.imageUrl && (
              <PlateImg
                // .comp-modal-img: 200×200 desktop, full-panel-width × 180
                // on the mobile sheet — 640 covers 2× the widest sheet
                src={sizedImg(httpsImg(lot.imageUrl), 640)}
                alt={lot.title}
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }}
              />
            )}
          </div>

          <div className="comp-modal-header-info" style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
              <span style={{
                fontSize: 12.5,
                letterSpacing: '-0.01em',
                textTransform: 'none',
                color: houseColor,
                fontWeight: 500,
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}>
                {lot.auctionHouse}
              </span>
              {/* the label line, as LotCard prints it */}
              {catLabel && (
                <>
                  <span style={{ color: 'var(--color-text-faint)', fontSize: 12.5 }}>&middot;</span>
                  <span style={{
                    fontSize: 12.5,
                    letterSpacing: '-0.01em',
                    textTransform: 'none',
                    color: catColor,
                    fontWeight: 500,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    minWidth: 0,
                  }}>
                    {catLabel}
                  </span>
                </>
              )}
            </div>

            {/* the maker's own book — internal link; the house URL lives on
                the "View at <house>" CTA only. The two CTAs read as near-
                duplicates until the house is named: one opens lectr's lot
                page, the other leaves for the auctioneer. */}
            {maker.name && <Link
              href={maker.href}
              className="comp-modal-maker"
              onClick={e => e.stopPropagation()}
              style={{
                fontSize: 12.5,
                letterSpacing: '-0.01em',
                textTransform: 'none',
                color: 'var(--color-text-muted)',
                fontWeight: 400,
                marginBottom: 4,
                textDecoration: 'none',
                alignSelf: 'flex-start',
              }}
            >
              {maker.name}
            </Link>}

            {/* "Pablo Picasso / Pablo Picasso" — skip the title when it
                merely repeats the maker line above it */}
            {craftTitle(lot.title, lot.auctionHouse) !== maker.name && (
              <h2 className="nsp-modal-title">
                {craftTitle(lot.title, lot.auctionHouse)}
              </h2>
            )}

            {lot.year && (
              <div className="cm-head-year" style={{ fontSize: 12.5, color: 'var(--color-text-faint)', marginBottom: 10 }}>
                {lot.year}{lot.medium ? ` · ${cleanText(lot.medium)}` : ''}
              </div>
            )}

            <div className="cm-head-est" style={{ fontSize: 16, color: 'var(--color-fg)', fontWeight: 450, fontVariantNumeric: 'tabular-nums', marginBottom: 3 }}>
              {formatEstimate(lot)} · {lot.status === 'sold' ? 'sold' : lot.status === 'upcoming' ? 'closes' : 'closed'} {dayText(closeDayOf(lot))}
            </div>
            {/* the day, said with what it is (it stood alone: "Nov 30") */}
            <div className="cm-head-when" style={{ fontSize: 12.5, color: 'var(--color-text-faint)' }}>
              {lot.status === 'sold' ? 'Sold' : lot.status === 'upcoming' ? 'Closes' : 'Closed'} {dayText(closeDayOf(lot))}
              {saleNameWhole(lot.saleName) && saleNameWhole(lot.saleName).toLowerCase() !== lot.auctionHouse.toLowerCase() ? ` · ${saleNameWhole(lot.saleName)}` : ''}
            </div>

          </div>
        </div>

        {/* THE DECISION, FIRST: the call in the one grammar every card prints, then three figures on one bar
            (Ask, Walk-away, Comps at the hammer: the figure the call was computed on). The all-in median, the
            odds and the calibration are behind "How this is measured". The call is the ENGINE's (label + pct
            from the signal the card already printed); the sheet computes no ratio of its own. A lot with no
            engine pool keeps the plain strip: the median and range of the sales listed, labelled all-in. */}
        <div className="cm-lead">
          {lead && (
            <p className="cm-call" data-tone={lead.tone}>
              <b>{lead.big}</b>
              <span>{lead.sub}</span>
            </p>
          )}
          {/* (E1) the one sentence that reconciles the call with the walk-away — the lot page's own */}
          {story && <p className="cm-story">{story}</p>}
          {marks.length > 0 && (
            <dl className="lp-v-nums cm-nums" data-n={marks.length} style={{ '--lp-n': marks.length } as React.CSSProperties}>
              {marks.map(m => (
                <div key={m.key} className="lp-v-num" title={`${m.long} ${m.text}`}>
                  <dt className="lp-v-num-k"><i className="lp-gk" aria-hidden><i className={`lp-g is-${m.key}`} /></i>{m.label}</dt>
                  <dd className="lp-v-num-v">{m.text}</dd>
                  <dd className="lp-v-num-s">{m.cap}</dd>
                </div>
              ))}
            </dl>
          )}
          {marks.length >= 2 && (
            <>
              <span className="sr-only">
                One money axis, at the hammer: {[...marks].sort((x, y) => x.usd - y.usd).map(m => `${m.long} ${m.text}`).join('; ')}.
              </span>
              <PositionBar marks={marks} bidTone={null} />
              <div className="lp-bar-cap"><span>{marks.some(m => m.key === 'walk') ? 'Green is the room under the walk-away.' : 'One axis, in dollars.'}</span><span>At the hammer, before premium</span></div>
            </>
          )}
          {!engineRead && compStats && archiveLoaded && !compsPending && (
            <dl className="lp-v-nums cm-nums" data-n={2} style={{ '--lp-n': 2 } as React.CSSProperties}>
              <div className="lp-v-num">
                <dt className="lp-v-num-k">{medianLabel}</dt>
                <dd className="lp-v-num-v">{fmtFace(compStats.median)}</dd>
                <dd className="lp-v-num-s">all-in · no call</dd>
              </div>
              <div className="lp-v-num">
                <dt className="lp-v-num-k">Range</dt>
                <dd className="lp-v-num-v">{fmtFace(compStats.low)}–{fmtFace(compStats.high)}</dd>
                <dd className="lp-v-num-s">of the sales listed</dd>
              </div>
            </dl>
          )}
          <LotValueBlock lot={lot} allLots={allLots} market={market} backtest={backtest} part="exact" />
          <CardCompsBlock lot={lot} />
          <LotValueBlock lot={lot} allLots={allLots} market={market} backtest={backtest} part="how" />
        </div>

        {/* Comparables — suppressed for card-comp lots (CardCompsBlock in the
            header already carries their same-card evidence; the poolIds resolve
            to sold-card ids that aren't in the client corpus). */}
        {!isCardComp && (
        <div className="comp-modal-comps">
          <div className="nsp-modal-cap" style={{ marginBottom: 4 }}>
            {/* the count is the CALL's basis (called.signal.basis — the pool
                the engine priced from), never the number of evidence rows
                the client managed to show; when fewer rows load than the
                basis, say so rather than shrink the call */}
            {called
              ? (() => {
                  // (Nov 30) one phrasing for the count, the lot page's:
                  // "9 of 17 comparable prints + 1 other work"
                  const n = sameN ?? (face.comps?.n || called.signal.basis || comparables.length);
                  const of = sameRows.length && sameRows.length < n ? `${sameRows.length} of ` : '';
                  const plus = otherRows.length ? ` + ${otherWorksCount(otherRows.length)}` : '';
                  if (sameN != null && !sameRows.length) return `The call — no comparable ${FORM_LABEL[called.signal.form]}${plus}`;
                  return called.signal.kind === 'edition'
                    ? `The call — this exact work, sold ${n} ${n === 1 ? 'time' : 'times'}${of ? ` · ${sameRows.length} listed` : ''}`
                    : `The call — ${of}${n} comparable ${formNoun(FORM_LABEL[called.signal.form], n)}${plus}${(lot as AuctionLot & { value?: { crossPlayer?: boolean } | null }).value?.crossPlayer ? ' · same-game jerseys, player-tier matched' : ''}`;
                })()
              : valued
                // (r7) the engine valued it without a call: its pool, its n
                ? sameN != null && !sameRows.length
                  ? `The pool — no comparable sales + ${otherWorksCount(otherRows.length)} · no call`
                  : `The pool — ${!compsPending && sameRows.length && sameRows.length < (sameN ?? valued.n) ? `${sameRows.length} of ` : ''}${sameN ?? valued.n} comparable ${formNoun('sales', sameN ?? valued.n)}${otherRows.length ? ` + ${otherWorksCount(otherRows.length)}` : ''} · no call`
              : band
                ? `Recent sold — ${band.n} comparable ${(FORM_LABEL as Record<string, string>)[band.form] || band.form}${band.confidence === 'low' ? ' · thin evidence' : ''}`
                : compsPending || comparables.length === 0
                  ? 'Context — comparable sales'
                  : lot.status === 'upcoming' && (lot.signal?.basis || 0) > 0
                    // crawl-signal lot whose pool arrived via the evidence
                    // fetch — these rows ARE the call's pool, never "no call";
                    // the count is the signal's basis, the rows are evidence
                    ? `The call — ${comparables.length < lot.signal!.basis! ? `${comparables.length} of ` : ''}${lot.signal!.basis} comparable sales`
                    : `Context — ${comparables.length} comparable sales (no call on this lot)`}
          </div>

          {!band && <div className="cm-basis">Sold prices are all-in: the hammer plus the buyer&rsquo;s premium.</div>}
          {/* Realized prices are hammer + premium, not an estimate call —
              Goldin runs bid auctions and publishes no estimates, so there is
              nothing to be above or below. Say so plainly. */}
          {band && (
            <div style={{
              fontSize: 12.5,
              letterSpacing: '-0.01em',
              color: 'var(--color-text-faint)',
              marginBottom: 16,
              lineHeight: 1.45,
            }}>
              Realized prices — winning bid plus buyer&rsquo;s premium. Goldin publishes no estimates.
            </div>
          )}

          {archiveFailed ? (
            <div style={{ padding: '36px 0', textAlign: 'center', color: 'var(--color-text-faint)', fontSize: 13.5 }}>
              Comparable sales couldn&rsquo;t be loaded.
              <button
                onClick={() => { setArchive(a => ({ ...a, archiveError: false })); retryArchiveLoad(); }}
                className="lx-pill"
                style={{ display: 'flex', margin: '14px auto 0', minHeight: 44 }}
              >
                Try again
              </button>
            </div>
          ) : (wantsArchive && !archiveLoaded) || compsPending ? (
            // Skeleton shaped like what arrives (band + stat strip + rows) so
            // the sheet doesn't jump when the evidence lands.
            <div aria-label="Loading comparable sales" role="status" style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <div style={{ height: 76, margin: '4px 12px 10px', borderRadius: 12, background: 'var(--color-bg-elevated)', opacity: 0.55 }} />
              <div style={{ height: 52, margin: '0 12px 14px', borderRadius: 12, background: 'var(--color-bg-elevated)', opacity: 0.4 }} />
              {[0, 1, 2, 3, 4].map(i => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '10px 12px', opacity: Math.max(0.12, 0.4 - i * 0.07) }}>
                  <div style={{ width: 52, height: 52, borderRadius: 10, background: 'var(--color-bg-elevated)', flexShrink: 0 }} />
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ height: 12, width: '38%', borderRadius: 4, background: 'var(--color-bg-elevated)' }} />
                    <div style={{ height: 10, width: '58%', borderRadius: 4, background: 'var(--color-bg-elevated)' }} />
                  </div>
                  <div style={{ height: 12, width: 48, borderRadius: 4, background: 'var(--color-bg-elevated)' }} />
                </div>
              ))}
            </div>
          ) : comparables.length === 0 ? (
            <div style={{
              padding: '40px 0',
              textAlign: 'center',
              color: 'var(--color-text-faint)',
              fontSize: 13.5,
            }}>
              {/* one message, one voice (LotPage's phrasing) — the header
                  above already dropped its own "0 comparable sales" count.
                  When the ENGINE called it, the pool exists in the deep corpus
                  — say that, never "no comps" against our own header. */}
              {(() => {
                const n = (called && (called.signal as { basis?: number }).basis) || valued?.n || (lot.status === 'upcoming' && lot.signal?.basis) || 0;
                return n > 0
                  ? <>The {n} sales behind this call sit in the deep corpus &mdash; the evidence rows couldn&rsquo;t be loaded right now.</>
                  : <>No comparable sales clear the gates for this lot &mdash; lectr doesn&rsquo;t manufacture a pool.</>;
              })()}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              {sameRows.map(({ lot: comp }, i) => renderRow(comp, i))}
              {otherRows.length > 0 && (
                <div className="nsp-modal-cap" style={{ margin: sameRows.length ? '18px 0 6px' : '0 0 6px' }}>{otherWorksLabel(maker.name)}</div>
              )}
              {otherRows.map(({ lot: comp }, i) => renderRow(comp, sameRows.length + i))}
            </div>
          )}
        </div>
        )}
        {/* SECONDARY (item 22): the ways on and the share point sit after the evidence — the sheet opens on the
            call, the three figures and the sales, not on a photograph and "Copy link" */}
        <div className="comp-modal-foot">
            <div className="comp-modal-ctas">
            {/* scheme-allowlisted (safe-href): a crawler-faulted URL means
                no house CTA at all — the in-app certificate still stands.
                THE primary (the one ink pill); on a phone it rides the bar
                at the foot of the sheet. */}
            {safeHref(lot.url) && (
              <a href={safeHref(lot.url)} target="_blank" rel="noopener noreferrer" className="lx-pill lx-pill--ink comp-modal-cta-main">
                View at {lot.auctionHouse} <Flick size={10} style={{ marginLeft: 0 }} />
              </a>
            )}
            {/* the in-app certificate — no journey should HAVE to exit
                to the house before the lot's own dossier (wayfinding: both
                page audits ranked this the top gap) */}
            <Link href={`/lot?id=${encodeURIComponent(lot.id)}`} className="lx-pill comp-modal-cta-main">
              Open the lot page <Flick size={10} />
            </Link>
            {/* the share point — every card's modal can mint the permalink */}
            <CopyLinkButton id={lot.id} />
          </div>
        </div>
        {/* PHONE: the two ways on, pinned to the foot of the sheet */}
        <div className="comp-modal-bar">
          {safeHref(lot.url) && (
            <a href={safeHref(lot.url)} target="_blank" rel="noopener noreferrer" className="lx-pill lx-pill--ink">
              View at {lot.auctionHouse} <Flick size={10} style={{ marginLeft: 0 }} />
            </a>
          )}
          <Link href={`/lot?id=${encodeURIComponent(lot.id)}`} className="lx-pill" style={safeHref(lot.url) ? undefined : { flex: 1 }}>
            Lot page <Flick size={10} />
          </Link>
        </div>
      </div>
    </div>
  , document.body);
}
