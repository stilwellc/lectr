'use client';

import { useCallback, useEffect, useInsertionEffect, useMemo, useRef, useState } from 'react';
import { encodeRefPath } from '../ref/ref-path';
import { drillRowFor, drillSlugFor } from '../lib/submarkets';
import { makerLineOf, catSubLineOf, drillLabelOf } from '../lib/lot-labels';
import { cardBadgesOf } from '../lib/facets';
import { loadCompEvidence, evRowsToLots } from '../lib/comp-evidence';
import { loadLotPack, loadLotFromShard, loadPageStats, loadMakerLots, packRowsToLots, type LotPack } from '../lib/page-data';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { trailPosition, setTrail, type TrailPosition } from '../lib/lot-trail';
import type { AuctionLot } from '../types';
import { ARTIST_LABEL, ARTIST_MARKET, MAKER_MARKETS } from '../constants';
import { callWords, compsAtHammerUsd, compsAllInUsd } from '../lib/call-figures';
import { useFullLotsOnDemand, useVisibilityTrigger, useSoldArchive, retryFullLoad, retryArchiveLoad, settleLiveRow } from '../hooks/useRayData';
import { useSavedLots } from '../hooks/useSavedLots';
import { useLearnVisit } from '../lib/recs-signals';
import { useRefs } from '../hooks/useRefs';
import { safeHref } from '../lib/safe-href';
import { closeDayOf, isLiveUpcoming, localToday, splitTitle, deglue, formatDate, craftTitle, httpsImg, sizedImg, cleanText, getUpcomingCounts, refLabel } from '../utils';
import { isSportsScienceObject, FORM_LABEL, scienceReferenceBand, cultureReferenceBand, contextComps } from '../lib/comps';
import { enginePoolOf } from '../lib/engine-pool';
import { lotFace, fmtFace, liveBidUsd, medianRowId, FACE_LABEL, callStory, MAXBID_POINT_PCT, projectedCloseFace, splitOtherWorks, otherWorksLabel, otherWorksCount, formNoun } from '../lib/lot-face';
import { lotAllInFactor, lotHammerFromAllIn } from '../lib/premiums';
import { lotFloor } from '../lib/verdict';
import { formatEstimate, lotSignal, confidenceMeter, signalWords } from './LotCard';
import { daysWord, Colophon } from './Terminal';
import { myMaxText, overMax } from '../profile/desk/mymax';
import { idAliases } from '../lib/recs';
import ArtistNav from './ArtistNav';
import FollowButton from './FollowButton';
import { lotFollowOf } from '../lib/lot-follow';
import Flick from './Flick';
// hotlinked photo that unmounts on failure so the monogram plate under it shows
import PlateImg from './PlateImg';
import { crossSibs } from '../lib/fold';
import { playerHrefOf } from '../lib/entity/aliases';
import { parseCard } from '../lib/cards';
import { editionIdentityKey, isEditionLot } from '../lib/identity';
import { addLotToCalendar } from '../lib/remind';
import { closeMs as houseCloseMs, closeIsTimed } from '../lib/house-tz';
import { decisionOf } from '../lib/lot-face';
import { ladderBasisText, rungView, valueRowFlags } from '../lib/card-record';
import { COPY_BTN_STYLE_ID, COPY_BTN_CSS, LOTPAGE_CSS } from './lotpage-css';

/**
 * LotPage — one lot as a PRODUCT PAGE (Nov 30 2026, the upgrade): the
 * photograph on a white plate (sticky on a desk; a quiet monogram when there
 * is none) beside the decision column — maker and lot number, the light title
 * (printed once), a compact two-column facts strip (the money / Closes /
 * House / Category), THE VERDICT as one decision card (a green head for a
 * below-market call, red for above, ink for a value with no call or a sold
 * result): the call in words and one figure, then bid / ask / walk-away /
 * comps in one row over one position bar (hammer basis), one status sentence
 * for where the bid sits against the walk-away, the honest odds line, and the
 * derivation behind "How this is measured"; the actions (on a phone the
 * primary and Save ride a bar fixed above the tab bar); "The numbers" card;
 * the comparable sales as a list (five, then "Show all"); the paper-trail
 * sections; and a related-lots row from the tape in memory. Serves BOTH
 * permalink shapes:
 *   /lot?id=<id>        — universal client resolution from the served data
 *   /lot/<id> (static)  — the flagged set, prerendered with initialLot so the
 *                         first paint (and the crawler) sees real content.
 * Sold lots print the realized price, never ask-forward framing; lots past
 * their hammer with no result say "result pending" (the desk's phrase).
 */

/** THE VALUE FLOOR a reader may bid against — lanes.ts valueFloor, the ONE
 *  floor rule (value.low only at non-low confidence, else 0.85 × the exact-
 *  card median at n ≥ 3). The old read here took value.low at ANY confidence
 *  and cardComps.med at n = 1, so "Max bid" and "still under the floor"
 *  leaned on a floor the engine itself would not certify. */
function gatedFloor(lot: AuctionLot): number | null {
  return lotFloor(lot);
}

/** (W23) THE LOT PAGE'S MONEY IN ONE FORMAT — lot-face fmtFace, the figure
 *  the decision line, the value and the max bid print — with estimate-text's
 *  wording (formatEstimate / estimateOnly) but never its whole-K rounding: a
 *  $1,272 bid read "$1K bid", its all-in "$2K", beside "projected close
 *  ~$3.3K"; one Bonhams estimate read "$7K–$9K est." in the byline and
 *  "estimate $6.9K–$9.2K" in the decision line under it. */
const foldText = (t: string | null | undefined): string =>
  String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** A RANGE prints the one money format (fmtFace) without padded zeros: "$1M–$2M", "$1.5M–$2M" — never
 *  "$1.00M–$2.00M". The figures are the same; only the trailing zeros of a round bound go. */
const trimFig = (t: string) => t.replace(/(\.\d*?)0+(?=[KMB]$)/, '$1').replace(/\.(?=[KMB]$)/, '');
function rangeFace(lo: number, hi: number): string {
  const a = trimFig(fmtFace(lo)), b = trimFig(fmtFace(hi));
  return a === b ? a : `${a}–${b}`;
}
function estimateFaceOnly(lot: AuctionLot): string {
  const lo = lot.estimateLow || 0, hi = lot.estimateHigh || 0;
  if (lo > 0 && hi > 0) return rangeFace(lo, hi);
  if (lo > 0) return `from ${fmtFace(lo)}`;
  if (hi > 0) return `to ${fmtFace(hi)}`;
  return '—';
}
function estimateFace(lot: AuctionLot): string {
  if (lot.estimateLow && lot.estimateHigh) return `${estimateFaceOnly(lot)} est.`;
  // a bid sale's live bid is the honest number (formatEstimate's rule)
  if (lot.currentBid && lot.currentBid > 0) {
    // (Oct 29 parity) the desk, the paper and this page read one live bid in USD (lot-face.liveBidUsd)
    return `${fmtFace(liveBidUsd(lot) ?? lot.currentBid)} bid${lot.bidCount ? ` · ${lot.bidCount} ${lot.bidCount === 1 ? 'bid' : 'bids'}` : ''}`;
  }
  if (lot.estimateLow || lot.estimateHigh) return `${estimateFaceOnly(lot)} est.`;
  return formatEstimate(lot);
}

/** "Dec 9" inside the reader's year, "Dec 9, 2025" outside it */
export function dayText(iso: string): string {
  const s = formatDate(iso);
  return s.replace(new RegExp(`, ${new Date().getFullYear()}$`), '');
}

// (W27) re-exported for importers that still read it from here
export { LOTPAGE_CSS };

const SITE = 'https://lectr.bid';
export function lotPermalink(id: string): string {
  // the canonical address: the path form the page itself keeps in the address
  // bar (app/lot/page.tsx) and the one link previews are served on
  return `${SITE}/lot/${encodeURIComponent(id)}`;
}

/** The share affordance: copies the universal permalink, confirms for 1.5s.
    The quiet pill skin (lotpage-css COPY_BTN_CSS) — never gold, never green/red. */
export function CopyLinkButton({ id, style, compact }: {
  id: string; style?: React.CSSProperties;
  /** "Copy" — the lot page's five-button row fits one desktop line */
  compact?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);
  useInsertionEffect(() => {
    if (document.getElementById(COPY_BTN_STYLE_ID)) return;
    const el = document.createElement('style');
    el.id = COPY_BTN_STYLE_ID;
    el.textContent = COPY_BTN_CSS;
    document.head.appendChild(el);
  }, []);
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);

  const onCopy = async () => {
    const url = lotPermalink(id);
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // clipboard API denied (http, permissions) — the textarea fallback
      const ta = document.createElement('textarea');
      ta.value = url;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch { /* nothing left to try */ }
      document.body.removeChild(ta);
    }
    setCopied(true);
    say('Link copied');
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <button type="button" className="lectr-lot-copy" data-copied={copied} onClick={onCopy} style={style} title={compact ? 'Copy link' : undefined} aria-live="polite">
      {copied ? (
        <svg width="11" height="11" viewBox="0 0 14 14" fill="none" aria-hidden="true">
          <path d="M2.5 7.5l3 3 6-7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </svg>
      ) : (
        <svg width="12" height="12" viewBox="0 0 14 14" fill="none" aria-hidden="true">
          <path d="M5.75 8.25a2.5 2.5 0 003.54 0l2.5-2.5a2.5 2.5 0 10-3.54-3.54l-1 1" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <path d="M8.25 5.75a2.5 2.5 0 00-3.54 0l-2.5 2.5a2.5 2.5 0 103.54 3.54l1-1" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </svg>
      )}
      {copied ? 'Copied' : compact ? 'Copy' : 'Copy link'}
    </button>
  );
}

/** One row of "The numbers" card: the label on the left with ONE short basis
    line under it, the figure on the right (mono; a link or a name prints in
    the text face). Tone is lamp-lawful: up/down only ever carry the signal's
    own direction. */
function LeaderRow({ k, v, tone, sub, children }: {
  k: string; v?: string; tone?: 'up' | 'down'; sub?: string; children?: React.ReactNode;
}) {
  const [whole, setWhole] = useState(false);
  return (
    <div className="lp-row" data-whole={whole || undefined} onClick={sub ? () => setWhole(w => !w) : undefined}>
      <span className="lp-row-k">{k}{sub && <small title={sub}>{sub}</small>}</span>
      <span className={`lp-row-v${children != null ? ' is-text' : ''}${tone ? ` ${tone}` : ''}`}>{children ?? v}</span>
    </div>
  );
}


/** (pass 17) THE WAY BACK — a reader who arrived from their desk gets one
 *  slim line at the top: history.back() lands them where they left it (the
 *  desk's restore, profile/desk/restore). The referrer decides (links stay
 *  clean); `?from=desk` is honoured too. Rendered after mount only. */
function BackToDesk({ fallback = null }: { fallback?: React.ReactNode }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    try {
      const ref = document.referrer ? new URL(document.referrer) : null;
      const fromRef = !!ref && ref.origin === window.location.origin && /^\/profile(?:\/|$)/.test(ref.pathname);
      const fromQuery = new URLSearchParams(window.location.search).get('from') === 'desk';
      setShow((fromRef || fromQuery) && window.history.length > 1);
    } catch { setShow(false); }
  }, []);
  if (!show) return <>{fallback}</>;
  return (
    <button type="button" className="lectr-lot-back lp-ctx-back" onClick={() => window.history.back()}>
      <span aria-hidden>‹</span> Your desk
    </button>
  );
}

/* ── THE FLOWS (Nov 30 2026, round 2) ─────────────────────────────────────
   The lot page is the junction of every journey, so it carries three pieces
   of navigation state — none of it data:
   · THE TRAIL (app/lib/lot-trail): the list the reader opened this lot from.
     The page shows "‹ <list>", "3 of 24" and Previous / Next (←/→ on a desk, a
     slim row above the action bar and a swipe on the photograph on a phone).
   · THE VIEW: scroll position and which disclosures are open, per lot, in
     sessionStorage — restored when the reader comes BACK to the lot (from a
     comp, the public record, a maker), never on a fresh visit.
   · THE WATCH FLOW: Watch → My max (the walk-away offered) → a toast → Bid. */
type MaxAt = 'bar' | 'row' | 'side';
const lotHrefOf = (id: string) => `/lot?id=${encodeURIComponent(id)}`;

/** the one toast (the shell's host, app/components/Toast) */
function say(text: string, href?: string, hrefLabel?: string) {
  // after the control has settled in place (the My max step closing changes the
  // bar's height, and the toast measures the bar it sits over)
  window.setTimeout(() => {
    try { window.dispatchEvent(new CustomEvent('lectr:toast', { detail: { text, href, hrefLabel } })); } catch { /* no host: the control already changed in place */ }
  }, 90);
}

/** "18000", "18k", "$1.2m" → dollars; '' → null (clear); anything else → NaN */
function parseUsd(s: string): number | null {
  const t = s.trim().toLowerCase().replace(/[$,\s]/g, '');
  if (!t) return null;
  const m = t.match(/^(\d+(?:\.\d+)?)([km]?)$/);
  if (!m) return NaN;
  return Math.round(Number(m[1]) * (m[2] === 'm' ? 1e6 : m[2] === 'k' ? 1e3 : 1));
}

// a Back / Forward landing is told apart from a fresh visit by the popstate
// that precedes the mount (client navigation) or the document's own
// navigation type (a full load from history, or a reload)
let lastPopAt = 0;
let firstLotMount = true;
if (typeof window !== 'undefined') window.addEventListener('popstate', () => { lastPopAt = Date.now(); });
function cameBack(): boolean {
  const first = firstLotMount;
  firstLotMount = false;
  if (Date.now() - lastPopAt < 4000) return true;
  if (!first) return false;
  try {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    return nav?.type === 'back_forward' || nav?.type === 'reload';
  } catch { return false; }
}
interface LotView { y: number; comps: boolean; nums: boolean; ladder: boolean; how: boolean }
const viewKey = (id: string) => `lectr:lotview:${id}`;
function readView(id: string): LotView | null {
  try {
    const v = JSON.parse(window.sessionStorage.getItem(viewKey(id)) || 'null') as Partial<LotView> | null;
    return v && typeof v.y === 'number' ? { y: v.y, comps: !!v.comps, nums: !!v.nums, ladder: !!v.ladder, how: !!v.how } : null;
  } catch { return null; }
}

/** The phase-3 trigger, isolated so only Goldin-sports/science needs mount it
    (useSoldArchive fetches on mount by contract — the 10MB tier must never
    ride along on an art lot's permalink). Renders nothing. */
function ArchiveProbe({ onState }: {
  onState: (s: { soldArchive: AuctionLot[]; archiveLoaded: boolean; archiveError: boolean }) => void;
}) {
  const { soldArchive, archiveLoaded, archiveError } = useSoldArchive();
  useEffect(() => {
    onState({ soldArchive, archiveLoaded, archiveError });
  }, [soldArchive, archiveLoaded, archiveError, onState]);
  return null;
}

/** The reference certificate row — the /ref dossier link renders ONLY when
    refs.json proves the page exists (dynamicParams=false: every ungated link
    is a potential 404 — A2-3 measured 3/3 watch lots dead). Isolated as a
    child so only watch lots with a reference pay the lazy refs.json fetch
    (useRefs is module-cached; the maker dossier already shares it). While
    refs are unloaded or failed, the row prints the plain label — never a
    maybe-404 link. */
function ReferenceRow({ maker, reference }: { maker: string; reference: string }) {
  const { refs } = useRefs();
  const exists = useMemo(
    // the static page's own truth condition: a refs.json row whose encoded
    // path equals this reference's encoded path (ref-path codec, both sides)
    () => !!refs && refs.some(r => r.maker === maker && encodeRefPath(r.ref) === encodeRefPath(reference)),
    [refs, maker, reference],
  );
  return (
    <LeaderRow k="Reference">
      {exists ? (
        <Link href={`/ref/${maker}/${encodeRefPath(reference)}`} style={{ color: 'inherit', textDecoration: 'none' }}>
          {refLabel(reference)} <Flick size={10} style={{ marginLeft: 2 }} />
        </Link>
      ) : (
        refLabel(reference)
      )}
    </LeaderRow>
  );
}

/** A comp row's link: the sold lot's own page on lectr (its house link is
    there, and Back returns to this list where it was); a row with no id keeps
    the house's page. safe-href: undefined renders a non-navigating row. */
function CompLink({ id, url, className, median, children }: {
  id?: string | null; url?: string | null; className: string; median?: boolean; children: React.ReactNode;
}) {
  return id
    ? <Link href={lotHrefOf(String(id))} className={className} data-median={median ? '' : undefined}>{children}</Link>
    : <a href={safeHref(url)} target="_blank" rel="noopener noreferrer" className={className} data-median={median ? '' : undefined}>{children}</a>;
}

/** One sold row in the paper-trail sections (same card, same reference, same
    edition) — the comp ledger's row grammar; a row with a lot id links to its
    own certificate. */
