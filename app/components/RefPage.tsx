'use client';

/**
 * RefPage — the reference dossier. /ref/<maker>/<key> renders one watch
 * reference/model line from refs.json (build-time aggregates over the sold
 * book): sample size, medians, the yearly monoline, and the recent sales.
 * The page a bidder reads before trusting an estimate.
 *
 * The flows round (Nov 30 2026): a reference is a stop on the way from a
 * maker to a lot, so the page says where it sits and where to go next.
 *   UP      "‹ Rolex" and a breadcrumb of real links (Watches › Rolex › Ref.)
 *   NOW     what is live under this reference, first, with a count — or one
 *           honest sentence and a Follow
 *   THEN    what it sells for (one lead figure, one basis line), its latest
 *           sales as photographs, the yearly line
 *   ACROSS  the maker's other references, its own model family first
 * Every lot link records the list it was opened from (lib/lot-trail), so the
 * lot page can step Previous / Next through the same list; going Back lands
 * on the same row with the same lists open (lib/use-back-scroll + a small
 * per-path sessionStorage slot).
 */
import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import ArtistNav from './ArtistNav';
import { Colophon } from './Terminal';
import DossierChart, { usesLogScale } from './entity/DossierChart';
import FollowButton from './FollowButton';
import PlateImg from './PlateImg';
import { useRayData } from '../hooks/useRayData';
import { useSavedLots } from '../hooks/useSavedLots';
// the shared refs fetch (module-cached, one pull per session) — the same hook
// the watch maker dossier's RefLedger mounts, so /ref and /makers/<watch>
// never fetch refs.json twice
import { useRefs, type RefEntry } from '../hooks/useRefs';
import { ARTIST_LABEL } from '../constants';
import { closeDayOf, closeCut, isOnBlock, localToday, formatPrice, formatDate, getUpcomingCounts, craftTitle, refLabel, httpsImg, sizedImg } from '../utils';
import { lotFace } from '../lib/lot-face';
import { callWords } from '../lib/call-figures';
import { withoutPastClose } from './entity/open-now';
import { estimateOnly } from '../lib/estimate-text';
import { makerHref } from '../lib/entity/retired';
import { setTrail } from '../lib/lot-trail';
import { useLotLinks } from '../lib/lot-resolve';
import { useBackScroll, ROW_ATTR } from '../lib/use-back-scroll';
import { useMediaQuery } from '../preview/terminal/hooks';
import { encodeRefPath } from '../ref/ref-path';
import { SectionHead, How, PhotoPlate } from './entity/modules';
import '../northstar-pages.css';

export type { RefEntry };

/* The page's own parts (rf-). Role tokens only; the shared dz- section head,
   chart card and "How this is measured" come from northstar-pages.css. */
