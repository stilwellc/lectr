'use client';

/* ============================================================
   THE TERMINAL — the REAL lectr homepage, brought to full
   functional parity with the working lander (app/page.tsx) and
   dressed in the Terminal's winning design grammar.

   STRATEGY (per the build directive): this file copies the
   FUNCTIONAL logic of app/page.tsx verbatim — state, memos,
   market scoping, feed computation, save, phases, effects — and
   only changes presentation: the lander hero is swapped for
   the market-scoped IndexHero + RecordBoard,
   and the whole page is composed inside the Terminal's dark
   shell. Every MUST-PRESERVE behavior survives because we start
   from the working logic. Reads eager phase-1 data only; phase-2
   via Phase2Sentinel, phase-3 via useSoldArchive. Static-export
   safe (all client hooks guard window/matchMedia).
   ============================================================ */

import React, { useEffect, useMemo, useState, useRef, useCallback } from 'react';
import Link from 'next/link';
import { MARKETS, ROSTER, marketArtists, type Market } from '../../constants';
import { briefOf, CallsRow, RecordLine, DeskLinks, useSeenCalls, type BriefLot, type CallsPath } from './Briefing';
import { MarketTiles } from './MarketTape';
import { useMarket, MARKET_PATH } from '../../lib/market';
import { setTrail } from '../../lib/lot-trail';
import { useRayDataFirst, useHouseBaselines, useSoldArchive, retryArchiveLoad, triggerFullLoad, retryFullLoad } from '../../hooks/useRayData';
import { usePathname } from 'next/navigation';
import { fsKeyOf } from '../../lib/first-screen';
import { loadPageStats, type PageStats } from '../../lib/page-data';
import { signalCallOf } from '../../lib/account';
import { useSavedLots } from '../../hooks/useSavedLots';
import { closeDayOf, formatDate, formatPrice, getUpcomingCounts, fmtSignedPct, localToday, trueSaleDay, isLiveUpcoming, isBeforeClose, isClosedPending, overEstimatePct } from '../../utils';
import ArtistNav from '../../components/ArtistNav';
import { lotSignal } from '../../components/LotCard';
import { dealScore, callDupKey } from '../../lib/comps';
import ComparableModal from '../../components/ComparableModalLazy';
import type { AuctionLot } from '../../types';
import PastResults from '../../components/PastResults';
import RayEntrance, { RayLoading } from '../../components/RayEntrance';
import SettlementSlip from '../../components/SettlementSlip';
import MarketSwitch, { readHomeMarket } from '../../components/MarketSwitch';
import { FeedFilters, FEED_DEFAULTS, FEED_PARAM_KEYS, feedFromParams, feedToParams } from '../../components/FeedToolbar';
import { useUrlState, useLastVisit, memoryOf, restoreParams, readFeedMemory, writeFeedMemory, isNewLot, passesTriage, TRIAGE_DEFAULTS } from '../../lib/feed-filters';
import { closeIsTimed } from '../../lib/house-tz';
import { recordCoverage, RECORD_MIN_N } from '../../lib/record-lead';
import { usePlayerDossiers } from '../../lib/use-player-dossiers';
import { useFollows } from '../../lib/follows';
import QuickStart from '../../components/QuickStart';
import { useTaste } from '../../lib/use-recs';
import { Colophon, daysWord, pickCall } from '../../components/Terminal';
import Greeting from '../../components/Greeting';
import LotBrowser, { belowSignalOf } from '../../components/LotBrowser';
import { useLotModal } from '../../lib/use-lot-modal';
import { useBackScroll } from '../../lib/use-back-scroll';
import { staleHouse } from '../../components/home/matters';

// Terminal design assets (the DESIGN win)
import IndexHero, { MARKET_NOUN } from './IndexHero';
import SubMarketBoard from './SubMarketBoard';
import SectionBoundary from '../../components/SectionBoundary';
import { callWords, signalMagnitude } from '../../lib/call-figures';
import TonightsWall, { type WallItem } from './TonightsWall';
import { useMediaQuery, useMounted } from './hooks';
import FirstPaintIsland, { useFirstPaint, useFirstPaintShown } from '../../components/FirstPaint';
import styles from './style.module.css';

// W13 contract: useSavedLots grows a savedMeta record (hook agent's edit).
type SavedMeta = Record<string, { savedAt: string; estMid: number | null; signalPct: number | null; bidCount: number | null }>;
const EMPTY_SAVED_META: SavedMeta = {};
const NOOP = () => {};
const NO_CALLS: BriefLot[] = [];
const NO_WALL: WallItem[] = [];

// The eager recentSold slice (from upcoming.json) — lightweight Goldin closes.
type RecentSoldRow = { id: string; title: string; artist: string; priceUsd?: number; house?: string; saleDate?: string; url?: string; priceBasis?: string; category?: string; objectType?: string; eventKey?: string };


// The full sports/science results table — mounted ONLY when the reader opens
// "Show the archive" (which triggers useSoldArchive's phase-3 fetch).
function ArchiveResults({
  mktSet,
  savedIds,
  onToggleSave,
}: {
  mktSet: Set<string>;
  savedIds: string[];
  onToggleSave: (id: string) => void;
}) {
  const { allLotsWithArchive, archiveLoaded, archiveError } = useSoldArchive();
  const archiveSold = useMemo(
    () =>
      allLotsWithArchive
        .filter(l => l.status === 'sold' && l.priceUsd && mktSet.has(l.artist))
        .sort((a, b) => (a.saleDate > b.saleDate ? -1 : a.saleDate < b.saleDate ? 1 : 0)),
    [allLotsWithArchive, mktSet]
  );

  if (archiveError) {
    return (
      <div className={styles.bfNone} style={{ marginTop: 24 }}>
        <p>The sold archive didn&rsquo;t load. Check your connection.</p>
        <button type="button" className="lx-pill lx-pill--sm" onClick={() => retryArchiveLoad()}>Try again</button>
      </div>
    );
  }
  if (!archiveLoaded) {
    return <div className="ray-recordband" style={{ marginTop: 24 }}><RayLoading shape="list" /></div>;
  }
  return (
    <div className="ray-recordband" style={{ marginTop: 24 }}>
      <PastResults lots={archiveSold} showArtist savedIds={savedIds} onToggleSave={onToggleSave} />
    </div>
  );
}