function TrailRow({ id, when, house, title, img, price, note }: {
  id?: string | null; when: string; house?: string | null; title?: string | null; img?: string | null; price: number;
  /** a same-card row's meta, in place of "same card, same grade" */
  note?: string;
}) {
  const inner = (
    <>
      {(img || title) && (
        <span className="lectr-lot-comp-thumb" aria-hidden>
          <span>{(craftTitle(title || '') || '?').charAt(0)}</span>
          {img && <PlateImg src={sizedImg(httpsImg(img), 160)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />}
        </span>
      )}
      <span className="lectr-lot-comp-t">
        <span className="lectr-lot-comp-title" style={{ display: 'block' }}>{title ? craftTitle(title) : when}</span>
        <span className="lectr-lot-comp-meta" style={{ display: 'block' }}>
          {house && <span>{house}</span>}
          {title ? `${house ? ' · ' : ''}${when}` : house ? '' : (note ?? 'same card, same grade')}
        </span>
      </span>
      <span className="lectr-lot-comp-p">{fmtFace(price)}</span>
    </>
  );
  return id
    ? <Link href={`/lot?id=${encodeURIComponent(id)}`} className="lectr-lot-comp">{inner}</Link>
    : <span className="lectr-lot-comp" style={{ cursor: 'default' }}>{inner}</span>;
}

/** the reference's dossier entry and its recent sales (refs.json) — one read
    for the record section and the comps section's dossier link */
function useRefRecord(maker: string, reference: string, selfId: string) {
  const { refs } = useRefs();
  const entry = useMemo(
    () => refs?.find(r => r.maker === maker && encodeRefPath(r.ref) === encodeRefPath(reference)) || null,
    [refs, maker, reference],
  );
  const rows = useMemo(() => (entry?.recent || []).filter(r => r.id !== selfId && r.p > 0).slice(0, 8), [entry, selfId]);
  return { entry, rows };
}

/** the reference record's rows are the very sales the comps list prints */
function sameAsComps(rows: readonly { id: string }[], compIds: readonly string[]): boolean {
  if (!rows.length || !compIds.length) return false;
  const ids = new Set(compIds);
  return rows.every(r => ids.has(String(r.id)));
}

/** THE REFERENCE'S OWN RECORD — a watch lot whose reference has a dossier
    (refs.json) shows that reference's most recent sales beside the
    certificate: the exact model, every house, realized prices. Identity is
    the dossier's own (maker + reference, ref-path codec both sides — the
    ReferenceRow's existence test), never similarity. */
function ReferenceSales({ maker, reference, selfId, quietMedian, compIds }: {
  maker: string; reference: string; selfId: string;
  /** (W23) the page already prints this lot's comps median — the dossier's
   *  all-sales median (every metal, every dial: Daytona 6265 "$59K median ·
   *  150 sales" over a gold lot's "$78K" comps median) would be a second
   *  median for the same question; the count stays */
  quietMedian?: boolean;
  /** (Nov 30) the ids the comps list prints: when these rows ARE those rows
   *  the page lists them once (the comps), with a link to the dossier there */
  compIds: readonly string[];
}) {
  const { entry, rows } = useRefRecord(maker, reference, selfId);
  const [open, setOpen] = useState(false);
  if (!entry || !rows.length || sameAsComps(rows, compIds)) return null;
  const shown = open || rows.length <= 6 ? rows : rows.slice(0, 5);
  return (
    <section className="lectr-lot-comps lectr-lot-record" aria-label="This reference, recent sales">
      <div className="lp-sec-h">
        <h2>This reference, recent sales</h2>
        <span className="lp-sec-ctx">
          {quietMedian
            ? `${entry.n.toLocaleString()} ${entry.n === 1 ? 'sale' : 'sales'} of this reference on file`
            : `${fmtFace(entry.medianUsd)} median · ${entry.n.toLocaleString()} ${entry.n === 1 ? 'sale' : 'sales'}`}
        {' · all-in realized'}</span>
      </div>
      <div style={{ marginTop: 6 }}>
        {shown.map(r => (
          <TrailRow key={r.id} id={r.id} title={r.t} house={r.h} img={r.img} price={r.p}
            when={formatDate(r.d, { month: 'short', year: 'numeric' })} />
        ))}
      </div>
      {shown.length < rows.length && (
        <button type="button" className="lx-pill lx-pill--quiet lp-showall" onClick={() => setOpen(true)} aria-expanded={false}>
          Show all {rows.length}
        </button>
      )}
      <Link href={`/ref/${maker}/${encodeRefPath(reference)}`} className="lectr-lot-more">
        The {refLabel(reference)} dossier <Flick size={10} />
      </Link>
    </section>
  );
}

/** the comps list's foot on a watch lot whose reference record is these same
    sales: the one list stands, and this is the way to the reference's dossier */
function RefDossierLink({ maker, reference, selfId, compIds }: {
  maker: string; reference: string; selfId: string; compIds: readonly string[];
}) {
  const { entry, rows } = useRefRecord(maker, reference, selfId);
  if (!entry || !sameAsComps(rows, compIds)) return null;
  return (
    <Link href={`/ref/${maker}/${encodeRefPath(reference)}`} className="lectr-lot-more">
      These are this reference&rsquo;s recent sales. The {refLabel(reference)} dossier, {entry.n.toLocaleString()} {entry.n === 1 ? 'sale' : 'sales'} on file <Flick size={10} />
    </Link>
  );
}

/** a sale name the feed cut mid-phrase ("… Featuring Sports, Encapsulation
    and") ends at its last separator, never on a dangling connective; a whole
    name prints whole */
const DANGLING = /(?:[,;:&—–-]|\b(?:and|or|of|the|for|with|from|featuring|including))\s*$/i;
export function saleNameWhole(raw: string | null | undefined): string {
  let s = cleanText(raw || '').replace(/[\s.…]+$/, '').trim();
  if (!s || !DANGLING.test(s)) return s;
  const cut = Math.max(s.lastIndexOf(', '), s.lastIndexOf('; '), s.lastIndexOf(': '), s.lastIndexOf(' — '), s.lastIndexOf(' – '), s.lastIndexOf(' - '), s.lastIndexOf(' | '));
  if (cut >= 12) s = s.slice(0, cut).trim();
  for (let i = 0; i < 4 && DANGLING.test(s); i++) s = s.replace(DANGLING, '').trim();
  return s;
}

/* ── THE POSITION BAR (Nov 30 2026, the upgrade) ──────────────────────────
   The decision card prints up to four figures in one row — the live bid, the
   ask (the estimate midpoint as this house clears it), the walk-away (lectr's
   max bid) and the comps median before premium — and ONE track under them
   with a marker for each, positions linear in dollars at the hammer. Every
   figure is lot-face's (or the lot's own estimate / bid); nothing is derived
   here but the positions. A missing figure has no cell and no marker. */
export type MarkKey = 'bid' | 'ask' | 'walk' | 'comps';
export interface Mark { key: MarkKey; label: string; cap: string; long: string; usd: number; text: string; x: number }
const pct2 = (n: number) => Math.round(n * 100) / 100;

export function marksOf({ ask, askAdjusted, walk, bid, bidCap, comps }: {
  ask: number | null; askAdjusted: boolean; walk: number | null; bid: number | null; bidCap: string; comps: number | null;
}): Mark[] {
  const ok = (n: number | null): n is number => n != null && isFinite(n) && n > 0;
  const pts: Omit<Mark, 'x'>[] = [];
  if (ok(bid)) pts.push({ key: 'bid', label: 'Bid', cap: bidCap, long: 'live bid', usd: bid, text: fmtFace(bid) });
  if (ok(ask)) pts.push({
    key: 'ask', label: 'Ask', cap: askAdjusted ? 'adj. estimate' : 'estimate',
    long: askAdjusted ? 'ask (the estimate midpoint as this house clears it)' : 'ask (the estimate midpoint)',
    usd: ask, text: fmtFace(ask),
  });
  if (ok(walk)) pts.push({ key: 'walk', label: 'Walk-away', cap: 'lectr stops here', long: 'walk-away (the most lectr would bid)', usd: walk, text: fmtFace(walk) });
  if (ok(comps)) pts.push({ key: 'comps', label: 'Comps sold', cap: 'at the hammer', long: 'comps sold (their median at the hammer, before premium)', usd: comps, text: fmtFace(comps) });
  if (!pts.length) return [];
  // (E1) ONE SEQUENCE, LOW → HIGH: the cells read in dollar order (Ask · Walk-away · Comps sold on a flagged lot),
  // the live bid where it falls — the same order as the markers on the bar under them. Ties keep the order above.
  pts.sort((a, b) => a.usd - b.usd);
  const lo = Math.min(...pts.map(p => p.usd)), hi = Math.max(...pts.map(p => p.usd));
  // a little under the lowest, a little over the highest
  const pad = hi > lo ? (hi - lo) * 0.12 : hi * 0.1;
  const a0 = Math.max(0, lo - pad), a1 = hi + pad;
  return pts.map(p => ({ ...p, x: pct2(((p.usd - a0) / (a1 - a0)) * 100) }));
}

/** THE COLLISION CASE. Two figures that are equal or near (an ask and a
    walk-away both at $1.1K) used to print one glyph through the other. Each
    marker keeps its true place in dollars until two would touch; then the
    touching ones stand side by side, in dollar order, centred on the place
    they share. Measured in pixels (the track is 280px on a small phone, 560px
    on a desk), so nothing moves that does not have to. */
const MARK_GAP = 17;
export function PositionBar({ marks, bidTone }: { marks: Mark[]; bidTone: 'good' | 'bad' | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const [dx, setDx] = useState<Partial<Record<MarkKey, number>>>({});
  const shape = marks.map(m => `${m.key}:${m.x}`).join('|');
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const lay = () => {
      const w = el.clientWidth;
      if (!w) return;
      const pts = marks.map((m, i) => ({ key: m.key, i, px: (m.x / 100) * w })).sort((a, b) => a.px - b.px || a.i - b.i);
      let groups = pts.map(p => ({ items: [p], c: p.px }));
      for (let merged = true; merged;) {
        merged = false;
        for (let g = 0; g < groups.length - 1; g++) {
          const A = groups[g], B = groups[g + 1];
          const aRight = A.c + ((A.items.length - 1) / 2) * MARK_GAP, bLeft = B.c - ((B.items.length - 1) / 2) * MARK_GAP;
          if (bLeft - aRight < MARK_GAP) {
            const items = [...A.items, ...B.items];
            groups = [...groups.slice(0, g), { items, c: items.reduce((s, p) => s + p.px, 0) / items.length }, ...groups.slice(g + 2)];
            merged = true;
            break;
          }
        }
      }
      const next: Partial<Record<MarkKey, number>> = {};
      for (const g of groups) {
        const half = ((g.items.length - 1) / 2) * MARK_GAP;
        const c = Math.min(Math.max(g.c, half), Math.max(half, w - half));
        g.items.forEach((p, j) => { const d = Math.round(c - half + j * MARK_GAP - p.px); if (d) next[p.key] = d; });
      }
      setDx(prev => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    };
    lay();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(lay) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
    // the marks are read through `shape` (their keys and places)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape]);
  const walk = marks.find(m => m.key === 'walk') || null;
  return (
    <div className="lp-bar" data-rail aria-hidden ref={ref}>
      <span className="lp-bar-track" />
      {walk && <span className="lp-bar-room" style={{ width: `calc(${walk.x}% + ${6 + (dx.walk || 0)}px)` }} />}
      {marks.map(m => (
        <span key={m.key} className="lp-bar-mark" data-tick={m.key} style={{ left: dx[m.key] ? `calc(${m.x}% + ${dx[m.key]}px)` : `${m.x}%` }}>
          <i className={`lp-g is-${m.key}${m.key === 'bid' && bidTone ? ` is-${bidTone}` : ''}`} />
        </span>
      ))}
    </div>
  );
}

/** the ladder rung a card lot sits on ("PSA 8") — the build's own key
    (gradeCo + gradeNum off the title, scripts/build-market) */
function ownRungOf(lot: AuctionLot): string | null {
  const c = parseCard(lot.title || '');
  return c.gradeCo && c.gradeNum != null ? `${c.gradeCo} ${c.gradeNum}` : null;
}

/** the grade ladder folds to the rungs around the lot's own grade past this */
const LADDER_FOLD = 7;

/** THE VERDICT, ON ITS WAY: the decision card's own shape (the head, three figures, the bar). Shown while the lot
    or its value is still arriving, so the page never says "no call" about a lot it has not read yet. */
function VerdictSkeleton() {
  const bar = (w: number | string, h: number, mb = 0) => <span className="lectr-lot-skel-block" style={{ display: 'block', width: w, height: h, marginBottom: mb }} />;
  return (
    <div className="lp-v lp-v-skel" role="status" aria-label="Reading this lot">
      <div className="lectr-lot-skel-block" style={{ height: 96, borderRadius: 0 }} aria-hidden />
      <div className="lp-v-body" style={{ paddingBottom: 20 }} aria-hidden>
        <div className="lp-v-nums">
          {[0, 1, 2].map(i => <div key={i} className="lp-v-num">{bar(48, 10, 4)}{bar(64, 20)}</div>)}
        </div>
        <div style={{ marginTop: 18 }}>{bar('100%', 6)}</div>
      </div>
    </div>
  );
}

/** The loading state — the page's own shape (the photograph plate, the
    title, the facts strip, the verdict card), no spinners. Also the Suspense
    fallback for the query route. */
export function LotPageSkeleton() {
  const bar = (w: number | string, h: number, mb = 0) => <span className="lectr-lot-skel-block" style={{ display: 'block', width: w, height: h, marginBottom: mb }} />;
  return (
    <div className="lectr-lot rail" aria-busy="true" aria-label="Loading lot">
      <style dangerouslySetInnerHTML={{ __html: LOTPAGE_CSS }} />
      {/* the context row's place (a desk; a phone's way back rides the top bar) */}
      <div className="lp-ctx" aria-hidden />
      <div className="lectr-lot-grid">
        <div className="lectr-lot-cola">
          <div className="lp-photo-plate lectr-lot-skel-block" />
        </div>
        <div className="lectr-lot-colb">
          {bar(150, 11, 12)}
          {bar('82%', 30, 8)}
          {bar('54%', 30, 0)}
          <div className="lp-facts" aria-hidden>
            {[0, 1, 2, 3].map(i => (
              <div key={i} className={`lp-fact${i > 1 ? ' lp-fact-wide' : ''}`}>{bar(54, 10, 5)}{bar(i % 2 ? 96 : 122, 14)}</div>
            ))}
          </div>
          <VerdictSkeleton />
        </div>
      </div>
    </div>
  );
}


function NotOnTheBook({ id, crumb }: { id: string; crumb?: React.ReactNode }) {
  return (
    <div className="lectr-lot rail">
      <style dangerouslySetInnerHTML={{ __html: LOTPAGE_CSS }} />
      {crumb}
      <div className="lp-dead">
        <h1>This lot isn&rsquo;t on the book</h1>
        <p>{id ? 'It has left the tape, or the link is misprinted.' : 'No lot number in this link.'}</p>
        <div className="lp-next">
          <Link href="/value" className="lx-pill lx-pill--ink">The value desk</Link>
          <Link href="/makers" className="lx-pill">Makers</Link>
          <Link href="/" className="lx-pill">On the block</Link>
        </div>
      </div>
    </div>
  );
}

export default function LotPage({ lotId, initialLot }: {
  lotId: string;
  /** the build-time lot for the static flagged set — first paint is instant
      and the crawler sees real content; live data supersedes it on arrival */
  initialLot?: AuctionLot | null;
}) {
  // LAZY CORPUS (Sep 2026 perf pass). This page used to stream the whole sold
  // corpus (~35MB brotli) on mount — even when the certificate had already
  // resolved from the eager tape, the prerendered initialLot, or the Supabase
  // fast path below, and even for a reader who never scrolled to the comps.
  // Now the corpus is requested only when THIS lot's own stamped fields say
  // the page will compute a number from it (needsCorpusRead), or when the
  // comps section becomes reachable (compsSentinel). Nothing this page can
  // eventually show has been given up — it just arrives on demand.
  const { allLots, loading, fullLoaded, fullError, lastCrawl, market, totalLots, sources, requestFullLots } =
    useFullLotsOnDemand(false);
  const { savedIds, isSaved, toggle, savedMeta, setSavedFields } = useSavedLots();
  // (pass 17) the save this lot sits under — the saved id may be an alias of
  // the canonical id (the desk resolves saves the same way, derive.resolveSaved)
  const savedId = useMemo(() => savedIds.find(id => id === lotId || idAliases(id).includes(lotId)) ?? null, [savedIds, lotId]);
  const myMax = useMemo(() => { const m = savedId ? savedMeta[savedId]?.maxUsd : null; return typeof m === 'number' && m > 0 ? m : null; }, [savedId, savedMeta]);
  // Date.now() lives behind mount so SSG HTML (built on another day) never
  // hydrates against a different "in Nd" string.
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  const [imgFailed, setImgFailed] = useState(false);
  const [imgNat, setImgNat] = useState<{ w: number; h: number } | null>(null);
  // a clamped title / description opens whole on a tap (a phone has no hover for the title attribute)
  const [headOpen, setHeadOpen] = useState(false);
  // a desk has no fixed action bar: once the actions row scrolls away, the
  // call and the two actions ride under the photograph
  const ctasRef = useRef<HTMLDivElement>(null);
  const [ctasGone, setCtasGone] = useState(false);

  const live = useMemo(() => allLots.find(l => l.id === lotId) || null, [allLots, lotId]);

  // Phase-3 sold-archive tier (10MB, Goldin) — mounted ONLY when this page can
  // actually need it: a resolved sports/science object (band pool) or an
  // unresolved goldin-* id after the main corpus finished (sports sold lots
  // live nowhere else). Every archive id is goldin-*, so a fake art id never
  // pays the download to learn it's fake.
  const [archive, setArchive] = useState<{ soldArchive: AuctionLot[]; archiveLoaded: boolean; archiveError: boolean }>({
    soldArchive: [], archiveLoaded: false, archiveError: false,
  });
  // Phase-2 permalink fast path — one indexed row from the Supabase lots
  // table resolves the certificate in ~1KB instead of waiting on the 25MB
  // shard stream. It is also the long memory: rows are upserted nightly and
  // sold rows are kept 24 months, so a permalink keeps resolving well after
  // the lot rolls off the tape. Live shard data supersedes it the moment it
  // arrives.
  const [dbLot, setDbLot] = useState<AuctionLot | null>(null);
  const [dbSettled, setDbSettled] = useState(false);
  useEffect(() => {
    const dbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const dbAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!lotId || !dbUrl || !dbAnon || live || initialLot) { setDbSettled(true); return; }
    let dead = false;
    fetch(`${dbUrl}/rest/v1/lots?id=eq.${encodeURIComponent(lotId)}&select=data`, {
      headers: { apikey: dbAnon, Authorization: `Bearer ${dbAnon}` },
    })
      .then(r => (r.ok ? r.json() : []))
      .then(rows => { if (!dead && rows?.[0]?.data) setDbLot(rows[0].data as AuctionLot); })
      .catch(() => { /* shards remain the resolution path */ })
      .finally(() => { if (!dead) setDbSettled(true); });
    return () => { dead = true; };
    // one shot per id on mount — live/initialLot arriving later is fine, they win below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lotId]);
  // SINGLE-SHARD RESOLUTION (Sep 27 2026): a permalink the eager tape, the
  // prerender and Supabase all missed used to pull the WHOLE corpus (~35MB)
  // to find one row. The build's lot index (pages/lot-idx-XX.json, ~20KB)
  // names the one served shard that carries the id — fetch only that.
  // undefined = looking · null = the index answered "not on the book" ·
  // 'noindex' = no index on this data build (fall back to the corpus).
  const [shardLot, setShardLot] = useState<AuctionLot | null | undefined | 'noindex'>(undefined);
  useEffect(() => {
    if (!lotId || live || initialLot) { setShardLot(null); return; }
    if (loading) return;                       // wait for the crawl stamp (?v=)
    let dead = false;
    loadLotFromShard(lotId, lastCrawl).then(r => {
      if (dead) return;
      setShardLot(r.indexed ? r.lot : 'noindex');
    });
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lotId, loading]);
  const shardHit = shardLot && shardLot !== 'noindex' ? shardLot : null;
  // (r9, QA4 B1) a row resolved off the eager tape (prerender, Supabase, the
  // per-lot shard) is nightly history: a stale 'upcoming' on a lot the eager
  // book closed out settles to closed (app/lib/live-pool) — never "Current bid"
  const offTape = initialLot || dbLot || shardHit || null;
  const settledOffTape = useMemo(() => (offTape && !loading ? settleLiveRow(offTape) : offTape), [offTape, loading]);
  const preResolved = live || settledOffTape || null;

  // THE LOT PACK: the build-time corpus reads for this upcoming lot (comps,
  // band, appraisal, reference band, provenance) — ~15KB instead of the
  // corpus. undefined = loading · null = no pack (not an upcoming lot, or a
  // data build that predates the emitter → the corpus paths below stand).
  const [pack, setPack] = useState<LotPack | null | undefined>(undefined);
  useEffect(() => {
    if (!lotId) { setPack(null); return; }
    if (loading) return;
    let dead = false;
    loadLotPack(lotId, lastCrawl).then(p => { if (!dead) setPack(p); });
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lotId, loading]);
  const hasPack = !!pack && !fullLoaded;
  // set when no maker shard could answer → the corpus (+ archive) path stands
  const [poolFallback, setPoolFallback] = useState(false);
  const isGoldinId = lotId.startsWith('goldin');
  const wantsArchive =
    (!!preResolved && isSportsScienceObject(preResolved) && pack === null && poolFallback) ||
    (!preResolved && isGoldinId && shardLot === 'noindex' && (fullLoaded || fullError));
  const archiveLot = useMemo(
    () => (!preResolved && archive.archiveLoaded ? archive.soldArchive.find(l => l.id === lotId) || null : null),
    [preResolved, archive.archiveLoaded, archive.soldArchive, lotId],
  );
  const lot = preResolved || archiveLot;
  // on-device memory (app/lib/recs-signals): an opened lot leans "Lots you
  // may like" toward its kind — never sent anywhere
  useLearnVisit('lot', lot ? lot.id : null, () => (lot ? { lot } : null));

  // THE MAKER POOL (Sep 27 2026): every comp read here (signalWithPool,
  // appraiseLot, soldCompBand, the science reference band) pools SAME-ARTIST
  // rows only — so a lot with no build-time pack (a settled lot) reads its
  // comps over its maker's own shard (pages/maker-<slug>-N.json, archive tier
  // included for sports/science) instead of the ~35MB corpus. Same pool, same
  // answer; a maker without a shard (or an old data build) still asks for
  // the corpus.
  const [makerPool, setMakerPool] = useState<AuctionLot[] | null>(null);

  const poolAsked = useRef(false);
  const requestPool = useCallback(() => {
    if (poolAsked.current || fullLoaded) return;
    poolAsked.current = true;
    const artist = lot?.artist;
    const fallback = () => { setPoolFallback(true); requestFullLots(); };
    if (!artist) { fallback(); return; }
    loadPageStats().then(st => {
      const n = st?.makerShards?.[artist];
      if (!n) { fallback(); return; }
      loadMakerLots(artist, n, lastCrawl).then(rows => {
        if (rows) setMakerPool(rows); else fallback();
      });
    });
  }, [lot, fullLoaded, requestFullLots, lastCrawl]);
  const poolLots = fullLoaded || !makerPool ? allLots : makerPool;
  // a settled sports/science object prints its realized band near the top —
  // ask for the maker pool at mount (it replaces the 25MB archive probe)
  useEffect(() => {
    if (lot && pack === null && isSportsScienceObject(lot)) requestPool();
  }, [lot, pack, requestPool]);

  /* ── THE CORPUS GATE ───────────────────────────────────────────────────
     Read off the lot's OWN stamped fields — never off the pool, which is the
     thing we are deciding whether to fetch.

     `engineCalled` = the nightly engine made this call over the whole corpus
     and stamped its n / median / poolIds onto the lot. Those numbers are
     honest with zero shards on the wire, and the evidence rows behind them
     have a build-shipped fallback (loadCompEvidence). Everything else — an
     uncalled lot's client-computed read, an "at comparable market" lot's
     appraisal, the science/culture reference band, the repeat-sale
     provenance ledger, and resolving a permalink the fast paths all missed —
     is computed here, over the corpus, so it must ask for it. */
  // (r7) the engine VALUED this lot (any call, or none): its pool, n and
  // median are stamped — app/lib/engine-pool, one lot one number
  const enginePool = useMemo(() => enginePoolOf(lot?.value), [lot]);
  // ONE LOT, ONE NUMBER (r8): every value figure this page prints
  const face = useMemo(() => (lot ? lotFace(lot) : null), [lot]);
  const engineCalled = !!enginePool;
  const needsCorpusRead = useMemo(() => {
    // last-resort resolution — only when the build ships no lot index
    if (!lot) return dbSettled && shardLot === 'noindex';
    if (pack === undefined) return false;                     // the pack is still answering
    if (pack) return false;                                   // the build already read the corpus
    // a settled/unpacked lot's comps are read on demand (the comps sentinel),
    // never at first paint — the certificate itself needs nothing more
    if (lot.status !== 'upcoming') return false;
    if (lot.repeatSaleGroupId) return true;                   // provenance ledger
    const mkt = ARTIST_MARKET[lot.artist];
    if (mkt === 'science' || mkt === 'culture') return true;  // reference band
    if (isSportsScienceObject(lot)) return false;             // the archive tier answers
    // (r7) every valued lot prints the engine's stamped median; its rows
    // resolve on demand (the comps sentinel), never at first paint
    if (engineCalled) return false;
    return true;                                              // client-computed (guarded) read
  }, [lot, dbSettled, shardLot, pack, engineCalled]);
  useEffect(() => { if (needsCorpusRead) requestFullLots(); }, [needsCorpusRead, requestFullLots]);
  // a pack IS a settled corpus read (computed over the whole book at build)
  const corpusSettled = fullLoaded || fullError || hasPack || !!makerPool;
  // (r7) a pool the ROWS can be read over: the maker's shard or the corpus
  // (a pack settles the stamped numbers, not rows it doesn't carry)
  const rowsSettled = fullLoaded || fullError || !!makerPool;

  // set the tab title on the query route (the static set gets real metadata)
  useEffect(() => {
    if (lot) document.title = `${splitTitle(lot.title, lot.auctionHouse).short} — lectr`;
  }, [lot]);

  const upcomingCounts = useMemo(() => getUpcomingCounts(allLots), [allLots]);
  // meta.json's source list first (the honest full-corpus house count, eager);
  // the pool scan is only a fallback, and would print SMALL before the shards
  // land — PlayerPage's exact pattern.
  const houseCount = useMemo(
    () => sources.length || new Set(allLots.map(l => l.auctionHouse)).size,
    [sources, allLots],
  );

  // ── the certificate's numbers ─────────────────────────────────────────
  const isUpcoming = lot?.status === 'upcoming';
  const todayIso = (lastCrawl || (mounted ? new Date().toISOString() : '')).slice(0, 10);
  // (r9) 'unknown-result' = the sale closed, the house's result isn't
  // reconciled (a stale shard 'upcoming' the eager book closed out settles
  // here — app/lib/live-pool): past tense, results pending, never "Current bid"
  const isClosedUnknown = lot?.status === 'unknown-result';
  // (W11) an 'upcoming' row whose sale is over where it is held (utils
  // isLiveUpcoming, the feed's one "live" predicate — no grace day) is closed
  // too, flagged or not: the page read "Hammers · hammered 3d ago" over an
  // ask and a bid button on a past Sotheby's lot. Read at the reader's clock,
  // after mount (the SSG HTML was built on another day).
  const isPastPending = isClosedUnknown || (!!lot && isUpcoming && (
    (!!lot.resultsPending && !!lot.saleDate && !!todayIso && lot.saleDate.slice(0, 10) < todayIso)
    || (mounted && !isLiveUpcoming(lot, localToday(), 0))));

  // the number every card shows: crawl-time signal first, client compute after
  const sig = useMemo(() => (lot && isUpcoming ? lotSignal(lot, allLots) : null), [lot, allLots, isUpcoming]);

  // the comp pool behind the rows — the ENGINE's pool when it made the call
  // (same doctrine as ComparableModal: one lot, one statistic), else the
  // client read; sports/science objects get the descriptive realized band.
  const bandPoolLots = useMemo(
    () => (!makerPool && archive.archiveLoaded && archive.soldArchive.length ? [...poolLots, ...archive.soldArchive] : poolLots),
    [poolLots, makerPool, archive.archiveLoaded, archive.soldArchive],
  );
  const band = useMemo(() => {
    if (!lot || !isSportsScienceObject(lot)) return null;
    if (hasPack) return pack!.b ? { ...pack!.b, pool: packRowsToLots(pack!.b.rows) } : null;
    // (Oct 6 2026, wave 4) no client-computed band: only the build's pack
    return null;
  }, [lot, hasPack, pack]);
  const called = useMemo(() => {
    if (!lot || band) return null;
    if (hasPack && pack!.c) {
      const c = pack!.c;
      // the pack is the build's read of the SAME pool; its rows are held to
      // the pool's ids and its n / median to the stamp (lot-face) — a pack
      // from a neighbouring build can never add a row or move the median
      const ids = enginePool ? new Set(enginePool.ids) : null;
      const rows = packRowsToLots(c.rows).filter(r => !ids || ids.has(r.id));
      return { pool: rows, n: enginePool?.n ?? c.n, med: enginePool?.med ?? c.med ?? undefined, form: c.form, kind: c.kind as 'form' | 'edition' };
    }
    // (r7, QA2 Q3) THE ENGINE'S POOL whenever the engine valued the lot —
    // a below / above call, "at comparable market", or no direction (it
    // held the flag back): one lot, one number (app/lib/engine-pool). Before
    // r7 only a directional call carried its rows; every other valued lot
    // printed a client appraisal as "Comps median" over an empty list.
    // enginePoolOf applies the x5 estimate-band sanity (a ratio outside
    // [1/5, 5] is a data fault the build killed — never resurrected).
    if (!enginePool) return null;
    const byId = new Map(poolLots.map(l => [l.id, l]));
    // sold-with-price only (ComparableModal's exact guard): a pool id
    // resolving to a relisted/faulted lot must never feed a price read
    const pool = enginePool.ids
      .map(id => byId.get(id))
      .filter((x): x is AuctionLot => !!x && x.status === 'sold' && !!x.priceUsd);
    // pool may resolve EMPTY (engine pools draw on the off-wire corpus
    // tier) — keep the engine's numbers anyway; the evidence fetch / the
    // maker pool below fill the rows. A client read here would print a
    // DIFFERENT number against the same lot (the contradiction Collin caught).
    return { pool, n: enginePool.n, med: enginePool.med, form: lot.formKey || null, kind: 'form' as const };
  }, [lot, poolLots, band, hasPack, pack, enginePool]);
  // the engine abstained outright (no value): the client's context read —
  // comps.contextComps, the modal's exact read, GUARDED (floor >=3,
  // dispersion, x5 of the estimate). Rows and median come from one pool; a
  // pool that fails the guards is no pool. Card-comp lots keep their card
  // block. Read only over a real pool (the maker shard or the corpus).
  const ctx = useMemo(() => {
    if (!lot || band || called || !rowsSettled || isSportsScienceObject(lot)) return null;
    if (lot.value?.basis === 'card-comp') return null;
    return contextComps(lot, poolLots);
  }, [lot, band, called, rowsSettled, poolLots]);

  // build-shipped evidence rows for engine calls whose poolIds aren't on-wire
  // (undefined = loading · null = fetched, nothing there)
  const [evRows, setEvRows] = useState<AuctionLot[] | null | undefined>(undefined);
  // (r8) a PARTLY resolved engine pool fetches its evidence too — the rows
  // are the pool behind the median, all of it (the modal showed "4 sales · 1
  // shown" while the evidence file carried three)
  const needEvidence = (!!lot && !!called && !band && called.pool.length < (enginePool?.ids.length ?? 1))
    || (!!lot && !called && !band && !ctx?.rows.length && !isSportsScienceObject(lot) && lot.status === 'upcoming' && !!lot.signal && (lot.signal.basis || 0) > 0);
  useEffect(() => {
    if (!needEvidence || !lot) { setEvRows(null); return; }
    let live = true;
    setEvRows(undefined);
    loadCompEvidence().then(map => {
      if (!live) return;
      const rows = map?.[String(lot.id)];
      setEvRows(rows && rows.length ? evRowsToLots(rows, lot) : null);
    });
    return () => { live = false; };
  }, [needEvidence, lot]);

  const compRows = useMemo(() => {
    let calledRows: AuctionLot[] = [];
    if (called) {
      // the resolved pool rows, completed by the evidence rows — both held
      // to the pool's own ids when the engine stamped them
      const ids = enginePool ? new Set(enginePool.ids) : null;
      const seen = new Set(called.pool.map(r => r.id));
      calledRows = [...called.pool, ...(evRows || []).filter(r => !seen.has(r.id) && (!ids || ids.has(r.id)))];
    }
    const pool = band ? band.pool : called ? calledRows : ctx?.rows.length ? ctx.rows : (evRows || []);
    const byDate = [...pool].sort((a, b) => new Date(b.saleDate).getTime() - new Date(a.saleDate).getTime());
    // (W29) the engine's other works list after the comparables (each
    // most recent first) — never ahead of them, never cut ahead of them
    const { same, other } = splitOtherWorks(byDate, called && enginePool ? face?.comps?.other : null);
    return (other.length ? [...same, ...other] : byDate).slice(0, 12);
  }, [band, called, ctx, evRows, enginePool, face]);

  // ── provenance: the same physical object across the book ──
  // repeatSaleGroupId is the engine's strict physical-match verdict (photo/
  // edition/serial-justified, price-sanity-guarded) — never fuzzy title echo.
  const provenance = useMemo(() => {
    const gid = lot?.repeatSaleGroupId;
    if (!lot || !gid) return [];
    if (hasPack) return pack!.p ? packRowsToLots(pack!.p) : [];
    const rows = bandPoolLots.filter(l => l.repeatSaleGroupId === gid);
    if (!rows.some(r => r.id === lot.id)) rows.push(lot);
    return rows.length >= 2
      ? rows.slice().sort((a, b) => ((a.saleDate || '') < (b.saleDate || '') ? -1 : 1))
      : [];
  }, [lot, bandPoolLots, hasPack, pack]);

  // ── house calibration: does this house's estimate historically hold? ──
  // hammer-led per the dual-basis doctrine; market cell first, 'all' fallback.
  const houseIntel = useMemo(() => {
    if (!lot?.auctionHouse || !market?.houseCal) return null;
    const mkt = ARTIST_MARKET[lot.artist] || 'all';
    const cell = market.houseCal[lot.auctionHouse]?.[mkt] || market.houseCal[lot.auctionHouse]?.all;
    if (!cell) return null;
    const sign = cell.hammerMedPct > 0 ? '+' : '';
    const word = cell.hammerMedPct >= 3 ? 'run conservative' : cell.hammerMedPct <= -3 ? 'run rich' : 'hold';
    return `estimates here ${word} · hammers ${sign}${cell.hammerMedPct}% vs mid · ${cell.n.toLocaleString()} sales`;
  }, [lot, market]);

  // Comps median: the signal's own median first (crawl-time signals carry it),
  // else the appraisal through the same pools, else the realized band.
  // HONESTY GATE (the standing law): a comp median / count may print from a
  // STAMPED read — the crawl-time signal, or an engine call whose n and
  // median were computed over the whole corpus at build time — or from a
  // SETTLED corpus. A client read taken over the eager slice alone is a small
  // number wearing a big one's clothes; it abstains into the loading state
  // below instead. (Before the lazy pass this hole was a few seconds wide on
  // every lot page; it is now closed outright.)
  const calledIsHonest = !!called && (engineCalled || corpusSettled);
  // (r7, QA2 Q3 — one lot, one number) the engine's stamped median FIRST
  // whenever it valued the lot; the realized band; a crawl-stamped signal's
  // own median; else the guarded context read, and only while its rows show.
  // The build's unguarded appraisal (pack.a) never prints: on a valued lot
  // it was a second number ($3.30M beside the engine's $2.04M), on an
  // abstained one an unguarded read over rows the page never showed.
  const compsMed = useMemo(() => {
    if (!lot) return null;
    if (calledIsHonest && face?.comps && enginePool) return face.comps.med;
    if (calledIsHonest && called?.med != null) return called.med;
    if (band) return band.median;
    const sigMed = (sig as (NonNullable<typeof sig> & { med?: number }) | null)?.med;
    if (sigMed != null) return sigMed;
    if (ctx?.median != null && ctx.rows.length) return ctx.median;
    return null;
  }, [lot, sig, called, calledIsHonest, band, ctx, face, enginePool]);
  const compsN = (calledIsHonest && face?.comps && enginePool ? face.comps.n : null)
    ?? (calledIsHonest && called ? called.n : null) ?? (band ? band.n : null) ?? sig?.basis ?? (ctx?.median != null && ctx.rows.length ? ctx.rows.length : null);

  // ── reference comps: a low-confidence measured RANGE, never a flag ──
  // scienceReferenceBand/cultureReferenceBand scan the whole corpus, so gate
  // on fullLoaded. Purely descriptive $ context — the render carries no tone,
  // no %, no mono; it labels itself low-confidence reference.
  const refBand = useMemo(() => {
    if (!lot) return null;
    const mkt = ARTIST_MARKET[lot.artist];
    if (hasPack && !fullLoaded) return pack!.r ?? null;
    // (Oct 6 2026, wave 4) a client-computed reference range only on a lot
    // the engine valued
    if (!lot.value) return hasPack ? pack!.r ?? null : null;
    if (!fullLoaded) {
      // science pools same-artist → the maker shard answers it exactly
      if (makerPool && mkt === 'science') return scienceReferenceBand(lot, makerPool);
      return null;
    }
    if (mkt === 'science') return scienceReferenceBand(lot, allLots);
    if (mkt === 'culture') return cultureReferenceBand(lot, allLots);
    return null;
  }, [lot, fullLoaded, allLots, hasPack, pack, makerPool]);

  /* ── THE COMPS SENTINEL ────────────────────────────────────────────────
     The comps block has a CHEAPER source than the corpus for its first paint:
     an engine call stamps its own n and median, and comp-evidence.json
     (370KB) ships that call's evidence rows — title, house, date, realized
     price — for pools whose ids live off the wire. Measured: all 160
     prerendered lot pages are covered, so a flagged permalink paints nine
     real comp rows with zero shards. The corpus is still what UPGRADES those
     rows (the comp photograph, the medium line, a pool the evidence file
     doesn't carry), so the sentinel is armed whenever it has something to
     add, and the reader who actually engages with the block gets it.

     rootMargin is NEGATIVE at the bottom, not positive: this section starts
     at the fold on a 1440x900 desk (measured top 897px — it is the right
     column's second block), so a normal "is it visible" test fires on every
     desktop load and gates nothing. -180px means the block has to be 180px
     INTO the viewport, which is height-independent (a threshold would fail on
     a section taller than the viewport) and holds at both 1440 and 390 (where
     the comps sit 1,370px down, two screens in). */
  // ── the same edition's own record (prints / multiples) ──
  // identity.editionIdentityKey — the engine's edition identity (maker + the
  // catalogue number, else the normalized title + signed + after), the same
  // key its edition pools read. Other impressions of THIS edition, read over
  // the maker's own rows; never a similarity call.
  const editionKey = useMemo(() => (lot && isEditionLot(lot) ? editionIdentityKey(lot) : null), [lot]);
  const editionRows = useMemo(() => {
    if (!lot || !editionKey || !rowsSettled) return [];
    return poolLots
      .filter(l => l.artist === lot.artist && l.id !== lot.id && l.status === 'sold' && (l.priceUsd || 0) > 0
        && isEditionLot(l) && editionIdentityKey(l) === editionKey)
      .sort((a, b) => ((a.saleDate || '') < (b.saleDate || '') ? 1 : -1));
  }, [lot, editionKey, rowsSettled, poolLots]);
  const [ladderOpen, setLadderOpen] = useState(false);
  const [compsOpen, setCompsOpen] = useState(false);
  const [numsOpen, setNumsOpen] = useState(false);
  const [howOpen, setHowOpen] = useState(false);

  // ── THE TRAIL: where this lot sits in the list it was opened from ──
  const router = useRouter();
  const [trail, setTrailPos] = useState<TrailPosition | null>(null);
  // does the shell's top bar already print the way back ("‹ <parent>", a phone)? Then the page does not repeat it.
  const [shellBack, setShellBack] = useState<boolean | null>(null);
  useEffect(() => {
    const read = () => {
      const el = document.querySelector<HTMLElement>('.lx-navback');
      setShellBack(!!el && getComputedStyle(el).display !== 'none');
    };
    read();
    const t = window.setTimeout(read, 400);
    window.addEventListener('resize', read);
    return () => { window.clearTimeout(t); window.removeEventListener('resize', read); };
  }, [lotId]);
  useEffect(() => { setTrailPos(trailPosition(lotId)); }, [lotId]);
  // a call reached by Next is a call seen: home ticks the calls a reader has opened today, and it only knew about
  // the ones tapped on home itself. Same store, same shape ({ d: local day, ids }), guarded.
  useEffect(() => {
    const pos = trailPosition(lotId);
    if (!pos || !/calls$/i.test(pos.label)) return;
    try {
      const d = localToday();
      const raw = window.localStorage.getItem('lectr:calls-seen:v1');
      const cur = raw ? JSON.parse(raw) as { d?: string; ids?: string[] } : {};
      const ids = cur.d === d && Array.isArray(cur.ids) ? cur.ids : [];
      if (!ids.includes(lotId)) window.localStorage.setItem('lectr:calls-seen:v1', JSON.stringify({ d, ids: [...ids, lotId] }));
    } catch { /* storage blocked: the tick is a convenience */ }
  }, [lotId]);
  // Previous / Next REPLACE this lot in the history (the list is one step back however many lots were read)
  const goLot = useCallback((id: string | null | undefined) => { if (id) router.replace(lotHrefOf(id)); }, [router]);
  const onTrailClick = (id: string) => (e: React.MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    goLot(id);
  };
  // ←/→ on a desk (never while typing, never with a modifier held)
  useEffect(() => {
    if (!trail) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (e.key === 'ArrowRight' && trail.nextId) { e.preventDefault(); goLot(trail.nextId); }
      if (e.key === 'ArrowLeft' && trail.prevId) { e.preventDefault(); goLot(trail.prevId); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [trail, goLot]);
  // the next lot is warm before it is asked for: the route, and its ~15KB
  // pack (the same file this page read for itself — nothing heavier)
  useEffect(() => {
    if (!trail?.nextId || loading) return;
    try { router.prefetch(lotHrefOf(trail.nextId)); } catch { /* prefetch is a courtesy */ }
    void loadLotPack(trail.nextId, lastCrawl).catch(() => null);
  }, [trail, loading, lastCrawl, router]);
  // a sideways swipe on the photograph moves along the trail (one photograph,
  // no gallery to fight)
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const onSwipeStart = (e: React.TouchEvent) => { const t = e.touches[0]; swipe.current = t ? { x: t.clientX, y: t.clientY } : null; };
  const onSwipeEnd = (e: React.TouchEvent) => {
    const a = swipe.current, t = e.changedTouches[0];
    swipe.current = null;
    if (!a || !t || !trail) return;
    const dx = t.clientX - a.x, dy = t.clientY - a.y;
    if (Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(dy) * 2) return;
    goLot(dx < 0 ? trail.nextId : trail.prevId);
  };

  // ── THE VIEW: scroll + open disclosures, restored on the way BACK ──
  const restoreY = useRef<number | null>(null);
  // nothing is written back while a restore is being applied (the first
  // render after it still holds the closed defaults)
  const holdView = useRef(false);
  useEffect(() => {
    if (!cameBack()) { if (!window.location.hash) window.scrollTo(0, 0); return; }
    const v = readView(lotId);
    if (!v) return;
    holdView.current = true;
    const t = window.setTimeout(() => { holdView.current = false; }, 500);
    setCompsOpen(v.comps); setNumsOpen(v.nums); setLadderOpen(v.ladder); setHowOpen(v.how);
    if (v.y > 0) restoreY.current = v.y;
    return () => { window.clearTimeout(t); holdView.current = false; };
  }, [lotId]);
  const hasLot = !!lot;
  useEffect(() => {
    if (!hasLot || restoreY.current == null) return;
    const y = restoreY.current;
    let tries = 0, timer = 0;
    const stop = () => { restoreY.current = null; window.clearTimeout(timer); window.removeEventListener('touchstart', stop); window.removeEventListener('wheel', stop); };
    // the page grows as its evidence lands: keep to the saved place until it is reachable
    const step = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      window.scrollTo(0, Math.min(y, Math.max(0, max)));
      if (max >= y - 2 || ++tries > 50) { stop(); return; }
      timer = window.setTimeout(step, 60);
    };
    window.addEventListener('touchstart', stop, { passive: true });
    window.addEventListener('wheel', stop, { passive: true });
    step();
    return stop;
  }, [hasLot]);
  const saveView = useCallback(() => {
    if (restoreY.current != null || holdView.current) return;
    // only while this lot is still the page (a navigation's own scroll-to-top is not the reader's)
    const href = window.location.href;
    if (!href.includes(lotId) && !href.includes(encodeURIComponent(lotId))) return;
    try { window.sessionStorage.setItem(viewKey(lotId), JSON.stringify({ y: Math.round(window.scrollY), comps: compsOpen, nums: numsOpen, ladder: ladderOpen, how: howOpen } satisfies LotView)); } catch { /* private mode */ }
  }, [lotId, compsOpen, numsOpen, ladderOpen, howOpen]);
  useEffect(() => {
    if (!hasLot) return;
    let t = 0;
    const onScroll = () => { window.clearTimeout(t); t = window.setTimeout(saveView, 140); };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.clearTimeout(t); window.removeEventListener('scroll', onScroll); };
  }, [hasLot, saveView]);
  useEffect(() => { if (hasLot) saveView(); }, [hasLot, saveView]);

  // ── THE WATCH FLOW: where the My max control is open ('bar' = the phone's
  // action bar, 'row' = under the actions on a desk), and its field ──
  const [maxAt, setMaxAt] = useState<null | MaxAt>(null);
  const [maxVal, setMaxVal] = useState('');
  const [maxBad, setMaxBad] = useState(false);
  // on a desk the field takes the keyboard at once, its figure selected (Enter
  // sets it); a phone keeps its keyboard down until the field is tapped — the
  // walk-away is already in it, and "Set max" is one tap
  const maxInput = useRef<HTMLInputElement>(null);
  const lastMaxAt = useRef<null | MaxAt>(null);
  useEffect(() => {
    if (maxAt === 'row' || maxAt === 'side') { const el = maxInput.current; if (el) { el.focus({ preventScroll: true }); el.select(); } }
    // closed (Set, Not now, Escape): the keyboard goes back to the Watch control that opened it
    const was = lastMaxAt.current;
    lastMaxAt.current = maxAt;
    if (!maxAt && was && was !== 'bar') {
      const btn = document.querySelector<HTMLElement>(was === 'side' ? '.lp-side .lp-watch' : '.lectr-lot-ctas .lp-watch');
      btn?.focus({ preventScroll: true });
    }
  }, [maxAt]);
  // a phone keyboard covers a bar fixed to the bottom edge: lift it over the keyboard
  const [kb, setKb] = useState(0);
  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (maxAt !== 'bar' || !vv) { setKb(0); return; }
    const on = () => setKb(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)));
    on();
    vv.addEventListener('resize', on); vv.addEventListener('scroll', on);
    return () => { vv.removeEventListener('resize', on); vv.removeEventListener('scroll', on); };
  }, [maxAt]);
  useEffect(() => {
    const el = ctasRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => { if (e) setCtasGone(!e.isIntersecting && e.boundingClientRect.top < 120); }, { rootMargin: '-72px 0px 0px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [hasLot]);
  // ── related lots, from the tape already in memory (no fetch): the same
  // named maker's other live lots, else the lots beside this one in its sale
  const related = useMemo(() => {
    if (!lot) return null;
    const liveOther = (l: AuctionLot) => l.id !== lot.id && l.status === 'upcoming' && !!l.imageUrl
      && (!todayIso || !l.saleDate || l.saleDate.slice(0, 10) >= todayIso);
    const name = makerLineOf(lot).name;
    const byMaker = name ? allLots.filter(l => l.artist === lot.artist && liveOther(l) && makerLineOf(l).name === name) : [];
    if (byMaker.length >= 2) return { title: `More by ${name}`, lots: byMaker.slice(0, 8) };
    const bySale = lot.saleName
      ? allLots.filter(l => l.auctionHouse === lot.auctionHouse && l.saleName === lot.saleName && liveOther(l))
      : [];
    if (bySale.length < 2) return null;
    const n = lot.lotNumber;
    if (typeof n === 'number') bySale.sort((a, b) => Math.abs((a.lotNumber ?? 1e9) - n) - Math.abs((b.lotNumber ?? 1e9) - n));
    return { title: 'More from this sale', lots: bySale.slice(0, 8) };
  }, [lot, allLots, todayIso]);

  const [reminded, setReminded] = useState(false);
  const remindTimer = useRef<number | null>(null);
  useEffect(() => () => { if (remindTimer.current) window.clearTimeout(remindTimer.current); }, []);
  // the hammer's clock time on the reader's clock, when the house publishes
  // one (house-tz) — after mount: the SSG HTML was built on another day/zone
  const closeClock = useMemo(() => {
    if (!lot || !mounted || !closeIsTimed(lot)) return null;
    const ms = houseCloseMs(lot);
    // (Oct 29 parity) the same clock string the desk row and the paper print ("7:00 PM")
    // (Nov 30) with the reader's zone ("7:00 PM EST"): the clock is theirs, and says so
    return ms == null ? null : new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  }, [lot, mounted]);
  // THE LAST DAY: a timed close inside 24 hours counts down ("in 3h 12m",
  // "in 42 min", "closing now"), ticking twice a minute. A live sale's stamp
  // is when the room opens, not when this lot hammers — it says "starts".
  const closeAt = useMemo(() => (lot && closeIsTimed(lot) ? houseCloseMs(lot) : null), [lot]);
  const [nowMs, setNowMs] = useState(0);
  useEffect(() => {
    if (closeAt == null) return;
    const left = closeAt - Date.now();
    if (left > 36 * 3600e3 || left < -6 * 3600e3) return;
    setNowMs(Date.now());
    const t = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, [closeAt]);
  const leftMs = closeAt != null && nowMs ? closeAt - nowMs : null;
  const liveSale = lot?.closeKind === 'session';
  const countdown = leftMs == null || leftMs > 24 * 3600e3 ? null
    : leftMs <= 0 ? (liveSale ? 'under way' : 'closing now')
    : leftMs < 3600e3 ? `in ${Math.max(1, Math.round(leftMs / 60_000))} min`
    : `in ${Math.floor(leftMs / 3600e3)}h ${Math.floor((leftMs % 3600e3) / 60_000)}m`;

  const poolPartial = !!called && !corpusSettled
    && (!engineCalled || (called.pool.length > 0 && called.n > called.pool.length));
  // (r7) rows the pack doesn't carry (a valued lot whose pack predates r7,
  // an abstained lot's context read) wait on a real pool, not on the pack
  const compsNeedCorpus = !rowsSettled && (poolPartial || needEvidence || (!band && !called) || (!!called && called.pool.length === 0));
  // (W11) a print also asks for its maker's rows once the reader reaches the
  // comps — the same edition's own record reads over them
  // (Nov 30) NO ENGINE READ: no value, no walk-away, no call, no sold band, no
  // same-card record — the page says so once, where the verdict would be. Its
  // comps block has nothing stamped to paint first, so it asks for its rows as
  // soon as it is near the screen (the -180px gate left "Loading comparable
  // sales…" standing under the fold line on a short certificate).
  const noRead = !!lot && isUpcoming && !!face && !face.value && !face.maxBid && !sig && !band && !(face.card && face.card.n > 0);
  const compsSentinel = useVisibilityTrigger(requestPool, { rootMargin: noRead ? '0px 0px 400px 0px' : '0px 0px -180px 0px', enabled: (compsNeedCorpus || (!!editionKey && !rowsSettled)) && pack !== undefined });

  // THE CONTEXT ROW — the list this lot was opened from ("‹ The value desk",
  // "3 of 24", Previous / Next), else the way back to the desk, else the lot's
  // parent. The Previous / Next group is ONE element: beside the row on a
  // desk; on a phone the row itself is a slim bar that sticks under the top
  // bar (the shell's top bar carries the way back), so the only thing fixed
  // to the foot of the screen is the action bar.
  const crumbOf = (parent: { href: string; label: string }) => (
    <nav className="lp-ctx" aria-label="Where you are">
      {trail
        ? <Link className="lp-ctx-back" href={trail.href}><span aria-hidden>‹</span> {trail.label}</Link>
        : <BackToDesk fallback={<Link className="lp-ctx-back" href={parent.href}><span aria-hidden>‹</span> {parent.label}</Link>} />}
      {trail && (
        <div className="lp-trailnav" role="group" aria-label={`Lot ${trail.index} of ${trail.total} in ${trail.label}`}>
          {trail.prevId
            ? <a className="lp-trail-btn" href={lotHrefOf(trail.prevId)} rel="prev" onClick={onTrailClick(trail.prevId)}><span aria-hidden>‹</span> Previous</a>
            : <span className="lp-trail-btn" aria-disabled="true"><span aria-hidden>‹</span> Previous</span>}
          <span className="lp-trail-n">{trail.index} of {trail.total}</span>
          {trail.nextId
            ? <a className="lp-trail-btn is-next" href={lotHrefOf(trail.nextId)} rel="next" onClick={onTrailClick(trail.nextId)}>Next <span aria-hidden>›</span></a>
            : <Link className="lp-trail-btn is-next is-done" href={trail.href}>Done <span aria-hidden>›</span></Link>}
        </div>
      )}
    </nav>
  );

  // ── resolution states ─────────────────────────────────────────────────
  if (!lot) {
    const mainSettled = fullLoaded || fullError;
    const archiveSettled = !isGoldinId || archive.archiveLoaded || archive.archiveError;
    // the lot index settles "not on the book" without the corpus; only a
    // data build with no index falls back to the corpus + archive scan
    const indexSettled = shardLot === null;
    const settled = !lotId || (!loading && dbSettled && (indexSettled || (shardLot === 'noindex' && mainSettled && archiveSettled)));
    return (
      <div className="terminal-shell" data-lp-trail={trail ? '' : undefined} data-lp-shellback={shellBack == null ? undefined : shellBack ? '1' : '0'}>
        <ArtistNav activeSlug="" savedCount={savedIds.length} upcomingCounts={upcomingCounts} lastCrawl={lastCrawl ? formatDate(lastCrawl) : undefined} />
        {wantsArchive && <ArchiveProbe onState={setArchive} />}
        {settled ? (
          <>
            <NotOnTheBook id={lotId} crumb={crumbOf({ href: '/', label: 'Home' })} />
            {(fullError || archive.archiveError) && lotId && (
              <div className="rail" style={{ paddingBottom: 60 }}>
                <button
                  type="button"
                  className="lx-pill"
                  onClick={() => {
                    if (fullError) retryFullLoad();
                    if (archive.archiveError) { setArchive(a => ({ ...a, archiveError: false })); retryArchiveLoad(); }
                  }}
                >
                  Part of the book didn&rsquo;t load — try again
                </button>
              </div>
            )}
          </>
        ) : (
          <LotPageSkeleton />
        )}
      </div>
    );
  }

  // ── the catalogue page ────────────────────────────────────────────────
  // the name the lot is filed under + its label, in the home feed's words
  // (app/lib/lot-labels): the card's player / the Pokémon, "Category · Sub",
  // the facet badges ("PSA 8 · Japanese")
  const maker = makerLineOf(lot);
  const makerName = maker.name;
  const catSubLine = catSubLineOf(lot);
  const badgeLine = cardBadgesOf(lot).join(' · ');
  const titleParts = splitTitle(lot.title, lot.auctionHouse);
  const marketKey = ARTIST_MARKET[lot.artist];
  const monogram = (makerName.trim().charAt(0) || craftTitle(lot.title, lot.auctionHouse).charAt(0) || '?').toUpperCase();
  const imgOk = !!lot.imageUrl && !imgFailed;
  const saved = isSaved(lot.id);
  const watching = saved || !!savedId;
  const watchKey = savedId ?? lot.id;
  // the lot's named maker / player / subject — Follow shapes For you and
  // the nightly matches (app/lib/lot-follow; null: nothing named to follow)
  const lotFollow = lotFollowOf(lot);
  const isSold = lot.status === 'sold' || lot.status === 'bought_in';
  // (Oct 6 2026, wave 3) the calibrated odds print only on a BELOW call: on
  // an above / at read the bucket's beat rate is not a rate "of flags like
  // this" (and an uncalibrated read carries 0) — suppressed, never reworded
  const beatRate = lot.value?.signal?.label?.startsWith('below') && (lot.value.signal.beatRatePct || 0) > 0
    ? lot.value.signal.beatRatePct : null;
  // (wave 3, wording) an ABOVE read prints its bucket's odds as what they are:
  // how often lots priced like this beat their estimate
  const aboveBeatRate = lot.value?.signal?.label?.startsWith('above') && (lot.value.signal.beatRatePct || 0) > 0
    ? lot.value.signal.beatRatePct : null;
  // the sale's name whole, or cut at a separator — never mid-phrase
  // (Nov 30) said once: a sale "name" that repeats the house, or a feed handle riding in it ("NFL Auction ·
  // nflfoundation"), is not printed beside the house a second time
  const saleName = (() => {
    const house = foldText(lot.auctionHouse);
    const seen = new Set<string>([house]);
    return saleNameWhole(lot.saleName).split(' · ').map(x => x.trim()).filter(x => {
      const k = foldText(x);
      if (!k || seen.has(k) || /^[a-z0-9_.-]+$/.test(x)) return false;
      seen.add(k);
      return true;
    }).join(' · ');
  })();
  // the one line a phone prints under the title: house · category · badges · sale, each said once
  const metaLine = (() => {
    const seen = new Set<string>();
    return [lot.auctionHouse, catSubLine.split(' · ').pop(), badgeLine, saleName].filter(Boolean).join(' · ').split(' · ').filter(x => {
      const k = foldText(x);
      if (!k || seen.has(k)) return false;
      seen.add(k);
      return true;
    }).join(' · ');
  })();
  const caption = `${lot.lotNumber != null ? `Lot ${lot.lotNumber} · ` : ''}${lot.auctionHouse}${saleName ? ` · ${saleName}` : ''}`;
  // poolPartial (above): an engine pool that resolved only PART of its stamped
  // ids is the same fault as a client read — the rows under an honest
  // "N comparable sales" head would be a silent subset. (An EMPTY pool is
  // different: the ids live off-wire, and loadCompEvidence ships those rows.)
  const compsPending = (!band && !called && !rowsSettled && lot.value?.basis !== 'card-comp')
    || poolPartial
    || (needEvidence && evRows === undefined)
    // the evidence file shipped nothing for this lot: the rows exist only in
    // the corpus, so hold the quiet loading state rather than print "the
    // evidence rows couldn't be loaded" at a reader who simply hasn't
    // reached the block yet (the sentinel above is armed for exactly this)
    || (needEvidence && evRows === null && !rowsSettled);
  // the head reads from the pending-safe call, so a partial read never sets
  // the headline count either
  const headCalled = compsPending ? null : called;
  // (W29) the engine's other works (value.otherWorkIds) set apart: the
  // comparables first, then "Other works by <maker>, for context". The head
  // counts the comparables only; the median (read over both) is tagged on
  // its own row, wherever it sits — and its sub names the other works.
  const otherSplit = splitOtherWorks(compRows, !band && called && enginePool ? face?.comps?.other : null);
  const headSameN = headCalled && !band && enginePool && face?.comps && otherSplit.other.length ? face.comps.sameN : headCalled?.n ?? 0;
  const medRowId = !band && compsMed != null && face?.comps && enginePool ? medianRowId(compRows, compsMed) : null;
  const otherIdSet = new Set(otherSplit.other.map(r => r.id));
  // the median row sits under "other works, for context": said plainly
  const medInOther = medRowId != null && otherIdSet.has(medRowId);
  const compsHaveImg = compRows.some(r => !!r.imageUrl);
  const compRow = (comp: AuctionLot) => {
    const isMed = comp.id === medRowId;
    return (
    // safe-href: undefined renders a non-navigating row — the
    // comp's facts still read, no javascript:-shaped click
    <CompLink key={comp.id} id={comp.id} url={comp.url} className={`lectr-lot-comp${isMed ? ' is-median' : ''}${compsHaveImg ? '' : ' is-bare'}`} median={isMed}>
      {/* a thumbnail where the data has a photograph; a pool with none lists without the column */}
      {compsHaveImg && (
        <span className="lectr-lot-comp-thumb" aria-hidden>
          <span>{(craftTitle(comp.title) || '?').charAt(0)}</span>
          {comp.imageUrl && (
            <PlateImg src={sizedImg(httpsImg(comp.imageUrl), 160)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
          )}
        </span>
      )}
      <span className="lectr-lot-comp-t">
        <span className="lectr-lot-comp-title" style={{ display: 'block' }}>{craftTitle(comp.title)}</span>
        <span className="lectr-lot-comp-meta" style={{ display: 'block' }}>
          {formatDate(comp.saleDate, { month: 'short', year: 'numeric' })}
          {' · '}{comp.auctionHouse}
          {(() => {
            // a medium the title already carries (Christie's rows
            // echo the secondary title there) is not printed twice
            const m = comp.medium ? deglue(cleanText(comp.medium)) : '';
            return m && !foldText(comp.title).includes(foldText(m)) ? ` · ${m}` : '';
          })()}
        </span>
      </span>
      <span className="lectr-lot-comp-p">
        {comp.priceUsd ? fmtFace(comp.priceUsd) : '—'}
        {/* (r8) the weighted median IS one of these sales — the row is
            marked (a faint wash) and says so under its price */}
        {isMed && <span className="lectr-lot-comp-tag">{otherIdSet.has(comp.id) ? 'Median · other work' : 'Median'}</span>}
      </span>
    </CompLink>
    );
  };
  // THE FOLD: five rows, then "Show all N". The median row is one of the
  // listed sales — when it sits past the fold it takes the fifth place (rows
  // are most recent first, so the order still holds).
  const COMPS_FOLD = 5;
  const allCompRows = [...otherSplit.same, ...otherSplit.other];
  const compsFolded = !compsOpen && allCompRows.length > COMPS_FOLD + 1;
  const foldIds = (() => {
    if (!compsFolded) return null;
    const first = allCompRows.slice(0, COMPS_FOLD);
    const med = medRowId != null ? allCompRows.find(r => r.id === medRowId) : null;
    if (med && !first.some(r => r.id === med.id)) first[COMPS_FOLD - 1] = med;
    return new Set(first.map(r => r.id));
  })();
  const compVisible = (r: AuctionLot) => !foldIds || foldIds.has(r.id);

  const formLabel = (band && ((FORM_LABEL as Record<string, string>)[band.form] || band.form))
    || (headCalled?.form && (FORM_LABEL as Record<string, string>)[headCalled.form])
    || 'sales';
  // D2 P1 — ComparableModal's isCardComp suppression, mirrored: a card-comp
  // lot's proof surface IS the exact-card rows + grade ladder already on the
  // certificate (its poolIds are sold-card ids outside the client corpus), so
  // an empty generic pool must not print "No comparable sales clear the
  // gates" under a "This card — N sales" row — a self-contradiction.
  const isCardComp = lot.value?.basis === 'card-comp' && (lot.cardComps?.n ?? 0) > 0;
  // rows on their way (the pool, the evidence file, the archive tier)
  const listPending = compsPending || (isSportsScienceObject(lot) && wantsArchive && !archive.archiveLoaded && !archive.archiveError);
  // (Nov 30) a lot with no engine read says "no comparable sales clear the
  // gates" once, at the top — an empty comps block under it said it again
  const hideComps = (isCardComp && compRows.length === 0)
    || (noRead && !listPending && compRows.length === 0 && !fullError);
  // ONE PHRASING FOR THE COUNT: "9 of 17 comparable prints + 1 other work" —
  // the rows listed of the pool's comparables, then the engine's other works
  const sameShown = otherSplit.same.length;
  const otherTail = otherSplit.other.length ? ` + ${otherWorksCount(otherSplit.other.length)}` : '';
  const compsHead = band
    ? `${!listPending && compRows.length > 0 && compRows.length < band.n ? `${compRows.length} of ` : ''}${band.n} comparable ${formLabel}`
    : headCalled
      ? headCalled.kind === 'edition'
        ? `This exact work, sold ${headCalled.n} ${headCalled.n === 1 ? 'time' : 'times'}`
        : otherSplit.other.length && !sameShown
          ? `No comparable ${formLabel}${otherTail}`
          : `${sameShown && sameShown < headSameN ? `${sameShown} of ` : ''}${headSameN} comparable ${formNoun(formLabel, headSameN)}${otherTail}`
      : !listPending && compRows.length > 0
        ? `${compRows.length} comparable ${compRows.length === 1 ? 'sale' : 'sales'}`
        : 'Comparable sales';
  // a withdrawn lot never went under the hammer: no ask, no "hammered"
  const isWithdrawn = lot.status === 'withdrawn';
  // a live lot a reader can still act on (not withdrawn, not past its hammer)
  const isActionable = isUpcoming && !isPastPending;
  // ONE LOT, ONE NUMBER: the low-confidence reference range carries its own
  // median — beside the engine's (or the band's) comps median it would be a
  // second, different "median" for the same lot (RR's Madison passport read
  // "Comps median $2.3K" over "Reference comps · $1K median")
  const showRefBand = !!refBand && compsMed == null;
  // the grade ladder: the lot's own rung marked; a long ladder (the 1951
  // Bowman Mantle carries 27 rungs) folds to the rungs around it
  const ladder = lot.cardComps?.gradeLadder || [];
  const ownAll = (() => {
    const cc = lot.cardComps;
    return cc && cc.med != null && cc.med > 0 && cc.n > 0 ? { med: cc.med, n: cc.n } : null;
  })();
  const ownRung = ladder.length > 1 ? ownRungOf(lot) : null;
  const ladderView = (() => {
    if (ladderOpen || ladder.length <= LADDER_FOLD) return ladder;
    const at = ownRung ? ladder.findIndex(r => r.g === ownRung) : -1;
    if (at < 0) return ladder.slice(0, LADDER_FOLD);
    const from = Math.max(0, Math.min(at - Math.floor(LADDER_FOLD / 2), ladder.length - LADDER_FOLD));
    return ladder.slice(from, from + LADDER_FOLD);
  })();
  // the same card & grade, sold before (build-stamped cardComps.lastSales)
  const cardSales = (lot.cardComps?.lastSales || []).filter(s => s.p > 0);
  // (W17) the rows the card value was read from — the engine's pool (its
  // stamped ids; on older data the exact tier's newest value.n rows)
  const cardUsed = valueRowFlags(lot, cardSales);
  // the same edition's record — not when the comps ARE this edition already
  const editionShow = headCalled?.kind === 'edition' ? [] : editionRows.slice(0, 8);
  const editionMed = editionRows.length >= 3
    ? (() => { const v = editionRows.map(r => r.priceUsd!).sort((a, b) => a - b); const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; })()
    : null;
  /* ── THE VERDICT (Nov 30 2026): one plate, one rail, one sentence ──────
     'call'  the engine's flag against a printed estimate (green below
             market, red above — good or bad for the reader);
     'value' a valued lot with no call (or no estimate to call against): the
             lectr value on an ink plate;
     null    no plate (a sold lot; no engine read — `noRead` says that once). */
  const hasEst = !!(lot.estimateLow || lot.estimateHigh);
  const plateKind: 'call' | 'value' | null = isUpcoming && sig && hasEst ? 'call' : isUpcoming && face?.value ? 'value' : null;
  // (Nov 30, E1) NEVER NO HERO: a card the engine reads as context only (no lectr value, no walk-away, no call)
  // still has its own record — the same card and grade, sold before. The neutral plate states it against the bid.
  const cardPlate = isUpcoming && !plateKind && face?.card && face.card.med != null && face.card.med > 0 && face.card.text
    ? { med: face.card.med, text: face.card.text, sub: face.card.window === 'year' ? `${face.card.n} ${face.card.n === 1 ? 'sale' : 'sales'} in the last year` : `${face.card.n} ${face.card.n === 1 ? 'sale' : 'sales'}, all-time` }
    : null;
  // every rail figure is hammer-basis USD: lot-face's, or the lot's own estimate / bid
  const walkUsd = face?.maxBid && face.maxBid.hammer > 0 ? face.maxBid.hammer : null;
  const bidUsd = isActionable ? liveBidUsd(lot) : null;
  const estMid = (() => {
    const lo = lot.estLowUsd ?? lot.estimateLow ?? lot.estHighUsd ?? lot.estimateHigh ?? null;
    const hi = lot.estHighUsd ?? lot.estimateHigh ?? lo;
    return lo && hi ? (lo + hi) / 2 : null;
  })();
  // the ask the call divides by (the midpoint × this house's habit); without a call, the midpoint itself
  const askUsd = face?.call?.askAdj ?? (estMid ? Math.round(estMid) : null);
  const askAdjusted = !!(face?.call?.askAdj && estMid && Math.abs(face.call.askAdj / estMid - 1) >= 0.005);
  // the comps median before premium — the call's own numerator
  // (Nov 30, ONE COMPS FIGURE) the figure every card prints beside the call: call-figures compsAtHammerUsd
  const compsHammer = (enginePool ? compsAtHammerUsd(lot) : null) ?? face?.call?.compsHammer
    ?? (face?.comps && enginePool ? Math.round(lotHammerFromAllIn(lot, face.comps.med)) : null);
  // the same pool's median as buyers paid it: "The numbers" card only, labelled all-in
  const compsAllIn = compsMed != null && enginePool ? (compsAllInUsd(lot) ?? compsMed) : compsMed;
  // a house that runs its lots as bid sales, as far as the page can tell (the byline's "Current bid" rule)
  const bidSale = lot.auctionHouse === 'Goldin' || lot.bidCount != null || !(lot.estimateLow && lot.estimateHigh);
  // the figures of the decision card, in one row and on one bar
  const marks = plateKind
    ? marksOf({
        ask: askUsd, askAdjusted, walk: walkUsd, bid: bidUsd, comps: compsHammer,
        bidCap: lot.bidCount ? `${lot.bidCount} ${lot.bidCount === 1 ? 'bid' : 'bids'}` : 'live',
      })
    : [];
  const walkMark = marks.find(m => m.key === 'walk') || null;
  // the bid against the walk-away: under it is good for the reader, past it bad
  const bidTone: 'good' | 'bad' | null = bidUsd != null && walkUsd != null && bidUsd !== walkUsd ? (bidUsd > walkUsd ? 'bad' : 'good') : null;
  // THE ONE STATUS SENTENCE — where the bid sits against the walk-away. Read
  // at the reader's clock (after mount: the SSG HTML was built on another
  // day). A bid lectr cannot read in dollars makes no claim either way.
  const status: { tone: 'good' | 'bad' | null; node: React.ReactNode; note?: string } | null = (() => {
    if (isPastPending) return plateKind ? { tone: null, node: <>The sale has closed. The result is pending.</> } : null;
    if (!isActionable || !mounted || walkUsd == null) return null;
    const x = fmtFace(walkUsd);
    if (bidUsd == null) {
      if ((lot.currentBid || 0) > 0) return null;
      return { tone: null, node: <>{bidSale ? 'No bids yet.' : 'No bid is published for this lot.'} lectr&rsquo;s walk-away is {x}.</> };
    }
    if (bidUsd > walkUsd) return { tone: 'bad', node: <>The bid has passed the walk-away by {fmtFace(bidUsd - walkUsd)}.</> };
    if (bidUsd === walkUsd) return { tone: null, node: <>The bid is at the walk-away ({x}).</> };
    return { tone: 'good', node: <>Room: {fmtFace(walkUsd - bidUsd)} under the walk-away.</> };
  })();
  // (Nov 30) NO ROOM LEFT: the live bid is at or past the walk-away. A below-market call is measured against
  // the estimate, and the bidding has used that room: the head goes neutral ("Bid past the walk-away") with
  // the comps multiple as a secondary fact, never a green head over a red line. Read off the lot's own
  // figures (no clock), so the prerendered page and the live one agree.
  const noRoom = isActionable && bidUsd != null && walkUsd != null && bidUsd >= walkUsd;
  const bidPassed = isActionable && bidUsd != null && walkUsd != null && bidUsd > walkUsd;
  // VALUE KNOWN: a row resolved off the nightly history (the lots table, the per-lot shard) while the live
  // book is still on its way may carry no value yet; the verdict holds its skeleton until the book lands,
  // never a "no call" that flips to a call a moment later.
  const valueKnown = !isUpcoming || !!live || !!initialLot || !loading;
  // A SOLD LOT'S RESULT against its estimate (hammer to hammer) — and, when
  // the engine's call rode the row, whether the call landed: a Below call
  // lands when the hammer beat the estimate midpoint, an Above call when it
  // fell short of it (the record's own measure). USD estimates only.
  const soldRead = (() => {
    if (lot.status !== 'sold' || !lot.priceUsd) return null;
    const usdEst = lot.estLowUsd != null || lot.estHighUsd != null || !lot.currency || lot.currency === 'USD';
    const lo = lot.estLowUsd ?? lot.estimateLow ?? null;
    const hi = lot.estHighUsd ?? lot.estimateHigh ?? lo;
    if (!usdEst || !lo || !hi) return null;
    const hammer = lot.hammerUsd && lot.hammerUsd > 0 ? lot.hammerUsd : lotHammerFromAllIn(lot, lot.priceUsd);
    if (!(hammer > 0)) return null;
    const where: 'over' | 'under' | 'inside' = hammer > hi ? 'over' : hammer < lo ? 'under' : 'inside';
    const call = face?.call ?? null;
    const landed = call ? (call.label === 'Below Market' ? hammer > (lo + hi) / 2 : hammer < (lo + hi) / 2) : null;
    return { hammer, where, landed, call };
  })();
  // ── THE WATCH FLOW (J1 / J4): Watch → My max, the walk-away offered →
  // a toast with the next step → Bid at the house. One control, opened where
  // the reader tapped (the phone's bar, or under the actions on a desk).
  // (Nov 30) the walk-away AS PRINTED: the card says "$7.8K", so the field offers "7,800" — never "7801", a figure
  // the page prints nowhere. (parseUsd reads fmtFace's own text back; a figure it cannot read keeps the dollars.)
  const suggestUsd = (() => {
    if (!isActionable || walkUsd == null) return null;
    const printed = parseUsd(fmtFace(walkUsd));
    return printed != null && Number.isFinite(printed) && printed > 0 ? printed : Math.floor(walkUsd);
  })();
  const openMax = (at: MaxAt) => {
    setMaxVal(myMax != null ? myMax.toLocaleString('en-US') : suggestUsd != null ? suggestUsd.toLocaleString('en-US') : '');
    setMaxBad(false);
    setMaxAt(at);
  };
  const onWatch = (at: MaxAt) => {
    if (maxAt) { setMaxAt(null); return; }
    // the control only exists on a live lot: the first tap watches it, and every tap opens the one My max panel
    if (!watching) toggle(lot.id, lot);
    openMax(at);
  };
  const saveMax = () => {
    const n = parseUsd(maxVal);
    if (Number.isNaN(n) || (n != null && n <= 0)) { setMaxBad(true); return; }
    // the desk's persistence path, by the saved id (an alias of this lot's id when the save predates a merge)
    if (savedId) setSavedFields(savedId, { maxUsd: n });
    else setSavedFields(lot.id, { maxUsd: n });
    setMaxAt(null);
    say(n != null ? `My max ${fmtFace(n)} saved` : 'Watching · no My max set', '/profile', 'Your desk');
  };
  // "Not now" changes nothing the control does not already show ("Watching"): no toast repeats it
  const skipMax = () => { setMaxAt(null); };
  const clearMax = () => { setSavedFields(watchKey, { maxUsd: null }); setMaxAt(null); say('My max cleared', '/profile', 'Your desk'); };
  const stopWatching = () => { toggle(watchKey, lot); setMaxAt(null); say('No longer watching'); };
  const maxWords = myMaxText(lot, myMax);
  const maxOver = overMax(lot, myMax);
  const watchLabel = !watching ? 'Watch' : myMax != null ? `Watching · My max ${fmtFace(myMax)}` : 'Watching · My max';
  const watchTitle = !watching ? 'Watch this lot and set My max' : myMax != null ? 'Watching. Change My max' : 'Watching. Set My max';
  const maxPanel = maxAt && (
    <form className="lp-max" aria-label="My max" onSubmit={e => { e.preventDefault(); saveMax(); }}>
      <div className="lp-max-h">
        <b>My max</b>
        <span>
          {suggestUsd != null && myMax == null
            ? <>the walk-away, {fmtFace(suggestUsd)}, is offered</>
            : suggestUsd != null
              ? <>walk-away {fmtFace(suggestUsd)}</>
              : <>the most you would bid</>}
          {' · hammer, before premium'}
        </span>
      </div>
      <div className="lp-max-row">
        <label className="lp-max-field" data-bad={maxBad || undefined}>
          <i aria-hidden>$</i>
          <input ref={maxInput} inputMode="decimal" autoComplete="off" enterKeyHint="done" placeholder="e.g. 18k" aria-label="My max, in US dollars" aria-invalid={maxBad || undefined}
            value={maxVal} onChange={e => { setMaxVal(e.target.value); setMaxBad(false); }}
            onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); setMaxAt(null); } }} />
        </label>
        <button type="submit" className="lx-pill lx-pill--ink lp-max-save">Save My max</button>
        <button type="button" className="lx-pill lx-pill--quiet" onClick={skipMax}>Not now</button>
      </div>
      <div className="lp-max-f">
        {maxBad
          ? <span className="lp-max-err" role="alert">Enter a dollar figure, like 1100, 1.1k or 2m.</span>
          : <span>Your desk tracks the bid against it and grades it after the hammer.</span>}
        <span className="lp-max-acts">
          {myMax != null && <button type="button" className="lp-max-stop" onClick={clearMax}>Clear My max</button>}
          <button type="button" className="lp-max-stop" onClick={stopWatching}>Stop watching</button>
        </span>
      </div>
    </form>
  );
  // THE WAYS ON from a lot that is over (sold, bought in, closed-pending,
  // withdrawn): the reader's record, and more of the same that is still live
  const makerHref = lot.artist in ARTIST_LABEL ? maker.href : null;
  // THE WAY UP, ONE RULE AT EVERY WIDTH: the list this lot was opened from (the trail) when there is one;
  // else its maker, when the lot has a named one (an artist, a designer, a watch house: a page of its own);
  // else its market. A category shelf ("Entertainment & Icons") is not a maker, and a subject's name over a
  // link to a shelf was a label that did not say where it led.
  const namedMaker = lot.artist in ARTIST_LABEL && MAKER_MARKETS.has(ARTIST_MARKET[lot.artist]);
  // (Nov 30, E4) ONE PARENT RULE: the trail → the lot's maker → the lot's own category, IN THE WORDS THE PAGE
  // PRINTS. The page files this lot under "Historical & Documents · Presidential & Political"; a back label of
  // "Pop Culture" (the market's name) was a third vocabulary. The label is the sub-market as the Category cell and
  // the phone's meta line print it, and it leads to that sub-market's own page; a lot with no sub-market page of
  // its own goes Home (never a label that names one place and opens another).
  const parent = (() => {
    if (namedMaker) return { href: maker.href, label: ARTIST_LABEL[lot.artist] };
    const ref = drillSlugFor(lot);
    const words = catSubLine.split(' · ').pop() || '';
    // the same gate as "The numbers" Sub-market row (a row the market file carries); until that file lands, the slug
    if (ref && words && (!market || drillRowFor(lot, market))) return { href: `/sub/${ref.slug.replace(':', '/')}`, label: words };
    return { href: '/', label: 'Home' };
  })();
  const nextPills = (
    <div className="lp-next">
      {watching && <Link href="/profile#record" className="lx-pill lx-pill--ink">See your record</Link>}
      {related
        ? <a href="#lp-more" className={`lx-pill${watching ? '' : ' lx-pill--ink'}`}>More like this</a>
        : makerHref && makerName
          ? <Link href={makerHref} className={`lx-pill${watching ? '' : ' lx-pill--ink'}`}>More by {makerName}</Link>
          : null}
      <Link href="/value" className="lx-pill">The value desk</Link>
    </div>
  );
  // the result against the reader's own max (hammer to hammer)
  const soldHammer = lot.status === 'sold' && lot.priceUsd
    ? (lot.hammerUsd && lot.hammerUsd > 0 ? lot.hammerUsd : lotHammerFromAllIn(lot, lot.priceUsd))
    : null;
  const maxRead = myMax != null && soldHammer != null && soldHammer > 0
    ? (soldHammer > myMax
      ? { tone: 'bad' as const, text: `It went past your max by ${fmtFace(Math.round(soldHammer - myMax))}.` }
      : { tone: 'good' as const, text: 'You’d have won at your max.' })
    : null;
  // a sold lot's comps beside its hammer: the same basis (at the hammer, before premium)
  const soldComps = isSold ? ((enginePool ? compsAtHammerUsd(lot) : null) ?? (compsMed != null ? Math.round(lotHammerFromAllIn(lot, compsMed)) : null)) : null;
  const soldN = (soldRead ? 1 : 0) + (hasEst ? 1 : 0) + (soldComps != null ? 1 : 0);
  const houseHref = safeHref(lot.url);
  // (Nov 30, ONE CALL GRAMMAR) the call in words, exactly as every card prints it: "2.6× under comps" /
  // "64% over comps" (call-figures callWords). The head sets its first word (the figure) large.
  const callText = sig ? callWords(sig.label, sig.pct) : null;
  const callFig = callText ? callText.slice(0, callText.indexOf(' ')) : null;
  const callRest = callText ? callText.slice(callText.indexOf(' ') + 1) : null;
  // (Nov 30, E1) THE ONE STORY: the call compares what comparable lots sold for with the ask; the walk-away is the
  // most lectr would bid. One sentence under the call says both, from the figures printed in the row beneath it.
  const story = plateKind && face ? callStory(face, plateKind === 'call' || compsHammer != null ? compsHammer : null) : null;
  // the card's record is all-in realized: the bid is compared all-in too (the rows' own rule)
  const cardAllInNow = cardPlate && isActionable && bidUsd != null ? Math.round(bidUsd * lotAllInFactor(lot, lot.currentBid)) : null;
  const cardOver = cardPlate != null && cardAllInNow != null && cardAllInNow > cardPlate.med;
  // a valued lot with no call: where the live bid stands against the value (neutral — it is not a flag)
  const bidOverValue = plateKind === 'value' && isActionable && bidUsd != null && face?.value != null && bidUsd > face.value.hammer;
  const bidAtValue = plateKind === 'value' && isActionable && bidUsd != null && face?.value != null && !bidOverValue
    && (bidUsd === face.value.hammer || (walkUsd != null && bidUsd >= walkUsd));
  const houseCta = isActionable && !noRoom ? `Bid at ${lot.auctionHouse}` : `View at ${lot.auctionHouse}`;
  // the call in brief, for the desk's side card
  const sideCall: { tone: 'good' | 'bad' | 'ink'; big: string; words: string; plain?: boolean } | null = isSold
    ? (lot.status === 'sold' && lot.priceUsd ? { tone: 'ink', big: fmtFace(lot.priceUsd), words: 'realized' } : { tone: 'ink', big: 'Unsold', words: 'no sale' })
    : !valueKnown ? null
    : plateKind === 'call' && sig && callFig && callRest
      ? (noRoom && sig.label === 'Below Market'
        ? { tone: 'ink', big: bidPassed ? 'Bid past the walk-away' : 'Bid at the walk-away', words: '', plain: true }
        : { tone: sig.label === 'Below Market' ? 'good' : 'bad', big: callFig, words: callRest })
      : plateKind === 'value' && face?.value
        ? (bidOverValue ? { tone: 'ink', big: 'Bid is above lectr’s value', words: '', plain: true }
          : bidAtValue ? { tone: 'ink', big: walkUsd != null && bidUsd != null && bidUsd > walkUsd ? 'Bid is past lectr’s walk-away' : 'Bid is at lectr’s value', words: '', plain: true }
          : { tone: 'ink', big: face.value.text, words: FACE_LABEL.value })
        : cardPlate ? (cardOver ? { tone: 'ink', big: 'Bid is above this card’s last sales', words: '', plain: true }
          : { tone: 'ink', big: cardPlate.text, words: 'this card’s last sales' })
        : null;
  const saveIcon = (
    <svg width="11" height="13" viewBox="0 0 12 14" fill="none" aria-hidden="true" style={{ marginRight: 1 }}>
      <path
        d="M1 1.5C1 1.22386 1.22386 1 1.5 1H10.5C10.7761 1 11 1.22386 11 1.5V12.5C11 12.6894 10.8862 12.8625 10.7096 12.9472C10.533 13.0319 10.3239 13.0136 10.1646 12.8994L6 9.91421L1.83541 12.8994C1.67614 13.0136 1.46698 13.0319 1.29037 12.9472C1.11377 12.8625 1 12.6894 1 12.5V1.5Z"
        fill={watching ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.1"
      />
    </svg>
  );

  // the ids the comps list prints (a watch lot's reference record is not listed twice)
  const compIds = compsPending ? [] : compRows.map(r => r.id);
  // a runaway title (cut with an ellipsis, the whole of it in `rest`) prints ONCE, whole, at a smaller size
  const titleWhole = titleParts.short.endsWith('…') && titleParts.rest ? titleParts.rest : null;
  const titleText = titleWhole ?? titleParts.short;
  const titleClass = `lectr-lot-title${titleWhole ? ' lectr-lot-title-xlong' : titleText.length > 64 ? ' lectr-lot-title-long' : ''}`;
  const moneyKey = isSold
    ? (lot.status === 'bought_in' ? 'Result' : 'Realized')
    : isWithdrawn ? 'Result'
    : isPastPending ? ((lot.currentBid || 0) > 0 && !(lot.estimateLow && lot.estimateHigh) ? 'Last bid seen' : 'Estimate')
    : lot.auctionHouse === 'Goldin' || (!(lot.estimateLow && lot.estimateHigh) && (lot.currentBid || 0) > 0) ? 'Current bid' : 'Ask';
  // a house that quotes another currency: the page prints US dollars throughout, and says so once
  const fxNote = !isSold && !isWithdrawn && lot.currency && lot.currency !== 'USD' && (lot.estimateLow || lot.estimateHigh)
    ? `US dollars · quoted in ${lot.currency}` : null;
  const onRemind = () => {
    if (!addLotToCalendar(lot)) return;
    setReminded(true);
    if (remindTimer.current) window.clearTimeout(remindTimer.current);
    remindTimer.current = window.setTimeout(() => setReminded(false), 2500);
  };

  // the money cells and the bar of the decision card (shared by the call and the value card)
  const moneyRow = marks.length > 0 && (
    <>
      <dl className="lp-v-nums" data-n={marks.length} style={{ '--lp-n': marks.length } as React.CSSProperties}>
        {marks.map(m => {
          const tone = m.key === 'bid' && bidTone ? ` is-${bidTone}` : '';
          return (
            <div key={m.key} className="lp-v-num" title={`${m.long} ${m.text}`}>
              <dt className="lp-v-num-k"><i className="lp-gk" aria-hidden><i className={`lp-g is-${m.key}${tone}`} /></i>{m.label}</dt>
              <dd className={`lp-v-num-v${tone}`}>{m.text}</dd>
              <dd className="lp-v-num-s">{m.cap}</dd>
            </div>
          );
        })}
      </dl>
      {marks.length >= 2 && (
        <>
          <span className="sr-only">
            One money axis, at the hammer: {[...marks].sort((a, b) => a.usd - b.usd).map(m => `${m.long} ${m.text}`).join('; ')}.
          </span>
          <PositionBar marks={marks} bidTone={bidTone} />
          <div className="lp-bar-cap">
            <span>{walkMark ? 'Green is the room under the walk-away.' : 'One axis, in dollars.'}</span>
            <span>At the hammer, before premium</span>
          </div>
        </>
      )}
    </>
  );
  const statusLine = status && (
    <p className={`lp-v-status lectr-lot-status${status.tone ? ` is-${status.tone}` : ''}`} role="note">
      {status.node}
      {status.note && <small>{status.note}</small>}
    </p>
  );
  // HOW THIS IS MEASURED — three short lines (the call, the ask and the
  // walk-away, the comps) and the way to the public record. The lectr value
  // and the house's habit print in "The numbers" and on the House cell.
  const how: React.ReactNode[] = [];
  // (Nov 30, item 9) THE HOUSE, SAID ONCE, IN ONE DIRECTION. The engine's house habit (value.houseFactor) is this
  // house's results against its estimates RELATIVE TO A TYPICAL HOUSE (value.ts houseFactorOf: exp(cell − the global
  // habit)), and the call's ask is the estimate midpoint times it. The market file's "estimates run rich · hammers
  // −20% vs mid" is the same house in absolute terms; printed beside "ask × 1.09 house habit" the two read as a
  // contradiction. Where the ask was adjusted, the page states the adjustment the call used, and only that.
  const hf = askAdjusted && face?.call?.askAdj && estMid ? face.call.askAdj / estMid : null;
  const hfPct = hf != null ? Math.round(Math.abs(hf - 1) * 100) : 0;
  const premNote = face?.call?.net?.split(' · ').find(x => x.startsWith('net of')) ?? null;
  if (plateKind === 'call' && face?.call && compsHammer != null && askUsd) {
    const so = sig?.label === 'Below Market' ? `the comps sold at ${callFig} the ask`
      : callFig?.endsWith('%') ? `the ask stands ${callFig} over them` : `the ask is ${callFig} the comps`;
    how.push(<><b>The call:</b> comparable lots sold at {fmtFace(compsHammer)}{premNote ? ` (${premNote})` : ''} and the ask is {fmtFace(askUsd)}, so {so}.</>);
  } else if (plateKind === 'call' && face?.call?.derivation) {
    how.push(<><b>The call:</b> {face.call.derivation}{premNote ? ` (${premNote})` : ''}.</>);
  } else if (plateKind === 'value' && face?.value) {
    how.push(<><b>{FACE_LABEL.value}:</b> {face.value.text} {FACE_LABEL.valueSub}, {FACE_LABEL.range} {face.value.range}.</>);
  }
  if (plateKind && (askUsd || face?.maxBid)) {
    how.push(<>
      {askUsd ? <><b>Ask:</b> the estimate midpoint{hf != null && hfPct > 0 && estMid
        ? <>, {fmtFace(Math.round(estMid))}, times {hf.toFixed(2)}: {lot.auctionHouse} lots sell about {hfPct}% {hf > 1 ? 'higher' : 'lower'} against their estimates than a typical house&rsquo;s</>
        : null}. </> : null}
      {face?.maxBid ? <><b>Walk-away:</b> the most lectr would bid, {face.maxBid.text} ({fmtFace(face.maxBid.allIn)} all-in): about {MAXBID_POINT_PCT}% of comparable outcomes hammered at or under it.</> : null}
    </>);
  }
  if (plateKind && compsHammer != null && compsHammer > 0) {
    how.push(<><b>Comps:</b> the weighted median of the comparable sales, at the hammer{compsAllIn != null ? ` (${fmtFace(compsAllIn)} all-in)` : ''}. Every figure on the bar is at the hammer, before premium.</>);
  }
  // the house's habit with its estimates (it was a hover title on the House cell alone: a phone could never read it)
  if (how.length > 0 && houseIntel && hf == null) how.push(<><b>{lot.auctionHouse}:</b> {houseIntel}.</>);
  const howBlock = how.length > 0 && (
    <details className="lp-how" open={howOpen} onToggle={e => setHowOpen(e.currentTarget.open)}>
      <summary>How this is measured</summary>
      <ul>{how.map((h, i) => <li key={i}>{h}</li>)}</ul>
      <Link href="/receipts" className="lp-how-rec">The public record: every call, graded <Flick size={10} /></Link>
    </details>
  );

  return (
    <div className="terminal-shell" data-lp-trail={trail ? '' : undefined} data-lp-shellback={shellBack == null ? undefined : shellBack ? '1' : '0'} data-lp-maxing={maxAt === 'bar' ? '' : undefined} onClickCapture={saveView}>
      <ArtistNav activeSlug={namedMaker ? lot.artist : ''} parentHint={parent.href === '/' ? null : parent} savedCount={savedIds.length} upcomingCounts={upcomingCounts} lastCrawl={lastCrawl ? formatDate(lastCrawl) : undefined} />
      {wantsArchive && <ArchiveProbe onState={setArchive} />}
      <div className="lectr-lot rail">
        <style dangerouslySetInnerHTML={{ __html: LOTPAGE_CSS }} />
        {crumbOf(parent)}

        <div className="lectr-lot-grid">
          {/* the photograph column — the plate stays in view on a desk while
              the decision and the evidence scroll beside it */}
          <div className="lectr-lot-cola">
            <figure className="lp-photo" onTouchStart={trail ? onSwipeStart : undefined} onTouchEnd={trail ? onSwipeEnd : undefined}>
              {imgOk ? (
                <div className="lp-photo-plate">
                  {/* until the photograph lands (some houses serve slowly): the maker's initial, quiet, never an empty frame */}
                  {!imgNat && <span className="lp-photo-ghost" aria-hidden>{monogram}</span>}
                  <img
                    src={sizedImg(httpsImg(lot.imageUrl), 1200)}
                    alt={craftTitle(lot.title, lot.auctionHouse)}
                    referrerPolicy="no-referrer"
                    decoding="async"
                    fetchPriority="high"
                    // a small photograph (a house that publishes a thumbnail) is
                    // never blown up past 1.5x: it sits centred on the plate
                    style={imgNat ? { maxWidth: Math.round(imgNat.w * 1.5), maxHeight: Math.round(imgNat.h * 1.5) } : undefined}
                    onError={() => setImgFailed(true)}
                    // a response the browser blocked before it became an image
                    // (a house's hotlink policy) fires load with nothing in it:
                    // the monogram plate, never an empty white frame
                    onLoad={e => { const { naturalWidth: w, naturalHeight: h } = e.currentTarget; if (w === 0) setImgFailed(true); else setImgNat({ w, h }); }}
                    // cache hits never fire onError — complete with zero
                    // naturalWidth at attach is a cached failure
                    ref={el => {
                      if (!el || !el.complete) return;
                      if (el.naturalWidth === 0) setImgFailed(true);
                      else if (!imgNat) setImgNat({ w: el.naturalWidth, h: el.naturalHeight });
                    }}
                  />
                </div>
              ) : (
                <div className="lp-photo-plate is-mono">
                  <span className="lp-mono" aria-hidden>{monogram}</span>
                  <span className="lp-mono-note">{lot.imageUrl ? 'The photograph didn’t load' : 'No photograph published'}</span>
                </div>
              )}
              <figcaption className="lp-photo-cap">{caption}</figcaption>
            </figure>
            {(ctasGone || maxAt === 'side') && (
              <aside className="lp-side" aria-label="This lot, in brief">
                {sideCall && (
                  <p className="lp-side-call" data-tone={sideCall.tone} data-plain={sideCall.plain || undefined}><b>{sideCall.big}</b>{sideCall.words ? <> <span>{sideCall.words}</span></> : null}</p>
                )}
                {status && !isSold && valueKnown && <p className={`lp-side-status${status.tone ? ` is-${status.tone}` : ''}`}>{status.node}</p>}
                <div className="lp-side-acts">
                  {houseHref && (
                    <a className="lx-pill lx-pill--ink" href={houseHref} target="_blank" rel="noopener noreferrer">
                      <span>{houseCta}</span> <Flick size={11} style={{ marginLeft: 2 }} />
                    </a>
                  )}
                  {isActionable && (
                    <button type="button" className="lx-pill lp-watch" onClick={() => onWatch('side')} aria-pressed={watching} aria-expanded={maxAt === 'side'} title={watchTitle}>
                      {saveIcon}
                      {watchLabel}
                    </button>
                  )}
                </div>
                {maxAt === 'side' && maxPanel}
              </aside>
            )}
          </div>

          {/* the decision column — title, facts, the verdict, the actions,
              then the evidence */}
          <div className="lectr-lot-colb">
          <div className="lectr-lot-cert">
            <div className="lp-head">
              <span>
                {lot.artist in ARTIST_LABEL
                  ? <Link href={maker.href}>{makerName}</Link>
                  : makerName}
              </span>
              {/* the house's lot number when it has one; a raw feed id (a uuid) is not
                  for readers — Copy link still carries it */}
              {lot.lotNumber != null ? <span className="no" title={lot.id}>Lot {lot.lotNumber}</span> : null}
            </div>

            {/* the title, ONCE: the short form carries the h1 and a catalogue
                description the house poured into the title field rides
                beneath as prose — a runaway title (cut with an ellipsis)
                prints whole, in the h1, a size down */}
            <h1 className={titleClass} title={titleText} data-open={headOpen || !isActionable || undefined} onClick={() => setHeadOpen(o => !o)}>{titleText}</h1>
            {!titleWhole && titleParts.rest && <p className="lectr-lot-medium" data-open={headOpen || undefined} onClick={() => setHeadOpen(o => !o)}>{titleParts.rest}</p>}
            {(lot.year || lot.medium) && (
              <p className="lectr-lot-medium" data-open={headOpen || undefined} onClick={() => setHeadOpen(o => !o)}>
                {[lot.year, lot.medium && !/^dummy\b/i.test(lot.medium.trim()) ? deglue(cleanText(lot.medium)) : null, lot.dimensions].filter(Boolean).join(' · ')}
              </p>
            )}

            {/* a phone prints the house, the category and the sale as one line here (the two cells below are a desk's) */}
            <p className="lp-meta-m" data-open={headOpen || undefined} onClick={() => setHeadOpen(o => !o)}>{metaLine}</p>
            {/* (Nov 30, E6) THE CALL ON THE FIRST SCREEN of a phone, whatever the title's length: one compact line
                directly under the title — the card's own words and tone — that jumps to the verdict */}
            {!isSold && sideCall && (
              <a className="lp-callm" href="#lp-verdict" data-tone={sideCall.tone} data-plain={sideCall.plain || undefined}>
                <i aria-hidden />
                <b>{sideCall.big}</b>{sideCall.words ? <span>{sideCall.words}</span> : null}
                {walkUsd != null && <em>walk-away {fmtFace(walkUsd)}</em>}
              </a>
            )}
            {/* AFTER THE HAMMER — the result first (ahead of the facts): against
                its estimate, against the call when the engine made one, against
                My max when the reader set one; then the ways on */}
            {isSold && (
              <section className="lp-v lectr-lot-read" data-tone={soldRead && soldRead.landed != null ? (soldRead.landed ? 'good' : 'bad') : 'ink'} aria-label="The result">
                <div className="lp-v-top">
                  <span className="lp-v-label">{lot.status === 'bought_in' ? 'Bought in' : 'Sold'} · {dayText(closeDayOf(lot))} · {lot.auctionHouse}</span>
                  <div className="lp-v-call">
                    <span className="lectr-lot-read-stat">{lot.status === 'sold' && lot.priceUsd ? fmtFace(lot.priceUsd) : 'Unsold'}</span>
                    <span className="lp-v-words">{lot.status === 'sold' && lot.priceUsd ? 'realized' : 'no sale'}</span>
                  </div>
                </div>
                <div className="lp-v-body" style={{ paddingBottom: 18 }}>
                  {soldN > 0 && <dl className="lp-v-nums" data-n={soldN} style={{ '--lp-n': soldN } as React.CSSProperties}>
                    {soldRead && (
                      <div className="lp-v-num">
                        <dt className="lp-v-num-k">Hammer</dt>
                        <dd className="lp-v-num-v">{fmtFace(Math.round(soldRead.hammer))}</dd>
                        <dd className="lp-v-num-s">before premium</dd>
                      </div>
                    )}
                    {hasEst && (
                      <div className="lp-v-num">
                        <dt className="lp-v-num-k">Estimate</dt>
                        <dd className="lp-v-num-v">{estimateFaceOnly(lot)}</dd>
                        <dd className="lp-v-num-s">the house&rsquo;s</dd>
                      </div>
                    )}
                    {soldComps != null && (
                      <div className="lp-v-num">
                        <dt className="lp-v-num-k">Comps</dt>
                        <dd className="lp-v-num-v">{fmtFace(soldComps)}</dd>
                        <dd className="lp-v-num-s">at the hammer</dd>
                      </div>
                    )}
                  </dl>}
                  {/* against the reader's own max: green when it would have won, red when the room went past it */}
                  {maxRead && (
                    <p className={`lp-v-status is-${maxRead.tone}`} role="note">
                      {maxRead.text}
                      <small>Hammer {fmtFace(Math.round(soldHammer!))} against My max {fmtFace(myMax!)}.</small>
                    </p>
                  )}
                  {soldRead && (
                    <p className={`lp-v-status${soldRead.landed == null ? '' : soldRead.landed ? ' is-good' : ' is-bad'}`} role="note">
                      The hammer landed {soldRead.where} the estimate.
                      {soldRead.landed != null && soldRead.call && (
                        <small>lectr&rsquo;s call ({signalWords(soldRead.call.text, soldRead.call.label)}) {soldRead.landed ? 'landed' : 'did not land'}.</small>
                      )}
                    </p>
                  )}
                  {lot.status === 'bought_in' && <p className="lp-v-status" role="note">The lot did not sell.</p>}
                  {nextPills}
                </div>
              </section>
            )}
            {/* THE FACTS — the money / Closes / House / Category as one
                compact two-column strip. Label logic preserved verbatim —
                formatEstimate prints "$4K bid · 9 bids" whenever the
                two-sided estimate is missing and live bids exist (RR runs
                bid sales too), and "Ask" over a bid reading is a mislabel;
                sold lots print the realized price, never ask-forward. */}
            <dl className={`lectr-lot-byline lp-facts${isSold ? ' is-sold' : ''}`}>
              <div className="lp-fact lectr-lot-fact-money">
                <dt className="lp-fact-k">{moneyKey}</dt>
                <dd className="lp-fact-v">
                  {isSold
                    ? (lot.status === 'bought_in' ? 'Bought in' : lot.priceUsd ? fmtFace(lot.priceUsd) : 'Not published')
                    : isWithdrawn ? 'Withdrawn'
                    : (estimateFace(lot) || 'No estimate published')}
                </dd>
                {isWithdrawn && (lot.estimateLow || lot.estimateHigh) ? (
                  <dd className="lp-fact-s">{estimateFaceOnly(lot)} est.</dd>
                ) : null}
                {!isSold && !isWithdrawn && !(lot.estimateLow && lot.estimateHigh) && !!(lot.estimateLow || lot.estimateHigh) && (lot.currentBid || 0) > 0 && (
                  <dd className="lp-fact-s">{estimateFaceOnly(lot)} est.</dd>
                )}
                {isSold && (lot.estimateLow || lot.estimateHigh) ? (
                  <dd className="lp-fact-s">{estimateFace(lot)}</dd>
                ) : null}
                {fxNote && <dd className="lp-fact-s" title={`${lot.auctionHouse} quotes this sale in ${lot.currency}; every figure on this page is converted to US dollars.`}>{fxNote}</dd>}
              </div>
              <div className="lp-fact">
                {/* (W11) a withdrawn lot never went under the hammer */}
                <dt className="lp-fact-k">{isWithdrawn ? 'Sale' : isSold || isPastPending ? 'Closed' : liveSale ? 'Live sale' : 'Closes'}</dt>
                <dd className="lp-fact-v">{dayText(mounted ? closeDayOf(lot) : lot.saleDate)}</dd>
                {isWithdrawn
                  ? <dd className="lp-fact-s">withdrawn before the sale</dd>
                  : isPastPending
                  // the desk's phrase; a watched lot says where the result lands
                  ? <dd className="lp-fact-s">result pending{savedId ? ' · the result lands on your desk under Record' : ''}</dd>
                  : !isSold && mounted && !isNaN(new Date(closeDayOf(lot)).getTime())
                    // the house's published close, on the reader's clock
                    ? <dd className={`lp-fact-s${countdown && leftMs != null && leftMs < 3600e3 ? ' is-soon' : ''}`}>{countdown ?? daysWord(closeDayOf(lot))}{closeClock ? ` · ${liveSale ? 'starts ' : ''}${closeClock}` : ''}</dd>
                    : null}
              </div>
              <div className="lp-fact lp-fact-wide" title={houseIntel && !askAdjusted ? `${lot.auctionHouse}: ${houseIntel}` : undefined}>
                <dt className="lp-fact-k">House</dt>
                <dd className="lp-fact-v">{lot.auctionHouse}</dd>
                {saleName && <dd className="lp-fact-s" title={saleName}>{saleName}</dd>}
              </div>
              <div className="lp-fact lp-fact-wide" title={`${catSubLine}${badgeLine ? ` · ${badgeLine}` : ''}`}>
                <dt className="lp-fact-k">Category</dt>
                {/* a phone prints the sub-category alone (the whole line is the cell's title) */}
                <dd className="lp-fact-v">
                  {catSubLine.includes(' · ')
                    ? <><span className="lp-cat-main">{catSubLine.slice(0, catSubLine.lastIndexOf(' · ') + 3)}</span>{catSubLine.slice(catSubLine.lastIndexOf(' · ') + 3)}</>
                    : catSubLine}
                </dd>
                {badgeLine && <dd className="lp-fact-s">{badgeLine}</dd>}
              </div>
            </dl>

            {/* THE VERDICT — the engine's face as one decision card. The head
                is the signal, by the owner's rule (green is good for the
                reader, red is bad): green for a Below Market call, red for
                Above; a value with no call sits on ink. The call in words and
                one figure; then the money in one row (bid, ask, walk-away,
                comps) over one position bar; one status sentence; the honest
                odds line; the derivation behind a disclosure. No printed
                estimate → no call card: it would name a number the page
                never shows. */}
            {!valueKnown && <VerdictSkeleton />}
            {valueKnown && plateKind === 'call' && sig && (() => {
              const below = sig.label === 'Below Market';
              // no room left under the walk-away: a neutral head, the comps multiple a secondary fact
              const neutral = noRoom && below;
              return (
              <section id="lp-verdict" className="lp-v lectr-lot-read" data-tone={neutral ? 'ink' : below ? 'good' : 'bad'} data-dir={neutral ? 'ink' : below ? 'up' : 'down'} data-noroom={neutral || undefined} aria-label="The verdict">
                <div className="lp-v-top">
                  {neutral ? (
                    <>
                      <span className="lp-v-label">No room left at this bid</span>
                      <div className="lp-v-call">
                        <span className="lp-v-say">{bidPassed ? 'Bid past the walk-away' : 'Bid at the walk-away'}</span>
                      </div>
                      <p className="lp-v-fact">
                        {bidPassed && bidUsd != null && walkUsd != null ? <>By {fmtFace(bidUsd - walkUsd)}. </> : null}
                        Against the estimate the lot reads <b>{callText}</b>.
                        {story ? <> {story}</> : null}
                      </p>
                    </>
                  ) : (
                    <>
                      <span className="lp-v-label">{below ? 'Below market · comps sold over the ask' : 'Above market · comps sold under the ask'}</span>
                      <div className="lp-v-call">
                        <span className="lectr-lot-read-stat">{callFig}</span>
                        <span className="lp-v-words">{callRest}</span>
                      </div>
                      {story && <p className="lp-v-fact lp-v-story">{story}</p>}
                    </>
                  )}
                </div>
                <div className="lp-v-body">
                  {moneyRow}
                  {/* the head already says where the bid stands */}
                  {!neutral && statusLine}
                  <p className="lp-v-odds">
                    {beatRate != null
                      ? `${beatRate}% of flags like this beat their estimate · `
                      : aboveBeatRate != null && !below
                        ? `only ${aboveBeatRate}% of lots priced like this beat their estimate · `
                        : ''}
                    {confidenceMeter(sig.confidence).word} confidence
                  </p>
                  {howBlock}
                </div>
              </section>
              );
            })()}
            {valueKnown && plateKind === 'value' && face?.value && (
              <section id="lp-verdict" className="lp-v lectr-lot-read" data-tone="ink" data-dir="ink" aria-label="The verdict">
                <div className="lp-v-top">
                  {bidOverValue || bidAtValue ? (
                    <>
                      <span className="lp-v-label">No call · {FACE_LABEL.value} {face.value.text}</span>
                      <div className="lp-v-call">
                        <span className="lp-v-say">{bidOverValue ? 'Bid is above lectr’s value' : walkUsd != null && bidUsd != null && bidUsd > walkUsd ? 'Bid is past lectr’s walk-away' : 'Bid is at lectr’s value'}</span>
                      </div>
                    </>
                  ) : (
                    <>
                      <span className="lp-v-label">{FACE_LABEL.value} · {FACE_LABEL.valueSub} · no call</span>
                      <div className="lp-v-call">
                        <span className="lectr-lot-read-stat">{face.value.text}</span>
                        <span className="lp-v-words">{FACE_LABEL.range} {face.value.range}</span>
                      </div>
                    </>
                  )}
                  {story && <p className="lp-v-fact lp-v-story">{story}</p>}
                </div>
                <div className="lp-v-body">
                  {moneyRow}
                  {statusLine}
                  <p className="lp-v-odds">
                    {face.value.confidence} confidence{face.card?.basis ? ` · ${face.card.basis}` : ''}
                  </p>
                  {howBlock}
                </div>
              </section>
            )}
            {/* (E1) a card read as context only: its own record against the bid, on a neutral plate — never no hero */}
            {valueKnown && cardPlate && (() => {
              const allInNow = cardAllInNow, over = cardOver;
              return (
                <section id="lp-verdict" className="lp-v lectr-lot-read" data-tone="ink" data-dir="ink" aria-label="The verdict">
                  <div className="lp-v-top">
                    <span className="lp-v-label">No call · this card&rsquo;s own record</span>
                    <div className="lp-v-call">
                      {over
                        ? <span className="lp-v-say">Bid is above this card&rsquo;s last sales</span>
                        : <><span className="lectr-lot-read-stat">{cardPlate.text}</span><span className="lp-v-words">this card, {face?.card?.window === 'year' ? 'last year' : 'all-time'}</span></>}
                    </div>
                    <p className="lp-v-fact lp-v-story">
                      This card and grade sold for {cardPlate.text} all-in ({cardPlate.sub}).
                      {bidUsd != null && allInNow != null ? <> The bid is {fmtFace(bidUsd)}{allInNow > bidUsd ? <>, {fmtFace(allInNow)} with premium</> : null}.</> : null}
                      {' '}lectr sets no value or walk-away from so few sales.
                    </p>
                  </div>
                </section>
              );
            })()}
            {/* no engine read: said once, here, where the card would be */}
            {valueKnown && noRead && (
              <p className="lx-note lectr-lot-noread" role="note">
                {ctx?.rows.length
                  ? 'No engine read on this lot. The sales listed below are context, not a call.'
                  : 'No engine read. Too few comparable sales to price this lot.'}
              </p>
            )}

            {!isSold && (isPastPending || isWithdrawn) && (
              <div className="lp-over" role="note">
                <p>
                  {isWithdrawn
                    ? 'This lot was withdrawn before the sale.'
                    : `The sale has closed and the result is pending.${watching ? ' It lands on your desk under Record.' : ''}`}
                  {!isWithdrawn && myMax != null ? ` My max was ${fmtFace(myMax)}.` : ''}
                </p>
                {nextPills}
              </div>
            )}

            <div className="lectr-lot-ctas" ref={ctasRef}>
              {/* scheme-allowlisted (safe-href): a crawler-faulted URL means
                  no house CTA — Watch and Copy link still carry the row.
                  THE primary (the one ink pill): "Bid at" while there is room
                  under the walk-away, "View at" once the bid has passed it.
                  On a phone the primary and Watch ride the fixed bar instead. */}
              {houseHref && (
                <a className="lx-pill lx-pill--ink lp-in-bar" href={houseHref} target="_blank" rel="noopener noreferrer">
                  {houseCta} <Flick size={11} style={{ marginLeft: 2 }} />
                </a>
              )}
              {/* Watch is for a lot that is still live: a sold or closed lot has nothing left to watch */}
              {isActionable && (
                <button type="button" className="lx-pill lp-in-bar lp-watch" onClick={() => onWatch('row')} aria-pressed={watching} aria-expanded={maxAt === 'row'} title={watchTitle}>
                  {saveIcon}
                  {watchLabel}
                </button>
              )}
              {/* (W11) Remind me — the close handed to the reader's calendar
                  (.ics, app/lib/remind; the lot card's exact handler) */}
              {isActionable && (
                <button type="button" className="lx-pill" onClick={onRemind} aria-live="polite">
                  {reminded ? (
                    <svg width="11" height="11" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                      <path d="M2.5 7.5l3 3 6-7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
                    </svg>
                  ) : (
                    <svg width="11" height="11" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                      <rect x="1" y="2" width="12" height="11" rx="2" stroke="currentColor" strokeWidth="1.25" fill="none" />
                      <line x1="4" y1="1" x2="4" y2="4" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
                      <line x1="10" y1="1" x2="10" y2="4" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
                      <line x1="1" y1="6" x2="13" y2="6" stroke="currentColor" strokeWidth="1.25" />
                    </svg>
                  )}
                  {reminded ? 'Added' : 'Remind'}
                </button>
              )}
              {lotFollow && <FollowButton name={lotFollow.label} follow={lotFollow} short />}
              <CopyLinkButton id={lot.id} compact={isActionable} />
            </div>
            {maxAt === 'row' && maxPanel}

            {/* THE NUMBERS — every figure behind the verdict as one compact
                card: label left with one basis line, value right */}
            <section className="lp-nums" aria-label="The numbers">
              <div className="lp-sec-h">
                <h2>The numbers</h2>
                <span>medians, never means</span>
              </div>
              <div className="lp-nums-list" data-open={numsOpen}>
              {/* (Nov 30) a sold lot's estimate prints once, in the result card above */}

              {/* the comps median is all-in realized; the rail and the call
                  read it before premium — the row names both, so the
                  derivation's figure is one the page shows */}
              {compsAllIn != null && (
                <LeaderRow k={`${FACE_LABEL.comps}, all-in`} v={fmtFace(compsAllIn)}
                  sub={calledIsHonest && face?.comps && enginePool
                    ? `${face.comps.listSub} · premium included`
                    : compsN != null ? `${compsN} ${compsN === 1 ? 'sale' : 'sales'} · premium included` : 'premium included'} />
              )}

              {/* (r8) the engine's value on a valued lot without a read cell —
                  the modal's and the plate's figure (the read cell carries it
                  when there is a call). (r9, QA4 B2) card lots too: the max
                  bid below is read off this value, so it prints beside it —
                  the modal's exact sentence (lot-face card path) */}
              {/* (Nov 30) the value plate carries it as its figure; under a
                  call plate (whose figure is the ratio) it prints here */}
              {isUpcoming && face?.value && plateKind !== 'value' && (
                <LeaderRow k={FACE_LABEL.value} v={face.value.text} sub={`${FACE_LABEL.valueSub} · ${FACE_LABEL.range} ${face.value.range}${face.card?.basis ? ` · ${face.card.basis}` : ''}`} />
              )}
              {/* live card: the exact-card record — same card, same grade */}
              {/* (r9) the card's own record, from lot-face: the same-card
                  median is CONTEXT beside the value, labelled as a median */}
              {isUpcoming && face?.card && face.card.n > 0 && (
                <LeaderRow
                  k="This card"
                  v={face.card.text ?? '—'}
                  sub={face.card.sub}
                  // (wave 3) the median is all-in: the bid is compared all-in too
                  tone={face.card.med != null && (lot.currentBid || 0) > 0 && lot.currentBid! * lotAllInFactor(lot, lot.currentBid!) < face.card.med ? 'up' : undefined}
                />
              )}

              {isUpcoming && !sig && band && (
                <LeaderRow k="Similar sold" v={`${fmtFace(band.low)}–${fmtFace(band.high)}`} sub={`${band.n} sales`} />
              )}

              {/* ── the action rows (Aug 13 value audit): turn the read into a bid ── */}
              {isActionable && (lot.currentBid || 0) > 0 && (
                <LeaderRow
                  k="All-in today"
                  v={fmtFace(Math.round((liveBidUsd(lot) ?? lot.currentBid!) * lotAllInFactor(lot, lot.currentBid)))}
                  sub={`${fmtFace(liveBidUsd(lot) ?? lot.currentBid!)} bid + ~${Math.round((lotAllInFactor(lot, lot.currentBid) - 1) * 100)}% premium`}
                />
              )}
              {/* MY MAX — read-only here, in the desk's own words (desk/mymax myMaxText: "My max $18K · bid passed
                  it" / "· $2K of room"). It is set and changed in ONE place: the panel the Watch control opens. */}
              {isActionable && watching && myMax != null && (
                <LeaderRow k="My max" v={fmtFace(myMax)} tone={maxOver ? 'down' : undefined}
                  sub={`${(maxWords || '').split(' · ')[1] || 'hammer, before premium'} · change it from Watching`} />
              )}
              {isActionable && (() => {
                // (Oct 6 2026, wave 3) the engine's own max bid (verdict.ts —
                // one source), not the hammer under the band's all-in low
                // (Nov 30) one name on this page: the walk-away (the verdict
                // card, the status sentence and this row)
                const mb = face?.maxBid;
                if (!mb) return null;
                return <LeaderRow k="Walk-away" v={mb.text} sub={`${fmtFace(mb.allIn)} all-in · the most lectr would bid`} />;
              })()}
              {isActionable && mounted && (() => {
                // (Oct 11 2026) THE ONE PROJECTED CLOSE — lot-face
                // projectedCloseFace, the figure the decision line, the reason
                // line and the Gap print: the live bid × this room's measured
                // close multiple (close-k), hammer; the all-in rides beside it,
                // labelled. Read at the reader's clock (after mount — the SSG
                // HTML was built on another day). The old served growth-curve
                // figure (bidProj, all-in) ran ~3–4× this one off Goldin.
                // The floor a reader may lean on is the gated one (lotFloor);
                // it is all-in, so the all-in is what is held against it.
                const pc = projectedCloseFace(lot);
                if (!pc) return null;
                const floor = gatedFloor(lot);
                // (W23) held against the lectr value's PRINTED likely range,
                // hammer to hammer — the floor (value.low) is that range's low
                // edge all-in, and printed as "$3K floor" beside "likely
                // $2.2K–$5.3K" it read as a third, unexplained number
                const fv = face?.value;
                const below = fv ? pc.hammer < fv.lo : !!floor && pc.allIn < floor;
                const where = fv
                  ? (below ? `under the likely low ${fmtFace(fv.lo)}` : pc.hammer > fv.hi ? `over the likely high ${fmtFace(fv.hi)}` : 'inside the likely range')
                  : null;
                // (Nov 30) the projection against the walk-away — lot-face
                // decisionOf's gap (≥10% apart, hammer to hammer), which the
                // decision line used to print beside a second copy of this figure
                const gap = face ? decisionOf(lot, Date.now(), face).gap : null;
                const gapText = gap ? ` · ${fmtFace(gap.usd)} ${gap.dir === 'room' ? 'under' : 'over'} the walk-away` : '';
                return (
                  <LeaderRow
                    k="Projected close"
                    v={pc.text}
                    tone={below && floor ? 'up' : undefined}
                    sub={(where && floor
                      ? `hammer · ${pc.allInText} · ${where}`
                      : floor
                        ? (below ? `${pc.allInText} · still under the ${fmtFace(floor)} all-in floor` : `${pc.allInText} vs ${fmtFace(floor)} all-in floor`)
                        : `hammer · ${pc.allInText} with ~${pc.premiumPct}% premium`) + gapText}
                  />
                );
              })()}
              {isActionable && crossSibs(lot).length ? (() => {
                // the build caps crossLive at 3 siblings — the array's
                // length is a cap, not a count. A stamped total (crossLiveN)
                // prints; otherwise no number at all. Same-house entries
                // (copies at this house) are never "also live at" (fold.crossSibs).
                const sibs = crossSibs(lot);
                const n = (lot as AuctionLot & { crossLiveN?: number }).crossLiveN;
                const others = typeof n === 'number' && n > 0 ? n : null;
                return (
                  <LeaderRow
                    k="Also live at"
                    v={`${sibs[0].house} · ${sibs[0].bid > 0 ? fmtFace(sibs[0].bid) + ' bid' : 'open'}`}
                    sub={sibs.length > 1
                      ? (others ? `same card at ${others} other venues` : 'same card at other venues')
                      : 'the same card, head to head'}
                  />
                );
              })() : null}

              {/* Hammers/Hammered, House (+ calibration) and the money row
                  moved up into the byline ledger — same values, same guards */}

              {/* watch lots link into their reference dossier — the page a
                  bidder reads before trusting the estimate. Link gated on the
                  dossier actually existing (ReferenceRow). */}
              {marketKey === 'watches' && lot.reference && (
                <ReferenceRow maker={lot.artist} reference={lot.reference} />
              )}

              {/* sports lots link to the athlete's cross-market dossier */}
              {marketKey === 'sports' && lot.playerSlug && (
                <LeaderRow k="Player">
                  <Link href={playerHrefOf(lot.playerSlug)} style={{ color: 'inherit', textDecoration: 'none' }}>
                    {lot.playerName || lot.playerSlug} <Flick size={10} style={{ marginLeft: 2 }} />
                  </Link>
                </LeaderRow>
              )}

              {/* the lot's sub-market — its taxonomy split's strongest honest
                  read from market.json drills (index/demand tones only) */}
              {(() => {
                const dr = drillRowFor(lot, market);
                if (!dr) return null;
                const pct = dr.readType === 'index' && dr.index ? dr.index.changePct
                  : dr.readType === 'demand' ? dr.demandNow : null;
                const sub = dr.readType === 'index' && dr.index
                  ? `${dr.index.horizon} ${pct! >= 0 ? '+' : ''}${pct!.toFixed(0)}% verified [${dr.index.ciLoPct.toFixed(0)}, ${dr.index.ciHiPct.toFixed(0)}] · ${dr.lots.toLocaleString()} lots`
                  : dr.readType === 'demand' && pct != null
                    ? `${pct >= 0 ? '+' : ''}${pct.toFixed(0)}% vs estimate, trailing year · ${dr.lots.toLocaleString()} lots`
                    : `${dr.lots.toLocaleString()} lots tracked${dr.typicalUsd != null ? ` · ${fmtFace(dr.typicalUsd)} typical` : ''}`;
                const ref = drillSlugFor(lot);
                const tone: 'up' | 'down' | undefined = pct != null ? (pct >= 0 ? 'up' : 'down') : undefined;
                if (ref) {
                  return (
                    <LeaderRow k="Sub-market" sub={sub} tone={tone}>
                      <Link href={`/sub/${ref.slug.replace(':', '/')}`} style={{ color: 'inherit', textDecoration: 'none' }}>
                        {drillLabelOf(dr.slug, dr.label)} <Flick size={10} style={{ marginLeft: 2 }} />
                      </Link>
                    </LeaderRow>
                  );
                }
                return (
                  <LeaderRow k="Sub-market" sub={sub} tone={tone}>{drillLabelOf(dr.slug, dr.label)}</LeaderRow>
                );
              })()}

              {/* reference comps — a low-confidence measured RANGE, never a
                  flag. Descriptive $ context: no tone, no %, no mono. The
                  label and sub say "reference · low-confidence" so it can
                  never be read as a verified index or a point estimate. */}
              {showRefBand && refBand && (
                <LeaderRow
                  k="Reference comps"
                  v={`${fmtFace(refBand.q1)}–${fmtFace(refBand.q3)}`}
                  sub={`${fmtFace(refBand.med)} median · ${refBand.n} sales · low-confidence reference`}
                />
              )}

              {/* bid velocity — a descriptive count of recent bids on a live
                  lot. Plain ink: no tone, no mono, never a price. Rendered
                  only when the sibling stamped it and the lot is still open. */}
              {isActionable && lot.bidVelocity && lot.bidVelocity.delta > 0 && (
                <LeaderRow
                  k="Bid velocity"
                  v={`+${lot.bidVelocity.delta} ${lot.bidVelocity.delta === 1 ? 'bid' : 'bids'}`}
                  sub={`in the last ${Math.round(lot.bidVelocity.hours)}h${lot.bidVelocity.pctile != null ? ` · faster than ${lot.bidVelocity.pctile}% of live lots` : ''}`}
                />
              )}
              </div>
              <button type="button" className="lx-pill lx-pill--quiet lp-nums-more" onClick={() => setNumsOpen(true)}>
                Show all the numbers
              </button>
            </section>

          </div>

          {/* the comp pool — the evidence, as a photo list. Suppressed for
              card-comp lots with no client-resolvable pool — the exact-card
              rows are their proof surface. */}
          {!hideComps && (
          <section ref={compsSentinel} className="lectr-lot-comps lectr-lot-pool" aria-label="Comparable sales">
          <div className="lp-sec-h">
            <h2>{compsHead}</h2>
            {/* what they are, and on what basis */}
            <span>{band ? 'Recent sold' : called ? 'The comps behind the read' : 'Sold lots, for context'} · all-in realized</span>
          </div>
          {medInOther && !listPending && (
            <p className="lectr-lot-shctx" style={{ margin: '8px 0 0', maxWidth: 'none' }}>
              The median sale is one of the other works listed for context, not one of the comparables.
            </p>
          )}
          {/* explanation copy rides a cream well — the printed-bid gate
              language below is preserved verbatim */}
          {band && (
            <div className="ns-well lectr-lot-note">
              <div className="ns-well-label">How these prices read</div>
              <div className="ns-well-body">
                Realized prices — winning bid plus buyer&rsquo;s premium. {lot.auctionHouse} publishes no estimates.
              </div>
            </div>
          )}

          {listPending ? (
            /* rows on their way: the shape of what arrives, never a sentence left standing */
            <div role="status" aria-label="Loading comparable sales" style={{ marginTop: 6 }}>
              {[0, 1, 2].map(i => (
                <div key={i} className="lectr-lot-skelrow" aria-hidden>
                  <span className="lectr-lot-skel-block" style={{ width: 52, height: 52, borderRadius: 10, flex: 'none' }} />
                  <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 7 }}>
                    <span className="lectr-lot-skel-block" style={{ width: `${62 - i * 9}%`, height: 11 }} />
                    <span className="lectr-lot-skel-block" style={{ width: '34%', height: 9 }} />
                  </span>
                  <span className="lectr-lot-skel-block" style={{ width: 44, height: 11, flex: 'none' }} />
                </div>
              ))}
            </div>
          ) : compRows.length === 0 ? (
            /* the honest empty state — explanation copy in a cream well,
               wording preserved verbatim */
            <div className="ns-well lectr-lot-note">
              <div className="ns-well-body">
                {fullError
                  ? <>
                      Comparable sales couldn&rsquo;t be loaded.{' '}
                      <button type="button" onClick={() => retryFullLoad()} style={{ background: 'none', border: 'none', color: 'var(--color-fg)', cursor: 'pointer', font: 'inherit', textDecoration: 'underline', textUnderlineOffset: 3, padding: 0 }}>
                        Try again
                      </button>
                    </>
                  : (calledIsHonest && called && called.n > 0) || (lot?.status === 'upcoming' && (lot?.signal?.basis || 0) > 0)
                    ? <>The {(calledIsHonest && called && called.n) || lot?.signal?.basis} sales behind this call sit in the deep corpus — the evidence rows couldn&rsquo;t be loaded right now.</>
                    : <>No comparable sales clear the gates for this lot — lectr doesn&rsquo;t manufacture a pool.</>}
              </div>
            </div>
          ) : (
            <div style={{ marginTop: 2 }}>
              {otherSplit.same.filter(compVisible).map(compRow)}
              {otherSplit.other.some(compVisible) && (
                <>
                  <div className="lectr-lot-ow"><span className="lx-kicker">{otherWorksLabel(makerName)}</span></div>
                  {otherSplit.other.filter(compVisible).map(compRow)}
                </>
              )}
              {compsFolded && (
                <button type="button" className="lx-pill lx-pill--quiet lp-showall" onClick={() => setCompsOpen(true)} aria-expanded={false}>
                  Show all {allCompRows.length}
                </button>
              )}
              {/* a watch lot whose reference record is these same sales:
                  one list, and the way to the reference's dossier */}
              {marketKey === 'watches' && lot.reference && (
                <RefDossierLink maker={lot.artist} reference={lot.reference} selfId={lot.id} compIds={compIds} />
              )}
            </div>
          )}
        </section>
          )}

          {/* provenance — the same physical object's trips across the block.
              Strict physical-match groups only; absence of the section means
              the engine confirmed nothing, never that nothing exists. */}
          {provenance.length >= 2 && (
            <section className="lectr-lot-comps lectr-lot-prov" aria-label="Provenance">
              <div className="lp-sec-h">
                <h2>This exact object, {provenance.length} appearances</h2>
                <span className="lp-sec-ctx">physical matches, engine-confirmed</span>
              </div>
              <div style={{ marginTop: 6 }}>
                {provenance.map(p => {
                  const here = p.id === lot.id;
                  const money = p.status === 'sold' && p.priceUsd
                    ? fmtFace(p.priceUsd)
                    : p.status === 'bought_in' ? 'bought in'
                    : p.status === 'upcoming' ? (estimateFace(p) || 'on the block') : '—';
                  const inner = (
                    <>
                      <span className="lectr-lot-comp-i" aria-hidden>{here ? '·' : ''}</span>
                      <span className="lectr-lot-comp-t">
                        <span className="lectr-lot-comp-title" style={{ display: 'block' }}>
                          {formatDate(p.saleDate, { month: 'long', year: 'numeric' })}
                          {here ? ' — this listing' : ''}
                        </span>
                        <span className="lectr-lot-comp-meta" style={{ display: 'block' }}>
                          {p.auctionHouse}
                          {p.saleName ? ` · ${cleanText(p.saleName)}` : ''}
                        </span>
                      </span>
                      <span className="lectr-lot-comp-p">{money}</span>
                    </>
                  );
                  return here
                    ? <span key={p.id} className="lectr-lot-comp" style={{ cursor: 'default' }}>{inner}</span>
                    : <Link key={p.id} href={`/lot?id=${encodeURIComponent(p.id)}`} className="lectr-lot-comp">{inner}</Link>;
                })}
              </div>
            </section>
          )}

          {/* (W11) THIS CARD, SOLD BEFORE — the same card in the same grade,
              its most recent sales (build-stamped cardComps.lastSales: exact
              card identity incl. grade, the pair-checked same-object pool) */}
          {cardSales.length > 0 && (
            <section className="lectr-lot-comps lectr-lot-record" aria-label="This card, sold before">
              <div className="lp-sec-h">
                <h2>This card, sold before</h2>
                {/* (W17) dated: the last year's median beside a value read
                    from the last year, the all-time figure with its years */}
                <span className="lp-sec-ctx">
                  {face?.card?.head || `${cardSales.length} ${cardSales.length === 1 ? 'sale' : 'sales'} on file`}
                {' · all-in realized'}</span>
              </div>
              <div style={{ marginTop: 6 }}>
                {cardSales.map((s, i) => (
                  <TrailRow key={`${s.d}-${i}`} price={s.p}
                    when={s.d ? dayText(s.d) : 'Date not published'}
                    note={cardUsed[i] ? 'same card, same grade · in the lectr value' : undefined} />
                ))}
              </div>
              {face?.card?.window === 'year' && face.card.allTime && (face.card.n < (lot.cardComps?.n || 0)) && (
                <p className="lectr-lot-shctx" style={{ margin: '8px 0 0' }}>All-time: {face.card.allTime}</p>
              )}
              {face?.card?.note && (
                <div className="ns-well lectr-lot-note">
                  <div className="ns-well-label">How these prices read</div>
                  <div className="ns-well-body">{face.card.note}</div>
                </div>
              )}
            </section>
          )}

          {/* (W11) the reference's own record — watch lots with a dossier */}
          {marketKey === 'watches' && lot.reference && (
            <ReferenceSales maker={lot.artist} reference={lot.reference} selfId={lot.id} quietMedian={compsMed != null} compIds={compIds} />
          )}

          {/* (W11) THIS EDITION, SOLD BEFORE — other impressions of the same
              print (the engine's edition identity: the catalogue number, else
              the title), read over the maker's own rows once they load */}
          {editionShow.length > 0 && (
            <section className="lectr-lot-comps lectr-lot-record" aria-label="This edition, sold before">
              <div className="lp-sec-h">
                <h2>This edition, sold before</h2>
                <span className="lp-sec-ctx">
                  {editionMed != null ? `${fmtFace(editionMed)} median · ` : ''}{editionRows.length} {editionRows.length === 1 ? 'sale' : 'sales'}{editionRows.length > editionShow.length ? ` · ${editionShow.length} latest` : ''}
                {' · all-in realized'}</span>
              </div>
              <div style={{ marginTop: 6 }}>
                {editionShow.map(r => (
                  <TrailRow key={r.id} id={r.id} title={r.title} house={r.auctionHouse} img={r.imageUrl} price={r.priceUsd!}
                    when={formatDate(r.saleDate, { month: 'short', year: 'numeric' })} />
                ))}
              </div>
            </section>
          )}

          {/* the grade ladder — same card, every grade: the economics of the
              card market in one table. Build-stamped from exact identity
              matches, never similarity. The lot's own rung is marked; a long
              ladder folds to the rungs around it. */}
          {ladder.length > 1 && (
            <section className="lectr-lot-comps lectr-lot-ladder" aria-label="Grade ladder">
              <div className="lp-sec-h">
                <h2>This card, every grade</h2>
                {/* (W17) each rung says which window its median reads */}
                <span className="lp-sec-ctx">{ladderBasisText(ladder)}</span>
              </div>
              <div style={{ marginTop: 6 }}>
                {ladderView.map(r0 => {
                  const own = r0.g === ownRung;
                  // (W23) the lot's own rung IS this card & grade — the record
                  // the section above and the "This card" row print (the rung
                  // read "19 sales $2K" under "$2.5K median · 18 sales")
                  const r = own && ownAll ? { ...r0, med: ownAll.med, n: ownAll.n } : r0;
                  const rv = rungView(r, fmtFace);
                  return (
                    <span key={r.g} className="lectr-lot-comp" style={{ cursor: 'default' }} aria-current={own ? 'true' : undefined}>
                      <span className="lectr-lot-comp-t">
                        <span className="lectr-lot-comp-title" style={{ display: 'block' }}>{r.g}{own ? ' — this lot' : ''}</span>
                        <span className="lectr-lot-comp-meta" style={{ display: 'block' }}>{rv.meta}</span>
                      </span>
                      <span className="lectr-lot-comp-p">{fmtFace(rv.price)}</span>
                    </span>
                  );
                })}
              </div>
              {ladder.length > LADDER_FOLD && (
                <button type="button" className="lectr-lot-more" onClick={() => setLadderOpen(o => !o)} aria-expanded={ladderOpen}>
                  {ladderOpen ? 'Fewer grades' : `All ${ladder.length} grades`}
                </button>
              )}
            </section>
          )}
          </div>
        </div>

        {/* related lots — from the tape already in memory */}
        {related && (
          <section className="lp-rel" id="lp-more" aria-label={related.title}>
            <div className="lp-sec-h"><h2>{related.title}</h2></div>
            <div className="lp-rel-row">
              {related.lots.map(l => {
                const s = lotSignal(l);
                return (
                  <Link key={l.id} href={lotHrefOf(l.id)} className="lp-rel-card" onClick={() => setTrail(related.lots.map(x => x.id), related.title, lotHrefOf(lot.id))}>
                    <span className="lp-rel-img">
                      <span aria-hidden>{(craftTitle(l.title, l.auctionHouse).replace(/^[^A-Za-z0-9\u00C0-\u024F]+/, '') || '?').charAt(0)}</span>
                      <PlateImg src={sizedImg(httpsImg(l.imageUrl), 480)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
                    </span>
                    <span className="lp-rel-t">{craftTitle(l.title, l.auctionHouse)}</span>
                    <span className="lp-rel-m">{estimateFace(l)}{l.lotNumber != null ? ` · Lot ${l.lotNumber}` : ''}</span>
                    {s && (
                      <span className={`lx-signal ${s.label === 'Below Market' ? 'is-good' : 'is-bad'}`}>
                        {callWords(s.label, s.pct)}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </section>
        )}
      </div>
      {/* PHONE: the primary action and Watch on the one bar fixed to the foot of the screen (the shell
          hides its tab bar on a lot); the My max step opens in the bar itself (lifted over the keyboard) */}
      <div className="lp-actionbar" role="group" aria-label="Lot actions" style={kb > 0 ? { bottom: kb } : undefined}>
        {maxAt === 'bar' && maxPanel}
        <div className="lp-actionbar-row">
          {houseHref && (
            <a className="lx-pill lx-pill--ink" data-long={houseCta.length > 19 || undefined} href={houseHref} target="_blank" rel="noopener noreferrer">
              <span>{houseCta}</span> <Flick size={11} style={{ marginLeft: 2 }} />
            </a>
          )}
          {isActionable && (
            <button type="button" className="lx-pill lp-actionbar-save lp-watch" onClick={() => onWatch('bar')} aria-pressed={watching} aria-expanded={maxAt === 'bar'} aria-label={watchLabel} title={watchTitle}>
              {saveIcon}
              {watching
                ? <span className="lp-watch-2"><b>Watching</b><small>{myMax != null ? `My max ${fmtFace(myMax)}` : 'My max'}</small></span>
                : 'Watch'}
            </button>
          )}
          {/* a lot that is over, with no house page to open: the one way on */}
          {!isActionable && !houseHref && <Link className="lx-pill lx-pill--ink" href="/value">The value desk</Link>}
        </div>
      </div>
      <Colophon lotCount={totalLots || allLots.length} houseCount={houseCount} record={null} />
      <div className="lp-barspace" aria-hidden />
    </div>
  );
}

