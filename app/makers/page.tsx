'use client';

import React, { useMemo, useState, useEffect, useRef, useCallback, useDeferredValue } from 'react';
import { ARTISTS, MARKETS, MAKER_MARKETS, rosterNoun, type Market } from '../constants';
import { useMarket } from '../lib/market';
import MarketSwitch from '../components/MarketSwitch';
import MarketIcon from '../components/MarketIcon';
import { useRayDataFirst, useHouseBaselines } from '../hooks/useRayData';
import { usePathname } from 'next/navigation';
import { fsKeyOf } from '../lib/first-screen';
import { useSavedLots } from '../hooks/useSavedLots';
import { useSavedSearches } from '../lib/alerts';
import ArtistNav from '../components/ArtistNav';
import RayEntrance from '../components/RayEntrance';
import FirstPaintIsland, { useFirstPaint, useFirstPaintShown } from '../components/FirstPaint';
import { formatDate, getUpcomingCounts, localToday } from '../utils';
import { signedPct, dirOf } from '../lib/signed';
import { Colophon } from '../components/Terminal';
import Link from 'next/link';
import type { AuctionLot } from '../types';
import TriageBar from '../components/TriageBar';
import LotBrowser from '../components/LotBrowser';
import { FEED_DEFAULTS, type FeedFilters } from '../components/FeedToolbar';
import { useLastVisit, passesTriage, isTriageActive, TRIAGE_DEFAULTS, type TriageFilters } from '../lib/feed-filters';
import { taxonOf, SUBS, SPORTS, MARKET_CATS, type CatKey } from '../lib/taxonomy';
import { useFollows, catFollow, entityFollow, makerFollow, affinityOf } from '../lib/follows';
import { isFlagged } from '../lib/flags';
import { withoutPastClose } from '../components/entity/open-now';
import { makerId, makerSlugOf, subId, subPartsOf } from '../lib/entity/model';
import { NAME_HEAD, COLLECTION_CATS, COLLECTION_MARKETS, SUBJECT_MARKETS, isEntityFollowKey } from '../lib/entity/kinds';
import { useLivePool, entityIdOf, nameBucketOf, catIdOf, type LiveEntry } from '../lib/entity/live';
import { useEntities, subBundle, prefetchSubs, loadEntities, loadEntitiesTail, type EntityBundle } from '../hooks/useEntities';
import { parseEntityId } from '../lib/entity/key';
import { makerHref } from '../lib/entity/retired';
import { cameBack } from '../lib/use-back-scroll';
import {
  useMakersView, viewSearch, DEFAULT_COLS, COMPARE_MAX, COL_KEYS, LOT_ORDERS,
  type SortKey, type LiveSort, type RowsBy, type LotOrder, type ViewBody, type MakersView,
} from '../lib/entity/view-state';
import { buildRow, sortRows, searchRow, flaggedRow, followedRow, needleOf, lotMatches, gradePlusOf, fmtPct, NO_MOVERS, type Row } from '../lib/entity/ledger';
import EntityRow, { COLS, colSpec, gridTemplateOf } from '../components/entity/EntityRow';
import CompareTray from '../components/entity/CompareTray';
import { toast } from '../components/Toast';
import './makers.css';

/**
 * Makers — THE LEDGER (makers overhaul P2, Oct 10 2026). The first screen is
 * the ledger: one compact header line (the counts and the one verified read)
 * over one search that finds names AND lots, the quick lenses, and the rows.
 *
 *   - Every row is one EntityRow (app/components/entity), every kind the same
 *     shape (app/lib/entity/ledger buildRow) — a maker, a player, a Pokémon,
 *     a film, a set, a clean sub-category, a market's remainder.
 *   - The body is the NAMES (entity rows) or the LOTS (the live lots the
 *     filters + search match, in the shared LotBrowser's rows). The
 *     lot-centric lenses — Closing tonight, Flagged, New since last visit —
 *     open the lots; a search offers its matching lots as the first row.
 *   - Every control lives in the URL (app/lib/entity/view-state), compare
 *     and the body included.
 *   - Rows page 40 at a time per group; sold-only names (the entities file's
 *     main + tail tiers) join the live ones.
 */

/** rows per group before "Show more" */
const NO_NAV_COUNTS: Record<string, number> = {};
/* (Nov 30) the every-market roster is a directory: each market's top five, then
   "Show all"; one market on its own opens thirty */
const CAP_ONE = 30;
const CAP_ALL = 5;
const CAP_STEP = 40;
const NO_CAPS: Partial<Record<Market, number>> = {};
const SCROLL_KEY = 'mk-scroll:';
/** (Nov 30, the flows) the groups a reader opened ("Show all") — kept per tab
 *  and per roster path, so Back from a name lands on the same open lists */
const CAPS_KEY = 'mk-caps:';

const SORTS: { k: SortKey; label: string; note: string }[] = [
  { k: 'matters', label: 'Matters', note: 'What matters most: the summed priority of each row\'s three most important live lots — size, measured edge, bids, closing time' },
  { k: 'live', label: 'Live', note: 'Live lots passing the filters' },
  { k: 'flags', label: 'Flags', note: 'Live lots priced below their comparables' },
  { k: 'movers', label: 'Movers', note: 'The clearest year-over-year moves, either way: ranked by the move the 90% interval guarantees (its bound nearest no change), then reads flat within their band' },
  { k: 'median', label: 'Median', note: 'Median sale, trailing 12 months (thin rows last)' },
  { k: 'sold12', label: 'Sold 12 mo', note: 'Sales tracked in the last 12 months' },
  { k: 'name', label: 'A–Z', note: 'Alphabetical' },
];
/** the order, in the words the one Sort control prints */
const SORT_SAY: Record<SortKey, string> = {
  matters: 'What matters', live: 'Most live', flags: 'Most flagged', movers: 'Biggest movers',
  median: 'Typical sale', sold12: 'Most sold', name: 'A to Z',
};
/** (r8) why Pop Culture and Science have no Movers (app/lib/entity/ledger NO_MOVERS) */
const MOVERS_NOTE = 'Pop Culture and Science have no Movers: their pieces are one of a kind, so almost nothing sells twice to compare like for like, and a median of whatever sold moves with the mix, not with prices. Their rows keep the Matters order.';
const LOT_ORDER_LABEL: Record<LotOrder, string> = {
  priority: 'What matters', soonest: 'Closing soonest', 'est-desc': 'Highest estimate', 'gap-desc': 'Biggest gap to comps', newest: 'Newest',
};

/** a live lot is one of these entities' (a row id: entity, remainder, category) */
function lotInScope(l: AuctionLot, ids: ReadonlySet<string>): boolean {
  const id = entityIdOf(l);
  if (id && ids.has(id)) return true;
  if (id && ids.has(nameBucketOf(id, l))) return true;
  return ids.has(catIdOf(l));
}

/** rows keep their identity while their bundle and live entry do — the
 *  React.memo on EntityRow then holds across a filter re-cut */
function useRowCache(dossiers: ReadonlySet<string>) {
  const cache = useRef(new Map<string, { b: EntityBundle; live: LiveEntry | undefined; d: ReadonlySet<string>; row: Row }>());
  return useCallback((id: string, b: EntityBundle, live: LiveEntry | undefined): Row => {
    const hit = cache.current.get(id);
    if (hit && hit.b === b && hit.live === live && hit.d === dossiers) return hit.row;
    const row = buildRow(id, b, live, dossiers);
    cache.current.set(id, { b, live, d: dossiers, row });
    return row;
  }, [dossiers]);
}

/** compare picks from another market than the one on screen: their own
 *  market's entities file (main, then the tail for a sold-only pick) — the
 *  same summary that market's ledger prints, never an adapter stand-in */