const REF_CSS = `
.rf-top { display: flex; flex-wrap: nowrap; align-items: center; justify-content: space-between; gap: 0 16px; margin-top: -6px; }
.rf-top > nav { min-width: 0; }
.rf-up { flex: none; white-space: nowrap; display: inline-flex; align-items: center; gap: 6px; min-height: 44px; padding-right: 10px; font-size: var(--t-body); color: var(--lx-ink); text-decoration: none; }
.rf-up::before { content: ''; width: 7px; height: 7px; border-left: 1.5px solid currentColor; border-bottom: 1.5px solid currentColor; transform: rotate(45deg); flex: none; margin-left: 2px; }
.rf-up:hover { text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 4px; }
.rf-crumb { display: flex; flex-wrap: nowrap; white-space: nowrap; align-items: center; margin: 0; padding: 0; list-style: none; font-size: var(--t-cap); line-height: 1.3; color: var(--lx-ink-3); }
.rf-crumb li { display: inline-flex; align-items: center; flex: none; }
.rf-crumb li:nth-child(2):not(:last-child) { flex: 0 1 auto; min-width: 0; }
.rf-crumb li:nth-child(2):not(:last-child) a { display: block; line-height: 44px; overflow: hidden; text-overflow: ellipsis; }
.rf-crumb li + li::before { content: '›'; margin: 0 7px; color: var(--lx-ink-3); opacity: 0.7; }
.rf-crumb a { display: inline-flex; align-items: center; min-height: 44px; color: inherit; text-decoration: none; }
.rf-crumb a:hover { color: var(--lx-ink); }
.rf-crumb [aria-current] { color: var(--lx-ink-2); }
.rf-head { min-height: 44px; display: flex; align-items: center; justify-content: space-between; gap: 10px 20px; margin-top: 2px; }
.rf-head .nsp-h1 { margin: 0; min-width: 0; }
.rf-head .lx-follow { flex: none; min-height: 44px; padding: 0 18px; font-size: var(--t-ui); }
.rf-head .lx-pill.lx-follow:not([data-on]) { background: var(--lx-ink); color: var(--lx-ground); border-color: transparent; }
.rf-sub { margin: 8px 0 0; font-size: var(--t-ui); line-height: 1.45; color: var(--lx-ink-3); font-variant-numeric: tabular-nums; }

/* the lead: one photograph, one figure, one basis line */
.rf-lead { margin-top: var(--s-5); border: 1px solid var(--lx-line); border-radius: var(--r-card, 16px); background: var(--lx-raised); overflow: hidden; }
.rf-lead-main { display: grid; grid-template-columns: 220px minmax(0, 1fr) minmax(0, 1fr); align-items: stretch; }
.rf-lead-photo { position: relative; display: flex; align-items: center; justify-content: center; align-self: center; aspect-ratio: 1; margin: 14px; border-radius: 12px; background: var(--dz-plate, var(--lx-ground)); border: 1px solid var(--lx-line); overflow: hidden; color: inherit; text-decoration: none; }
.rf-lead-photo > span:first-child { font-size: 22px; color: var(--lx-ink-3); opacity: 0.5; }
.rf-lead-photo img { position: absolute; inset: 8px; width: calc(100% - 16px); height: calc(100% - 16px); object-fit: contain; display: block; }
.rf-lead-fig { display: flex; flex-direction: column; justify-content: center; gap: 6px; min-width: 0; padding: 18px 20px 18px 6px; }
.rf-k { font-size: var(--t-cap); line-height: 1.3; color: var(--lx-ink-3); }
.rf-v { font-size: 44px; font-weight: 330; letter-spacing: -0.03em; line-height: 1; color: var(--lx-ink); font-variant-numeric: tabular-nums; }
.rf-s { font-size: var(--t-cap); line-height: 1.4; color: var(--lx-ink-3); font-variant-numeric: tabular-nums; }
.rf-move { align-self: flex-start; display: inline-flex; align-items: center; gap: 6px; min-height: 26px; padding: 0 10px; border-radius: 999px; font-size: var(--t-cap); line-height: 1; white-space: nowrap; font-variant-numeric: tabular-nums; border: 1px solid var(--lx-line); color: var(--lx-ink-2); }
.rf-move.is-good { color: var(--lx-good); background: var(--lx-good-wash); border-color: transparent; }
.rf-move.is-bad { color: var(--lx-bad); background: var(--lx-bad-wash); border-color: transparent; }
.rf-facts { display: flex; flex-direction: column; justify-content: center; margin: 0; padding: 12px 20px; border-left: 1px solid var(--lx-line); }
.rf-facts > div { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; padding: 9px 0; border-top: 1px solid var(--lx-line); font-size: var(--t-ui); }
.rf-facts > div:first-child { border-top: 0; }
.rf-facts dt { color: var(--lx-ink-3); }
.rf-facts dd { margin: 0; font-family: var(--font-mono), monospace; font-size: var(--t-data); color: var(--lx-ink); font-variant-numeric: tabular-nums; white-space: nowrap; }
.rf-lead .dz-how { border-top: 1px solid var(--lx-line); }

/* sections */
.rf-sec { margin-top: var(--s-7); scroll-margin-top: 72px; }
.rf-sec.is-first { margin-top: var(--s-6); }
.rf-live-dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: var(--lx-good); margin-right: 10px; vertical-align: 0.14em; }
.rf-after { display: flex; flex-wrap: wrap; gap: var(--s-2) var(--s-3); margin-top: var(--s-4); }

/* a live lot as a row: photo, title, one line of meta, the ask on the right */
.rf-rows { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 28px; border-top: 1px solid var(--lx-line); }
.rf-rows[data-n="1"] { grid-template-columns: minmax(0, 1fr); }
.rf-row { display: grid; grid-template-columns: 96px minmax(0, 1fr) auto; align-items: center; gap: 14px; padding: 12px 0; border-bottom: 1px solid var(--lx-line); color: inherit; text-decoration: none; min-height: 68px; }
.rf-plate { position: relative; display: flex; align-items: center; justify-content: center; aspect-ratio: 1; border-radius: 12px; border: 1px solid var(--lx-line); overflow: hidden; }
.rf-plate img { position: absolute; inset: 6px; width: calc(100% - 12px); height: calc(100% - 12px); object-fit: contain; display: block; }
a:hover > .rf-plate { border-color: var(--color-border-mid, var(--lx-line)); }
.rf-row-t { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-size: var(--t-body); line-height: 1.32; color: var(--lx-ink); }
.rf-row-m { display: block; margin-top: 4px; font-size: var(--t-cap); line-height: 1.35; color: var(--lx-ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rf-row-sig { display: inline-flex; margin-top: 6px; font-size: var(--t-cap); line-height: 1; padding: 5px 9px; border-radius: 999px; white-space: nowrap; }
.rf-row-sig.is-good { color: var(--lx-good); background: var(--lx-good-wash); }
.rf-row-sig.is-bad { color: var(--lx-bad); background: var(--lx-bad-wash); }
.rf-row-p { display: flex; flex-direction: column; align-items: flex-end; gap: 3px; text-align: right; }
.rf-row-p b { font-family: var(--font-mono), monospace; font-size: var(--t-data); font-weight: 500; color: var(--lx-ink); font-variant-numeric: tabular-nums; white-space: nowrap; }
.rf-row-p i { font-style: normal; font-size: 12px; color: var(--lx-ink-3); white-space: nowrap; }

/* nothing live: one sentence and the follow */
.rf-quiet { display: flex; align-items: center; justify-content: space-between; gap: 10px 16px; flex-wrap: wrap; margin: var(--s-5) 0 0; padding: 12px 14px 12px 16px; border: 1px solid var(--lx-line); border-radius: 14px; background: var(--lx-raised); min-height: 68px; box-sizing: border-box; }
.rf-quiet p { margin: 0; flex: 1 1 200px; font-size: var(--t-ui); line-height: 1.4; color: var(--lx-ink-2); }
.rf-quiet .lx-follow { flex: none; min-height: 44px; }
.rf-quiet.is-wait p { color: var(--lx-ink-3); }

/* a sale as a photo cell */
.rf-cells { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 22px 12px; }
.rf-cell { display: flex; flex-direction: column; min-width: 0; color: inherit; text-decoration: none; }
.rf-cell-p { margin-top: 10px; font-family: var(--font-mono), monospace; font-size: var(--t-body); font-weight: 500; color: var(--lx-ink); font-variant-numeric: tabular-nums; }
.rf-cell-t { margin-top: 3px; font-size: var(--t-data); line-height: 1.36; color: var(--lx-ink-2); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.rf-cell-m { margin-top: 3px; font-size: var(--t-cap); line-height: 1.4; color: var(--lx-ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

/* the maker's other references */
.rf-sibs { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 12px; }
.rf-sib { display: flex; flex-direction: column; min-width: 0; padding: 8px 8px 12px; border: 1px solid var(--lx-line); border-radius: 14px; background: var(--lx-raised); color: inherit; text-decoration: none; transition: border-color .18s ease; }
.rf-sib:hover { border-color: var(--color-border-mid, var(--lx-line)); }
.rf-sib .rf-plate { aspect-ratio: 4 / 3; border-radius: 9px; }
.rf-sib-n { margin: 10px 4px 0; font-size: var(--t-body); line-height: 1.25; color: var(--lx-ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rf-sib-f { margin: 4px 4px 0; font-size: var(--t-cap); line-height: 1.35; color: var(--lx-ink-3); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rf-sib-f b { font-family: var(--font-mono), monospace; font-weight: 500; color: var(--lx-ink); margin-right: 6px; }
.rf-sib-f em { font-style: normal; color: var(--lx-good); }

/* the way out */
.rf-out { display: flex; flex-wrap: wrap; gap: 10px; margin-top: var(--s-7); padding-top: var(--s-5); border-top: 1px solid var(--lx-line); }

/* loading: quiet plates hold the page's shape */
.rf-skel { border-radius: 14px; background: var(--lx-raised); border: 1px solid var(--lx-line); }
/* the lead card's own height at each width, from the style sheet (a height set from script was the desktop one for a frame on a phone) */
.rf-skel--lead { height: 294px; margin-top: 20px; }

/* unknown reference */
.rf-none { padding-block: 8px 40px; }
.rf-none h1 { margin: 10px 0 0; }
.rf-none > p { margin: 10px 0 0; font-size: var(--t-body); line-height: 1.5; color: var(--lx-ink-3); max-width: 52ch; }
.rf-chips { display: flex; flex-wrap: wrap; gap: 8px; margin-top: var(--s-3); }
.rf-chips a { min-height: 44px; display: inline-flex; align-items: center; padding: 0 14px; border: 1px solid var(--lx-line); border-radius: 999px; font-size: var(--t-ui); color: var(--lx-ink); text-decoration: none; background: var(--lx-raised); }
.rf-chips a i { font-style: normal; font-family: var(--font-mono), monospace; font-size: 12px; color: var(--lx-ink-3); margin-left: 8px; }

@media (max-width: 1000px) {
  .rf-cells { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .rf-sibs { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .rf-lead-main { grid-template-columns: 180px minmax(0, 1fr) minmax(0, 1fr); }
}
@media (max-width: 640px) {
  .rf-top { margin-top: -10px; }
  /* the phone's top bar already carries the way up: the crumb alone, from the left */
  .rf-up { display: none; }
  .rf-top { justify-content: flex-start; }
  .rf-crumb { font-size: 12.5px; }
  .rf-head { margin-top: 0; }
  .rf-sub { font-size: 13px; margin-top: 6px; }
  .rf-lead { margin-top: var(--s-4); }
  .rf-lead-main { grid-template-columns: 124px minmax(0, 1fr); }
  .rf-lead-photo { margin: 12px; }
  .rf-lead-photo img { inset: 5px; width: calc(100% - 10px); height: calc(100% - 10px); }
  .rf-lead-fig { padding: 12px 14px 12px 2px; gap: 5px; }
  .rf-v { font-size: 32px; }
  .rf-facts { grid-column: 1 / -1; flex-direction: row; padding: 0; border-left: 0; border-top: 1px solid var(--lx-line); }
  .rf-facts > div { flex: 1 1 0; min-width: 0; flex-direction: column-reverse; align-items: flex-start; gap: 2px; padding: 10px 14px; border-top: 0; border-left: 1px solid var(--lx-line); font-size: 12.5px; }
  .rf-facts > div:first-child { border-left: 0; }
  .rf-facts dt { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
  .rf-facts dd { font-size: 15px; }
  .rf-sec { margin-top: 36px; }
  .rf-sec.is-first { margin-top: 26px; }
  .rf-rows { grid-template-columns: minmax(0, 1fr); }
  .rf-row { grid-template-columns: 88px minmax(0, 1fr) auto; gap: 12px; }
  .rf-row-t { font-size: 15px; -webkit-line-clamp: 3; }
  .rf-quiet { margin-top: var(--s-4); }
  .rf-cells { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px 10px; }
  .rf-skel--lead { height: 258px; margin-top: 16px; }
  /* content cards swipe, the next one peeking; never a control */
  .rf-sibs { display: flex; gap: 10px; overflow-x: auto; scroll-snap-type: x proximity; scrollbar-width: none; margin-inline: calc(-1 * var(--gutter, 16px)); padding-inline: var(--gutter, 16px); scroll-padding-inline: var(--gutter, 16px); }
  .rf-sibs::-webkit-scrollbar { display: none; }
  .rf-sib { flex: 0 0 146px; scroll-snap-align: start; }
  .rf-out { margin-top: 36px; }
  .rf-out .lx-pill { flex: 1 1 100%; justify-content: center; }
}
`;

