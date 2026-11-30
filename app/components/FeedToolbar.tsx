'use client';

import { useEffect, useId, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useDialogFocus } from './useDialogFocus';
import { sportOfLot } from '../lib/submarkets';
import { createPortal } from 'react-dom';
import { AuctionLot } from '../types';
import { ARTIST_LABEL, MARKETS, marketArtists, Market } from '../constants';
import Flick from './Flick';
import SaveSearch from './SaveSearch';
import FollowChip from './FollowChip';
import { catFollow, houseFollow } from '../lib/follows';
import { subChipsOf, MARKET_CATS, type SubChip } from '../lib/taxonomy';
import { WINDOWS, VALUE_FLOORS, VALUE_CEILINGS, fmtCeiling, valueOptionOf, valuePatchOf, TRIAGE_DEFAULTS, isTriageActive, passesTriage, patchTriage, triageToParams, triageFromParams, houseBaselines, type TriageFilters, type HouseBaselines } from '../lib/feed-filters';
import { facetCatOf, facetChips, toggleFacet } from '../lib/facets';
import { lotSubjectOf, subjectKeyOf, OTHER as OTHER_SUBJECT } from '../lib/maker-subjects';
import { useFirstPaint, useWidthQuery } from './FirstPaint';

/** a sport chip's display copy where the stored lens value (sportOfLot's
 *  label, kept in saved searches as `sp=`) reads differently from the
 *  taxonomy's sport label that /makers prints */
const SPORT_SHOWN: Record<string, string> = { 'Boxing / MMA': 'Boxing & MMA' };

export type FeedSort ='priority' | 'soonest' | 'gap-desc' | 'newest' | 'bids-desc' | 'est-desc' | 'est-asc';

export interface FeedFilters extends TriageFilters {
  query: string;
  /** on the total market: narrow to one vertical */
  vertical: Market | null;
  /** inside a vertical: narrow to one maker — or several, comma-joined
   *  (the /makers compare tray's combined live list) */
  maker: string | null;
  /** one /makers subject row, exactly: the lot's subject key inside its
   *  market (app/lib/maker-subjects — `p:<player>`, `k:<pokémon>`,
   *  `f:<film>`, `fr:<franchise>`, `m:<mission>`, `~` = no subject named) */
  subj?: string | null;
  /** sports: narrow to one sport (Soccer, Basketball, …) */
  sport: string | null;
  category: string | null;
  belowOnly: boolean;
  sort: FeedSort;
  /** the Hammer Week strip's lens: one hammer day (YYYY-MM-DD) */
  saleDay?: string | null;
  /** home only: the capped "What matters" shortlist, the reader's "For you"
   *  shortlist (anything followed), or every lot */
  tab?: 'top' | 'you' | 'all';
}

export const FEED_DEFAULTS: FeedFilters = {
  query: '',
  vertical: null,
  maker: null,
  subj: null,
  sport: null,
  category: null,
  belowOnly: false,
  // Oct 8: "Matters most" (app/lib/priority) is the default order — size,
  // measured edge, evidence and closing time — instead of soonest-first
  sort: 'priority',
  saleDay: null,
  ...TRIAGE_DEFAULTS,
  tab: 'top',
};

const fmtFloor = (n: number) => (n >= 1000 ? `$${n / 1000}K+` : `$${n}+`);

/** URL codec for the whole feed state (short keys; defaults omitted). The
 *  market itself lives in the path, so it is not encoded here. */
const SORTS: FeedSort[] = ['priority', 'soonest', 'gap-desc', 'newest', 'bids-desc', 'est-desc', 'est-asc'];
export function feedToParams(f: FeedFilters, p: URLSearchParams): void {
  const put = (k: string, v: string | null | undefined) => { if (v) p.set(k, v); else p.delete(k); };
  put('q', f.query.trim() || null);
  put('v', f.vertical);
  put('mk', f.maker);
  put('subj', f.subj ?? null);
  put('sp', f.sport);
  put('below', f.belowOnly ? '1' : null);
  put('sort', f.sort !== FEED_DEFAULTS.sort ? f.sort : null);
  put('day', f.saleDay ?? null);
  put('tab', f.tab && f.tab !== FEED_DEFAULTS.tab ? f.tab : null);
  triageToParams(f, p);
}
/** every query key the feed codec owns — any of them in the URL means the
 *  URL governs the view (a remembered view is never layered on top) */
export const FEED_PARAM_KEYS = ['q', 'v', 'mk', 'subj', 'sp', 'below', 'sort', 'day', 'tab', 'win', 'cat', 'sub', 'house', 'min', 'max', 'new', 'fx'];
export function feedFromParams(p: URLSearchParams): FeedFilters {
  const sort = p.get('sort') as FeedSort | null;
  const v = p.get('v');
  return {
    ...FEED_DEFAULTS,
    query: p.get('q') || '',
    vertical: v && MARKETS.some(m => m.key === v && m.key !== 'all') ? (v as Market) : null,
    maker: p.get('mk') || null,
    subj: p.get('subj') || null,
    sport: p.get('sp') || null,
    belowOnly: p.get('below') === '1',
    sort: sort && SORTS.includes(sort) ? sort : FEED_DEFAULTS.sort,
    saleDay: p.get('day') || null,
    tab: p.get('tab') === 'all' ? 'all' : p.get('tab') === 'you' ? 'you' : 'top',
    ...triageFromParams(p),
  };
}

/** Clear: back to defaults, but the reader's sort and tab survive */
export function clearedFilters(f: FeedFilters): FeedFilters {
  return { ...FEED_DEFAULTS, sort: f.sort, tab: f.tab };
}

/**
 * FeedToolbar — the command bar for the lot book. Search, the below-market
 * lens, sort — and facet pills that mean something for where you're standing:
 * on the total market the pills are the VERTICALS; inside a vertical they're
 * that market's makers (watches/design/science) or its mediums (art), with a
 * one-tap way back to the whole market. Houses were never how anyone shops —
 * they're gone from the pills (search still finds them).
 */
/** the phone bottom sheet's rules (scrim, sheet, grip, microcap heads,
 *  wrapping chips, Clear / Done foot) — shared with the quick start's sheet
 *  (app/components/QuickStart), so both read as the one sheet */