// Below-the-fold sentinel that triggers phase 2 as the reader descends — the
// art/design/watches/all Record band reads sold history from the phase-2 corpus.
function Phase2Sentinel() {
  const ref = React.useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') { triggerFullLoad(); return; }
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      entries => { if (entries.some(e => e.isIntersecting)) { triggerFullLoad(); io.disconnect(); } },
      { rootMargin: '600px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <div ref={ref} aria-hidden style={{ height: 1 }} />;
}

// A lot's TRUE sale day (saleDateTime over crawl-day saleDate) now lives in
// app/utils.ts as `trueSaleDay`, shared with isLiveUpcoming so the feed, the
// nav counts, /value and /[artist] all judge liveness on the same day string.
// The feed itself (table / cards / phone rows, folds, pagination) lives in
// components/LotBrowser — shared with the maker pages.

export default function TerminalHomePage() {
  return <TerminalHome />;
}

/** the page; `snap` (FirstPaint's build-time step) prints only the first
 *  screen's body — what replaces the loading line — from the snapshot */
function TerminalHome() {
  // (perf W13) '/' paints its first screen — the hero, the tape, What
  // matters — from a first-screen slice of the book (app/lib/first-screen);
  // the whole book loads behind it and replaces it. Counts over the whole
  // live book print '—' until then (`partial`).
  const fsKey = fsKeyOf(usePathname());
  // (W27) the build's first paint renders this page per step from a pinned
  // snapshot of the same slice (components/FirstPaint) — never a fetch
  const snap = useFirstPaint();
  const live = useRayDataFirst(snap ? null : fsKey);
  const ray = snap ? snap.ray : live;
  const partial = ray.partial;
  // the first-paint copy is already on screen: this render replaces it in
  // place, resolved — an entrance from nothing would blank it first
  const fpShown = useFirstPaintShown(fsKey);
  usePlayerDossiers(); // athlete names on memorabilia rows link to /player once the dossier index lands
  const { allLots, statsByArtist, demand, realized, bidComp, recentSold, backtest, market: marketData, lastCrawl, loading, error, fromCache } = ray;
  const { market, setMarket } = useMarket();
  const marketMeta = MARKETS.find(m => m.key === market)!;
  // THE LAST MARKET, NEXT VISIT — opening lectr at '/' (a fresh arrival: not
  // a Back, not a move inside this tab's session, nothing asked for in the
  // URL) lands on the market the reader last chose in the switch. The address
  // is replaced, not pushed, so Back never bounces; choosing Total in the
  // switch is remembered the same way, so '/' is always one tap away.
  useEffect(() => {
    // Deferred a tick, for two reasons: the router installs its history patch
    // in an effect that runs after this (child) one, and a dev double-mount
    // must not spend the once-per-session mark before the landing happens.
    const t = window.setTimeout(() => {
      try {
        if (window.location.pathname.replace(/\/+$/, '') !== '' || window.location.search || window.location.hash) return;
        if (window.sessionStorage.getItem('lectr:home-landed')) return;
        window.sessionStorage.setItem('lectr:home-landed', '1');
        const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
        if (nav && nav.type !== 'navigate' && nav.type !== 'reload') return;
        const m = readHomeMarket();
        if (!m || m === 'all' || !MARKET_PATH[m]) return;
        // a fresh state object: handing Next its own history state back makes
        // its patched replaceState treat the call as internal and skip the sync
        window.history.replaceState({ __lectrScroll: window.scrollY }, '', MARKET_PATH[m]);
      } catch { /* storage blocked: '/' is the total market, as ever */ }
    }, 0);
    return () => window.clearTimeout(t);
  }, []);
  const mountedQ = useMounted();
  // the phone composition is the CSS phone (style.module.css, 700px): one
  // breakpoint, so a tablet never gets the phone's row in the desk's grid
  const isMobileQ = useMediaQuery('(max-width: 700px)', false);
  // a first-paint step is the page after mount, at its viewport class
  const mounted = snap ? true : mountedQ;
  const isMobile = snap ? snap.variant === 'm' : isMobileQ;

  // ONE TODAY, ONE SERIAL — the crawl day is the data's "today".
  const crawlDay = (lastCrawl || new Date().toISOString()).slice(0, 10);
  const editionSerial = crawlDay.replace(/-/g, '');
  const activeKey = market;


  // Sales-weighted appreciation across the active market's artists.
  const appreciation = useMemo(() => {
    const set = marketArtists(activeKey);
    const stats = Object.entries(statsByArtist)
      .filter(([slug]) => activeKey === 'all' || set.has(slug))
      .map(([, s]) => s);
    const totalRev = stats.reduce((a, s) => a + (s.totalAuctionRevenue || 0), 0);
    if (!totalRev) return null;
    return stats.reduce((a, s) => a + (s.appreciationRate || 0) * (s.totalAuctionRevenue || 0), 0) / totalRev;
  }, [statsByArtist, activeKey]);

  // #4 · HONEST SCOPED SOLD COUNT — sum the per-slug sold totals over the
  // active market (statsByArtist carries totalSoldTracked). Lets the
  // settlement slip print a count that actually wears its scope, instead of
  // the corpus-wide "all markets" fallback.
  const scopedSold = useMemo(() => {
    if (activeKey === 'all') return null;
    const set = marketArtists(activeKey);
    let n = 0, any = false;
    for (const [slug, st] of Object.entries(statsByArtist)) {
      if (!set.has(slug)) continue;
      const t = (st as { totalSoldTracked?: number }).totalSoldTracked;
      if (typeof t === 'number') { n += t; any = true; }
    }
    return any ? n : null;
  }, [statsByArtist, activeKey]);

  const meta = ray as unknown as { totalLots?: number; totalSold?: number };
  const totalLots = meta.totalLots ?? allLots.length;
  const isSportsScience = activeKey === 'sports' || activeKey === 'science';
  const mktSet = useMemo(() => marketArtists(activeKey), [activeKey]);
  const marketLots = useMemo(() => allLots.filter(l => mktSet.has(l.artist)), [allLots, mktSet]);
  const savedApi = useSavedLots();
  const { toggle, isSaved, savedIds } = savedApi;
  const savedMeta = (savedApi as unknown as { savedMeta?: SavedMeta }).savedMeta ?? EMPTY_SAVED_META;

  // Oct 8: the feed state lives in the URL (reload / share reopens the view)
  const [feedFilters, setFeedFilters] = useUrlState<FeedFilters>(FEED_DEFAULTS, feedFromParams, feedToParams);
  const prevVisitDay = useLastVisit();
  // a house's first-crawl flood is not "new" (feed-filters houseBaselines),
  // read off the whole loaded book so every market agrees
  const baselines = useHouseBaselines(ray);
  // Oct 9 — "open my feed the way I left it": a bare visit (no feed param in
  // the URL) restores the reader's last triage + tab + sort on this device;
  // a URL with any feed param wins untouched. Runs after useUrlState's own
  // mount read (effects fire in order), so the restore lands in the URL too.
  const [restoredView, setRestoredView] = useState(false);
  useEffect(() => {
    const here = new URLSearchParams(window.location.search);
    if (FEED_PARAM_KEYS.some(k => here.has(k))) return;
    const p = restoreParams(readFeedMemory(), activeKey);
    if (!p) return;
    setFeedFilters(feedFromParams(p));
    setRestoredView(true);
    // mount-only: the memory is read once per visit
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // every reader-made change is the new "way I left it"
  const rememberFeed = useCallback((next: FeedFilters) => {
    const p = new URLSearchParams();
    feedToParams(next, p);
    writeFeedMemory(memoryOf(p, activeKey));
  }, [activeKey]);
  const { follows } = useFollows();
  // the reader's taste — the SAME recommender the profile's "Lots you may
  // like" room reads (app/lib/use-recs), so the two lists agree
  const { taste, hasSignals, ready: tasteReadyQ } = useTaste(allLots);
  // a first paint is shown only on a device with no reader state (the gate),
  // where the reader's taste resolves at mount to none
  const tasteReady = snap ? true : tasteReadyQ;
  // the comps modal, joined to history (app/lib/use-lot-modal) — shared by
  // the feed, Tonight's Wall and the verified board
  const [tableLot, setTableLot] = useLotModal<AuctionLot>();
  const [showArchive, setShowArchive] = useState(false);
  // THE SETTLEMENT, precomputed (Sep 27 2026): the slip's three numbers used
  // to wait on the whole sold corpus (~35MB) — a black slab for most of a
  // visit. The build prints them into pages/page-stats.json (same filter,
  // same median pick, same served book), so the slip paints from ~40KB and
  // the corpus is fetched only when the reader opens the archive table.
  // undefined = loading · null = a data build without page-stats (the old
  // corpus path below still stands).
  const [pageStats, setPageStats] = useState<PageStats | null | undefined>(undefined);
  useEffect(() => {
    let dead = false;
    loadPageStats().then(s => { if (!dead) setPageStats(s); });
    return () => { dead = true; };
  }, []);
  const statsFallback = pageStats === null;
  // opening the archive is what asks for the corpus (PastResults browses it)
  useEffect(() => { if (showArchive && !statsFallback) triggerFullLoad(); }, [showArchive, statsFallback]);

  // Lenses are scoped to the market they were picked in — market switches drop
  // the scoped lenses; query, sort and the below-market lens travel with the reader.
  // (only on a real market FLIP — never on mount, or a shared link's
  // ?v=/?cat= lens would be wiped the instant the URL state hydrates)
  const lensMarket = useRef(activeKey);
  useEffect(() => {
    if (lensMarket.current === activeKey) return;
    lensMarket.current = activeKey;
    setFeedFilters(f =>
      f.vertical === null && f.maker === null && !f.subj && f.sport === null && f.category === null && f.saleDay == null && f.cat == null && f.sub == null
        ? f
        : { ...f, vertical: null, maker: null, subj: null, sport: null, category: null, saleDay: null, cat: null, sub: null }
    );
  }, [activeKey, setFeedFilters]);

  const upcoming = useMemo(() => {
    // the READER's calendar day — a UTC "today" runs a day ahead every US
    // evening and drops lots that genuinely hammer today
    const today = localToday();
    // On the block = isLiveUpcoming: the sale genuinely hasn't happened yet,
    // judged on the TRUE day (saleDateTime over crawl-day saleDate) — plus the
    // 1-day results-pending grace build-upcoming serves, so a just-closed lot
    // stays visible (sorted to the end, dressed as "results pending" by the
    // card) while the house posts results, exactly as on /value and /[artist].
    return marketLots
      .filter(l => isLiveUpcoming(l, today))
      .sort((a, b) => (trueSaleDay(a) < trueSaleDay(b) ? -1 : trueSaleDay(a) > trueSaleDay(b) ? 1 : 0));
  }, [marketLots]);

  // (r7, QA2 Q4) what every count reads: the lots still on the block — a
  // results-pending lot whose sale closed lists in the feed (sunk, "results
  // pending") but is no longer live in any number (the same isOnBlock the
  // nav, /makers and /value count with)
  // (W20) a house lens with no live lot in THIS market (it travelled in from
  // another market's URL or the feed memory) emptied the feed behind an
  // "All houses" dropdown: once the whole book is in, drop it. A slice can't
  // prove a house absent, so the check waits on the book.
  useEffect(() => {
    if (partial || !staleHouse(feedFilters.house, upcoming)) return;
    setFeedFilters(f => (f.house ? { ...f, house: null } : f));
  }, [partial, upcoming, feedFilters.house, setFeedFilters]);

  const onBlockLots = useMemo(() => {
    const now = Date.now();
    return upcoming.filter(l => !isClosedPending(l, now));
  }, [upcoming]);
  const upcomingCounts = useMemo(() => getUpcomingCounts(allLots), [allLots]);
  // (r7, QA2 Q14) Back from a lot lands where the reader left the feed: the
  // filters come back from the URL, the paged depth from the browser's
  // persistKey, and the scroll here (the feed mounts after the book loads,
  // so the browser's own restoration lands on a short page). Ready = the
  // whole book: a row found in the first-screen slice is re-landed when the
  // book re-lays the feed (W20 — Back from 5,200px used to land near 1,400px)
  useBackScroll(!partial && upcoming.length > 0);

  // THE RAIL'S MICRO-READS — one standardized read per cell: live lots on
  // the block (Collin, Aug 22 2026: no % in the rail — one grammar, eight
  // cells). The anchor carries the total.
  const railReads = useMemo(() => {
    const out: Partial<Record<Market, number>> = {};
    let total = 0;
    for (const m of MARKETS) {
      if (m.key === 'all') continue;
      const set = marketArtists(m.key);
      let live = 0;
      for (const a of Array.from(set)) live += upcomingCounts[a] || 0;
      total += live;
      out[m.key] = live;
    }
    out.all = total;
    return out;
  }, [upcomingCounts]);

  // The pulse board's "closing next" line: each house's NEAREST close in the
  // scoped live book, soonest first. n = lots that settle that day.
  const closingNext = useMemo(() => {
    // "tonight" is earned by a real close time this evening (house-tz
    // closeIsTimed) — a date-only house closing today reads "today"
    const byHouse = new Map<string, { house: string; when: string; n: number; tonight?: boolean }>();
    const evening = (l: AuctionLot) => closeIsTimed(l) && new Date(l.saleDateTime as string).getHours() >= 17;
    for (const l of upcoming) {
      if (l.resultsPending) continue;
      const h = l.auctionHouse;
      if (!h) continue;
      const when = trueSaleDay(l);
      if (!when) continue;
      const cur = byHouse.get(h);
      if (!cur || when < cur.when) byHouse.set(h, { house: h, when, n: 1, tonight: evening(l) });
      else if (when === cur.when) { cur.n++; if (evening(l)) cur.tonight = true; }
    }
    return Array.from(byHouse.values()).sort((a, b) => (a.when < b.when ? -1 : 1)).slice(0, 3);
  }, [upcoming]);

  // One shared below-market pass.
  // (D8) a lot past its close is never a flag: the count, the calls and the closing strip all read lots still open
  // (the one predicate, utils isBeforeClose — "See all N" lands on a desk that lists the same N)
  const belowSignal = useMemo(() => { const now = Date.now(), today = localToday(); return belowSignalOf(onBlockLots.filter(l => isBeforeClose(l, today, now)), marketLots); }, [onBlockLots, marketLots]);
  const belowIds = belowSignal.ids;
  // the market tiles' second line: of each market's live lots, how many are flagged under comps (total view only:
  // belowSignal is read over the scoped book, which is the whole book there)
  const flagReads = useMemo(() => {
    const out: Partial<Record<Market, number>> = {};
    if (activeKey !== 'all' || !belowIds.size) return out;
    const sets = MARKETS.filter(m => m.key !== 'all').map(m => [m.key, marketArtists(m.key)] as const);
    for (const l of onBlockLots) {
      if (!belowIds.has(l.id)) continue;
      for (const [k, set] of sets) if (set.has(l.artist)) { out[k] = (out[k] || 0) + 1; break; }
    }
    return out;
  }, [activeKey, belowIds, onBlockLots]);

  // WHAT CHANGED SINCE THE LAST VISIT — counted from the book already in
  // hand, with the feed's own "new" rule (feed-filters isNewLot: first seen
  // after the reader's previous visit, a house's onboarding flood excluded)
  // and the reader's own calendar day for "closes today".
  const sinceVisit = useMemo(() => {
    if (partial) return { newLots: 0, newFlags: 0, closeToday: 0 };
    const opts = { today: localToday(), prevVisitDay, baselines };
    // "hammer today" = the live book's own Today window (the list the figure
    // opens), and only while a sale of the day is still open: once every one
    // has closed (results pending) the next sale is the news, not this count
    const todayLens = { ...TRIAGE_DEFAULTS, win: 'today' as const };
    let newLots = 0, newFlags = 0, inToday = 0, openToday = 0;
    for (const l of onBlockLots) {
      if (isNewLot(l, opts)) { newLots++; if (belowIds.has(l.id)) newFlags++; }
      if (passesTriage(l, todayLens, opts)) { inToday++; if (!l.resultsPending) openToday++; }
    }
    const closeToday = openToday > 0 ? inToday : 0;
    return { newLots, newFlags, closeToday };
  }, [onBlockLots, belowIds, prevVisitDay, baselines, partial]);

  // TONIGHT'S WALL — the call lot + the next best flagged-with-image, then
  // photographed lots in hammer order as backfill. MORE than 5 candidates ship
  // so a dead image drops out and the next one hangs in its place.
  // TODAY'S CALL — ONE selector for the whole product: pickCall, the exact
  // function /value's CallPlate runs over the same scoped book (confidence
  // gate, actionable clock, lotFitsMarket, dealScore). Home used to crown the
  // wall's own top dealScore flag instead — Goddard here, KAWS on /value.
  const call = useMemo(() => pickCall(marketLots, marketLots, activeKey), [marketLots, activeKey]);
  const todaysCall = useMemo(
    () => (call && call.signal ? { lot: call.lot, pct: call.signal.pct } : null),
    [call],
  );
  // the record in one line for the first screen: the hammer-basis edge (flagged less unflagged), with its n and the
  // markets it covers — the same figures /value and /about print, never a rounder one
  // what the record covers (markets, years), counted from the record itself — the lede and the record card print the
  // same scope beside the same figure
  const recordCov = useMemo(() => recordCoverage(backtest as Parameters<typeof recordCoverage>[0]), [backtest]);
  const record = useMemo(() => {
    const F = backtest?.flagged, U = backtest?.unflagged;
    if (!F || !U || F.hammerMedianPct == null || U.hammerMedianPct == null || !(F.n >= RECORD_MIN_N)) return null;
    const edge = Math.round(F.hammerMedianPct - U.hammerMedianPct);
    if (!(edge > 0)) return null;
    const cov = recordCov;
    return {
      edge,
      basis: `${F.n.toLocaleString()} calls replayed${cov.markets && cov.partial ? `, ${cov.markets}` : ''}${cov.years ? `, ${cov.years[0]}–${cov.years[1]}` : ''}`,
    };
  }, [backtest, recordCov]);

  // TONIGHT'S WALL — lots that genuinely hammer within 48 hours (the audit
  // caught a "tonight" wall hanging lots 25 days out). Flagged-with-image
  // first by dealScore, then photographed lots in hammer order. MORE than 5
  // candidates ship so a dead image drops out and the next one hangs. Under
  // three photographed lots in the window → no wall (never padded with next
  // month). The call tag marks the call only if it hammers in the window.
  const wallItems = useMemo<WallItem[]>(() => {
    const now = Date.now();
    const horizon = now + 48 * 3600_000;
    const today = localToday();
    const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 864e5).toISOString().slice(0, 10);
    const within48h = (l: AuctionLot) => {
      if (l.resultsPending) return false;
      if (l.saleDateTime) { const t = Date.parse(l.saleDateTime); if (Number.isFinite(t)) return t > now && t <= horizon; }
      const d = trueSaleDay(l);
      return !!d && d >= today && d <= tomorrow;
    };
    const withImg = upcoming.filter(l => l.imageUrl && within48h(l));
    const pct = belowSignal.pct;
    const flagged = withImg
      .filter(l => belowIds.has(l.id))
      .sort((a, b) => dealScore(b, pct.get(b.id) || 0) - dealScore(a, pct.get(a.id) || 0));
    const ordered = [...flagged, ...withImg.filter(l => !belowIds.has(l.id))];
    const callId = todaysCall?.lot.id;
    if (callId) {
      const i = ordered.findIndex(l => l.id === callId);
      if (i > 0) ordered.unshift(...ordered.splice(i, 1));
    }
    return ordered.slice(0, 14).map(l => ({
      lot: l,
      flagged: belowIds.has(l.id),
      pct: pct.get(l.id),
      call: l.id === callId,
    }));
  }, [upcoming, belowIds, belowSignal, todaysCall]);
  // TODAY'S CALLS — the briefing's lead. The call itself (pickCall, above)
  // first, then the live book's other flagged lots by THE ONE FLAGGED
  // RANKING (dealScore: calibrated odds first, then the capped gap — the
  // order /value and the feed's flagged view print). Photographed and
  // ACTIONABLE only: live by the true sale day and, when the close time is
  // known, the clock not yet run out.
  const calls = useMemo<BriefLot[]>(() => {
    const out: BriefLot[] = [];
    const seen = new Set<string>();
    if (todaysCall) { out.push(briefOf(todaysCall.lot, todaysCall.pct)); seen.add(todaysCall.lot.id); }
    // a first-screen slice proves the call and nothing about the rest of the
    // book: the row holds its other places until the book lands
    if (partial) return out;
    const cands = upcoming
      .filter(l => l.imageUrl && belowIds.has(l.id) && !seen.has(l.id)
        && isBeforeClose(l))
      .map(l => ({ lot: l, signal: lotSignal(l, allLots) }))
      .filter((x): x is { lot: AuctionLot; signal: NonNullable<ReturnType<typeof lotSignal>> } =>
        !!x.signal && x.signal.label === 'Below Market')
      .sort((a, b) => dealScore(b.lot, b.signal.pct) - dealScore(a.lot, a.signal.pct));
    // one card per thing: a sale that offers the same signed photograph five times is one call, not five
    const dup = new Set<string>(todaysCall ? [callDupKey(todaysCall.lot)] : []);
    // …and no more than two from one house on the first pass: one house's measured odds can top the whole ranking
    // (every card was RR Auction), and a briefing that shows one sale is not a market read. A second pass fills
    // any places left, so a thin day still shows seven.
    const perHouse = new Map<string, number>();
    if (todaysCall) perHouse.set(todaysCall.lot.auctionHouse, 1);
    const held: typeof cands = [];
    for (const x of cands) {
      if (out.length >= 7) break;
      const k = callDupKey(x.lot);
      if (dup.has(k)) continue;
      const h = x.lot.auctionHouse, n = perHouse.get(h) || 0;
      if (n >= 2) { held.push(x); continue; }
      dup.add(k); perHouse.set(h, n + 1); out.push(briefOf(x.lot, x.signal.pct));
    }
    for (const x of held) {
      if (out.length >= 7) break;
      const k = callDupKey(x.lot);
      if (dup.has(k)) continue;
      dup.add(k); out.push(briefOf(x.lot, x.signal.pct));
    }
    return out;
  }, [upcoming, belowIds, allLots, todaysCall, partial]);

  // CLOSING SOON — the 48-hour window when it holds three photographed lots
  // the calls row is not already showing; else the market's NEXT closes,
  // named as such (never a "soon" strip padded with next month).
  const closing = useMemo(() => {
    const inCalls = new Set(calls.map(c => c.id));
    const soon = wallItems.filter(w => !inCalls.has(w.lot.id));
    if (soon.length >= 3) return { items: soon, title: 'Closing soon', note: 'The next 48 hours' as string | null };
    if (wallItems.length >= 3) return { items: wallItems, title: 'Closing soon', note: 'The next 48 hours' as string | null };
    const pct = belowSignal.pct;
    const next = upcoming
      // (D8) never a lot past its close: the call picker's check — not results-pending, and a known close time still ahead
      .filter(l => l.imageUrl && !inCalls.has(l.id) && isBeforeClose(l))
      .slice(0, 14)
      .map<WallItem>(l => ({ lot: l, flagged: belowIds.has(l.id), pct: pct.get(l.id) }));
    return { items: next, title: 'Closing next', note: null as string | null };
  }, [calls, wallItems, upcoming, belowIds, belowSignal]);

  // the desk's featured lot: today's call, or (a market with no call) the
  // lot that closes next — the hero is never an empty column
  const feature = useMemo<{ item: BriefLot; label: string } | null>(() => {
    if (calls[0]) return { item: calls[0], label: 'Today\u2019s call' };
    if (partial) return null;
    const l = closing.items[0]?.lot;
    return l ? { item: briefOf(l), label: 'Closing next' } : null;
  }, [calls, closing, partial]);


  // every reader-made change is remembered; a folded note's group search is not
  const handleFilters = useCallback((next: FeedFilters, source: 'reader' | 'fold' = 'reader') => {
    setFeedFilters(next);
    if (source === 'reader') rememberFeed(next);
  }, [setFeedFilters, rememberFeed]);
  // the quiet way back: defaults, and the remembered view is forgotten
  const resetView = () => {
    setFeedFilters(FEED_DEFAULTS);
    writeFeedMemory(null);
    setRestoredView(false);
  };
  const viewIsDefault = useMemo(() => {
    const p = new URLSearchParams();
    feedToParams(feedFilters, p);
    return p.toString() === '';
  }, [feedFilters]);

  // (Oct 11) a link to /?tab=you (For you) lands ON the feed, not the hero —
  // once, after the page has its feed; a hash or a restored scroll wins
  const tabLanded = useRef(false);
  useEffect(() => {
    if (tabLanded.current || loading || partial || upcoming.length === 0) return;
    tabLanded.current = true;
    try {
      if (new URLSearchParams(window.location.search).get('tab') !== 'you' || window.location.hash || window.scrollY > 0) return;
    } catch { return; }
    const t = window.setTimeout(() => document.getElementById('on-the-block')?.scrollIntoView({ block: 'start' }), 250);
    return () => window.clearTimeout(t);
  }, [loading, partial, upcoming.length]);

  // A HEAD FIGURE'S LIST — the live book below, narrowed to exactly the lots
  // the figure counted (today's closes, one house's next sale, what is new),
  // every lot rather than the shortlist. A glance, not a preference: it is
  // not written to the remembered view.
  const openFeed = (patch: Partial<FeedFilters>) => {
    setFeedFilters({ ...FEED_DEFAULTS, tab: 'all', ...patch });
    document.getElementById('on-the-block')?.scrollIntoView({ behavior: 'smooth' });
  };
  // the value desk, already scoped to this market: where every "under comps" count leads
  const valueHref = activeKey === 'all' ? '/value' : `/value/${activeKey}`;
  const homeHref = MARKET_PATH[activeKey] || '/';

  // THE MORNING CHECK — the calls row as a path (Briefing): its trail, which
  // calls were opened today, which the reader is watching
  const { seen: seenCalls, markSeen } = useSeenCalls();
  const callsLabel = activeKey === 'all' ? 'Today\u2019s calls' : `${marketMeta.label} calls`;
  const callsPath = useMemo<CallsPath>(() => ({
    ids: calls.map(c => c.id),
    label: callsLabel,
    href: homeHref,
    seen: seenCalls,
    markSeen,
    isWatching: isSaved,
  }), [calls, callsLabel, homeHref, seenCalls, markSeen, isSaved]);
  // a closing-soon card opens the comps sheet; the lot page it leads to walks that strip
  const openClosing = (lot: AuctionLot) => {
    setTrail(closing.items.map(w => w.lot.id), closing.title, homeHref);
    setTableLot(lot);
  };

  // (Oct 11) the hero's door to For you for a reader with no signals yet:
  // the For you tab (its quick start), at the feed
  const openForYou = () => {
    setFeedFilters(f => { const next: FeedFilters = { ...f, sort: 'priority', tab: 'you' }; rememberFeed(next); return next; });
    document.getElementById('on-the-block')?.scrollIntoView({ behavior: 'smooth' });
  };

  const sold = useMemo(() =>
    marketLots
      .filter(l => l.status === 'sold' && l.priceUsd)
      .sort((a, b) => (a.saleDate > b.saleDate ? -1 : a.saleDate < b.saleDate ? 1 : 0)),
    [marketLots]
  );

  const slipStat = pageStats ? pageStats.settlement[activeKey] || null : null;
  const soldMedianPct = useMemo(() => {
    // hammer-basis via overEstimatePct — raw priceUsd is premium-inclusive and
    // comparing it to hammer-basis estimates overstated this figure ~25pts
    const perf: number[] = [];
    for (const l of sold) {
      const pct = overEstimatePct(l);
      if (pct != null) perf.push(pct);
    }
    if (!perf.length) return null;
    perf.sort((a, b) => a - b);
    return perf[Math.floor(perf.length / 2)];
  }, [sold]);

  const recentRows = useMemo(
    () => (isSportsScience ? ((recentSold[activeKey] as RecentSoldRow[] | undefined) || []) : []),
    [isSportsScience, recentSold, activeKey]
  );
  const recentMedian = useMemo(() => {
    const prices = recentRows.map(r => r.priceUsd).filter((p): p is number => typeof p === 'number' && p > 0).sort((a, b) => a - b);
    return prices.length ? prices[Math.floor(prices.length / 2)] : null;
  }, [recentRows]);
  const recentLatest = useMemo(() => {
    let latest = '';
    for (const r of recentRows) if (r.saleDate && r.saleDate > latest) latest = r.saleDate;
    return latest;
  }, [recentRows]);

  const nextHammer = useMemo(() => {
    // "today / tomorrow / in Nd" reads to the USER — count from the reader's
    // local day, the same clock the feed filter runs on (never the crawl day,
    // which can lag and print "in 2d" for tomorrow's hammer).
    // (Oct 11) judged on the TRUE sale day — the same day the table's "In"
    // column and the hero's "Closing next" read (the crawl-day saleDate
    // printed "in 2d · Christie's" over a table saying Goldin closes first)
    // — and only a clock that has not run out; within the day, the earliest
    // published close names the house
    const today = localToday();
    const now = Date.now();
    const closeAt = (l: AuctionLot) => (closeIsTimed(l) ? Date.parse(l.saleDateTime as string) : Infinity);
    let lot: AuctionLot | null = null;
    let day = '';
    for (const l of onBlockLots) {
      if (l.resultsPending) continue;
      const d = trueSaleDay(l);
      if (!d || d < today) continue;
      if (closeAt(l) !== Infinity && closeAt(l) <= now) continue;
      if (!lot) { lot = l; day = d; continue; }
      if (d > day) break; // sorted by true day: the first day is settled
      if (closeAt(l) < closeAt(lot)) lot = l;
    }
    if (!lot) return null;
    const d = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
    const word = d <= 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d}d`;
    return { lot, word };
  }, [onBlockLots]);


  // The watchlist strip — what changed since you saved.
  const watchStrip = useMemo(() => {
    if (savedIds.length === 0) return null;
    const idSet = new Set(savedIds);
    const mine = allLots.filter(l => idSet.has(l.id));
    if (mine.length === 0) return null;
    const today = localToday();
    const live = mine
      .filter(l => l.status === 'upcoming' && trueSaleDay(l) >= today)
      .sort((a, b) => (trueSaleDay(a) < trueSaleDay(b) ? -1 : trueSaleDay(a) > trueSaleDay(b) ? 1 : 0));
    let bestMove: { from: number; to: number } | null = null;
    for (const l of live) {
      // saved-time meta may be keyed by a pre-resolve/pre-dedupe id (id~ flip,
      // wright/rago/lama mirror) — try the aliases before giving up.
      const m = savedMeta[l.id]
        ?? savedMeta[l.id.endsWith('~') ? l.id.slice(0, -1) : `${l.id}~`]
        ?? (() => {
          const fam = l.id.match(/^(wright|rago|lama)-(\d+)~?$/);
          if (!fam) return undefined;
          for (const h of ['wright', 'rago', 'lama']) {
            const hit = savedMeta[`${h}-${fam[2]}`] ?? savedMeta[`${h}-${fam[2]}~`];
            if (hit) return hit;
          }
          return undefined;
        })();
      // signalCallOf is the single interpreter of at-save signals — legacy
      // saves lost their direction and never claim a measured move
      const call = signalCallOf(m);
      if (!call || call.dir !== 'below') continue;
      const s = lotSignal(l, allLots);
      if (!s || s.label !== 'Below Market') continue; // same axis only
      const delta = s.pct - call.pct;
      if (delta > 0 && (!bestMove || delta > bestMove.to - bestMove.from)) bestMove = { from: call.pct, to: s.pct };
    }
    const future = live.filter(l => trueSaleDay(l) >= today);
    return { count: mine.length, next: future[0] || null, bestMove };
  }, [savedIds, savedMeta, allLots]);

  // one line, one door: what the reader is watching and when the next of
  // them hammers (it was a three-line card between the head and the calls)
  // The strip holds ONE place from the moment the reader is known to be
  // watching anything: a bar while the book is still landing, the line once
  // it has — and, when none of the watched lots is live, the door to the desk
  // (it used to appear late and push the calls down, or vanish).
  const watchStripEl = savedIds.length === 0 ? null : watchStrip && !partial ? (
    <Link href="/profile" className={styles.bfDesk} aria-label={`Your desk: watching ${watchStrip.count}`}>
      <span className={styles.bfDeskK}>Watching {watchStrip.count.toLocaleString('en-US')}</span>
      <span className={styles.bfDeskLine}>
        {watchStrip.next ? <>next hammer {daysWord(closeDayOf(watchStrip.next))}</> : 'on your desk'}
        {watchStrip.bestMove && (
          <> · <b>{signalMagnitude('Below Market', Math.round(watchStrip.bestMove.from))} → {callWords('Below Market', Math.round(watchStrip.bestMove.to))}</b></>
        )}
      </span>
      <span className={styles.bfDeskGo}>Your desk</span>
    </Link>
  ) : (
    <Link href="/profile" className={styles.bfDesk} aria-label="Your desk" aria-busy={partial || loading || undefined}>
      <span className={styles.bfDeskK}>Watching</span>
      <span className={styles.bfDeskLine}>
        {partial || loading
          ? <span className={`${styles.bfSk} ray-sk`} style={{ width: 132, height: 11 }} aria-hidden />
          : 'none of your lots is live right now'}
      </span>
      <span className={styles.bfDeskGo}>Your desk</span>
    </Link>
  );
  const marketName = activeKey === 'all' ? 'The total market' : marketMeta.label;

  // below-market count for the hero stat (scoped to the live book)
  const belowMktCount = belowIds.size;

  // the reader's day in words — the briefing's dateline (a first-paint step
  // reads its pinned clock; the day turning ends that step's window)
  const dateLine = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  const phone = mounted && isMobile;

  // the first screen's body — what replaces the loading line (and, at build,
  // the one thing a first-paint step prints)
  const body = (
        <RayEntrance animate={!fromCache && !fpShown}>
          <div className={styles.deskShell}>

            {/* ══ THE BRIEFING — what a collector opening lectr each morning
                wants, in order: the day and the live counts, today's calls,
                what closes soon, the markets at a glance, the record in one
                line. Then the live book. (Nov 30 2026: it was a headline, a
                card, a paragraph, a "Right now" panel and seven index rows —
                the second lot sat four phone screens down.) ══ */}
            <IndexHero
              activeKey={activeKey}
              dateLine={dateLine}
              totalLots={totalLots}
              onBlock={onBlockLots.length}
              belowMkt={belowMktCount}
              countsPending={partial}
              belowHref={valueHref}
              newFlags={sinceVisit.newFlags}
              newLots={sinceVisit.newLots}
              closeToday={sinceVisit.closeToday}
              onOpenToday={() => openFeed({ win: 'today', sort: 'soonest' })}
              onOpenNext={(c) => openFeed({ saleDay: c.when, house: c.house, sort: 'soonest' })}
              onOpenNew={() => openFeed({ newOnly: true, sort: 'newest' })}
              onOpenLive={() => openFeed({})}
              path={callsPath}
              onFeatureOpen={() => setTrail(closing.items.map(w => w.lot.id), closing.title, homeHref)}
              closingNext={partial ? undefined : closingNext}
              isMobile={phone}
              feature={feature?.item ?? null}
              featureLabel={feature?.label}
              featurePending={partial}
            />

            {/* the reader's saved lots — small, personal, first */}
            {watchStripEl}

            <CallsRow
              items={calls}
              pending={partial}
              total={belowMktCount}
              allHref={valueHref}
              path={callsPath}
              title={!phone && (calls.length > 1 || (partial && calls.length === 1)) ? 'More calls today' : callsLabel}
              noneLine={activeKey === 'all'
                ? 'No lot on the block is flagged under its comps today.'
                : `No ${MARKET_NOUN[activeKey] ?? 'lot'} on the block is flagged under its comps today.`}
              noneAction={activeKey === 'all'
                ? { label: 'Browse the live book', href: '#on-the-block', onClick: () => openFeed({}) }
                : { label: 'See the calls in every market', href: '/', onClick: () => { setMarket('all'); window.scrollTo({ top: 0 }); } }}
              skip={phone ? 0 : 1}
              cap={phone ? 7 : 3}
              stack={phone}
            />

            <SectionBoundary label="Closing soon">
              <TonightsWall
              items={!phone && feature && !calls[0] ? closing.items.filter(w => w.lot.id !== feature.item.id) : closing.items}
              onOpen={openClosing}
              variant={phone ? 'mobile' : 'desktop'}
              title={closing.title}
              note={closing.note}
              pending={partial}
              onSeeAll={() => openFeed(closing.note ? { win: '48h', sort: 'soonest' } : { sort: 'soonest' })}
            />
            </SectionBoundary>

            {marketData && (
              <section className={`${styles.bfSec} ${styles.bfMarkets}`} aria-label={activeKey === 'all' ? 'The markets' : `Inside ${marketMeta.label}`}>
                <div className={styles.bfHead}>
                  {/* the measure every tile below carries, named once (critic 19) */}
                  <h2 className="lx-h2">{activeKey === 'all' ? 'The markets' : `Inside ${marketMeta.label}`}<span className={styles.bfHeadMeasure}>{activeKey === 'all' ? 'lots live now' : 'typical sale, past 12 months'}</span></h2>
                  <Link href={activeKey === 'all' ? '/analytics' : `/analytics/${activeKey}`} className={styles.bfMore}>Research</Link>
                </div>
                <SectionBoundary label="The markets">
                  <MarketTiles
                  market={marketData}
                  activeKey={activeKey}
                  live={railReads}
                  flags={flagReads}
                  pending={loading || partial}
                  door={{ href: '/makers', name: 'All makers', what: `${ROSTER.makers.toLocaleString()} dossiers` }}
                />
                </SectionBoundary>
              </section>
            )}

            {record && (
              <RecordLine
                edge={record.edge}
                basis={record.basis}
                onPersonalize={tasteReady && !hasSignals ? openForYou : undefined}
              />
            )}

            {/* Oct 8: the feed opens right under the hero — the shortlist
                ("What matters") is the first thing a reader triages, not
                ~4,200px down beneath the wall, the board and the cells. */}
            {/* ══ THE FEED — On the block (full parity) ══ */}
            {/* a first-screen slice paints only the default view (What
                matters) — a remembered or linked view waits for the book */}
            {partial && !viewIsDefault ? (
              /* the feed's own seat: its head and the list's rows, so the page keeps its length while the book lands */
              <section id="on-the-block" className={`${styles.sec} ${styles.feedSection} ns-plate`} aria-busy="true">
                <div className={styles.feedHead}>
                  <h2 className="lx-h2">On the block</h2>
                  <p aria-hidden><span className={`${styles.bfSk} ray-sk`} style={{ width: 168, height: 12 }} /></p>
                </div>
                <RayLoading shape="list" rows={8} />
              </section>
            ) : upcoming.length > 0 && (
              <section id="on-the-block" className={`${styles.sec} ${styles.feedSection} ns-plate`}>
                <div className={styles.feedHead}>
                  <h2 className="lx-h2">On the block</h2>
                  {partial ? (
                    <p aria-hidden><span className={`${styles.bfSk} ray-sk`} style={{ width: 168, height: 12 }} /></p>
                  ) : nextHammer && (
                    <p>Next hammer {nextHammer.word} · {nextHammer.lot.auctionHouse}</p>
                  )}
                </div>

                <SectionBoundary label="The live lots">
                <LotBrowser
                  lots={upcoming}
                  compLots={marketLots}
                  filters={feedFilters}
                  onFiltersChange={handleFilters}
                  market={activeKey}
                  onMarketReset={() => setMarket('all')}
                  belowSignal={belowSignal}
                  follows={follows}
                  taste={hasSignals ? taste : null}
                  youCold={tasteReady && !hasSignals && !partial ? <QuickStart book={allLots} mode="cold" surface="home" /> : null}
                  isSaved={isSaved}
                  onToggleSave={toggle}
                  lastCrawl={lastCrawl}
                  fromCache={fromCache || fpShown}
                  prevVisitDay={prevVisitDay}
                  baselines={baselines}
                  onResetView={restoredView && !viewIsDefault ? resetView : undefined}
                  onOpenLot={setTableLot}
                  anchorId="on-the-block"
                  persistKey={`/home/${activeKey}`}
                  slice={partial ? 'lots' : null}
                />
                </SectionBoundary>

                {tableLot && !partial && (
                  <ComparableModal lot={tableLot} allLots={marketLots} onClose={() => setTableLot(null)} />
                )}
              </section>
            )}


            {partial && <div className={`${styles.sec} ns-plate`}><RayLoading shape="band" /></div>}
            {!partial && (<>
            {/* ══ EVERY SUB-MARKET — the full board of reads, under the list
                (the briefing's tiles are its front row). Tap a row for the
                full instrument. ══ */}
            {marketData?.subMarkets && (
              <div className={`${styles.sec} ${styles.fullBoard} ns-plate`}>
                <div className={styles.feedHead}>
                  <h2 className="lx-h2">The full board</h2>
                  <p>Tap a row for the full instrument</p>
                </div>
                <SectionBoundary label="The full board">
                  <SubMarketBoard
                  market={marketData}
                  activeKey={activeKey}
                  variant={phone ? 'mobile' : 'desktop'}
                  paper
                  bare
                  onOpenLot={setTableLot}
                />
                </SectionBoundary>
              </div>
            )}

            {/* ══ THE REST OF THE DESK — four doors in one compact ledger ══ */}
            <div className={styles.sec}>
              <DeskLinks rows={[
                { href: valueHref, name: 'The value desk', fig: belowMktCount > 0 ? belowMktCount.toLocaleString('en-US') : 'No', what: belowMktCount === 1 ? 'flagged lot' : 'flagged lots' },
                backtest?.flagged?.n
                  ? { href: '/receipts', name: 'The record', fig: backtest.flagged.n.toLocaleString('en-US'), what: backtest.flagged.n === 1 ? 'call replayed' : 'calls replayed' }
                  : { href: '/receipts', name: 'The record', fig: '', what: 'Every call, replayed' },
                { href: '/makers', name: 'The makers ledger', fig: ROSTER.makers.toLocaleString('en-US'), what: `${ROSTER.makers === 1 ? 'maker' : 'makers'}, ${ROSTER.categories.toLocaleString('en-US')} ${ROSTER.categories === 1 ? 'category' : 'categories'}` },
                savedIds.length > 0
                  ? { href: '/profile', name: 'Your desk', fig: savedIds.length.toLocaleString('en-US'), what: 'watching' }
                  : { href: '/profile', name: 'Your desk', fig: '', what: 'Watch a lot to start it' },
              ]} />
            </div>

            {/* ══ MARKET-LEVEL EMPTY STATE — a thin vertical (e.g. watches)
                can gate off the wall, the board AND the feed at once, leaving
                the hero stranded over nothing. Mirror the value page's
                thin-vertical pattern: a short honest line + the two live
                surfaces this market always has. Only shows when all three
                body sections are absent. ══ */}
            {upcoming.length === 0 && !marketData?.subMarkets && (
              <section className={`${styles.sec} ${styles.feedSection}`} aria-label="On the block">
                <div className={styles.bfNone}>
                  <p>Nothing is on the block in {activeKey === 'all' ? 'any market' : marketMeta.label} right now. The book refreshes every night.</p>
                  <Link href={activeKey === 'all' ? '/analytics' : `/analytics/${activeKey}`} className="lx-pill lx-pill--sm">
                    {activeKey === 'all' ? 'Open the research desk' : `Research ${marketMeta.label}`}
                  </Link>
                  {activeKey !== 'all' && (
                    <Link href="/" className="lx-pill lx-pill--sm" onClick={(e) => { e.preventDefault(); setMarket('all'); window.scrollTo({ top: 0 }); }}>
                      See every market
                    </Link>
                  )}
                </div>
              </section>
            )}

            {/* phase-2 trigger — ONLY for a data build without page-stats
                (the old path: the slip below read the full sold corpus) */}
            {statsFallback && <Phase2Sentinel />}

            {/* ══ ROOM · THE SETTLEMENT — the slip is the room. ══ */}
            <div className={`${styles.sec} ${styles.secSlip} ns-plate`}>
            <section className={styles.roomPaper}>
            <div className={styles.roomInner}>
            <div className={styles.slipRoom}>
            {/* CLS: the settlement slip below needs the phase-2 corpus, which
                Phase2Sentinel deliberately defers until the reader approaches
                (it is a ~28MB fetch). So the slip mounts mid-scroll and its
                287px pushes everything under it — measured 0.27–0.52 on home,
                the site's worst vital, and the shift the footer was wrongly
                blamed for. Hold the room open while that fetch is in flight so
                the slip lands in space already reserved. `:empty` collapses
                .slipRoom, so this placeholder is what keeps it open; it yields
                the moment real content exists. Only while phase 2 is pending —
                a market that resolves to no sold rows keeps its natural
                collapse rather than a permanent gap. */}
            {((pageStats === undefined && !isSportsScience) || (statsFallback && !ray.fullLoaded && sold.length === 0 && recentRows.length === 0)) && (
              <div aria-hidden className={styles.slipHold} />
            )}
            {isSportsScience ? (
              recentRows.length > 0 && (
                <div className={styles.recordBandWrap}>
                  <SettlementSlip
                    marketName={marketName}
                    serial={editionSerial}
                    archiveOpen={showArchive}
                    onToggleArchive={() => setShowArchive(s => !s)}
                    lines={[
                      // meta.totalSold is the FULL corpus — under a scoped
                      // market name the label must say so (honesty: a count
                      // never wears a scope it doesn't have)
                      scopedSold != null
                        ? { k: `Sold ${marketName} lots on the book`, v: scopedSold.toLocaleString() }
                        : { k: 'Sold lots on the book, all markets', v: (meta.totalSold ?? recentRows.length).toLocaleString() },
                      ...(recentMedian !== null ? [{ k: 'Recent median, realized', v: formatPrice(recentMedian) }] : []),
                      ...(recentLatest ? [{ k: 'Latest hammer', v: formatDate(recentLatest) }] : []),
                    ]}
                  />
                  {showArchive && (
                    <section className="rail" style={{ paddingBlock: '8px 40px' }}>
                      <ArchiveResults mktSet={mktSet} savedIds={savedIds} onToggleSave={toggle} />
                    </section>
                  )}
                </div>
              )
            ) : slipStat && slipStat.sold > 0 ? (
              <div className={`${styles.recordBandWrap}${activeKey === 'all' ? ` ${styles.recordEmblem}` : ''}`}>
                <SettlementSlip
                  marketName={marketName}
                  serial={editionSerial}
                  archiveOpen={showArchive}
                  onToggleArchive={() => setShowArchive(s => !s)}
                  lines={[
                    activeKey === 'all'
                      ? { k: 'Sold lots on the book', v: (meta.totalSold ?? slipStat.sold).toLocaleString() }
                      : { k: `Sold ${marketName} lots on the book`, v: (scopedSold ?? slipStat.sold).toLocaleString() },
                    ...(slipStat.medianPct !== null ? [{ k: 'Median hammer vs estimate', v: fmtSignedPct(slipStat.medianPct), signed: slipStat.medianPct }] : []),
                    ...(slipStat.latest ? [{ k: 'Latest hammer', v: formatDate(slipStat.latest) }] : []),
                  ]}
                />
                {showArchive && (
                  <section className="rail" style={{ paddingBlock: '8px 40px' }}>
                    <div className="ray-recordband" style={{ marginTop: 0 }}>
                      {ray.fullLoaded
                        ? <PastResults lots={sold} showArtist savedIds={savedIds} onToggleSave={toggle} />
                        : ray.fullError
                          ? <div className={styles.bfNone}><p>The sold archive didn&rsquo;t load. Check your connection.</p><button type="button" className="lx-pill lx-pill--sm" onClick={() => retryFullLoad()}>Try again</button></div>
                          : <RayLoading shape="list" />}
                    </div>
                  </section>
                )}
              </div>
            ) : statsFallback && sold.length > 0 && (activeKey === 'all' ? (
              <div className={`${styles.recordBandWrap} ${styles.recordEmblem}`}>
                <SettlementSlip
                  marketName={marketName}
                  serial={editionSerial}
                  archiveOpen={showArchive}
                  onToggleArchive={() => setShowArchive(s => !s)}
                  lines={[
                    { k: 'Sold lots on the book', v: (meta.totalSold ?? sold.length).toLocaleString() },
                    ...(soldMedianPct !== null ? [{ k: 'Median hammer vs estimate', v: fmtSignedPct(soldMedianPct), signed: soldMedianPct }] : []),
                    ...(sold[0].saleDate ? [{ k: 'Latest hammer', v: formatDate(sold[0].saleDate) }] : []),
                  ]}
                />
                {showArchive && (
                  <section className="rail" style={{ paddingBlock: '8px 40px' }}>
                    <div className="ray-recordband" style={{ marginTop: 0 }}>
                      <PastResults lots={sold} showArtist savedIds={savedIds} onToggleSave={toggle} />
                    </div>
                  </section>
                )}
              </div>
            ) : (
              <div className={`ray-recordband ${styles.recordBandWrap} ${styles.recordEmblem}`}>
                <div className="rail">
                  <PastResults lots={sold} showArtist savedIds={savedIds} onToggleSave={toggle} />
                </div>
              </div>
            ))}
            </div>
            </div>
            </section>
            </div>
            </>)}
          </div>

        </RayEntrance>
  );
  if (snap) return body;

  return (
    <>
    {/* the page's primary heading — visually hidden (the hero leads with the
        market number, not a title) but present for crawlers/AT. */}
    <h1 style={{ position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden', clip: 'rect(0,0,0,0)', whiteSpace: 'nowrap', border: 0 }}>
      lectr — auction intelligence for the collectibles market
    </h1>
    <Greeting />
    <div className={`${styles.root} terminal-shell`} data-mounted={mounted}>
      {/* (the feed grid's rules ride with the feed — components/LotBrowser) */}
      <style>{`
        /* the reused paper/record bands are self-contained; let them breathe
           full-width inside the dark shell rather than fight the deskShell rail */
        .terminal-shell .ray-recordband { border-radius: 14px; }
      `}</style>
      <div className={styles.bgField} aria-hidden />
      <div className={styles.grain} aria-hidden />

      {/* REAL CHROME — ArtistNav mounts CommandK (⌘K search, alerts, mobile sheet) */}
      <ArtistNav activeSlug={null} savedCount={savedIds.length} upcomingCounts={upcomingCounts} lastCrawl={lastCrawl ? formatDate(lastCrawl) : undefined} />

      {/* THE EXCHANGE RAIL — the door; re-scopes the WHOLE page in place */}
      <div className={`rail ${styles.switchStrip}`} style={{ paddingTop: 'var(--space-4)', position: 'relative', zIndex: 3 }}>
        <MarketSwitch lit open={!fromCache} reads={railReads} readsPending={loading || partial} />
      </div>

      {error ? (
        <div className={styles.bfError} role="alert">
          <h2 className="lx-h2">The live book didn&rsquo;t load</h2>
          <p>{error}</p>
          <div className={styles.bfErrorActions}>
            <button type="button" className="lx-pill lx-pill--ink" onClick={() => window.location.reload()}>Try again</button>
            <Link href="/receipts" className="lx-pill">Read the record</Link>
          </div>
        </div>
      ) : loading ? (
        <>
          {/* (W27) the first screen, drawn into the HTML at build time; the
              loading line right after it shows only when the gate drops it */}
          <FirstPaintIsland fsKey={fsKey} render={() => <TerminalHome />} />
          {/* THE BRIEFING, HOLDING ITS PLACE — the same head, calls row and
              closing strip the book will fill, drawn with nothing in them:
              the market's sentence is already true, every figure is a bar its
              own size, and nothing moves when the lots land. One element (the
              first-paint gate hides exactly the island's next sibling). Its
              composition is the desk's; the phone's is cut in CSS, since the
              prerender cannot know the viewport. */}
          <div className={styles.deskShell} data-loading="true" role="status" aria-label="Loading the live book">
            <IndexHero
              activeKey={activeKey}
              dateLine={mounted ? dateLine : ''}
              totalLots={0}
              onBlock={0}
              belowMkt={0}
              countsPending
              belowHref={valueHref}
              onOpenToday={NOOP}
              onOpenNext={NOOP}
              onOpenNew={NOOP}
              onOpenLive={NOOP}
              isMobile={false}
              feature={null}
              featurePending
            />
            {watchStripEl}
            <CallsRow items={NO_CALLS} pending total={0} allHref={valueHref} path={callsPath} title={callsLabel} titleHold noneLine="" cap={3} />
            <TonightsWall items={NO_WALL} onOpen={NOOP} variant="desktop" title="Closing soon" pending />
          </div>
        </>
      ) : (
        body
      )}

      {/* ══ THE COLOPHON — full route map (nav/SEO) ══
          Rendered OUTSIDE the loading gate, deliberately. It used to live in
          the loaded branch, with app/components/Footer.tsx standing in during
          phase 1 so the prerendered HTML still carried internal links (C4
          PRE-GA-5). But that made the two swap: when phase 1 resolved, the
          stand-in unmounted (407px -> 0) as this one mounted, and a reader
          already scrolled to the bottom ate a 0.27-0.51 layout shift — home's
          worst vital, measured by node attribution to FOOTER.ray-close.
          Rendering one Colophon unconditionally satisfies BOTH goals: it is in
          the prerendered HTML (links crawlable) and it never unmounts. `record`
          simply fills in when the backtest lands — one line of text, not a
          whole footer. /makers already resolved it this way. */}
      <Colophon
        record={backtest?.flagged ? { n: backtest.flagged.n, medianPerfPct: backtest.flagged.medianPerfPct, hammerMedianPct: backtest.flagged.hammerMedianPct ?? null } : null}
      />
    </div>
    </>
  );
}