function useForeignPicks(ids: readonly string[], active: Market): Map<string, EntityBundle> {
  const [got, setGot] = useState<Map<string, EntityBundle>>(() => new Map());
  const want = useMemo(() => (active === 'all' ? [] : ids.filter(id => {
    const m = parseEntityId(id)?.market;
    return !!m && m !== active;
  })), [ids, active]);
  const key = want.join(',');
  useEffect(() => {
    if (!want.length) return;
    let on = true;
    (async () => {
      const out = new Map<string, EntityBundle>();
      for (const id of want) {
        const m = parseEntityId(id)!.market;
        let f = await loadEntities(m);
        let s = f?.entities.find(e => e.id === id);
        if (!s && f?.tailN) { f = await loadEntitiesTail(m); s = f?.entities.find(e => e.id === id); }
        if (s) out.set(id, { s, detail: null, sparkQ: f?.sparkQ ?? null });
      }
      if (on) setGot(out);
    })();
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return got;
}

/** the roster's rows while they load: the same cards, plates and line heights
 *  the names land in, so nothing moves when they do */
function RosterSkeleton({ groups = 2, rows = 5, solo = false }: { groups?: number; rows?: number; solo?: boolean }) {
  return (
    <div className="mk-skel" role="status" aria-label="Loading the names">
      {Array.from({ length: groups }, (_, g) => (
        <div key={g} className="mk-group" aria-hidden>
          <div className="mk-skel-head" data-solo={solo || undefined}>
            <span className="lx-skel mk-skel-mark" />
            <span className="lx-skel mk-skel-name" />
          </div>
          <div className="mk-list">
            {Array.from({ length: rows }, (_, i) => (
              <div key={i} className="mk-item">
                <div className="mk-skel-row">
                  <span className="mk-mono lx-skel" />
                  <span className="mk-skel-id">
                    <span className="lx-skel mk-skel-l1" style={{ width: `${46 + ((i * 17 + g * 11) % 30)}%` }} />
                    <span className="lx-skel mk-skel-l2" />
                  </span>
                  <span className="lx-skel mk-skel-fig" />
                </div>
              </div>
            ))}
            {!solo && <div className="mk-more mk-skel-more"><span className="lx-skel" /></div>}
          </div>
        </div>
      ))}
    </div>
  );
}

/** the whole first screen while the book loads: the real market keys and the
 *  real title (both known at once), the bar and the rows as quiet blocks */
function RosterBoot({ title, solo }: { title: string; solo: boolean }) {
  return (
    <div className="mk-boot">
      <section className="rail mk-top">
        <div className="mk-switch"><MarketSwitch compact /></div>
        <header className="mk-head">
          <h1 className="lx-h2 mk-h1">{title}</h1>
          <p className="mk-read" aria-hidden><span className="lx-skel mk-pend mk-pend-read" /></p>
        </header>
      </section>
      <div className="mk-bar-wrap mk-bar-skel" aria-hidden>
        <div className="rail mk-bar">
          <span className="lx-skel mk-skel-search" />
          <span className="lx-skel mk-skel-seg" />
          <span className="lx-skel mk-skel-pill" />
          <span className="mk-bar-rule" />
          <span className="lx-skel mk-skel-sort" />
        </div>
      </div>
      {/* the one row of lenses a wide screen always shows */}
      <div className="rail mk-filters mk-filters-skel" aria-hidden>
        {[104, 132, 104, 84, 96, 138, 104].map((w, i) => <span key={i} className="lx-skel mk-skel-lens" style={{ width: w }} />)}
      </div>
      <section className="rail mk-body-room">
        <span className="lx-skel mk-skel-legend" aria-hidden />
        <RosterSkeleton groups={solo ? 1 : 3} rows={solo ? 8 : 5} solo={solo} />
      </section>
    </div>
  );
}

export default function MakersPage() {
  return <MakersLedger />;
}

function MakersLedger() {
  // (perf W13) the maker rows paint from the roster's first-screen slice —
  // every live lot of every maker-market maker (app/lib/first-screen), so a
  // maker row's live, flags and order are the book's own — then the whole
  // book replaces it. On the total market the collection rows (players,
  // Pokémon, films …) and every count over the whole book wait (`partial`).
  const fsKey = fsKeyOf(usePathname());
  // (W27) the build's first paint renders this ledger per step from a pinned
  // snapshot of the same slice (components/FirstPaint) — never a fetch
  const snap = useFirstPaint();
  const live = useRayDataFirst(snap ? null : fsKey);
  const ray = snap ? snap.ray : live;
  const { allLots: bookLots, lastCrawl, loading, demand, partial } = ray;
  // a lot past its close day is in no live row, count or filter here (components/entity/open-now)
  const allLots = useMemo(() => withoutPastClose(bookLots), [bookLots]);
  const loadError = ray.error;
  // the first-paint copy already on screen is replaced in place, resolved
  const fpShown = useFirstPaintShown(fsKey);
  const fromCache = ray.fromCache || fpShown;
  const { market } = useMarket();
  const activeKey = MARKETS.find(m => m.key === market)?.live ? market : 'all';
  const activeLabel = activeKey === 'all' ? 'full' : activeKey === 'tcg' ? 'TCG' : MARKETS.find(m => m.key === activeKey)!.label.toLowerCase();
  const { savedIds, isSaved, toggle: toggleSave } = useSavedLots();
  // the nav's per-maker live counts read the whole book: none while partial
  const upcomingCounts = useMemo(() => (partial ? NO_NAV_COUNTS : getUpcomingCounts(allLots)), [allLots, partial]);

  // ── THE VIEW — one URL codec (app/lib/entity/view-state) ──
  const [view, setView, hydrated] = useMakersView(activeKey);
  const { q, on: fLive, vi: fVerified, fl: fFlagged, fw: fFollowing, sort, cols, open, spk: sportPick, by: rowsBy, cmp: compare, vw, lk, lo, triage } = view;
  const search = useMemo(() => viewSearch(view), [view]);

  // follows ride the saved-search plumbing (FollowButton's exact semantics)
  const { searches } = useSavedSearches();
  const { follows: allFollows, toggle: toggleCatFollow } = useFollows();
  const followedSet = useMemo(() => {
    const s = new Set<string>();
    for (const sr of searches) {
      const p = (sr.query as { player?: string }).player;
      if (p) s.add(p);
    }
    // the reader's follows — signed out too (useFollows keeps them on this
    // device): makers/players by slug, sub-categories as their cs: row key
    for (const f of allFollows) {
      if (f.kind === 'maker') s.add(f.key);
      else if (f.kind === 'cat' && f.key.includes(':')) s.add(`cs:${f.key}`);
      // (r7) a followed Pokémon / film / mission / set: its row key IS its entity id
      else if (f.kind === 'entity') s.add(f.key);
    }
    return s;
  }, [searches, allFollows]);
  // THE FOLLOWING LENS reads entities, not houses: a followed maker / player
  // (1), sub-category (0.8) or whole category (0.6) — app/lib/follows
  // affinityOf; a followed house is a feed preference, not a name on this page
  const entityFollows = useMemo(() => allFollows.filter(f => f.kind !== 'house'), [allFollows]);
  const followsOn = entityFollows.length > 0;
  const lotFollowed = useCallback((l: AuctionLot) => affinityOf(l, entityFollows) > 0, [entityFollows]);
  // the Following chip's count on the names body: the names followed (a
  // followed category is a lens on lots, not a name)
  const followedNames = useMemo(() => entityFollows.filter(f => f.kind === 'maker' || f.kind === 'entity').length || entityFollows.length, [entityFollows]);

  const [capState, setCapState] = useState<{ k: string; caps: Partial<Record<Market, number>> }>({ k: '', caps: {} });
  const prevVisitDay = useLastVisit();
  const baselines = useHouseBaselines(ray);
  const setTriage = useCallback((next: TriageFilters | ((prev: TriageFilters) => TriageFilters)) =>
    setView(v => ({ triage: typeof next === 'function' ? next(v.triage) : next })), [setView]);
  // sub-categories are market-scoped: drop them on a real market flip (never on mount)
  const triageMarket = useRef(activeKey);
  useEffect(() => {
    if (triageMarket.current === activeKey) return;
    triageMarket.current = activeKey;
    setView(v => ({ triage: v.triage.cat || v.triage.sub ? { ...v.triage, cat: null, sub: null } : v.triage, spk: null, lk: [] }));
  }, [activeKey, setView]);
  const [showDisplay, setShowDisplay] = useState(false);
  const displayBtn = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!showDisplay) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setShowDisplay(false);
      displayBtn.current?.focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [showDisplay]);
  // a phone row goes whole to its page, so picking names to compare is a mode
  // there: "Compare" puts a + on every row (a desk row carries its own button)
  const [picking, setPicking] = useState(false);
  // phone: the order, the row filters and the live-lot lenses fold behind one "Filter" control
  // (null = not yet touched: it opens by itself when a link lands with a filter on)
  const [foldTouched, setFoldOpen] = useState<boolean | null>(null);
  const deepLinked = useRef(false);
  const deepChecked = useRef(false);
  useEffect(() => {
    if (!hydrated || deepChecked.current) return;
    deepChecked.current = true;
    if (open) deepLinked.current = true;
  }, [hydrated, open]);
  const searchRef = useRef<HTMLInputElement | null>(null);

  // ── THE LIVE BOOK — the DEFERRED filters: a chip press repaints the chip
  // at once and the ledger re-cuts right behind it ──
  const dTriage = useDeferredValue(triage);
  const dSport = useDeferredValue(sportPick);
  const dQ = useDeferredValue(q);
  const dFl = useDeferredValue(fFlagged);
  const words = useMemo(() => needleOf(dQ), [dQ]);
  const collection = activeKey === 'all' || SUBJECT_MARKETS.has(activeKey);
  const wantSubs = rowsBy === 'cat' && collection;
  // (r7, QA2 D4) a compare pick from a collection market (a player, a
  // Pokémon, a sub) needs its live bucket on a maker tab too — without it
  // Jordan / Charizard read "Live —" on Art and the tray's lots shrink
  const pickNames = compare.some(id => /^(pl|sj|st|~):/.test(id));
  const pickCats = compare.some(id => id.startsWith('cs:'));
  const pool = useLivePool(allLots, activeKey, dTriage, {
    sport: dSport, prevVisitDay, baselines,
    names: collection || pickNames, cats: wantSubs || pickCats,
  });
  // the sold-only tail: a search (any name lectr tracks), or an order that
  // reads sold history
  // (r7) or a "Show more" that pages past the main tier's names
  const [tailAsk, setTailAsk] = useState(false);
  const wantTail = tailAsk || words.length > 0 || sort === 'median' || sort === 'movers' || sort === 'sold12' || sort === 'name';
  const entities = useEntities(activeKey, {
    namesAll: pool.namesAll, subs: wantSubs, sport: dSport,
    players: rowsBy === 'name' && (activeKey === 'all' || activeKey === 'sports'),
    tail: wantTail,
    // (W27) while the page holds its first-screen slice, the total market's
    // maker rows read the makers-only entities slice
    first: partial,
  });
  const shownBy: RowsBy = rowsBy === 'cat' && !entities.subsReady ? 'name' : rowsBy;
  // a maker market's slice IS its whole live book (every count exact); the
  // total market's is not: there the first screen is the default ledger only
  // (a search, a lens, the lots body, a tray wait for the book)
  // (W27) …and the names wait for the whole entities file, not only the book
  const countsPending = (partial || !entities.fileFull) && activeKey === 'all';
  const fsDefault = vw === 'names' && !q && !fLive && !fVerified && !fFlagged && !fFollowing
    && !sportPick && compare.length === 0 && sort === 'matters' && !isTriageActive(triage);
  const booting = loading || entities.source === 'pending' || (countsPending && !fsDefault);
  const filtersOn = isTriageActive(dTriage) || !!dSport;

  // ── THE ROWS — one row-model path for every kind ──
  const rowOf = useRowCache(entities.dossiers);
  const makerRows = useMemo<Row[]>(() => ARTISTS.map(a => {
    const id = makerId(a.slug);
    return rowOf(id, entities.makers.get(id)!, pool.byMaker.get(id));
  }), [entities.makers, pool.byMaker, rowOf]);
  const liveOnlySubs = useMemo(() => {
    const m = new Map<string, EntityBundle>();
    for (const c of COLLECTION_CATS) for (const sub of SUBS[c.cat]) {
      const label = c.prefix && !(c.cat === 'tcg' && sub.key === 'other-tcg') ? `${c.prefix} · ${sub.label}` : sub.label;
      m.set(subId(c.cat, sub.key), subBundle(c.cat, sub.key, label, c.market, null, dSport));
    }
    return m;
  }, [dSport]);
  const subRows = useMemo<Row[]>(() => {
    if (shownBy !== 'cat') return [];
    const out: Row[] = [];
    for (const c of COLLECTION_CATS) {
      for (const sub of SUBS[c.cat]) {
        const id = subId(c.cat, sub.key);
        const b = entities.subs.get(id);
        const live = pool.byCat.get(id);
        if (!b?.s.sold && !b?.detail && !live) continue;
        out.push(rowOf(id, b ?? liveOnlySubs.get(id)!, live));
      }
    }
    return out;
  }, [shownBy, entities.subs, pool.byCat, liveOnlySubs, rowOf]);
  // By name: every live subject (passing the filters), plus — with no live
  // filter on — the sold-only names the entities file tracks
  const subjectRows = useMemo<Row[]>(() => {
    if (shownBy !== 'name' || !collection) return [];
    const out: Row[] = [];
    pool.byName.forEach((live, id) => {
      const b = entities.names.get(id);
      if (b) out.push(rowOf(id, b, live));
    });
    if (!filtersOn && entities.file) {
      entities.file.forEach((b, id) => {
        if (pool.byName.has(id) || !COLLECTION_MARKETS.has(b.s.market)) return;
        const k = b.s.kind;
        if (k !== 'player' && k !== 'subject' && k !== 'set') return;
        out.push(rowOf(id, b, undefined));
      });
    }
    return out;
  }, [shownBy, collection, pool.byName, entities.names, entities.file, filtersOn, rowOf]);

  const rows = useMemo<Row[]>(() => {
    const coll = shownBy === 'name' ? subjectRows : subRows;
    return [...makerRows.filter(r => !COLLECTION_MARKETS.has(r.market)), ...coll];
  }, [makerRows, subRows, subjectRows, shownBy]);
  const rowById = useMemo(() => {
    const m = new Map<string, Row>();
    for (const r of makerRows) m.set(r.id, r);
    for (const r of rows) m.set(r.id, r);
    return m;
  }, [makerRows, rows]);
  const rowByIdRef = useRef(rowById);
  useEffect(() => { rowByIdRef.current = rowById; }, [rowById]);
  const inMarket = useCallback((r: Row) => activeKey === 'all' || r.market === activeKey, [activeKey]);

  // ── THE VISIBLE LEDGER — search (names AND lots), lenses, chips, order ──
  const visible = useMemo(() => {
    const out: Row[] = [];
    for (const r0 of rows) {
      if (!inMarket(r0)) continue;
      let r = searchRow(r0, words);
      if (!r) continue;
      if (dFl) { r = flaggedRow(r); if (!r) continue; }
      if (fLive && r.live === 0) continue;
      if (fVerified && !r.verified) continue;
      // a filtered book shows only the rows with a live lot passing it
      if (filtersOn && r.live === 0) continue;
      // a followed name whole — or a name narrowed to its live lots in a
      // followed category
      if (fFollowing) { r = followedRow(r, !!r.follow && followedSet.has(r.follow), lotFollowed); if (!r) continue; }
      out.push(r);
    }
    return sortRows(out, sort);
  }, [rows, inMarket, words, dFl, fLive, fVerified, filtersOn, fFollowing, followedSet, lotFollowed, sort]);

  // (r7, QA2 Q5/Q6) ONE name count: the names lectr tracks in a market are
  // the main tier's rows plus the sold-only tail's — counted from the file's
  // own per-market tally until the tail joins (a search, a sold-history
  // order, a Show more past the main tier), so no count jumps on a keystroke
  // and Total's group heads read what the market tabs read. Only where the
  // sold-only names would show: By name, a collection book, no filter.
  const tailOpen = shownBy === 'name' && collection && !filtersOn;
  const tailListed = tailOpen && words.length === 0 && !dFl && !fLive && !fVerified && !fFollowing;
  const tailOf = useCallback((m: string) => entities.tailBy?.[m] ?? 0, [entities.tailBy]);
  const cutKey = JSON.stringify([dTriage, dSport, dQ, dFl, sort, shownBy, activeKey, fLive, fVerified, fFollowing]);
  const caps = capState.k === cutKey ? capState.caps : NO_CAPS;
  const showMore = (m: Market, tailToo: boolean) => {
    if (tailToo) setTailAsk(true);
    setCapState(st => {
    const cur = st.k === cutKey ? st.caps : {};
    const next = { k: cutKey, caps: { ...cur, [m]: (cur[m] ?? (activeKey === 'all' ? CAP_ALL : CAP_ONE)) + CAP_STEP } };
    try { sessionStorage.setItem(CAPS_KEY + window.location.pathname, JSON.stringify({ ...next, tail: tailAsk || tailToo })); } catch { /* ignore */ }
    return next;
    });
  };
  // Back to the roster: the lists the reader had opened are open again (the
  // stored cut must be the cut on screen — a different search starts folded)
  const capsRead = useRef(false);
  useEffect(() => {
    if (!hydrated || capsRead.current) return;
    capsRead.current = true;
    try {
      const raw = sessionStorage.getItem(CAPS_KEY + window.location.pathname);
      const got = raw ? JSON.parse(raw) as { k?: string; caps?: Partial<Record<Market, number>>; tail?: boolean } : null;
      if (got && typeof got.k === 'string' && got.caps && typeof got.caps === 'object') {
        setCapState({ k: got.k, caps: got.caps });
        if (got.tail) setTailAsk(true);
      }
    } catch { /* ignore */ }
  }, [hydrated]);

  const soldMaxBy = useMemo(() => {
    const m = new Map<Market, number>();
    for (const r of rows) m.set(r.market, Math.max(m.get(r.market) ?? 1, r.sold ?? 0));
    return m;
  }, [rows]);

  // the quarter in progress, as the demand series keys it ("2026 Q4")
  const curQuarter = useMemo(() => { const t = localToday(); return `${t.slice(0, 4)} Q${Math.ceil(Number(t.slice(5, 7)) / 3)}`; }, []);
  const groups = useMemo(() =>
    MARKETS
      .filter(m => m.key !== 'all' && (activeKey === 'all' || m.key === activeKey))
      .map(m => {
        const g = visible.filter(r => r.market === m.key);
        const cap = caps[m.key] ?? (activeKey === 'all' ? CAP_ALL : CAP_ONE);
        const named = g.filter(r => r.kind !== 'rest');
        const tailN = tailListed ? tailOf(m.key) : 0;
        const namedN = named.length + tailN;
        let shown = g, more = 0;
        if (namedN > cap) {
          if (named.length > cap) shown = [...named.slice(0, cap), ...g.filter(r => r.kind === 'rest')];
          more = namedN - Math.min(cap, named.length);
        }
        const live = g.reduce((s, r) => s + r.live, 0);
        const flags = g.reduce((s, r) => s + r.flags, 0);
        // (P3) the newest COMPLETE quarter's read — never the quarter in
        // progress (a 10-day-old Q4 printed Pop Culture −20% while Q3 read +8%)
        const ds = demand?.[m.key] || [];
        let dp: (typeof ds)[number] | null = null;
        for (let i = ds.length - 1; i >= 0; i--) if (ds[i].date < curQuarter) { dp = ds[i]; break; }
        return {
          key: m.key as Market, label: m.label, rows: g, named: namedN, shown, more, moreInTail: tailN > 0 && named.length - Math.min(cap, named.length) < CAP_STEP, live, flags,
          soldMax: soldMaxBy.get(m.key as Market) ?? 1,
          demandNow: dp ? dp.value : null,
          demandQ: dp ? dp.date : null,
        };
      })
      .filter(g => g.rows.length > 0),
    [visible, soldMaxBy, activeKey, demand, caps, curQuarter, tailListed, tailOf]);

  // ── THE LOTS — the market's live book under the same filters + search ──
  const lkSet = useMemo(() => new Set(lk), [lk]);
  const lotsBase = useMemo<AuctionLot[]>(() => {
    const base = lkSet.size ? pool.all.filter(l => lotInScope(l, lkSet)) : pool.marketPool;
    return words.length ? base.filter(l => lotMatches(l, words)) : base;
  }, [lkSet, pool.all, pool.marketPool, words]);
  // the Following lens narrows the lots to what the reader follows
  const lotsPool = useMemo<AuctionLot[]>(() => (fFollowing ? lotsBase.filter(lotFollowed) : lotsBase),
    [lotsBase, fFollowing, lotFollowed]);
  // the lens's own count: the lots it would show under every other filter
  const followCount = useMemo(() => {
    if (!followsOn) return 0;
    const o = { today: localToday(), prevVisitDay, baselines };
    let n = 0;
    for (const l of lotsBase) {
      if (!lotFollowed(l)) continue;
      if (dFl && !isFlagged(l)) continue;
      if (!passesTriage(l, dTriage, o)) continue;
      n++;
    }
    return n;
  }, [followsOn, lotsBase, lotFollowed, dFl, dTriage, prevVisitDay, baselines]);
  // the counts the body switch, the lenses and the search row print — the
  // same predicates LotBrowser's pass applies (triage, flagged), so a count
  // is exactly the list it opens
  // per-lot lens bits, once per pool (never per chip click)
  const lensBits = useMemo(() => {
    const o = { today: localToday(), prevVisitDay, baselines };
    const tonight = new Uint8Array(lotsPool.length), fresh = new Uint8Array(lotsPool.length), flag = new Uint8Array(lotsPool.length);
    lotsPool.forEach((l, i) => {
      tonight[i] = passesTriage(l, { ...TRIAGE_DEFAULTS, win: 'today' }, o) ? 1 : 0;
      fresh[i] = passesTriage(l, { ...TRIAGE_DEFAULTS, newOnly: true }, o) ? 1 : 0;
      flag[i] = isFlagged(l) ? 1 : 0;
    });
    return { tonight, fresh, flag };
  }, [lotsPool, prevVisitDay, baselines]);
  const lensCounts = useMemo(() => {
    const o = { today: localToday(), prevVisitDay, baselines };
    const tri = { ...dTriage, win: null, newOnly: false };
    const triOn = isTriageActive(tri);
    const win = dTriage.win;
    let shown = 0, tonight = 0, flagged = 0, fresh = 0;
    for (let i = 0; i < lotsPool.length; i++) {
      const l = lotsPool[i];
      if (triOn && !passesTriage(l, tri, o)) continue;
      const fl = lensBits.flag[i] === 1, t = lensBits.tonight[i] === 1, n = lensBits.fresh[i] === 1;
      const winOk = !win || (win === 'today' ? t : passesTriage(l, { ...TRIAGE_DEFAULTS, win }, o));
      const newOk = !dTriage.newOnly || n;
      if (t && newOk && (!dFl || fl)) tonight++;
      if (fl && winOk && newOk) flagged++;
      if (n && winOk && (!dFl || fl)) fresh++;
      if (winOk && newOk && (!dFl || fl)) shown++;
    }
    return { shown, tonight, flagged, fresh };
  }, [lotsPool, lensBits, dTriage, dFl, prevVisitDay, baselines]);
  // the search row's count: the whole market (never the lk scope)
  const searchLots = useMemo(() => {
    if (!words.length) return 0;
    const today = localToday();
    let n = 0;
    for (const l of pool.marketPool) {
      if (lotMatches(l, words) && passesTriage(l, dTriage, { today, prevVisitDay, baselines }) && (!dFl || isFlagged(l))) n++;
    }
    return n;
  }, [words, pool.marketPool, dTriage, dFl, prevVisitDay, baselines]);
  // a grade search is EXACT ("PSA 7" = 7 only): when its "and up" form finds
  // more live lots, the search row offers it in one line (QA S1)
  const gradePlus = useMemo(() => {
    const g = gradePlusOf(words);
    if (!g) return null;
    const today = localToday();
    let n = 0;
    for (const l of pool.marketPool) {
      if (lotMatches(l, g.plus) && passesTriage(l, dTriage, { today, prevVisitDay, baselines }) && (!dFl || isFlagged(l))) n++;
    }
    if (n <= searchLots) return null;
    return { label: g.label, n, q: g.q(q) };
  }, [words, q, pool.marketPool, dTriage, dFl, prevVisitDay, baselines, searchLots]);

  const tailIn = useCallback((on: boolean) => {
    if (!on) return 0;
    let n = 0;
    for (const m of MARKETS) if (m.key !== 'all' && (activeKey === 'all' || m.key === activeKey)) n += tailOf(m.key);
    return n;
  }, [activeKey, tailOf]);
  const rosterTotal = useMemo(() => rows.filter(r => inMarket(r) && r.kind !== 'rest').length + tailIn(tailOpen), [rows, inMarket, tailIn, tailOpen]);
  const shownTotal = useMemo(() => visible.filter(r => r.kind !== 'rest').length + tailIn(tailListed), [visible, tailIn, tailListed]);
  const marketLiveAll = pool.marketAll;
  const totalLive = useMemo(() => {
    if (!filtersOn) return marketLiveAll.length;
    let n = 0;
    for (const g of groups) n += g.live;
    return n;
  }, [filtersOn, marketLiveAll, groups]);
  const totalFlags = useMemo(() => marketLiveAll.reduce((n, l) => n + (isFlagged(l) ? 1 : 0), 0), [marketLiveAll]);

  // ── THE VERIFIED READ — the strongest CI-verified move published on this
  // book (the same verifiedMovers the rows print; dir = the real sign) ──
  const topVerified = useMemo(() => {
    let best: Row | null = null;
    for (const r of makerRows) {
      if (!r.verified || !(activeKey === 'all' || r.market === activeKey)) continue;
      if (!best || Math.abs(r.verified.changePct) > Math.abs(best.verified!.changePct)) best = r;
    }
    return best;
  }, [makerRows, activeKey]);

  // ── stable callbacks for the memoized rows ──
  const onToggleOpen = useCallback((id: string) => setView(v => ({ open: v.open === id ? null : id })), [setView]);
  const cmpRef = useRef(compare);
  useEffect(() => { cmpRef.current = compare; }, [compare]);
  const onToggleCompare = useCallback((id: string) => {
    // a fifth name: say so, and say what to do (never a button that does nothing)
    if (!cmpRef.current.includes(id) && cmpRef.current.length >= COMPARE_MAX) {
      toast('Compare holds four. Remove one first.');
      return;
    }
    setView(v => ({ cmp: v.cmp.includes(id) ? v.cmp.filter(s => s !== id) : v.cmp.length >= COMPARE_MAX ? v.cmp : [...v.cmp, id] }));
  }, [setView]);
  const followedRef = useRef(followedSet);
  useEffect(() => { followedRef.current = followedSet; }, [followedSet]);
  const onLiveSort = useCallback((ls: LiveSort) => setView({ ls }), [setView]);
  const onToggleFollow = useCallback((key: string, label: string) => {
    // the answer, at once, with the next step (the same words FollowButton says)
    if (followedRef.current.has(key)) toast(`Stopped following ${label}`); else toast(`Following ${label}`, '/profile', 'See your desk');
    const sp = subPartsOf(key);
    if (sp) { void toggleCatFollow(catFollow(sp.cat as CatKey, sp.sub)); return; }
    // (r7) a subject / set row follows its entity id — signed out too (useFollows)
    if (isEntityFollowKey(key)) { void toggleCatFollow(entityFollow(key, label)); return; }
    // (Oct 11) a maker / player too: on the device signed out, the account's
    // { player } row signed in — useFollows carries one into the other
    void toggleCatFollow(makerFollow(key, label));
  }, [toggleCatFollow]);
  const listTop = useRef<HTMLDivElement | null>(null);
  const toBody = useCallback(() => {
    // the body swaps under the reader: bring its top under the sticky bar
    requestAnimationFrame(() => {
      const el = listTop.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top;
      if (top < 0) window.scrollTo({ top: window.scrollY + top - 140, behavior: 'instant' as ScrollBehavior });
    });
  }, []);
  const onSeeLots = useCallback((id: string) => { setView({ vw: 'lots', lk: [id] }); toBody(); }, [setView, toBody]);
  const onSeeLotsMany = useCallback((ids: string[]) => { setView({ vw: 'lots', lk: ids }); toBody(); }, [setView, toBody]);
  const setBody = useCallback((b: ViewBody) => { setView({ vw: b, lk: [] }); toBody(); }, [setView, toBody]);
  // a lot-centric lens turned ON opens the lots
  const lens = useCallback((patch: (v: MakersView) => Partial<MakersView>, turningOn: boolean) => {
    setView(v => ({ ...patch(v), ...(turningOn ? { vw: 'lots' as ViewBody } : {}) }));
  }, [setView]);

  // deep link ?open= — land on the dossier once the ledger has painted
  useEffect(() => {
    if (booting || !deepLinked.current || !open) return;
    deepLinked.current = false;
    let saved: number | null = null;
    try {
      const v = sessionStorage.getItem(SCROLL_KEY + window.location.pathname + window.location.search);
      if (v != null && Number.isFinite(Number(v))) saved = Number(v);
    } catch { /* ignore */ }
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (saved != null) window.scrollTo({ top: saved, behavior: 'instant' as ScrollBehavior });
      else document.querySelector(`[data-mk-flip="${CSS.escape(open)}"]`)?.scrollIntoView({ behavior: 'instant' as ScrollBehavior, block: 'center' });
    }));
    // (r7, QA2 Q14) the open dossier and the rows above it still settle
    // (its detail bucket, faces, the sold-only tail) — land again a beat
    // later unless the reader has moved (use-back-scroll's pattern)
    if (saved == null) return;
    const y = saved;
    const go = () => { if (Math.abs(window.scrollY - y) > 40) window.scrollTo({ top: y, behavior: 'instant' as ScrollBehavior }); };
    const timers = [window.setTimeout(go, 350), window.setTimeout(go, 900), window.setTimeout(go, 1600)];
    const stop = () => timers.forEach(t => window.clearTimeout(t));
    window.addEventListener('wheel', stop, { once: true, passive: true });
    window.addEventListener('touchstart', stop, { once: true, passive: true });
    window.addEventListener('keydown', stop, { once: true });
    return () => { stop(); window.removeEventListener('wheel', stop); window.removeEventListener('touchstart', stop); window.removeEventListener('keydown', stop); };
  }, [booting, open]);
  // Back to the roster (no dossier open): the same scroll, held while the
  // rows above settle, until the reader moves
  const backDone = useRef(false);
  useEffect(() => {
    if (booting || !hydrated || backDone.current) return;
    backDone.current = true;
    if (open || !cameBack()) return;
    let y: number | null = null;
    try {
      const v = sessionStorage.getItem(SCROLL_KEY + window.location.pathname + window.location.search);
      if (v != null && Number.isFinite(Number(v))) y = Number(v);
    } catch { /* ignore */ }
    if (y == null || y < 40) return;
    const top = y;
    const go = () => { if (Math.abs(window.scrollY - top) > 24) window.scrollTo({ top, behavior: 'instant' as ScrollBehavior }); };
    requestAnimationFrame(() => requestAnimationFrame(go));
    const timers = [120, 350, 900, 1600, 2600].map(ms => window.setTimeout(go, ms));
    const stop = () => timers.forEach(t => window.clearTimeout(t));
    window.addEventListener('wheel', stop, { once: true, passive: true });
    window.addEventListener('touchstart', stop, { once: true, passive: true });
    window.addEventListener('keydown', stop, { once: true });
    // (no cleanup on re-render: the timers are short and stop on the first input)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [booting, hydrated]);
  useEffect(() => {
    const save = () => {
      try { sessionStorage.setItem(SCROLL_KEY + window.location.pathname + window.location.search, String(Math.round(window.scrollY))); } catch { /* ignore */ }
    };
    const onClick = (e: MouseEvent) => { if ((e.target as HTMLElement | null)?.closest?.('a[href]')) save(); };
    document.addEventListener('click', onClick, true);
    window.addEventListener('pagehide', save);
    return () => { document.removeEventListener('click', onClick, true); window.removeEventListener('pagehide', save); };
  }, []);

  // ── INPUT CRAFT — '/', j/k, c (compare), f (follow) ──
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      if (t?.closest('[role="dialog"],[role="listbox"],[role="menu"]')) return;
      if (document.querySelector('.ray-ck-overlay, .ray-maker-sheet')) return;
      if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'c' || e.key === 'f') {
        const id = (document.activeElement as HTMLElement | null)?.dataset?.slug;
        const row = id ? rowByIdRef.current.get(id) : undefined;
        if (!row) return;
        if (e.key === 'c') {
          if (!row.canCompare) return;
          e.preventDefault();
          onToggleCompare(row.id);
        } else {
          if (!row.follow) return;
          e.preventDefault();
          onToggleFollow(row.follow, row.label);
        }
        return;
      }
      if (e.key !== 'j' && e.key !== 'k') return;
      const rowEls = Array.from(document.querySelectorAll<HTMLElement>('[data-mk-row]'));
      if (!rowEls.length) return;
      e.preventDefault();
      const cur = rowEls.indexOf(document.activeElement as HTMLElement);
      const next = cur < 0 ? 0 : e.key === 'j' ? Math.min(rowEls.length - 1, cur + 1) : Math.max(0, cur - 1);
      rowEls[next].focus({ preventScroll: true });
      rowEls[next].scrollIntoView({ block: 'nearest', behavior: 'auto' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onToggleCompare, onToggleFollow]);

  // ── FLIP — board-relative, same-id-set only, forced reflow before reset ──
  const listRef = useRef<HTMLDivElement | null>(null);
  const flipPos = useRef<Map<string, number>>(new Map());
  const flipTimers = useRef<number[]>([]);
  const flipKey = vw === 'names' ? groups.map(g => g.shown.map(r => r.id).join(',')).join('|') : '';
  React.useLayoutEffect(() => {
    const board = listRef.current;
    if (!board) { flipPos.current = new Map(); return; }
    const boardTop = board.getBoundingClientRect().top;
    const prev = flipPos.current;
    const next = new Map<string, number>();
    board.querySelectorAll<HTMLElement>('[data-mk-flip]').forEach(el => {
      next.set(el.dataset.mkFlip!, el.getBoundingClientRect().top - boardTop);
    });
    flipTimers.current.forEach(t => window.clearTimeout(t));
    flipTimers.current = [];
    const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduce && prev.size > 0 && next.size === prev.size && next.size <= 120 && Array.from(next.keys()).every(k => prev.has(k))) {
      const moved: HTMLElement[] = [];
      board.querySelectorAll<HTMLElement>('[data-mk-flip]').forEach(el => {
        const delta = (prev.get(el.dataset.mkFlip!) ?? 0) - (next.get(el.dataset.mkFlip!) ?? 0);
        if (Math.abs(delta) > 2) {
          el.style.transform = `translateY(${delta}px)`;
          el.style.transition = 'none';
          moved.push(el);
        }
      });
      if (moved.length) void board.offsetHeight;
      requestAnimationFrame(() => {
        for (const el of moved) {
          el.style.transform = '';
          el.style.transition = 'transform 360ms var(--ease-signature)';
        }
      });
      flipTimers.current.push(window.setTimeout(() => { for (const el of moved) el.style.transition = ''; }, 420));
    }
    flipPos.current = next;
  }, [flipKey]);
  useEffect(() => {
    const t = window.setTimeout(() => {
      const board = listRef.current;
      if (!board) return;
      const boardTop = board.getBoundingClientRect().top;
      const next = new Map<string, number>();
      board.querySelectorAll<HTMLElement>('[data-mk-flip]').forEach(el => next.set(el.dataset.mkFlip!, el.getBoundingClientRect().top - boardTop));
      flipPos.current = next;
    }, 380);
    return () => window.clearTimeout(t);
  }, [open]);

  // the sticky bar's MEASURED height — the group heads stick under it
  const barRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = barRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      document.documentElement.style.setProperty('--mk-bar-h', `${Math.round(el.getBoundingClientRect().height)}px`);
    });
    ro.observe(el);
    return () => { ro.disconnect(); document.documentElement.style.removeProperty('--mk-bar-h'); };
  }, [booting]);

  // sport pills count the market's lots under every other filter
  const sportCounts = useMemo(() => {
    const m = new Map<string, number>();
    if (activeKey !== 'sports') return m;
    const today = localToday();
    for (const l of marketLiveAll) {
      if (!passesTriage(l, dTriage, { today, prevVisitDay, baselines })) continue;
      const sp = taxonOf(l).sport;
      if (sp) m.set(sp, (m.get(sp) || 0) + 1);
    }
    return m;
  }, [activeKey, marketLiveAll, dTriage, prevVisitDay, baselines]);
  const marketCats = useMemo<CatKey[] | undefined>(() => (activeKey === 'all' ? undefined : MARKET_CATS[activeKey]), [activeKey]);
  const nameHead = (m: Market) => shownBy === 'cat' && SUBJECT_MARKETS.has(m) ? 'Category' : NAME_HEAD[m] ?? (MAKER_MARKETS.has(m) ? rosterNoun(m, 1).replace(/^./, c => c.toUpperCase()) : 'Name');
  const namesNoun = activeKey === 'all' ? 'names' : shownBy === 'cat' && SUBJECT_MARKETS.has(activeKey) ? 'categories' : SUBJECT_MARKETS.has(activeKey) ? 'names' : rosterNoun(activeKey, 2);
  const bodyNoun = namesNoun.replace(/^./, c => c.toUpperCase());

  // the compare tray prints every pick that resolves — any kind, any market
  // whose summaries are loaded (a pick from elsewhere waits in the URL)
  const foreign = useForeignPicks(compare, activeKey);
  const picked = useMemo(() => compare.map(id => {
    const live = pool.byMaker.get(id) ?? pool.byName.get(id) ?? pool.byCat.get(id);
    const fb = foreign.get(id);
    if (fb) return rowOf(id, fb, live);
    const m = parseEntityId(id)?.market;
    // another market's pick waits for its own file (never an adapter figure)
    if (activeKey !== 'all' && m && m !== activeKey) return null;
    const hit = rowById.get(id);
    if (hit) return hit;
    const b = entities.makers.get(id) ?? entities.names.get(id) ?? entities.file?.get(id) ?? entities.subs.get(id);
    return b ? rowOf(id, b, live) : null;
  }).filter((r): r is Row => !!r), [compare, rowById, entities, pool, rowOf, foreign, activeKey]);

  // the lots body's LotBrowser filters: the shared triage + flagged + order
  const lotFilters = useMemo<FeedFilters>(() => ({
    ...FEED_DEFAULTS, ...triage, query: '', belowOnly: fFlagged, sort: lo, tab: 'all',
  }), [triage, fFlagged, lo]);
  const onLotFilters = useCallback((next: FeedFilters) => {
    const { win, cat, sub, house, minUsd, maxUsd, newOnly, fx } = next;
    setView({ triage: { win, cat, sub, house, minUsd, maxUsd, newOnly, fx }, fl: next.belowOnly, ...(LOT_ORDERS.includes(next.sort as LotOrder) ? { lo: next.sort as LotOrder } : {}) });
  }, [setView]);
  const scopeLabel = useMemo(() => lk.map(id => rowById.get(id)?.label ?? picked.find(r => r.id === id)?.label ?? id.replace(/^[a-z~]+:/, '')).join(' · '), [lk, rowById, picked]);

  const set = setView;
  // (the order is its own control beside this one: it is not counted here)
  const foldN = (fLive ? 1 : 0) + (fVerified ? 1 : 0) + (fFlagged ? 1 : 0)
    + (isTriageActive(triage) ? 1 : 0) + (sportPick ? 1 : 0) + (rowsBy === 'cat' && collection ? 1 : 0);
  // folded until asked for: its count says what is on (opening by itself pushed the rows a screen down)
  const foldOpen = foldTouched ?? false;
  // a wide screen keeps the one row of lenses in view; the category, sport and
  // refine rows wait behind "Categories" — and show by themselves while one is on
  const deepN = (triage.cat ? 1 : 0) + (triage.sub ? 1 : 0) + triage.fx.length + (sportPick ? 1 : 0);

  const lensLead = (
    <>
      <button type="button" className="ray-toolbar-pill mk-catbtn" data-active={deepN > 0} aria-expanded={foldOpen || deepN > 0}
        title={deepN > 0 ? 'A category filter is on: its row stays open' : 'Narrow the live lots by category, sport, grade and more'}
        onClick={() => { if (deepN === 0) setFoldOpen(!foldOpen); }}>
        Categories{deepN > 0 ? <i>{deepN}</i> : null}
        <svg className="mk-catbtn-caret" width="9" height="9" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M2 3.5l3 3 3-3" /></svg>
      </button>
      <button type="button" className="ray-toolbar-pill" data-active={triage.win === 'today'} aria-pressed={triage.win === 'today'}
        aria-disabled={lensCounts.tonight === 0 && !countsPending && triage.win !== 'today' ? true : undefined}
        title="Lots whose sale closes today, on your calendar"
        onClick={() => lens(v => ({ triage: { ...v.triage, win: v.triage.win === 'today' ? null : 'today' } }), triage.win !== 'today')}>
        Closing tonight <i>{countsPending ? '' : lensCounts.tonight.toLocaleString('en-US')}</i>
      </button>
      <button type="button" className="ray-toolbar-pill" data-active={fFlagged} aria-pressed={fFlagged}
        aria-disabled={lensCounts.flagged === 0 && !countsPending && !fFlagged ? true : undefined}
        title="Live lots the engine prices below their comparables"
        onClick={() => lens(v => ({ fl: !v.fl }), !fFlagged)}>
        Flagged <i>{countsPending ? '' : lensCounts.flagged.toLocaleString('en-US')}</i>
      </button>
      {((lensCounts.fresh > 0 && !countsPending) || triage.newOnly) && (
        <button type="button" className="ray-toolbar-pill" data-active={triage.newOnly} aria-pressed={triage.newOnly}
          onClick={() => lens(v => ({ triage: { ...v.triage, newOnly: !v.triage.newOnly } }), !triage.newOnly)}>
          {prevVisitDay ? 'New since last visit' : 'New today'} <i>{lensCounts.fresh.toLocaleString('en-US')}</i>
        </button>
      )}
      <span className="ray-toolbar-divider" aria-hidden="true" />
    </>
  );

  // phone: the market keys are one swipeable strip — the active key in view
  const switchRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = switchRef.current?.querySelector<HTMLElement>('.ray-rail-cell[data-active="true"]');
    const box = switchRef.current;
    if (!el || !box || box.scrollWidth <= box.clientWidth) return;
    box.scrollLeft = Math.max(0, el.offsetLeft - (box.clientWidth - el.offsetWidth) / 2);
  }, [activeKey, booting]);

  // (r8, QA3 Q18) the Following lens with nothing followed (a signed-out
  // reader's ?fw=1): say what the lens is and how to fill it — never "Clear
  // the filters" over an empty ledger
  const followPrompt = fFollowing && !followsOn && followedSet.size === 0 ? (
    <div className="mk-none" role="status">
      <h2 className="lx-h3 mk-none-t">Nothing followed yet</h2>
      <p className="mk-none-p">
        Following shows only the names you follow and their live lots.
        {' '}Follow a maker, player, Pokémon, film, set, team or category from its row or its page. No account needed.
      </p>
      <div className="mk-empty-acts"><button type="button" className="lx-pill lx-pill--ink lx-pill--sm" onClick={() => set({ fw: false })}>See every name</button></div>
    </div>
  ) : null;

  const pend = <span className="lx-skel mk-pend" aria-label="loading" />;
  const pageTitle = activeKey === 'all' ? 'Every maker, one ledger' : MARKETS.find(m => m.key === activeKey)!.label;
  const qTrim = dQ.trim();
  const narrowed = fLive || fVerified || fFlagged || fFollowing || isTriageActive(triage) || !!sportPick;
  const pickMode = picking || compare.length > 0;
  const v = topVerified?.verified ?? null;
  const vSlug = topVerified ? makerSlugOf(topVerified.id) : null;
  const vHref = vSlug ? makerHref(vSlug) : null;

  // the ledger's first screen — what replaces the loading line (and, at
  // build, the one thing a first-paint step prints)
  const body = (
      <div className="mk-page">
        <RayEntrance animate={!fromCache}>
          {/* ── THE HEADER — the market switch, then ONE line: the statement,
              the counts, the one verified read ── */}
          <section className="rail ray-enter mk-top">
            <div className="mk-switch" ref={switchRef}><MarketSwitch compact /></div>
            <header className="mk-head">
              <h1 className="lx-h2 mk-h1">{pageTitle}</h1>
              <p className="mk-read">
                <b>{countsPending ? pend : totalLive.toLocaleString('en-US')}</b> live{filtersOn ? <> of {marketLiveAll.length.toLocaleString('en-US')}</> : null}
                {(totalFlags > 0 || countsPending) && <> · <b>{countsPending ? pend : totalFlags.toLocaleString('en-US')}</b> flagged</>}
                {' '}· <b>{countsPending ? pend : rosterTotal.toLocaleString('en-US')}</b> {namesNoun}
                {v && (
                  <span className="mk-vread" title={`The strongest CI-verified move on the ${activeLabel} book · 95% CI ${Math.round(v.ciLoPct)}% to ${Math.round(v.ciHiPct)}% · n ${v.n.toLocaleString('en-US')}`}>
                    {/* labelled (critic 25): it read "verified since 1991 Patek Philippe +209%", a name and a figure
                        with nothing saying what they were */}
                    {' '}· biggest verified move:{' '}
                    {vHref ? <Link href={vHref}>{topVerified!.label}</Link> : topVerified!.label}{' '}
                    <b data-dir={v.changePct >= 0 ? 'up' : 'down'}>{fmtPct(v.changePct)}</b>{' '}
                    {/^\d+Y$/i.test(v.horizon) ? `in ${v.horizon.slice(0, -1)} ${v.horizon.slice(0, -1) === '1' ? 'year' : 'years'}` : v.horizon}
                  </span>
                )}
              </p>
            </header>
          </section>

          {/* ── THE BAR — one search (names AND lots), the body, the order ── */}
          <div className="mk-bar-wrap" ref={barRef} data-fold={foldOpen ? 'open' : undefined}>
            <div className="rail mk-bar">
              <label className="mk-search">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
                  <circle cx="11" cy="11" r="7" /><path d="M21 21l-4.5-4.5" />
                </svg>
                <input ref={searchRef} type="search" value={q} onChange={e => set({ q: e.target.value })}
                  placeholder={activeKey === 'sports' ? 'Search players and lots…' : MAKER_MARKETS.has(activeKey) ? 'Search makers and lots…' : 'Search names and lots…'}
                  aria-label="Search names and live lots" />
                {q ? <button type="button" className="mk-clear" onClick={() => set({ q: '' })} aria-label="Clear search">×</button>
                  : <kbd className="mk-kbd" aria-hidden>/</kbd>}
              </label>
              {/* what a search lands on, said once it settles (the tab counts
                  update silently) — persistent, so the change is announced */}
              <span className="sr-only" role="status" aria-live="polite">
                {q.trim() ? `${shownTotal.toLocaleString('en-US')} ${bodyNoun.toLowerCase()}, ${lensCounts.shown.toLocaleString('en-US')} live lots` : ''}
              </span>
              <div className="ray-seg mk-seg mk-body" role="tablist" aria-label="Show">
                {([['names', `${bodyNoun}`, shownTotal], ['lots', 'Lots', lensCounts.shown]] as [ViewBody, string, number][]).map(([k, label, n]) => (
                  <button key={k} type="button" role="tab" className="ray-seg-btn" data-active={vw === k} aria-selected={vw === k}
                    onClick={() => setBody(k)}>
                    {label}{countsPending ? null : <> <span className="mk-seg-n">{n.toLocaleString('en-US')}</span></>}
                  </button>
                ))}
              </div>
              <button type="button" className="mk-chip mk-foldbtn" data-on={foldN > 0 || undefined} aria-expanded={foldOpen}
                aria-label={foldN > 0 ? `Filter and sort, ${foldN} on` : 'Filter and sort'} onClick={() => setFoldOpen(!foldOpen)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
                  <path d="M4 7h16M7 12h10M10 17h4" />
                </svg>
                Filter{foldN > 0 ? <i>{foldN}</i> : null}
              </button>
              {(followsOn || fFollowing) && (
                <button type="button" className="mk-chip mk-follchip" data-on={fFollowing || undefined} aria-pressed={fFollowing}
                  title="Only the names and categories you follow, and their live lots"
                  onClick={() => set(v => ({ fw: !v.fw }))}>
                  <svg width="11" height="11" viewBox="0 0 14 14" fill="none" aria-hidden><path d="M2.5 7.5l3 3 6-7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  Following <i>{(vw === 'lots' ? followCount : followedNames).toLocaleString('en-US')}</i>
                </button>
              )}
              {collection && vw === 'names' && (
                <div className="ray-seg mk-seg mk-by" role="tablist" aria-label="Rows in the collection markets">
                  {([['name', 'By name'], ['cat', 'By category']] as [RowsBy, string][]).map(([k, label]) => (
                    <button key={k} type="button" role="tab" className="ray-seg-btn" data-active={rowsBy === k}
                      aria-selected={rowsBy === k} onClick={() => set({ by: k })}
                      onPointerEnter={k === 'cat' ? prefetchSubs : undefined} onFocus={k === 'cat' ? prefetchSubs : undefined}
                      title={k === 'name' ? 'Players, Pokémon, people, films, franchises, missions and sets' : 'Clean sub-categories, with their sold history'}>
                      {label}
                    </button>
                  ))}
                </div>
              )}
              {vw === 'names' && (
                <button type="button" className="mk-chip mk-cmpchip" data-on={pickMode || undefined} aria-pressed={pickMode}
                  title="Pick up to four names and read them side by side"
                  onClick={() => { if (pickMode) { setPicking(false); set({ cmp: [] }); } else setPicking(true); }}>
                  Compare
                </button>
              )}
              <span className="mk-bar-rule" aria-hidden />
              {vw === 'names' && (
                <div className="mk-display">
                  <button type="button" ref={displayBtn} className="mk-chip" data-on={showDisplay || fLive || fVerified || undefined} onClick={() => setShowDisplay(x => !x)} aria-expanded={showDisplay} aria-haspopup="menu">
                    Display
                  </button>
                  {showDisplay && (
                    <>
                      <button type="button" className="mk-display-veil" aria-label="Close display menu" onClick={() => setShowDisplay(false)} />
                      <div className="mk-display-pop" role="menu" aria-label="Columns and rows">
                        {/* the columns are a desktop grid — a phone row prints its
                            fixed read, so only the Rows filters show there (D5) */}
                        <div className="mk-display-cols">
                        <div className="mk-display-head kicker">Columns</div>
                        {COLS.map(c => {
                          const on = cols.includes(c.k);
                          return (
                            <button key={c.k} type="button" role="menuitemcheckbox" aria-checked={on} className="mk-display-item" data-on={on || undefined}
                              title={c.note}
                              onClick={() => set(x => {
                                const prev = x.cols;
                                const nx = on ? prev.filter(k => k !== c.k) : COL_KEYS.filter(k => prev.includes(k) || k === c.k);
                                return { cols: nx.length ? nx : prev };
                              })}>
                              <span className="mk-display-check" aria-hidden>{on ? '✓' : ''}</span>
                              {c.label}
                            </button>
                          );
                        })}
                        </div>
                        <div className="mk-display-head kicker mk-display-sep">Rows</div>
                        {/* (Only followed moved to the Following lens — signed out too) */}
                        {([['on', 'Only names with live lots', fLive], ['vi', 'Only verified indexes', fVerified]] as ['on' | 'vi', string, boolean][]).map(([k, label, on]) => (
                          <button key={k} type="button" role="menuitemcheckbox" aria-checked={on} className="mk-display-item" data-on={on || undefined}
                            onClick={() => set(x => ({ [k]: !x[k] }))}>
                            <span className="mk-display-check" aria-hidden>{on ? '✓' : ''}</span>
                            {label}
                          </button>
                        ))}
                        <button type="button" className="mk-display-reset" onClick={() => set({ cols: DEFAULT_COLS, on: false, vi: false })}>Reset</button>
                      </div>
                    </>
                  )}
                </div>
              )}
              {vw === 'names' ? (
                <select className="ray-toolbar-pill ray-toolbar-select mk-sortsel" aria-label="Order the ledger" data-active={sort !== 'matters'}
                  value={sort} onChange={e => set({ sort: e.target.value as SortKey })} title={SORTS.find(s => s.k === sort)?.note}>
                  {SORTS.map(s => (s.k === 'movers' && NO_MOVERS.has(activeKey)
                    ? <option key={s.k} value={s.k} disabled>Sort: Movers (none here)</option>
                    : <option key={s.k} value={s.k}>Sort: {SORT_SAY[s.k]}</option>))}
                </select>
              ) : (
                <select className="ray-toolbar-pill ray-toolbar-select mk-sortsel" aria-label="Order the lots" data-active={lo !== 'priority'}
                  value={lo} onChange={e => set({ lo: e.target.value as LotOrder })}>
                  {LOT_ORDERS.map(k => <option key={k} value={k}>Sort: {LOT_ORDER_LABEL[k]}</option>)}
                </select>
              )}
            </div>
          </div>

          {/* ── THE LENSES + THE TRIAGE — narrow every row's live book (and the
              lots body) at once; the lot-centric lenses open the lots ── */}
          <div className="rail mk-filters" data-fold={foldOpen ? 'open' : undefined} data-deep={deepN > 0 || undefined}>
            <TriageBar
              lots={pool.marketPool}
              filters={triage}
              countFilters={dTriage}
              onChange={setTriage}
              prevVisitDay={prevVisitDay}
              baselines={baselines}
              cats={marketCats}
              label="Narrow the live lots"
              lead={lensLead}
              omit={['today', 'new']}
              pending={countsPending}
            />
            {activeKey === 'sports' && (
              <div className="ray-triagebar-row ray-triagebar-subs ray-markets-fade mk-sports" role="group" aria-label="Sport">
                <button type="button" className="ray-toolbar-pill" data-active={sportPick == null} aria-pressed={sportPick == null} onClick={() => set({ spk: null })}>All sports</button>
                {SPORTS.filter(sp => (sportCounts.get(sp.key) || 0) > 0 || sportPick === sp.key)
                  .sort((a, b) => (a.key === 'other-sports' ? 1 : 0) - (b.key === 'other-sports' ? 1 : 0) || (sportCounts.get(b.key) || 0) - (sportCounts.get(a.key) || 0))
                  .map(sp => (
                    <button key={sp.key} type="button" className="ray-toolbar-pill" data-active={sportPick === sp.key} aria-pressed={sportPick === sp.key}
                      onClick={() => set({ spk: sportPick === sp.key ? null : sp.key })}>
                      {sp.label} <i>{(sportCounts.get(sp.key) || 0).toLocaleString('en-US')}</i>
                    </button>
                  ))}
              </div>
            )}
          </div>

          <section className="rail ray-enter mk-body-room" style={{ '--enter-delay': '30ms' } as React.CSSProperties}>
            <div ref={listTop} />
            {vw === 'lots' ? (
              /* ── THE LOTS — the shared LotBrowser's rows over exactly the
                 lots the counts promised ── */
              <div className="mk-lots">
                <div className="mk-lots-head">
                  <span className="mk-lots-n"><b>{lensCounts.shown.toLocaleString('en-US')}</b> live {lensCounts.shown === 1 ? 'lot' : 'lots'}</span>
                  {lk.length > 0 && (
                    <span className="mkc-chip mk-scope">
                      {scopeLabel}
                      <button type="button" onClick={() => set({ lk: [] })} aria-label="Show the whole market's lots">×</button>
                    </span>
                  )}
                  {words.length > 0 && <span className="mk-lots-q">matching &ldquo;{dQ.trim()}&rdquo;</span>}
                  {gradePlus && (
                    <button type="button" className="mk-chip" onClick={() => set({ q: gradePlus.q })} title="Grades match exactly; the + form is that grade and up">
                      {gradePlus.label} · {gradePlus.n.toLocaleString('en-US')}
                    </button>
                  )}
                  <span className="mk-bar-rule" aria-hidden />
                  <button type="button" className="mk-chip" onClick={() => setBody('names')}>Back to {namesNoun}</button>
                </div>
                {followPrompt ?? <LotBrowser
                  bare
                  lots={lotsPool}
                  compLots={allLots}
                  filters={lotFilters}
                  onFiltersChange={onLotFilters}
                  market={activeKey}
                  savedIds={savedIds}
                  isSaved={isSaved}
                  onToggleSave={toggleSave}
                  lastCrawl={lastCrawl}
                  fromCache={fromCache}
                  prevVisitDay={prevVisitDay}
                  baselines={baselines}
                  anchorId="mk-lots"
                  trailLabel={lk.length ? scopeLabel : words.length ? `“${dQ.trim()}”` : activeKey === 'all' ? 'Makers · live lots' : `${MARKETS.find(m => m.key === activeKey)!.label} · live lots`}
                  persistKey={`/makers/lots/${activeKey}`}
                  slice={partial ? 'comps' : null}
                />}
              </div>
            ) : (
              <div ref={listRef} className="mk-list-room" data-picking={pickMode || undefined} style={{ '--mk-grid': gridTemplateOf(cols) } as React.CSSProperties}>
                {words.length > 0 && searchLots > 0 && (
                  <button type="button" className="mk-lotsrow" onClick={() => setBody('lots')}>
                    <span className="mk-mono" aria-hidden>
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.5-4.5" /></svg>
                    </span>
                    <span className="mk-lotsrow-t"><b>{searchLots.toLocaleString('en-US')}</b> live {searchLots === 1 ? 'lot matches' : 'lots match'} &ldquo;{dQ.trim()}&rdquo;</span>
                    <span className="mk-lotsrow-go">See the lots <span aria-hidden>→</span></span>
                  </button>
                )}
                {sort === 'movers' && (activeKey === 'all' || NO_MOVERS.has(activeKey)) && (
                  <p className="mk-lots-q mk-movers-note" title={MOVERS_NOTE}>Pop Culture and Science have no Movers (one-of-a-kind pieces rarely sell twice): they keep the Matters order.</p>
                )}
                {gradePlus && (
                  <button type="button" className="mk-lotsrow" onClick={() => set({ q: gradePlus.q })}>
                    <span className="mk-mono" aria-hidden>+</span>
                    <span className="mk-lotsrow-t"><b>{gradePlus.n.toLocaleString('en-US')}</b> live at {gradePlus.label.slice(0, -1)} and up · grades match exactly</span>
                    <span className="mk-lotsrow-go">Search {gradePlus.label} <span aria-hidden>→</span></span>
                  </button>
                )}
                {/* the legend: what the marks in a row mean, said once above the rows */}
                {!followPrompt && groups.length > 0 && (
                  <p className="mk-legend">
                    <span className="mk-legend-i mk-legend-phone" title="The figure is the median sale of the past 12 months; the chip is the change year on year, like for like">Typical sale over 12 months, and its yearly change</span>
                    <span className="mk-legend-i mk-legend-wide"><span className="mk-flagdot" aria-hidden /> beside a live count: some of those lots are priced below their comparables</span>
                    <span className="mk-legend-i mk-legend-wide">a column head with a caret sorts</span>
                  </p>
                )}
                {followPrompt ? followPrompt : groups.length === 0 ? (
                  <div className="mk-none" role="status">
                    <h2 className="lx-h3 mk-none-t">
                      {qTrim ? <>No {activeKey === 'sports' ? 'player' : 'name'} matches &ldquo;<span className="mk-none-q">{qTrim}</span>&rdquo;</> : 'Nothing matches these filters'}
                    </h2>
                    <p className="mk-none-p">
                      {qTrim && searchLots > 0
                        ? <>{searchLots.toLocaleString('en-US')} live {searchLots === 1 ? 'lot does' : 'lots do'}, though.</>
                        : qTrim
                          ? <>Nothing lectr tracks{activeKey === 'all' ? '' : <> in {MARKETS.find(m => m.key === activeKey)!.label}</>} carries {words.length > 1 ? 'those words' : 'that word'}{narrowed ? ' with these filters on' : ''}. Check the spelling, or try a shorter word.</>
                          : <>No name has a live lot that passes every filter that is on.</>}
                    </p>
                    <div className="mk-empty-acts">
                      {qTrim && searchLots > 0 && <button type="button" className="lx-pill lx-pill--ink lx-pill--sm" onClick={() => setBody('lots')}>See the {searchLots === 1 ? 'lot' : 'lots'}</button>}
                      {qTrim && <button type="button" className={`lx-pill lx-pill--sm${searchLots > 0 ? '' : ' lx-pill--ink'}`} onClick={() => { set({ q: '' }); searchRef.current?.focus(); }}>Clear the search</button>}
                      {narrowed && <button type="button" className={`lx-pill lx-pill--sm${qTrim ? '' : ' lx-pill--ink'}`} onClick={() => set({ on: false, vi: false, fl: false, fw: false, triage: TRIAGE_DEFAULTS, spk: null, lk: [] })}>Clear the filters</button>}
                      {qTrim && activeKey !== 'all' && <Link className="lx-pill lx-pill--sm" href={`/makers?q=${encodeURIComponent(qTrim)}`}>Search every market</Link>}
                    </div>
                  </div>
                ) : (countsPending ? groups.filter(g => MAKER_MARKETS.has(g.key)) : groups).map(g => (
                  <div key={g.key} id={`mk-${g.key}`} className="mk-group" data-solo={activeKey !== 'all' || undefined}>
                    <div className="mk-group-head">
                      <span className="mk-group-mark" aria-hidden><MarketIcon market={g.key} size={15} /></span>
                      <h2 className="lx-h3 mk-group-name">{g.label}</h2>
                      <span className="mk-group-count">{g.named.toLocaleString('en-US')}</span>
                      <span className="mk-group-rule" aria-hidden />
                      <span className="mk-group-read">
                        {g.flags > 0 && <b className="mk-group-flags">{g.flags.toLocaleString('en-US')} flagged</b>}
                        {g.live > 0 && <>{g.flags > 0 ? ' · ' : ''}{g.live.toLocaleString('en-US')} live</>}
                        {g.demandNow !== null && <span className="mk-group-demand">{g.flags > 0 || g.live > 0 ? ' · ' : ''}{Math.round(g.demandNow) === 0 ? <span title={g.demandQ ? `Median hammer over estimate, the 12 months to the end of ${g.demandQ}` : undefined}>at estimate</span> : <>demand <b data-dir={dirOf(g.demandNow)} title={g.demandQ ? `Median hammer over estimate, the 12 months to the end of ${g.demandQ}` : undefined}>{signedPct(g.demandNow)}</b></>}</span>}
                      </span>
                      <div className="mk-cols">
                        <span /><span className="mk-col-name">{nameHead(g.key)}</span>
                        {cols.map(k => {
                          const c = colSpec(k);
                          // (r8) no Movers on Pop Culture / Science (ledger NO_MOVERS): the head does not sort there
                          return c.sort && !(c.sort === 'movers' && NO_MOVERS.has(g.key))
                            ? <button key={k} type="button" className="mk-col-k" data-sortable data-on={sort === c.sort || undefined} aria-pressed={sort === c.sort}
                                aria-label={sort === c.sort ? `${c.label}: sorted, highest first. Press to return to the Matters order` : `Sort by ${c.label}, highest first`}
                                title={c.note} onClick={() => set({ sort: sort === c.sort ? 'matters' : c.sort })}>{c.label}</button>
                            : <span key={k} className="mk-col-k" title={c.note}>{c.label}</span>;
                        })}
                        <span className="mk-col-end" /><span className="mk-col-end" />
                      </div>
                    </div>
                    <div className="mk-list">
                      {g.shown.map(r => (
                        <EntityRow
                          key={r.id}
                          r={r} soldMax={g.soldMax} isOpen={open === r.id} cols={cols}
                          isSel={compare.includes(r.id)} compareFull={compare.length >= COMPARE_MAX} isFollowed={!!r.follow && followedSet.has(r.follow)} authEnabled /* (Oct 11) every follow works signed out — on the device */
                          liveSort={open === r.id ? view.ls : 'matters'} search={open === r.id ? search : ''}
                          onToggleOpen={onToggleOpen} onToggleCompare={onToggleCompare} onToggleFollow={onToggleFollow}
                          onLiveSort={onLiveSort} onSeeLots={onSeeLots}
                        />
                      ))}
                      {g.more > 0 && (
                        <button type="button" className="mkx-live-more mk-more" onClick={() => showMore(g.key, g.moreInTail)}>
                          {g.more <= CAP_STEP
                            ? <>Show all {g.named.toLocaleString('en-US')} {g.key === 'sports' ? 'players and sets' : MAKER_MARKETS.has(g.key) ? rosterNoun(g.key, 2) : 'names'}</>
                            : <>Show {CAP_STEP} more <i>of {g.more.toLocaleString('en-US')}</i></>}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
                {/* the collection markets' rows are names over the whole book */}
                {countsPending && <RosterSkeleton groups={2} rows={5} />}
              </div>
            )}
          </section>
        </RayEntrance>
      </div>
  );
  if (snap) return booting ? null : body;

  return (
    <div className="terminal-shell mk-shell">
      <ArtistNav activeSlug="artists" savedCount={savedIds.length} upcomingCounts={upcomingCounts} lastCrawl={lastCrawl ? formatDate(lastCrawl) : undefined} />

      {loadError && allLots.length === 0 ? (
        /* the book did not arrive: say so, and offer the way on */
        <>
          <section className="rail mk-top">
            <div className="mk-switch"><MarketSwitch compact /></div>
            <header className="mk-head"><h1 className="lx-h2 mk-h1">{pageTitle}</h1></header>
          </section>
          <section className="rail mk-body-room">
            <div className="mk-none" role="alert">
              <h2 className="lx-h3 mk-none-t">The roster did not load</h2>
              <p className="mk-none-p">The auction data could not be reached. Check your connection, then try again.</p>
              <div className="mk-empty-acts">
                <button type="button" className="lx-pill lx-pill--ink lx-pill--sm" onClick={() => window.location.reload()}>Try again</button>
                <Link className="lx-pill lx-pill--sm" href="/">Go to Home</Link>
              </div>
            </div>
          </section>
        </>
      ) : booting ? (
        <>
          {/* (W27) the first screen, drawn into the HTML at build time; the
              loading line right after it shows only when the gate drops it */}
          <FirstPaintIsland fsKey={fsKey} render={() => <MakersLedger />} />
          <RosterBoot title={pageTitle} solo={activeKey !== 'all'} />
        </>
      ) : (
        body
      )}

      {(picked.length > 0 || (picking && vw === 'names')) && !booting && (
        <CompareTray picked={picked} search={search} max={COMPARE_MAX} picking={picking} onRemove={onToggleCompare}
          onClear={() => { setPicking(false); set({ cmp: [] }); }} onSeeLots={onSeeLotsMany} />
      )}

      <Colophon record={null} />
    </div>
  );
}