export const FEEDSHEET_CSS = `
        @keyframes rayFeedScrimIn { from { opacity: 0; } to { opacity: 1; } }
        @keyframes rayFeedSheetUp { from { opacity: 0; transform: translateY(24px); } to { opacity: 1; transform: none; } }
        .ray-feedsheet-scrim {
          position: fixed; inset: 0; z-index: 300;
          background: rgba(15, 14, 10, 0.62);
          -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px);
          animation: rayFeedScrimIn 160ms var(--ease-signature) both;
        }
        .ray-feedsheet {
          position: fixed; left: 0; right: 0; bottom: 0; z-index: 301;
          display: flex; flex-direction: column;
          max-height: 76dvh;
          background: var(--color-bg-elevated);
          border: 1px solid var(--color-border); border-bottom: none;
          border-radius: 18px 18px 0 0;
          animation: rayFeedSheetUp 240ms var(--ease-signature) both;
          outline: none;
        }
        .ray-feedsheet-grip {
          width: 36px; height: 4px; border-radius: 2px; flex: none;
          background: var(--color-border-mid);
          margin: 10px auto 2px;
        }
        .ray-feedsheet-body {
          flex: 1; overflow-y: auto; -webkit-overflow-scrolling: touch;
          overscroll-behavior: contain;
          padding: 4px 18px 16px;
        }
        /* (Nov 30) section heads are sentence-case kickers (lectr-system
           .lx-kicker), not tracked-uppercase microcaps */
        .ray-feedsheet-head {
          font-family: var(--font-sans), sans-serif;
          font-size: var(--t-label, 13px); font-weight: 400;
          letter-spacing: 0; text-transform: none;
          color: var(--color-text-muted);
          padding: 16px 2px 10px;
        }
        .ray-feedsheet-chips { display: flex; flex-wrap: wrap; gap: 8px; }
        .ray-feedsheet-chips .ray-toolbar-pill { min-height: 44px; }
        /* a picked category is ink like every other picked chip (gold is
           not a control colour) */
        .ray-feedsheet-catpill[data-active=true] {
          background: var(--color-fg);
          border-color: var(--color-fg);
          color: var(--color-bg);
        }
        .ray-feedsheet-catpill[data-active=true] i { color: color-mix(in srgb, var(--color-bg) 72%, transparent); }
        .ray-feedsheet-foot {
          flex: none; display: flex; align-items: center; gap: 12px;
          padding: 12px 18px calc(14px + env(safe-area-inset-bottom, 0px));
          border-top: 1px solid var(--color-border);
        }
        .ray-feedsheet-clear {
          border: none; background: none; cursor: pointer;
          font-family: var(--font-sans), sans-serif;
          font-size: 14px; font-weight: 450;
          color: var(--color-text-secondary);
          padding: 12px 10px; min-height: 44px;
        }
        .ray-feedsheet-clear:hover { color: var(--color-fg); }
        .ray-feedsheet-done {
          /* THE primary of the sheet: the ink pill (lectr-system) */
          flex: 1; border: none; cursor: pointer;
          background: var(--color-fg);
          color: var(--color-bg);
          font-family: var(--font-sans), sans-serif;
          font-size: 15px; font-weight: 450;
          border-radius: var(--r-pill, 999px); padding: 13px 16px; min-height: 46px;
        }
        .ray-feedsheet-done:active { transform: scale(0.98); }
`;