/** The yearly median, on the dossier's chart: a dot a year, a labelled axis,
    a year with too few sales left as a gap, a log axis when the range needs it. */
function RefLine({ yearly: every, name }: { yearly: RefEntry['yearly']; name: string }) {
  if (every.length < 3) return null;
  // THE YEAR STILL OPEN IS NOT DRAWN (Nov 30), as on a name's page: Ref. 1803 led its chart with "$60K · 2026 ·
  // 5 sales" under a typical sale of $18K, because five hammers so far this year sat as the line's last point.
  // The open year is named, with its count, under the chart; the line ends at the last full year.
  const thisYear = Number(localToday().slice(0, 4));
  const closed = every.filter(y => y.y < thisYear);
  const open = closed.length >= 3 ? every.find(y => y.y === thisYear) ?? null : null;
  const yearly = open ? closed : every;
  const points = yearly.map(p => ({ period: String(p.y), value: p.med, n: p.n }));
  const lo = yearly[0].y, hi = yearly[yearly.length - 1].y;
  const axis: string[] = [];
  for (let y = lo; y <= hi; y++) axis.push(String(y));
  const sales = yearly.reduce((t, p) => t + p.n, 0);
  const gaps = axis.length - points.length;
  return (
    <section className="rf-sec" aria-label="Yearly median">
      <SectionHead title="What it sells for" ctx={`yearly median, ${lo}–${hi}${open ? ` · ${open.y} still open` : ''}`} />
      <figure className="lx-figure dz-card">
        <DossierChart points={points} periods={axis} unit="money" height={220} label={`${name}, yearly median`} />
        <How>
          <p>
            The median price of what sold each year under this reference: {sales.toLocaleString()} {sales === 1 ? 'sale' : 'sales'} over {points.length} years, one dot a year; a year needs three or more sales.
            {' '}Realized, buyer&rsquo;s premium included. A level that moves with the mix of what came up, not an appreciation rate.
            {usesLogScale(points) ? ' Log scale: each step up the axis is the same multiple.' : ''}
            {gaps > 0 ? ` ${gaps} ${gaps === 1 ? 'year' : 'years'} inside the span had fewer than three sales and ${gaps === 1 ? 'is' : 'are'} left as a gap.` : ''}
            {open ? ` ${open.y} so far: ${formatPrice(open.med)} over ${open.n.toLocaleString()} ${open.n === 1 ? 'sale' : 'sales'}, not drawn until the year closes.` : ''}
          </p>
        </How>
      </figure>
    </section>
  );
}