export default function FeedToolbar({
  lots,
  belowIds,
  filters,
  onChange,
  shown,
  total,
  market = 'all',
  onMarketReset,
  view,
  onViewChange,
  pageSize = 24,
  showToggle = true,
  prevVisitDay = null,
  baselines: baselinesProp,
  onResetView,
  scopeMaker = null,
  scopeSubj = null,
  countLabel = null,
  pending = false,
}: {
  lots: AuctionLot[];          // the unfiltered upcoming pool (for counts)
  belowIds: Set<string>;
  filters: FeedFilters;
  onChange: (next: FeedFilters) => void;
  shown: number;
  total: number;
  /** (Oct 11) what the unfiltered count line says instead of "N lots" — a
   *  tab that shows a picked subset (For you) names the subset, so "For you
   *  20" never sits over "9,662 lots" */
  countLabel?: React.ReactNode;
  market?: Market;
  onMarketReset?: () => void;
  view: 'grid' | 'table';
  onViewChange: (v: 'grid' | 'table') => void;
  pageSize?: number;
  /** false hides the card/table toggle (sub-640px: the table is thumb+name
   *  with unhinted side-scroll — not a real choice on a phone) */
  showToggle?: boolean;
  /** the reader's previous visit day (feed-filters useLastVisit) — drives "New" */
  prevVisitDay?: string | null;
  /** houses' onboarding days (feed-filters houseBaselines) — keeps a first
   *  crawl's flood out of "New" */
  baselines?: HouseBaselines;
  /** set when the view was restored from the reader's last visit: a quiet
   *  "Reset view" puts the feed back on the defaults and forgets it */
  onResetView?: () => void;
  /** a maker page's lot browser: the pool IS this maker — the maker lens is
   *  hidden (it could only offer the page itself) and a saved search carries
   *  the maker */
  scopeMaker?: string | null;
  /** a player dossier's lot browser: the pool IS this subject (no saved
   *  search — the dossier's Follow is the alert) */
  scopeSubj?: string | null;
  /** (perf W13) `lots` is a first-screen slice, not the live book: every
   *  count prints '—', the refine rows wait, and the sheet / category menu
   *  (whose chips are counts) open once the book lands */
  pending?: boolean;
}) {
  // The below-market lens auto-ranks by gap (its smart default) — but it must
  // hand back whatever sort the reader had picked when the lens comes off,
  // not force-reset to 'soonest'.
  const preLensSort = useRef<FeedSort>(FEED_DEFAULTS.sort);

  // A vertical chosen via the feed chooser must behave exactly like one
  // chosen via the top pills — the refine memos key off this, not `market`.
  const effectiveMarket = market !== 'all' ? market : (filters.vertical ?? 'all');

  // total market → the verticals, with live counts
  const verticals = useMemo(() => {
    if (market !== 'all') return [];
    return MARKETS.filter(m => m.live && m.key !== 'all').map(m => {
      const set = marketArtists(m.key);

      return { key: m.key, label: m.label, n: lots.filter(l => set.has(l.artist)).length };
    }).filter(v => v.n > 0);
  }, [lots, market]);

  // inside a vertical → its full roster of makers (art keeps mediums instead:
  // 17 makers is a wall). Zero-count makers stay visible as disabled pills —
  // coverage honesty: "Rolex 0" tells the truth "vanished Rolex" hides.
  // (Oct 9) only where the slugs ARE makers — design and watches. In sports,
  // TCG, science and culture they are old category buckets ("Graded Cards 0",
  // "Memorabilia 0") that the clean sub-category chips below already cover.
  // a house's onboarding flood is not "new" (feed-filters houseBaselines) —
  // the page passes baselines read off its whole book; this pool is the fallback
  const baselines = useMemo(() => baselinesProp ?? houseBaselines(lots), [baselinesProp, lots]);
  const marketPool = useMemo(() => {
    if (effectiveMarket === 'all') return lots;
    const set = marketArtists(effectiveMarket);
    return lots.filter(l => set.has(l.artist));
  }, [lots, effectiveMarket]);
  // (chips audit, Oct 9) every chip group counts the pool under every OTHER
  // pick — maker, sport, sub, facets, window / house / value / new — so a
  // count always matches what tapping it shows. (The sub chips counted the
  // whole market: with Basketball picked the strip still read "Cards ·
  // Singles 5716".)
  const ctx = useMemo(() => {
    const mk = filters.maker ? new Set(filters.maker.split(',')) : null;
    return {
      inMaker: (l: AuctionLot) => !mk || mk.has(l.artist),
      inSport: (l: AuctionLot) => !filters.sport || (sportOfLot(l) || 'Other') === filters.sport,
      triageOk: (l: AuctionLot, drop: Partial<TriageFilters> = {}) =>
        passesTriage(l, { ...filters, ...drop }, { prevVisitDay, baselines }),
    };
  }, [filters, prevVisitDay, baselines]);

  // inside a vertical → its full roster of makers (art keeps mediums instead:
  // 17 makers is a wall). Zero-count makers stay visible as disabled pills —
  // coverage honesty: "Rolex 0" tells the truth "vanished Rolex" hides.
  // (Oct 9) only where the slugs ARE makers — design and watches. In sports,
  // TCG, science and culture they are old category buckets ("Graded Cards 0",
  // "Memorabilia 0") that the clean sub-category chips below already cover.
  const makers = useMemo(() => {
    if (scopeMaker || (effectiveMarket !== 'design' && effectiveMarket !== 'watches')) return [] as [string, number][];
    const c: Record<string, number> = {};
    marketPool.forEach(l => { if (ctx.inSport(l) && ctx.triageOk(l)) c[l.artist] = (c[l.artist] || 0) + 1; });
    return Array.from(marketArtists(effectiveMarket))
      .map(slug => [slug, c[slug] || 0] as [string, number])
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [marketPool, effectiveMarket, scopeMaker, ctx]);

  // sports → which sport (the cut collectors actually shop by)
  const sports = useMemo(() => {
    if (effectiveMarket !== 'sports') return [] as [string, number][];
    const c: Record<string, number> = {};
    let total = 0;
    marketPool.forEach(l => {
      if (!ctx.inMaker(l) || !ctx.triageOk(l)) return;
      const s = sportOfLot(l) || 'Other'; c[s] = (c[s] || 0) + 1; total++;
    });
    if (filters.sport && !c[filters.sport]) c[filters.sport] = 0;
    // (chips audit) the long tail — Olympics 13, Wrestling 10, Tennis 5 of
    // 7,351 — is under 1 lot in 500: no chip (search still finds them)
    const floor = total * 0.002;
    // "Other" is the cut nobody shops by — always last, never the lead chip
    return Object.entries(c)
      .filter(([s, n]) => s === filters.sport || (n > 0 && n >= floor))
      .sort((a, b) => (a[0] === 'Other' ? 1 : 0) - (b[0] === 'Other' ? 1 : 0) || b[1] - a[1]);
  }, [marketPool, effectiveMarket, filters.sport, ctx]);

  // inside a vertical → its CLEAN sub-categories (app/lib/taxonomy
  // subChipsOf — the one builder /value and /makers use too): format for
  // sports/culture (Game-Used, Autographs…), medium for art. Only the
  // market's own categories get chips (MARKET_CATS); a guest category
  // (Historical in Pop Culture) is one chip until picked.
  const categories = useMemo(() => {
    if (effectiveMarket === 'all') return [] as SubChip[];
    const pool = marketPool.filter(l => ctx.inMaker(l) && ctx.inSport(l) && ctx.triageOk(l, { cat: null, sub: null, fx: [] }));
    return subChipsOf(pool, filters, MARKET_CATS[effectiveMarket]);
  }, [marketPool, effectiveMarket, filters, ctx]);
  const houses = useMemo(() => {
    const c = new Map<string, number>();
    for (const l of marketPool) { const h = String(l.auctionHouse || ''); if (h) c.set(h, (c.get(h) || 0) + 1); }
    return Array.from(c.entries()).sort((a, b) => b[1] - a[1]);
  }, [marketPool]);
  const newCount = useMemo(
    () => marketPool.filter(l => passesTriage(l, { ...TRIAGE_DEFAULTS, newOnly: true }, { prevVisitDay, baselines })).length,
    [marketPool, prevVisitDay, baselines]
  );
  const newLabel = prevVisitDay ? 'New since last visit' : 'New today';
  // in-category facets (Graded / Rookie / era, Film & TV / Music) — once the
  // reader stands in one category; counted with every other filter applied
  const facets = useMemo(() => {
    const scoped = marketPool.filter(l => ctx.inMaker(l) && ctx.inSport(l));
    const fc = facetCatOf(filters.cat, scoped, { cats: MARKET_CATS[effectiveMarket], fx: filters.fx });
    if (!fc) return [];
    const pool = scoped.filter(l => ctx.triageOk(l, { fx: [] }));
    return facetChips(fc, pool, filters.fx);
  }, [marketPool, effectiveMarket, filters.cat, filters.fx, ctx]);
  // the phone sheet WRAPS its chips, so a group divider would dangle at a
  // line's edge — the sheet gets the same chips without them
  const facetPillsOf = (dividers: boolean) => facets.map((c, i) => (
    <span key={c.key} style={{ display: 'contents' }}>
      {dividers && i > 0 && facets[i - 1].group !== c.group && <span className="ray-toolbar-divider" aria-hidden="true" />}
      <button className="ray-toolbar-pill" data-active={filters.fx.includes(c.key)} aria-pressed={filters.fx.includes(c.key)}
        onClick={() => set({ fx: toggleFacet(filters.fx, c.key, c.via) })}>
        {c.label} <i>{c.n.toLocaleString()}</i>
      </button>
    </span>
  ));
  // a sub chip is active on its exact cat + sub; a guest category's chip
  // (sub null) whenever its category is picked
  const subActive = (c: SubChip) => filters.cat === c.cat && (c.sub == null || filters.sub === c.sub);
  const toggleSub = (c: SubChip) => {
    const guest = categories.some(x => x.cat === c.cat && x.sub == null);
    // un-picking a guest's sub steps back to the guest category, not out of it
    if (subActive(c)) { set(c.sub != null && guest ? { sub: null } : { cat: null, sub: null }); return; }
    set({ cat: c.cat, sub: c.sub });
  };
  // the strip's category groups sit apart on the desktop row (the divider
  // already between sports | makers | subs) — never on the wrapping sheet
  const subPillsOf = (dividers: boolean) => categories.map((c, i) => (
    <span key={c.key} style={{ display: 'contents' }}>
      {dividers && i > 0 && categories[i - 1].cat !== c.cat && <span className="ray-toolbar-divider" aria-hidden="true" />}
      <button className="ray-toolbar-pill" data-active={subActive(c)} aria-pressed={subActive(c)} onClick={() => toggleSub(c)}>
        {c.label} <i>{c.n.toLocaleString()}</i>
      </button>
    </span>
  ));

  const belowCount = useMemo(
    () => lots.filter(l => belowIds.has(l.id)).length,
    [lots, belowIds]
  );

  // "Newest" only earns a pill once the crawler stamps firstSeen — a sort
  // that can't rank anything is chrome. Read defensively: older data files
  // (and mid-migration types) simply don't carry the field.
  const hasFirstSeen = useMemo(
    () => lots.some(l => Boolean((l as AuctionLot & { firstSeen?: string }).firstSeen)),
    [lots]
  );
  // "Most bids" earns a pill only when the pool actually carries bid state
  // (fresh velocity or a live count) — same doctrine as hasFirstSeen
  const hasBidState = useMemo(
    () => lots.some(l => (l.bidVelocity && l.bidVelocity.delta > 0) || (typeof l.bidCount === 'number' && l.bidCount > 0)),
    [lots]
  );

  const set = (patch: Partial<FeedFilters>) => onChange(patchTriage(filters, patch));

  // MOBILE (<768px): the desktop pill spread is honest work on a wide row and
  // pure noise on a phone. Under 768 the toolbar collapses to search + ONE
  // lead row (lens · category · "Sort & filter") and everything else moves
  // into a bottom sheet. matchMedia lives in an effect, never a useState
  // initializer — the SSR pass must render the desktop markup both sides.
  // (W27) a first-paint step (components/FirstPaint) is the page after
  // mount at its viewport class
  // (and a client mount that is not a hydration starts at its width)
  const fp = useFirstPaint();
  const mq = useWidthQuery(fp);
  const [isMobile, setIsMobile] = useState(() => !!mq && mq('(max-width: 767px)'));
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  // pinned under the nav → a hairline closes the bar (data-stuck). The
  // observer's top inset sits 1px below the bar's sticky top, so the bar
  // reads <1 visible exactly while it is pinned — a paint-only toggle, no
  // layout change, so it can never flip-flop the scroll.
  const barRef = useRef<HTMLDivElement | null>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const el = barRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const top = parseFloat(getComputedStyle(el).top) || 0;
    const io = new IntersectionObserver(
      ([e]) => setStuck(e.intersectionRatio < 1 && e.boundingClientRect.top <= top + 1),
      { rootMargin: `${-(top + 1)}px 0px 0px 0px`, threshold: [1] },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const [sheetOpen, setSheetOpen] = useState(false);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const sheetReturnRef = useRef<HTMLElement | null>(null);
  const openSheet = (e: ReactMouseEvent<HTMLButtonElement>) => {
    if (pending) return;
    sheetReturnRef.current = e.currentTarget;
    setSheetOpen(true);
  };
  const closeSheet = () => {
    setSheetOpen(false);
    sheetReturnRef.current?.focus();
  };
  // Tab cycles inside the sheet; restore goes to the opener (the sheet's
  // own close path already focuses sheetReturnRef — the trap covers Tab)
  useDialogFocus(sheetOpen, sheetRef, { initial: 'none', restoreTo: sheetReturnRef });
  useEffect(() => {
    if (!sheetOpen) return;
    sheetRef.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSheetOpen(false);
        sheetReturnRef.current?.focus();
      }
    };
    document.addEventListener('keydown', key);
    // lock the page behind the sheet (same discipline as the nav sheet)
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', key);
      document.body.style.overflow = prev;
    };
  }, [sheetOpen]);

  const [catOpen, setCatOpen] = useState(false);
  const catTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [catPos, setCatPos] = useState<{ top: number; left: number } | null>(null);
  const catMenuRef = useRef<HTMLDivElement | null>(null);
  useDialogFocus(catOpen, catMenuRef, { initial: 'first', restoreTo: catTriggerRef });
  const openCat = () => {
    if (pending) return;
    const r = catTriggerRef.current?.getBoundingClientRect();
    if (r) setCatPos({ top: r.bottom + 6, left: Math.min(r.left, window.innerWidth - 240) });
    setCatOpen(true);
  };
  useEffect(() => {
    if (!catOpen) return;
    const close = () => setCatOpen(false);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    // NO scroll-close: it killed the menu the instant anything scrolled an
    // item into view (keyboard nav, tap-scroll, automation) — the menu is
    // position:fixed, so a page scroll just leaves it anchored. Escape,
    // outside-click and resize are the honest dismissals.
    document.addEventListener('keydown', key);
    document.addEventListener('click', close);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('keydown', key);
      document.removeEventListener('click', close);
      window.removeEventListener('resize', close);
    };
  }, [catOpen]);
  // PORTALED to <body>: the toolbar rows scroll and carry a fade mask — an
  // absolute child in there gets clipped/masked (the original sin of v1).
  const catMenu = catOpen && catPos && typeof document !== 'undefined' ? createPortal(
    <div
      ref={catMenuRef}
      role="menu"
      aria-label="Categories"
      onClick={e => e.stopPropagation()}
      style={{
        position: 'fixed', top: catPos.top, left: catPos.left, zIndex: 60, minWidth: 224,
        background: 'var(--color-bg-elevated)', border: '1px solid var(--color-border-mid)',
        borderRadius: 'var(--r-ctl, 10px)', padding: 6, boxShadow: 'var(--ring-shadow, 0 2px 4px rgba(28, 25, 23, 0.04))',
      }}
      className="ray-cat-menu"
    >
      <div className="lx-kicker" style={{ padding: '6px 10px 7px', borderBottom: '1px solid var(--hairline)', marginBottom: 4 }}>
        Categories
      </div>
      {verticals.map(v => (
        <button
          key={v.key}
          role="menuitem"
          className="ray-toolbar-pill"
          data-active={filters.vertical === v.key}
          style={{ display: 'flex', width: '100%', justifyContent: 'space-between', marginBottom: 2 }}
          onClick={() => { set({ vertical: filters.vertical === v.key ? null : v.key, maker: null, sport: null, category: null, cat: null, sub: null }); setCatOpen(false); }}
        >
          {v.label} <i>{v.n.toLocaleString()}</i>
        </button>
      ))}
      {filters.vertical != null && (
        <button
          role="menuitem"
          className="ray-toolbar-pill"
          style={{ display: 'flex', width: '100%', justifyContent: 'flex-start', marginTop: 2, color: 'var(--color-text-muted)' }}
          onClick={() => { set({ vertical: null, maker: null, sport: null, category: null, cat: null, sub: null }); setCatOpen(false); }}
        >
          All categories
        </button>
      )}
    </div>,
    document.body
  ) : null;
  const isFiltered =
    filters.query !== '' || filters.vertical !== null || filters.maker !== null || !!filters.subj || filters.sport !== null || filters.category !== null || filters.belowOnly || filters.saleDay != null || isTriageActive(filters);
  // a scope the lens pills can't show — one /makers subject row, or the
  // compare tray's several makers — prints as one active pill that clears it
  const scopeChip = useMemo(() => {
    if (filters.subj) {
      let label = '', n = 0;
      for (const l of lots) {
        if (subjectKeyOf(l) !== filters.subj) continue;
        n++;
        if (!label) label = lotSubjectOf(l)?.name || '';
      }
      return { label: label || (filters.subj === OTHER_SUBJECT ? 'No subject named' : filters.subj.replace(/^[a-z]+:/, '').replace(/-/g, ' ')), n, clear: { subj: null } as Partial<FeedFilters> };
    }
    if (filters.maker && !scopeMaker && !makers.some(([s]) => s === filters.maker)) {
      const ms = filters.maker.split(',');
      const n = lots.filter(l => ms.includes(l.artist)).length;
      return { label: ms.map(m => ARTIST_LABEL[m] || m).join(' + '), n, clear: { maker: null } as Partial<FeedFilters> };
    }
    return null;
  }, [filters.subj, filters.maker, scopeMaker, makers, lots]);
  // the alert matcher stores one maker and no subject — a search it can't
  // honor is never offered (an unmatchable alert would never fire)
  const saveable = !scopeSubj && !filters.subj && !(filters.maker || '').includes(',');

  // Chrome earns its keep: a single-page feed (watches' 21 lots) doesn't
  // need sort pills or a view toggle — search + the below-market lens only.
  const showSortChrome = total > pageSize;

  const estActive = filters.sort === 'est-desc' || filters.sort === 'est-asc';

  // The sheet trigger's badge counts what the sheet itself changed: a
  // non-default sort + any refine facet. The lens's auto gap-sort does NOT
  // count — the green pill already announces that state; double-lighting
  // the badge for it would be noise. The vertical doesn't count either: the
  // category chip in the lead row is its own announcement.
  const sortTouched =
    filters.sort !== FEED_DEFAULTS.sort && !(filters.belowOnly && filters.sort === 'gap-desc');
  // (Nov 30) the ONE "Filters · n" pill: n is every lens the panel (desktop)
  // or the sheet (phone) holds. Sort counts only on a phone — its chips live
  // in the sheet there; on desktop they sit in the row beside the pill.
  const lensCount =
    (filters.belowOnly ? 1 : 0) +
    (filters.vertical !== null ? 1 : 0) +
    (filters.subj ? 1 : 0) +
    (filters.sport !== null ? 1 : 0) +
    (filters.maker !== null ? 1 : 0) +
    (filters.cat !== null ? 1 : 0) +
    (filters.win !== null ? 1 : 0) +
    (filters.house !== null ? 1 : 0) +
    (filters.minUsd !== null ? 1 : 0) +
    (filters.maxUsd !== null ? 1 : 0) +
    (filters.newOnly ? 1 : 0) +
    filters.fx.length;
  const filterCount = lensCount + (isMobile && sortTouched ? 1 : 0);
  // the desktop panel: closed until asked for — but a view that arrives with
  // lenses on (a shared link, a restored view) opens on them
  const [panelOpen, setPanelOpen] = useState<boolean | null>(null);
  const panelOn = panelOpen ?? lensCount > 0;
  const panelId = useId();

  // the below-market lens (the panel's first control; the sheet's first chip)
  const toggleBelow = () => {
    const on = !filters.belowOnly;
    if (on) {
      // remember what the reader had, then rank by the gap
      preLensSort.current = filters.sort;
      set({ belowOnly: true, sort: 'gap-desc' });
    } else {
      // lens off: restore the pre-lens sort — unless the reader
      // explicitly re-sorted while inside the lens (keep that)
      set({ belowOnly: false, sort: filters.sort === 'gap-desc' ? preLensSort.current : filters.sort });
    }
  };
  const lensPill = belowCount > 0 || pending ? (
    <button
      className="ray-toolbar-pill ray-toolbar-pill-signal"
      data-active={filters.belowOnly}
      aria-pressed={filters.belowOnly}
      onClick={toggleBelow}
    >
      Below market <i>{pending ? '—' : belowCount.toLocaleString()}</i>
    </button>
  ) : null;

  // THE SHEET — everything the desktop pill rows say, said once, at thumb
  // height. Same state, same handlers: nothing here duplicates `filters`.
  // Certificate language: microcap section heads, wrapping chip rows, a
  // butter "Done". Portaled to body (toolbar rows mask/scroll; ancestors
  // with backdrop-filter would trap position:fixed).
  const sheet = sheetOpen && typeof document !== 'undefined' ? createPortal(
    <div className="ray-feedsheet-scrim" role="presentation" onClick={closeSheet}>
      <div
        ref={sheetRef}
        className="ray-feedsheet"
        role="dialog"
        aria-modal="true"
        aria-label="Sort and filter"
        tabIndex={-1}
        onClick={e => e.stopPropagation()}
      >
        <div className="ray-feedsheet-grip" aria-hidden="true" />
        <div className="ray-feedsheet-body">
          {lensPill && (
            <>
              <div className="ray-feedsheet-head">Signal</div>
              <div className="ray-feedsheet-chips">{lensPill}</div>
            </>
          )}
          {showSortChrome && (
            <>
              <div className="ray-feedsheet-head">Sort</div>
              <div className="ray-feedsheet-chips" role="radiogroup" aria-label="Sort lots">
                {([
                  ['priority', 'Matters most'],
                  ['soonest', 'Soonest'],
                  ['gap-desc', 'Biggest gap'],
                  ...(hasBidState ? ([['bids-desc', 'Most bids']] as [FeedSort, string][]) : []),
                  ...(hasFirstSeen ? ([['newest', 'Newest']] as [FeedSort, string][]) : []),
                ] as [FeedSort, string][]).map(([key, label]) => (
                  <button
                    key={key}
                    role="radio"
                    aria-checked={filters.sort === key}
                    className="ray-toolbar-pill"
                    data-active={filters.sort === key}
                    onClick={() => set({ sort: key })}
                  >
                    {label}
                  </button>
                ))}
                <button
                  role="radio"
                  aria-checked={estActive}
                  className="ray-toolbar-pill"
                  data-active={estActive}
                  onClick={() => set({ sort: estActive ? (filters.sort === 'est-desc' ? 'est-asc' : 'est-desc') : 'est-desc' })}
                  aria-label={`Sort by estimate, ${filters.sort === 'est-asc' ? 'lowest' : 'highest'} first`}
                >
                  Estimate {filters.sort === 'est-asc' ? <Flick size={10} /> : <Flick size={10} style={{ transform: 'scaleY(-1)' }} />}
                </button>
              </div>
            </>
          )}
          {market === 'all' && verticals.length > 0 && (
            <>
              <div className="ray-feedsheet-head">Category</div>
              <div className="ray-feedsheet-chips">
                {verticals.map(v => (
                  <button
                    key={v.key}
                    className="ray-toolbar-pill ray-feedsheet-catpill"
                    data-active={filters.vertical === v.key}
                    aria-pressed={filters.vertical === v.key}
                    // selecting does NOT close the sheet — pick a category,
                    // watch Refine fill in below, keep composing
                    onClick={() => set({ vertical: filters.vertical === v.key ? null : v.key, maker: null, sport: null, category: null, cat: null, sub: null })}
                  >
                    {v.label} <i>{v.n.toLocaleString()}</i>
                  </button>
                ))}
                {filters.vertical != null && (
                  <button
                    className="ray-toolbar-pill"
                    style={{ color: 'var(--color-text-muted)' }}
                    onClick={() => set({ vertical: null, maker: null, sport: null, category: null, cat: null, sub: null })}
                  >
                    All categories
                  </button>
                )}
              </div>
            </>
          )}
          {(sports.length > 0 || makers.length > 0 || categories.length > 0) && (
            <>
              <div className="ray-feedsheet-head">Refine</div>
              <div className="ray-feedsheet-chips">
                {sports.map(([sport, n]) => (
                  <button
                    key={sport}
                    className="ray-toolbar-pill"
                    data-active={filters.sport === sport}
                    aria-pressed={filters.sport === sport}
                    onClick={() => set({ sport: filters.sport === sport ? null : sport })}
                  >
                    {SPORT_SHOWN[sport] ?? sport} <i>{n.toLocaleString()}</i>
                  </button>
                ))}
                {makers.map(([slug, n]) => (
                  <button
                    key={slug}
                    className="ray-toolbar-pill"
                    data-active={filters.maker === slug}
                    aria-pressed={filters.maker === slug}
                    disabled={n === 0 && filters.maker !== slug}
                    onClick={() => set({ maker: filters.maker === slug ? null : slug })}
                  >
                    {ARTIST_LABEL[slug] || slug} <i>{n.toLocaleString()}</i>
                  </button>
                ))}
                {subPillsOf(false)}
              </div>
            </>
          )}
          {facets.length > 0 && (
            <>
              <div className="ray-feedsheet-head">Narrow</div>
              <div className="ray-feedsheet-chips">{facetPillsOf(false)}</div>
            </>
          )}
          <div className="ray-feedsheet-head">Closing</div>
          <div className="ray-feedsheet-chips">
            {WINDOWS.map(w => (
              <button key={w.key} className="ray-toolbar-pill" data-active={filters.win === w.key} aria-pressed={filters.win === w.key}
                onClick={() => set({ win: filters.win === w.key ? null : w.key })}>
                {w.label}
              </button>
            ))}
            {newCount > 0 && (
              <button className="ray-toolbar-pill" data-active={filters.newOnly} aria-pressed={filters.newOnly}
                onClick={() => set({ newOnly: !filters.newOnly })}>
                {newLabel} <i>{newCount.toLocaleString()}</i>
              </button>
            )}
          </div>
          <div className="ray-feedsheet-head">Value</div>
          <div className="ray-feedsheet-chips">
            {VALUE_FLOORS.map(v => (
              <button key={v} className="ray-toolbar-pill" data-active={filters.minUsd === v} aria-pressed={filters.minUsd === v}
                onClick={() => set({ minUsd: filters.minUsd === v ? null : v })}>
                {fmtFloor(v)}
              </button>
            ))}
            {VALUE_CEILINGS.map(v => (
              <button key={`max-${v}`} className="ray-toolbar-pill" data-active={filters.maxUsd === v} aria-pressed={filters.maxUsd === v}
                onClick={() => set({ maxUsd: filters.maxUsd === v ? null : v })}>
                {fmtCeiling(v)}
              </button>
            ))}
          </div>
          {(filters.cat || filters.house) && (
            <>
              <div className="ray-feedsheet-head">Follow</div>
              <div className="ray-feedsheet-chips">
                {filters.cat && <FollowChip follow={catFollow(filters.cat, filters.sub)} />}
                {filters.house && <FollowChip follow={houseFollow(filters.house)} />}
              </div>
            </>
          )}
          {houses.length > 1 && (
            <>
              <div className="ray-feedsheet-head">House</div>
              <div className="ray-feedsheet-chips">
                {houses.map(([h, n]) => (
                  <button key={h} className="ray-toolbar-pill" data-active={filters.house === h} aria-pressed={filters.house === h}
                    onClick={() => set({ house: filters.house === h ? null : h })}>
                    {h} <i>{n.toLocaleString()}</i>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="ray-feedsheet-foot">
          <button
            className="ray-feedsheet-clear"
            // the exact Clear behavior the count line uses: back to defaults,
            // the reader's sort survives
            onClick={() => onChange(clearedFilters(filters))}
          >
            Clear all
          </button>
          <button className="ray-feedsheet-done" onClick={closeSheet}>Done</button>
        </div>
      </div>
    </div>,
    document.body
  ) : null;

  const sortKeys = ([
    ['priority', 'Matters most'],
    ['soonest', 'Soonest'],
    ['gap-desc', 'Biggest gap'],
    ...(hasBidState ? ([['bids-desc', 'Most bids']] as [FeedSort, string][]) : []),
    ...(hasFirstSeen ? ([['newest', 'Newest']] as [FeedSort, string][]) : []),
  ] as [FeedSort, string][]);

  return (
    <>
    {/* (Nov 30) ONE ROW, and only this row sticks: search, the sort chips, and
        a "Filters · n" pill that opens everything else (a panel on desktop,
        the sheet on a phone). The bar used to stack up to five rows of pills
        — three of them ink-filled — over the first lot. Opaque ground. */}
    <div ref={barRef} className="ray-toolbar" data-stuck={stuck || undefined} role="search" aria-label="Find lots">
      {/* hydration-safe scoped styles — NEVER a raw-text style child */}
      <style dangerouslySetInnerHTML={{ __html: `
${FEEDSHEET_CSS}
        .ray-toolbar-select {
          -webkit-appearance: none; appearance: none; cursor: pointer;
          padding-right: 26px;
          background-image: linear-gradient(45deg, transparent 50%, currentColor 50%), linear-gradient(135deg, currentColor 50%, transparent 50%);
          background-position: calc(100% - 13px) 52%, calc(100% - 9px) 52%;
          background-size: 4px 4px, 4px 4px; background-repeat: no-repeat;
        }
      ` }} />
      <div className="ray-toolbar-row ray-toolbar-row-main">
        <div className="ray-toolbar-search">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="M21 21l-4.35-4.35" />
          </svg>
          <input
            type="search"
            value={filters.query}
            onChange={e => set({ query: e.target.value })}
            placeholder={isMobile ? 'Filter these lots' : 'Filter by maker, title, reference…'}
            aria-label="Search lots"
            aria-keyshortcuts="/"
          />
          {filters.query && (
            <button className="ray-toolbar-clearq" onClick={() => set({ query: '' })} aria-label="Clear search">
              <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden="true" style={{ display: 'inline-block', verticalAlign: 'middle' }}>
                <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </button>
          )}
        </div>

        {/* (Nov 30, the upgrade) ONE sort control: a quiet pill that names the
            order ("Sort · Matters most"). The row was six sort chips wide. */}
        {showSortChrome && !isMobile && (
          <label className="ray-toolbar-sort">
            <span>Sort</span>
            <select
              aria-label="Sort lots"
              value={filters.sort}
              onChange={e => set({ sort: e.target.value as FeedSort })}
            >
              {sortKeys.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              <option value="est-desc">Highest estimate</option>
              <option value="est-asc">Lowest estimate</option>
            </select>
          </label>
        )}

        <button
          type="button"
          className="lx-pill lx-pill--sm lx-pill--quiet ray-toolbar-filters"
          aria-haspopup={isMobile ? 'dialog' : undefined}
          aria-expanded={isMobile ? sheetOpen : panelOn}
          aria-controls={isMobile ? undefined : panelId}
          data-on={filterCount > 0 || undefined}
          onClick={e => { if (isMobile) { openSheet(e); return; } setPanelOpen(!panelOn); }}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
            <path d="M4 7h16M7 12h10M10 17h4" />
          </svg>
          <span className="ray-toolbar-filters-word">Filters</span>{filterCount > 0 ? <i>{filterCount}</i> : null}
        </button>

        {/* the layout switch, at every width: a list (the table on a desktop,
            the lot cells on a phone) or the photo grid */}
        {showToggle && total > 2 && (
          <span className="ray-viewtoggle" role="radiogroup" aria-label="Lot layout">
            <button role="radio" aria-checked={view === 'table'} aria-label="List view" data-lx-tip="List" data-active={view === 'table'} onClick={() => onViewChange('table')}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3.5" y="4.5" width="5" height="5" rx="1.2"/><rect x="3.5" y="14.5" width="5" height="5" rx="1.2"/><path d="M12 7h8.5M12 17h8.5"/></svg>
            </button>
            <button role="radio" aria-checked={view === 'grid'} aria-label="Photo grid" data-lx-tip="Photos" data-active={view === 'grid'} onClick={() => onViewChange('grid')}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/></svg>
            </button>
          </span>
        )}
      </div>
    </div>

    {/* THE TAIL — everything a reader sets once and then reads under: it
        scrolls away with the page instead of pinning a slab over the table */}
    <div className="ray-toolbar-tail">
      {!isMobile && panelOn && (
        <div id={panelId} className="ray-toolbar-panel" role="group" aria-label="Filters">
          {/* LEAD ROW — never scrolled, never masked: the signal lens + the
              category control live here so the portal menu can never be
              clipped (v1 rendered it inside the masked scroll row). */}
          <div className="ray-toolbar-row ray-toolbar-row-lead" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {lensPill && (
              <>
                {lensPill}
                <span className="ray-toolbar-divider" aria-hidden="true" />
              </>
            )}

            {market === 'all' && (verticals.length > 0 || pending) && filters.vertical == null && (
              // (Nov 30) a quiet pill: the category chooser was a third
              // ink-filled primary in the bar
              <button
                ref={catTriggerRef}
                className="ray-toolbar-pill ray-cat-pill"
                aria-haspopup="menu"
                aria-expanded={catOpen}
                onClick={e => { e.stopPropagation(); catOpen ? setCatOpen(false) : openCat(); }}
              >
                Category <Flick size={10} style={{ transform: 'rotate(90deg)' }} />
              </button>
            )}
            {market === 'all' && filters.vertical != null && (() => {
              const v = verticals.find(x => x.key === filters.vertical);
              return (
                <>
                  <button
                    className="ray-toolbar-pill"
                    data-active
                    title="Clear category"
                    onClick={() => set({ vertical: null, maker: null, sport: null, category: null, cat: null, sub: null })}
                  >
                    {v ? v.label : filters.vertical} {v && <i>{v.n.toLocaleString()}</i>}
                  </button>
                  <button ref={catTriggerRef} className="ray-toolbar-pill ray-cat-pill" aria-haspopup="menu" aria-expanded={catOpen} onClick={e => { e.stopPropagation(); catOpen ? setCatOpen(false) : openCat(); }}>
                    Change category
                  </button>
                </>
              );
            })()}
            {scopeChip && (
              <button className="ray-toolbar-pill" data-active title="Clear" onClick={() => set(scopeChip.clear)}>
                {scopeChip.label} {scopeChip.n > 0 && <i>{scopeChip.n.toLocaleString()}</i>}
              </button>
            )}
            {market !== 'all' && onMarketReset && (
              <button className="ray-toolbar-pill" onClick={onMarketReset}>
                <Flick size={10} style={{ transform: 'scaleX(-1)', marginLeft: 0, marginRight: 5 }} /> Total market
              </button>
            )}
            {/* a scoped book (a maker page) has no category / market pill
                here: the lens's own divider already separates the windows */}
            {(market === 'all' || onMarketReset) && <span className="ray-toolbar-divider" aria-hidden="true" />}
            {WINDOWS.map(w => (
              <button key={w.key} className="ray-toolbar-pill" data-active={filters.win === w.key} aria-pressed={filters.win === w.key}
                onClick={() => set({ win: filters.win === w.key ? null : w.key })}>
                {w.label}
              </button>
            ))}
            {newCount > 0 && !pending && (
              <button className="ray-toolbar-pill" data-active={filters.newOnly} aria-pressed={filters.newOnly}
                onClick={() => set({ newOnly: !filters.newOnly })}>
                {newLabel} <i>{newCount.toLocaleString()}</i>
              </button>
            )}
            {houses.length > 1 && !pending && (
              <select className="ray-toolbar-pill ray-toolbar-select" aria-label="Auction house" data-active={filters.house != null}
                value={filters.house ?? ''} onChange={e => set({ house: e.target.value || null })}>
                <option value="">All houses</option>
                {houses.map(([h, n]) => <option key={h} value={h}>{h} ({n.toLocaleString()})</option>)}
              </select>
            )}
            <select className="ray-toolbar-pill ray-toolbar-select" aria-label="Value" data-active={filters.minUsd != null || filters.maxUsd != null}
              value={valueOptionOf(filters)} onChange={e => set(valuePatchOf(e.target.value))}>
              <option value="">Any value</option>
              {VALUE_FLOORS.map(v => <option key={`min:${v}`} value={`min:${v}`}>{fmtFloor(v)}</option>)}
              {VALUE_CEILINGS.map(v => <option key={`max:${v}`} value={`max:${v}`}>{fmtCeiling(v)}</option>)}
            </select>
            {filters.cat && <FollowChip follow={catFollow(filters.cat, filters.sub)} />}
            {filters.house && <FollowChip follow={houseFollow(filters.house)} />}
          </div>

          {/* REFINE ROW — only once a category exists (top pills or the chooser):
              sports / makers / mediums scroll behind the fade as before. */}
          {!pending && (sports.length > 0 || makers.length > 0 || categories.length > 0) && (
            <div className="ray-toolbar-row ray-toolbar-row-filters ray-markets-fade">
            {sports.map(([sport, n]) => (
              <button
                key={sport}
                className="ray-toolbar-pill"
                data-active={filters.sport === sport}
                aria-pressed={filters.sport === sport}
                onClick={() => set({ sport: filters.sport === sport ? null : sport })}
              >
                {SPORT_SHOWN[sport] ?? sport} <i>{n.toLocaleString()}</i>
              </button>
            ))}

            {sports.length > 0 && makers.length > 0 && <span className="ray-toolbar-divider" aria-hidden="true" />}

            {makers.map(([slug, n]) => (
              <button
                key={slug}
                className="ray-toolbar-pill"
                data-active={filters.maker === slug}
                aria-pressed={filters.maker === slug}
                disabled={n === 0 && filters.maker !== slug}
                onClick={() => set({ maker: filters.maker === slug ? null : slug })}
              >
                {ARTIST_LABEL[slug] || slug} <i>{n.toLocaleString()}</i>
              </button>
            ))}

            {categories.length > 0 && (sports.length > 0 || makers.length > 0) && <span className="ray-toolbar-divider" aria-hidden="true" />}

            {subPillsOf(true)}
            </div>
          )}

          {!pending && facets.length > 0 && (
            <div className="ray-toolbar-row ray-toolbar-row-filters ray-markets-fade" role="group" aria-label="Narrow">
              {facetPillsOf(true)}
            </div>
          )}
        </div>
      )}

      {/* a phone composes in the sheet; the two pills that are not lenses of
          it (a scope that clears, the way back to the total market) sit here */}
      {isMobile && (scopeChip || (market !== 'all' && onMarketReset)) && (
        <div className="ray-toolbar-row">
          {scopeChip && (
            <button className="ray-toolbar-pill" data-active title="Clear" onClick={() => set(scopeChip.clear)}>
              {scopeChip.label} {scopeChip.n > 0 && <i>{scopeChip.n.toLocaleString()}</i>}
            </button>
          )}
          {market !== 'all' && onMarketReset && (
            <button className="ray-toolbar-pill" onClick={onMarketReset}>
              <Flick size={10} style={{ transform: 'scaleX(-1)', marginLeft: 0, marginRight: 5 }} /> Total market
            </button>
          )}
        </div>
      )}
      {catMenu}
      {sheet}

      {/* Count + Clear live OUTSIDE the masked scroll row — the fade mask
          must never dissolve the one control that undoes a filter. */}
      <span className="ray-toolbar-count">
        {/* ONE persistent polite region (a region that mounts with its text
            is never announced): the count a filter change lands on */}
        <span role="status" aria-live="polite">
          {isFiltered ? <>{shown.toLocaleString()} of {total.toLocaleString()}</> : (countLabel ?? <>{pending ? '—' : total.toLocaleString()} {!pending && total === 1 ? 'lot' : 'lots'}</>)}
        </span>
        {isFiltered ? (
          <>
            <button className="ray-toolbar-reset" onClick={() => onChange(clearedFilters(filters))}>
              Clear
            </button>
            {saveable && <SaveSearch filters={scopeMaker ? { ...filters, maker: scopeMaker } : filters} market={effectiveMarket} />}
          </>
        ) : null}
        {onResetView && (
          <button className="ray-toolbar-reset" onClick={onResetView} title="This view was restored from your last visit">
            Reset view
          </button>
        )}
      </span>
    </div>
    </>
  );
}