/** a photo on its plate; the maker's initial stands in when there is none */
function Plate({ img, initial, w = 400 }: { img: string | null | undefined; initial: string; w?: number }) {
  return <PhotoPlate img={img} initial={initial} w={w} className="rf-plate" />;
}

/* what the reader had open on this page, kept for the tab (per path): going
   Back from a lot finds the same lists expanded */
interface RefUi { sales?: boolean; live?: boolean }
const UI_KEY = 'lectr:ref-ui:';
function readUi(): RefUi {
  if (typeof window === 'undefined') return {};
  try { return (JSON.parse(window.sessionStorage.getItem(UI_KEY + window.location.pathname) || '{}') || {}) as RefUi; } catch { return {}; }
}
function writeUi(ui: RefUi): void {
  try { window.sessionStorage.setItem(UI_KEY + window.location.pathname, JSON.stringify(ui)); } catch { /* storage blocked: the lists simply open collapsed */ }
}

const PHONE_Q = '(max-width: 640px)';
const NO_RECENT: RefEntry['recent'] = [];
const lotHref = (id: string) => `/lot?id=${encodeURIComponent(id)}`;
/** the search palette's open event (components/CommandK OPEN_CK_EVENT) */
const OPEN_SEARCH = 'lectr:open-ck';

export default function RefPage({ refKey }: { refKey: string }) {
  const { allLots: bookLots, lastCrawl, totalLots } = useRayData();
  // a lot past its close day is never listed as live (components/entity/open-now)
  const allLots = useMemo(() => withoutPastClose(bookLots), [bookLots]);
  const { savedIds } = useSavedLots();
  const { refs, failed, retry } = useRefs();
  const upcomingCounts = useMemo(() => getUpcomingCounts(allLots), [allLots]);
  const entry = useMemo(() => refs?.find(r => r.key === refKey) || null, [refs, refKey]);
  const phone = useMediaQuery(PHONE_Q);
  const [ui, setUi] = useState<RefUi>(readUi);
  useEffect(() => { writeUi(ui); }, [ui]);

  // the address names the maker and the reference before the book has loaded
  const cut = refKey.indexOf(':');
  const makerSlug = entry?.maker ?? (cut > 0 ? refKey.slice(0, cut) : '');
  const refHalf = entry?.ref ?? (cut > 0 ? refKey.slice(cut + 1) : refKey);
  const knownMaker = !!ARTIST_LABEL[makerSlug];
  const makerName = ARTIST_LABEL[makerSlug] || makerSlug;
  const label = refHalf ? refLabel(refHalf) : 'Reference';
  const makerUrl = makerHref(makerSlug);

  // live lots of this maker on the block (client-derived — the slim payload
  // carries `reference` on watch lots), soonest to close first
  const makerLive = useMemo(
    () => (makerSlug ? allLots.filter(l => isOnBlock(l) && l.artist === makerSlug && l.reference) : []),
    [allLots, makerSlug],
  );
  const onBlock = useMemo(
    () => makerLive.filter(l => l.reference === refHalf).sort((a, b) => (closeDayOf(a) < closeDayOf(b) ? -1 : closeDayOf(a) > closeDayOf(b) ? 1 : 0)),
    [makerLive, refHalf],
  );
  const liveByRef = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of makerLive) m.set(l.reference!, (m.get(l.reference!) || 0) + 1);
    return m;
  }, [makerLive]);

  // ACROSS: the maker's other references, this one's own model family first
  const siblings = useMemo(() => {
    if (!refs || !makerSlug) return [];
    const line = entry?.line || null;
    return refs
      .filter(r => r.maker === makerSlug && r.key !== refKey)
      .sort((a, b) => (line ? Number(b.line === line) - Number(a.line === line) : 0) || b.n - a.n);
  }, [refs, makerSlug, refKey, entry]);

  const linkOf = useLotLinks(entry?.recent ?? NO_RECENT);
  const lotsIn = allLots.length > 0;
  // Back lands on the row the reader left once the book and the live lots are in
  useBackScroll(!!entry && lotsIn);

  const nav = <ArtistNav activeSlug={knownMaker ? makerSlug : ''} savedCount={savedIds.length} upcomingCounts={upcomingCounts} lastCrawl={lastCrawl ? formatDate(lastCrawl) : undefined} />;
  const colophon = <Colophon lotCount={totalLots || allLots.length} record={null} />;
  const initial = (makerName || '?').trim().charAt(0).toUpperCase();

  const top = (
    <div className="rf-top">
      {knownMaker ? <Link href={makerUrl} className="rf-up" aria-label={`Up to ${makerName}`}>{makerName}</Link> : <Link href="/makers/m/watches" className="rf-up">Watch makers</Link>}
      <nav aria-label="Breadcrumb">
        <ol className="rf-crumb">
          <li><Link href="/makers/m/watches">Watches</Link></li>
          {knownMaker ? <li><Link href={makerUrl}>{makerName}</Link></li> : null}
          <li><span aria-current="page">{label}</span></li>
        </ol>
      </nav>
    </div>
  );

  if (!entry) {
    const loading = refs === null && !failed;
    if (loading) {
      return (
        <div className="terminal-shell">
          {nav}
          {/* while refs.json loads the page holds its shape (and the viewport),
              so the colophon never paints on screen and then gets shoved down */}
          <div className="rail nsp-doss" style={{ minHeight: '100dvh' }} aria-busy="true">
            <style dangerouslySetInnerHTML={{ __html: REF_CSS }} />
            {top}
            <div className="rf-head"><h1 className="nsp-h1">{label}</h1></div>
            <p className="rf-sub">{makerName} · reading the reference book&hellip;</p>
            <div className="rf-skel rf-skel--lead" aria-hidden />
            <div className="rf-skel" style={{ height: 68, marginTop: 20 }} aria-hidden />
            <div className="rf-skel" style={{ height: 260, marginTop: 36 }} aria-hidden />
          </div>
          {colophon}
        </div>
      );
    }
    // a dead end gets a next step: the maker, the search, the roster — and the
    // maker's deepest references, one tap away
    return (
      <div className="terminal-shell">
        {nav}
        <div className="rail nsp-doss rf-none">
          <style dangerouslySetInnerHTML={{ __html: REF_CSS }} />
          {top}
          <h1 className="nsp-h1">{failed ? 'The reference book didn’t load' : `${label} isn’t in the reference book`}</h1>
          <p>
            {failed
              ? 'The reference data didn’t arrive. Try again, or go on from here.'
              : `lectr keeps a reference page only where at least eight sales back it.${knownMaker ? ` ${makerName}’s page has every sale and every live lot.` : ''}`}
          </p>
          <div className="rf-after">
            {failed ? <button type="button" className="lx-pill lx-pill--ink" onClick={retry}>Try again</button> : null}
            {knownMaker ? <Link href={makerUrl} className={`lx-pill${failed ? '' : ' lx-pill--ink'}`}>{makerName}</Link> : null}
            <button type="button" className="lx-pill" onClick={() => window.dispatchEvent(new Event(OPEN_SEARCH))}>Search</button>
            <Link href="/ref" className="lx-pill">All references</Link>
          </div>
          {siblings.length > 0 && (
            <section className="rf-sec" aria-label={`${makerName} references`}>
              <SectionHead title={`${makerName} references`} count={siblings.length} ctx="the deepest first" />
              <div className="rf-chips">
                {siblings.slice(0, 12).map(r => (
                  <Link key={r.key} href={`/ref/${r.maker}/${encodeRefPath(r.ref)}`}>{refLabel(r.ref)}<i>{r.n.toLocaleString()}</i></Link>
                ))}
              </div>
            </section>
          )}
        </div>
        {colophon}
      </div>
    );
  }

  // the past-year median against the all-time median — a real price move
  // on this reference, so it may wear the lamp (up green / down red)
  const delta = entry.ttmMedianUsd != null && entry.medianUsd > 0
    ? Math.round(100 * (entry.ttmMedianUsd / entry.medianUsd - 1)) : null;
  // ONE SPAN, from every row the page prints: the yearly line only keeps years
  // with 3+ sales, so a reference whose recent hammers are thin read
  // "2010–2023" above rows dated 2026. The span covers the yearly years AND
  // the recent rows; the chart names its own gated range separately.
  const spanYears = [
    ...entry.yearly.map(y => y.y),
    ...entry.recent.map(r => +String(r.d || '').slice(0, 4)).filter(y => y > 1900),
  ];
  const yearSpan = spanYears.length
    ? (Math.min(...spanYears) === Math.max(...spanYears) ? String(spanYears[0]) : `${Math.min(...spanYears)}–${Math.max(...spanYears)}`)
    : null;
  // the headline figure, as on a maker's page: what one typically sells for now
  const typical = entry.ttmMedianUsd ?? entry.medianUsd;
  const fullName = `${makerName} ${label}`;
  const lineName = entry.line ? refLabel(entry.line) : null;

  // LIVE: the first few, the rest one tap away (kept open on return)
  const LIVE_FIRST = phone ? 3 : 4;
  const live = ui.live || onBlock.length <= LIVE_FIRST + 1 ? onBlock : onBlock.slice(0, LIVE_FIRST);
  const openLive = () => setTrail(onBlock.map(l => l.id), fullName);

  // SALES: a sale links to its own lot page (the id the book answers to)
  const SALES_FIRST = phone ? 4 : 6;
  // whole rows only: the first row of the grid, or every sale (never a second row of one or two)
  const sales = ui.sales || entry.recent.length <= SALES_FIRST ? entry.recent : entry.recent.slice(0, SALES_FIRST);
  const saleIds = sales.map(s => linkOf(s.id)).filter((x): x is string => !!x);
  const openSale = () => setTrail(saleIds, `${label} · sales`);
  const leadSale = entry.recent.find(r => r.img) || null;
  const leadTo = leadSale ? linkOf(leadSale.id) : null;

  const sameLine = entry.line ? siblings.filter(r => r.line === entry.line).length : 0;
  const sibs = siblings.slice(0, 12);

  return (
    <div className="terminal-shell">
      {nav}
      <div className="rail nsp-doss">
        <style dangerouslySetInnerHTML={{ __html: REF_CSS }} />

        {top}
        <div className="rf-head">
          <h1 className="nsp-h1">{label}</h1>
          {/* nothing live: the Follow sits in the sentence just below, once */}
          {knownMaker && !(lotsIn && onBlock.length === 0) ? <FollowButton slug={entry.maker} name={makerName} short /> : null}
        </div>
        <p className="rf-sub">
          {makerName}{lineName ? ` ${lineName}` : ''} · {entry.n.toLocaleString()} sales{yearSpan ? `, ${yearSpan}` : ''}
        </p>

        {/* the lead: what one sells for now, beside its latest photograph */}
        <div className="rf-lead">
          <div className="rf-lead-main">
            {leadTo ? (
              <Link href={lotHref(leadTo)} className="rf-lead-photo" onClick={openSale} aria-label={`The latest sale: ${craftTitle(leadSale!.t)}`}>
                <span aria-hidden>{initial}</span>
                <PlateImg src={sizedImg(httpsImg(leadSale!.img)!, 640)} alt="" referrerPolicy="no-referrer" />
              </Link>
            ) : (
              <span className="rf-lead-photo" aria-hidden>
                <span>{initial}</span>
                {leadSale ? <PlateImg src={sizedImg(httpsImg(leadSale.img)!, 640)} alt="" referrerPolicy="no-referrer" /> : null}
              </span>
            )}
            <div className="rf-lead-fig">
              <span className="rf-k">Typical sale</span>
              <span className="rf-v">{formatPrice(typical)}</span>
              {delta != null ? (
                <span className={`rf-move${delta > 0 ? ' is-good' : delta < 0 ? ' is-bad' : ''}`} title={`${formatPrice(entry.ttmMedianUsd!)} now vs ${formatPrice(entry.medianUsd)} all-time`}>
                  {delta > 0 ? '+' : delta < 0 ? '−' : ''}{Math.abs(delta)}% vs all-time
                </span>
              ) : null}
              <span className="rf-s">{entry.ttmMedianUsd != null ? '12-month median, premium included' : `median of all ${entry.n.toLocaleString()} sales`}</span>
            </div>
            <dl className="rf-facts">
              <div title="Sales on the book"><dt>Sales</dt><dd>{entry.n.toLocaleString()}</dd></div>
              <div title={entry.houses.join(', ')}><dt>{entry.houses.length === 1 ? 'House' : 'Houses'}</dt><dd>{entry.houses.length}</dd></div>
              {entry.beatHighPct != null
                ? <div title="Of sales with a published estimate"><dt>Beat high est.</dt><dd>{entry.beatHighPct}%</dd></div>
                : delta != null ? <div><dt>All-time median</dt><dd>{formatPrice(entry.medianUsd)}</dd></div> : null}
            </dl>
          </div>
          <How label="How these are measured">
            <dl style={{ margin: 0, display: 'grid', gap: 10 }}>
              <div>
                <dt>Typical sale</dt>
                <dd>{entry.ttmMedianUsd != null ? 'The median of the past 12 months' : `The median of all ${entry.n.toLocaleString()} sales`}. Realized, buyer&rsquo;s premium included. Medians, never means.</dd>
              </div>
              {delta != null && (
                <div>
                  <dt>Against its all-time median</dt>
                  <dd>The past-year median, {formatPrice(entry.ttmMedianUsd!)}, against the median of every sale on the book, {formatPrice(entry.medianUsd)}.</dd>
                </div>
              )}
              <div>
                <dt>Sales on the book</dt>
                <dd>Every {makerName} sale lectr has catalogued under this reference{yearSpan ? `, ${yearSpan}` : ''}: {entry.houses.join(', ')}.</dd>
              </div>
              {entry.beatHighPct != null && (
                <div>
                  <dt>Beat the high estimate</dt>
                  <dd>{entry.beatHighPct}% of the sales that carried a published estimate hammered above its high end.</dd>
                </div>
              )}
            </dl>
          </How>
        </div>

        {/* NOW: what is live under this reference, or one honest sentence */}
        {onBlock.length > 0 ? (
          <section id="on-the-block" className="rf-sec is-first" aria-label="Live now">
            <SectionHead title={<><span className="rf-live-dot" aria-hidden />Live now</>} count={onBlock.length} ctx="house estimates" />
            <div className="rf-rows" data-n={live.length}>
              {live.map(l => {
                const call = lotFace(l).call;
                const est = estimateOnly(l);
                return (
                  <Link key={l.id} href={lotHref(l.id)} className="rf-row" onClick={openLive} {...{ [ROW_ATTR]: l.id }}>
                    <Plate img={l.imageUrl} initial={initial} />
                    <span style={{ minWidth: 0 }}>
                      <span className="rf-row-t">{craftTitle(l.title, l.auctionHouse)}</span>
                      <span className="rf-row-m">{l.auctionHouse} · closes {formatDate(closeDayOf(l), { month: 'short', day: 'numeric' })}</span>
                      {call ? (
                        <span className={`rf-row-sig ${call.label === 'Below Market' ? 'is-good' : 'is-bad'}`}>
                          {callWords(call.label, call.pct)}
                        </span>
                      ) : null}
                    </span>
                    <span className="rf-row-p">
                      {est !== '—' ? <><b>{est}</b><i>estimate</i></> : <i>No estimate</i>}
                    </span>
                  </Link>
                );
              })}
            </div>
            <div className="rf-after">
              {live.length < onBlock.length ? (
                <button type="button" className="lx-pill lx-pill--sm" aria-expanded={false} onClick={() => setUi(u => ({ ...u, live: true }))}>Show all {onBlock.length} live</button>
              ) : null}
            </div>
          </section>
        ) : lotsIn ? (
          <div id="on-the-block" className="rf-quiet">
            <p>Nothing live · Follow {makerName} to hear when one lands</p>
            {knownMaker ? <FollowButton slug={entry.maker} name={makerName} short /> : null}
          </div>
        ) : (
          <div className="rf-quiet is-wait" aria-busy="true"><p>Checking what is live&hellip;</p></div>
        )}

        <section id="sales" className={`rf-sec${onBlock.length ? '' : ' is-first'}`} aria-label="Latest sales">
          <SectionHead title={entry.recent.length < entry.n ? 'Latest sales' : 'Every sale'} count={entry.recent.length < entry.n ? null : entry.n} ctx="realized, premium included" />
          <div className="rf-cells">
            {sales.map(s => {
              const to = linkOf(s.id);
              const body = (
                <>
                  <Plate img={s.img} initial={initial} />
                  <span className="rf-cell-p">{formatPrice(s.p)}</span>
                  <span className="rf-cell-t">{(s.t || '').length >= 80 ? closeCut(craftTitle(s.t), 1) : craftTitle(s.t)}</span>
                  <span className="rf-cell-m">{s.h} · {formatDate(s.d, { month: 'short', year: 'numeric' })}</span>
                </>
              );
              return to
                ? <Link key={s.id} href={lotHref(to)} className="rf-cell" onClick={openSale} {...{ [ROW_ATTR]: s.id }}>{body}</Link>
                : <span key={s.id} className="rf-cell" {...{ [ROW_ATTR]: s.id }}>{body}</span>;
            })}
          </div>
          <div className="rf-after">
            {sales.length < entry.recent.length ? (
              <button type="button" className="lx-pill lx-pill--sm" aria-expanded={false} onClick={() => setUi(u => ({ ...u, sales: true }))}>Show all {entry.recent.length} {entry.recent.length < entry.n ? 'latest sales' : 'sales'}</button>
            ) : null}
            {entry.recent.length < entry.n ? (
              <Link href={`${makerUrl}#results`} className="lx-pill lx-pill--sm">Earlier sales, in {makerName}&rsquo;s results</Link>
            ) : null}
          </div>
        </section>

        <RefLine yearly={entry.yearly} name={fullName} />

        {/* ACROSS: the maker's other references */}
        {sibs.length > 0 && (
          <section id="more-references" className="rf-sec" aria-label={`More ${makerName} references`}>
            <SectionHead
              title={`More ${makerName} references`}
              count={siblings.length}
              ctx={sameLine > 0 && lineName ? `${lineName} first` : 'the deepest first'}
            />
            <div className="rf-sibs">
              {sibs.map(r => {
                const n = liveByRef.get(r.ref) || 0;
                return (
                  <Link key={r.key} href={`/ref/${r.maker}/${encodeRefPath(r.ref)}`} className="rf-sib">
                    <Plate img={r.recent.find(x => x.img)?.img} initial={initial} />
                    <span className="rf-sib-n">{refLabel(r.ref)}</span>
                    <span className="rf-sib-f" title="Typical sale · sales on the book">
                      <b>{formatPrice(r.ttmMedianUsd ?? r.medianUsd)}</b>
                      {n > 0 ? <em>{n} live</em> : `${r.n.toLocaleString()} sales`}
                    </span>
                  </Link>
                );
              })}
            </div>
          </section>
        )}

        <div className="rf-out">
          <Link href={makerUrl} className="lx-pill lx-pill--ink">{knownMaker ? `All of ${makerName}` : 'The makers'}</Link>
          <Link href="/makers/m/watches" className="lx-pill">Every watch maker</Link>
        </div>
      </div>
      {colophon}
    </div>
  );
}
