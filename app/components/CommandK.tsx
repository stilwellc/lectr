'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useDialogFocus } from './useDialogFocus';
import { createPortal, flushSync } from 'react-dom';
import { useRouter } from 'next/navigation';
import { ARTISTS, MARKETS } from '../constants';
import { drillLabelOf } from '../lib/lot-labels';
import { useMarket, MARKET_PATH } from '../lib/market';
import { useRayDataWhen } from '../hooks/useRayData';
import { refLabel, httpsImg, sizedImg } from '../utils';
import { loadRefList, searchSoldEx, type RefRow, type SoldResult } from '../lib/search-index';
import {
  buildPaletteIndex, rankPalette, soldQueryOf, categoryItems, warmPaletteLots,
  type PaletteItem, type PaletteEntity, type PaletteSection,
} from '../lib/palette-search';
import ArtistAvatar from './ArtistAvatar';
import { makerHref, retiredTarget } from '../lib/entity/retired';
import { loadEntities } from '../hooks/useEntities';
import { entityIdOf } from '../lib/entity/live';
import { pageHrefOf } from '../lib/entity/kinds';
import { isOnBlock, localToday, closeDayOf, formatDate } from '../utils';
import { makerLineOf } from '../lib/lot-labels';
import { formatEstimate } from '../lib/estimate-text';
import { recordSignal } from '../lib/recs-signals';
import { setTrail } from '../lib/lot-trail';

type Item = PaletteItem;

/** the roster makers — every ARTISTS slug that is a real maker page (the
 *  retired pseudo-makers live on as /sub slices and feeds, never as names) */
const MAKERS = ARTISTS.filter(a => !retiredTarget(a.slug));

/** case- and accent-blind text ("Prouve" finds Prouvé) */
export function fold(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** a name's match tier for a folded query (lower is better; null = no hit):
 *  0 exact · 1 the name (or one of its words) starts with each word ·
 *  2 every word inside the name · 3 only the hint carries the words */
export function nameTier(label: string, hint: string, needle: string): number | null {
  const l = fold(label);
  if (l === needle) return 0;
  const words = needle.split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  const lw = l.split(/[^a-z0-9]+/).filter(Boolean);
  if (words.every(w => lw.some(x => x.startsWith(w)))) return 1;
  if (words.every(w => l.includes(w))) return 2;
  const h = `${l} ${fold(hint)}`;
  return words.every(w => h.includes(w)) ? 3 : null;
}

/** the entity kinds the palette names (makers come from ARTISTS; clean
 *  sub-categories from the drills) */
const SUBKIND_NOUN: Record<string, string> = {
  player: 'player', pokemon: 'Pokémon', film: 'film', mission: 'mission', person: 'person',
  team: 'team', brand: 'brand', franchise: 'franchise', band: 'band', set: 'set',
};
interface EntityHit extends PaletteEntity { market: string }

/** Any surface can open the palette by dispatching this window event —
 *  the nav's Find-a-maker pill and the Terminal's search affordance use it. */
export const OPEN_CK_EVENT = 'lectr:open-ck';

/** A button that opens the palette from anywhere — a server-rendered page
 *  (the 404) can place one without owning a click handler. */
export function OpenSearchButton({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <button type="button" className={className} aria-haspopup="dialog" onClick={() => window.dispatchEvent(new Event(OPEN_CK_EVENT))}>
      {children}
    </button>
  );
}

/** the reader's last few typed searches — this device only */
const RECENT_KEY = 'lectr-ck-recent';
function readRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(v) ? v.filter(x => typeof x === 'string').slice(0, 6) : [];
  } catch { return []; }
}
function pushRecent(term: string): void {
  const t = term.trim();
  if (t.length < 2) return;
  try {
    const next = [t, ...readRecent().filter(x => x.toLowerCase() !== t.toLowerCase())].slice(0, 6);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch { /* storage blocked */ }
}

/** a row's leading mark when it has no photo or face of its own */
function KindGlyph({ kind }: { kind: Item['kind'] }) {
  const d = kind === 'sold'
    ? <><circle cx="12" cy="12" r="7.5" /><path d="M12 8v4.2l2.8 1.7" /></>
    : kind === 'ref'
    ? <path d="M9.5 4.5 8 19.5M16 4.5l-1.5 15M5 9.5h14.5M4.5 14.5H19" />
    : kind === 'sub'
    ? <><rect x="4.5" y="4.5" width="6.3" height="6.3" rx="1.2" /><rect x="13.2" y="4.5" width="6.3" height="6.3" rx="1.2" /><rect x="4.5" y="13.2" width="6.3" height="6.3" rx="1.2" /><rect x="13.2" y="13.2" width="6.3" height="6.3" rx="1.2" /></>
    : kind === 'lot'
    ? <><rect x="4.5" y="5.5" width="15" height="13" rx="2" /><path d="m7.5 15.5 3.2-3.6 2.4 2.4 1.7-1.8 2.7 3" /></>
    : <path d="M5.5 12h13M13 6.5l5.5 5.5-5.5 5.5" />;
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
  );
}

/**
 * CommandK — jump anywhere. ⌘K / Ctrl-K (or the OPEN_CK_EVENT window event)
 * opens a palette over sections and every tracked artist (with live-lot
 * counts); type to filter, arrows to move, Enter to go. With an empty query
 * it is a grouped BROWSE — the full maker roster under microcap market
 * headers. Rendered in a portal above everything.
 */
export default function CommandK({ upcomingCounts, savedCount = 0 }: { upcomingCounts: Record<string, number>; savedCount?: number }) {
  const [open, setOpen] = useState(false);

  // a browser Back/Forward while the palette is open must not strand it over
  // the destination page (audit-navbugs defect 5)
  useEffect(() => {
    const close = () => setOpen(false);
    window.addEventListener('popstate', close);
    return () => window.removeEventListener('popstate', close);
  }, []);
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const [recent, setRecent] = useState<string[]>([]);
  const seedQ = useRef('');
  useEffect(() => { if (open) setRecent(readRecent()); }, [open]);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const { market } = useMarket();
  const homePath = MARKET_PATH[market] || '/';
  // the live book loads only once the palette opens (or any page loaded it)
  const { allLots, market: marketData } = useRayDataWhen(open);
  const upcomingLots = useMemo(() => allLots.filter(l => l.status === 'upcoming' && l.title), [allLots]);

  // THE ARCHIVE (Oct 8): the static search index (scripts/emit-search-index)
  // was built but never wired — the palette only searched live lots while
  // promising the corpus. Refs load when the palette opens; sold hits are
  // fetched per keystroke (debounced; shards are module-cached).
  const [refs, setRefs] = useState<RefRow[]>([]);
  // the archive's answer, tagged with the query it answers (a stale answer
  // never renders under a newer query)
  const [sold, setSold] = useState<(SoldResult & { q: string }) | null>(null);
  useEffect(() => { if (open && !refs.length) loadRefList().then(setRefs).catch(() => {}); }, [open, refs.length]);
  // THE NAMES (Oct 10): players, Pokémon, films, missions, sets — the entity
  // summaries (pages/entities-all.json, module-cached by useEntities). Loaded
  // when the palette first opens; a build without the file just has none.
  const [ents, setEnts] = useState<EntityHit[] | null>(null);
  useEffect(() => {
    if (!open || ents) return;
    let on = true;
    loadEntities('all').then(f => {
      if (!on) return;
      const out: EntityHit[] = [];
      for (const e of f?.entities || []) {
        if (e.kind !== 'player' && e.kind !== 'subject' && e.kind !== 'set') continue;
        const noun = SUBKIND_NOUN[e.subKind || e.kind] || e.kind;
        const mk = MARKETS.find(m => m.key === e.market)?.short;
        out.push({
          id: e.id, label: e.label, market: e.market,
          // a player's sport; everyone else their market (a Pokémon's
          // "discipline" is its median's era, not the name's)
          hint: [noun, e.kind === 'player' && e.discipline ? e.discipline : mk].filter(Boolean).join(' · '),
          path: e.page || pageHrefOf(e.id),
          sold: e.sold || 0,
        });
      }
      setEnts(out);
    }).catch(() => { if (on) setEnts([]); });
    return () => { on = false; };
  }, [open, ents]);
  // live lots per entity (the build's ek stamp), counted only while open
  const liveByEntity = useMemo(() => {
    const m = new Map<string, number>();
    if (!open || !ents?.length) return m;
    const today = localToday();
    for (const l of allLots) {
      if (!isOnBlock(l, today)) continue;
      const id = entityIdOf(l);
      if (id) m.set(id, (m.get(id) || 0) + 1);
    }
    return m;
  }, [open, ents, allLots]);


  const items = useMemo<Item[]>(() => {
    // "On the block" is scoped to the current lander — the count says only
    // what that feed will actually render.
    const onBlockCount = ARTISTS
      .filter(a => market === 'all' || a.market === market)
      .reduce((s, a) => s + (upcomingCounts[a.slug] || 0), 0);
    return [
      // (sentence case, the More sheet's own words: one name and one line per room everywhere)
      { label: 'Home', hint: 'The market today', path: homePath, kind: 'section' as const },
      { label: 'Value', hint: 'Below-market lots, ranked', path: '/value', kind: 'section' as const },
      { label: 'Makers', hint: 'Every maker, player and name', path: '/makers', kind: 'section' as const },
      { label: 'Analytics', hint: 'The market, measured', path: '/analytics', kind: 'section' as const },
      { label: 'The record', hint: 'How the flagged lots closed', path: '/receipts', kind: 'section' as const },
      { label: 'Blog', hint: 'Notes from the desk', path: '/blog', kind: 'section' as const },
      { label: 'How lectr works', hint: 'The engine, in plain words', path: '/about', kind: 'section' as const },
      // the identity entry sits last among the rooms — same order as the nav bar
      { label: `Desk${savedCount > 0 ? ` · ${savedCount}` : ''}`, hint: 'Watching · For you · My max', path: '/profile', kind: 'section' as const },
      {
        label: onBlockCount > 0 ? `On the block · ${onBlockCount.toLocaleString('en-US')}` : 'On the block',
        hint: 'The live feed',
        path: homePath === '/' ? '/#on-the-block' : `${homePath}#on-the-block`,
        kind: 'section' as const,
      },
      ...MARKETS.map(m => ({
        label: m.label,
        hint: m.tagline,
        path: MARKET_PATH[m.key],
        kind: 'market' as const,
      })),
      ...MAKERS.map(a => ({
        label: a.label,
        hint: upcomingCounts[a.slug]
          ? `${a.market} · ${upcomingCounts[a.slug]} live ${upcomingCounts[a.slug] === 1 ? 'lot' : 'lots'}`
          : `${a.market} maker`,
        path: makerHref(a.slug),
        kind: 'maker' as const,
      })),
      // Sub-market dossiers — search-only (browseItems never includes 'sub',
      // so the curated empty-query index stays as-is). This is what lets a
      // one-word query like "daytona" land somewhere real instead of
      // "Nothing matches": the model family IS the entry.
      ...Object.values(marketData?.drills || {}).flat().map(d => ({
        label: drillLabelOf(d.slug, d.label),
        hint: `sub-market · ${d.vertical} · ${d.lots.toLocaleString()} lots tracked`,
        path: `/sub/${d.slug.replace(':', '/')}`,
        kind: 'sub' as const,
      })),
      // the retired category pages (Meteorites, Graded Cards, Film & TV …),
      // search-only, linking where each category lives now
      ...categoryItems(upcomingCounts),
    ];
  }, [upcomingCounts, savedCount, market, homePath, marketData]);

  const busyCount = useRef(0);
  // Empty-query BROWSE: sections first, then each live market as a microcap
  // header row followed by its makers — the grouped index the nav dropdown
  // used to carry. The market row itself navigates to the lander.
  const browseItems = useMemo<Item[]>(() => {
    const sections = items.filter(i => i.kind === 'section');
    // (Nov 30) SUGGESTED: the six makers with the most lots on the block now
    const busy = MAKERS
      .filter(a => (upcomingCounts[a.slug] || 0) > 0)
      .sort((a, b) => (upcomingCounts[b.slug] || 0) - (upcomingCounts[a.slug] || 0))
      .slice(0, 6)
      .map(a => items.find(i => i.kind === 'maker' && i.path === makerHref(a.slug)))
      .filter(Boolean) as Item[];
    busyCount.current = busy.length;
    const grouped: Item[] = [];
    for (const m of MARKETS.filter(m => m.live && m.key !== 'all')) {
      const makers = MAKERS
        .filter(a => a.market === m.key)
        .map(a => items.find(i => i.kind === 'maker' && i.path === makerHref(a.slug)))
        .filter(Boolean) as Item[];
      const marketItem = items.find(i => i.kind === 'market' && i.path === MARKET_PATH[m.key]);
      if (marketItem) grouped.push(marketItem);
      grouped.push(...makers);
    }
    return [...sections, ...busy, ...grouped];
  }, [items, upcomingCounts]);

  // SEARCH (W3, Oct 11 2026) — app/lib/palette-search ranks every source
  // into sections: Go to · Names · On the block · References · Sold archive.
  // The index (names, typo vocabulary) builds when the palette opens; the
  // live book's search text builds in the first idle slot after.
  const index = useMemo(() => {
    if (!open) return null;
    const mk = new Map((ents || []).map(e => [e.id, e.market]));
    return buildPaletteIndex({
      items, ents: ents || [], entMarket: id => mk.get(id),
      liveByEntity, upcomingLots, refs, refLabel,
    });
  }, [open, items, ents, liveByEntity, upcomingLots, refs]);
  useEffect(() => {
    if (!index) return;
    const w = window as Window & { requestIdleCallback?: (cb: () => void) => number; cancelIdleCallback?: (h: number) => void };
    if (w.requestIdleCallback) { const h = w.requestIdleCallback(() => warmPaletteLots(index)); return () => w.cancelIdleCallback?.(h); }
    const t = setTimeout(() => warmPaletteLots(index), 200);
    return () => clearTimeout(t);
  }, [index]);
  // the sold archive, per keystroke (debounced; shards + blocks are module-cached)
  const soldQ = index && q.trim().length >= 3 ? soldQueryOf(q, index) : '';
  useEffect(() => {
    if (!open || !soldQ.trim()) { setSold(null); return; }
    let live = true;
    const t = setTimeout(() => {
      searchSoldEx(soldQ, 5)
        .then(r => { if (live) setSold({ ...r, q: soldQ }); })
        .catch(() => { if (live) setSold({ hits: [], total: null, fixed: {}, q: soldQ }); });
    }, 200);
    return () => { live = false; clearTimeout(t); };
  }, [soldQ, open]);
  const soldNow = sold && sold.q === soldQ ? sold : null;
  const soldPending = !!soldQ.trim() && !soldNow;

  const sections = useMemo<PaletteSection[]>(() => {
    if (!index || !q.trim()) return [];
    return rankPalette(q, index, soldNow?.hits || [], soldNow?.total ?? null).sections;
  }, [index, q, soldNow]);

  // a live lot's row wears its photo (the palette's rows carry only a path)
  const lotImg = useMemo(() => {
    const m = new Map<string, string>();
    if (!open) return m;
    for (const l of upcomingLots) if (l.imageUrl) m.set(`/lot?id=${encodeURIComponent(l.id)}`, l.imageUrl);
    return m;
  }, [open, upcomingLots]);

  // (Nov 30) five "Rolex · Chronograph · on the block" rows were one row five times: a lot's second line carries what
  // tells it from its neighbours — the maker, its reference or model, the estimate (or the live bid), the close day
  const lotHint = useMemo(() => {
    const m = new Map<string, string>();
    if (!open) return m;
    const today = localToday();
    for (const l of upcomingLots) {
      const maker = makerLineOf(l).name;
      const ref = l.reference ? refLabel(l.reference) : null;
      const money = formatEstimate(l);
      const day = closeDayOf(l);
      const when = !day || !/^\d{4}-\d{2}-\d{2}/.test(day) ? null
        : day.slice(0, 10) === today ? 'closes today'
        : `closes ${formatDate(day, day.slice(0, 4) === today.slice(0, 4) ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' })}`;
      const bits = [maker, ref && !(maker || '').toLowerCase().includes(ref.toLowerCase()) ? ref : null, money && money !== '—' ? money : null, when, l.auctionHouse].filter(Boolean);
      if (bits.length) m.set(`/lot?id=${encodeURIComponent(l.id)}`, bits.join(' · '));
    }
    return m;
  }, [open, upcomingLots]);

  const browsing = q.trim() === '';
  // keyboard nav + Enter index into the SAME flat list that renders
  const shown = useMemo(() => (browsing ? browseItems : sections.flatMap(s => s.rows)), [browsing, browseItems, sections]);
  // where each section starts in `shown` (PageDown / PageUp jump between them)
  const starts = useMemo(() => {
    const out: number[] = [];
    let at = 0;
    for (const s of sections) { out.push(at); at += s.rows.length; }
    return out;
  }, [sections]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(o => !o);
      } else if (e.key === 'Escape') {
        setOpen(false);
      }
    }
    // opened by a tap (the phone's Search tab): render and focus the field
    // inside the same gesture, or a phone will not raise its keyboard
    const onOpenEvent = () => {
      try { flushSync(() => setOpen(true)); } catch { setOpen(true); }
      inputRef.current?.focus();
    };
    // a link can open the palette, with a term or without: /#search, /#search=daytona
    // (on arrival, and when a link on the page itself changes only the hash)
    const openFromHash = () => {
      const hash = window.location.hash;
      if (hash !== '#search' && !hash.startsWith('#search=')) return;
      let term = '';
      try { term = decodeURIComponent(hash.slice(8)); } catch { /* a malformed escape: open empty */ }
      seedQ.current = term;
      setQ(term); // (already open: the open effect will not run again)
      setOpen(true);
      // the hash did its job: a reload (or a shared link) does not reopen the palette
      try { window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}`); } catch { /* ignore */ }
    };
    openFromHash();
    window.addEventListener('hashchange', openFromHash);
    window.addEventListener('keydown', onKey);
    window.addEventListener(OPEN_CK_EVENT, onOpenEvent);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(OPEN_CK_EVENT, onOpenEvent);
      window.removeEventListener('hashchange', openFromHash);
    };
  }, []);

  // Tab stays inside the palette; focus returns to the opener on close
  // (the input takes initial focus itself, below)
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useDialogFocus(open, dialogRef, { initial: 'none' });
  // the page behind does not scroll while the palette is open (a phone's
  // full-screen palette rubber-banded the feed under it)
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [open]);
  useEffect(() => {
    if (open) {
      // empty on every open, unless a link opened it with a term (#search=…)
      setQ(seedQ.current);
      seedQ.current = '';
      setIdx(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  // a typed term starts with NO row selected: Enter then means "show me the results"
  useEffect(() => { setIdx(q.trim() ? -1 : 0); }, [q]);

  // the browse roster overflows the list viewport — keep the keyboard
  // highlight visible as the arrows walk it
  useEffect(() => {
    const el = listRef.current?.querySelector('[data-active="true"]');
    // a section's first row brings its header along
    const grp = el?.parentElement;
    const head = grp?.getAttribute('role') === 'group' && grp.children[1] === el ? grp.children[0] : null;
    head?.scrollIntoView({ block: 'nearest' });
    el?.scrollIntoView({ block: 'nearest' });
  }, [idx]);

  // (Nov 30) THE PANEL ENDS ON A WHOLE ROW — the list's height cap cut the
  // last visible row through its text. At rest the cap steps back to the
  // bottom of the last row that fits whole (scrolling is untouched).
  useEffect(() => {
    const list = listRef.current;
    if (!open || !list) return;
    list.style.maxHeight = '';
    // a phone's palette is a full-screen sheet: the list fills it
    if (window.matchMedia('(max-width: 600px)').matches) return;
    const cap = list.clientHeight;
    if (list.scrollHeight <= cap + 1) return;
    const top = list.getBoundingClientRect().top - list.scrollTop;
    let fit = 0;
    list.querySelectorAll<HTMLElement>('[role="option"]').forEach(el => {
      const b = el.getBoundingClientRect().bottom - top;
      if (b <= cap - 6 && b > fit) fit = b;
    });
    // (+3, not the row's own 6px inset: the next row's photo starts 6px below and showed as a sliver)
    if (fit > 120) list.style.maxHeight = `${Math.ceil(fit + 3)}px`;
  }, [open, shown, soldPending]);

  // THE RESULTS STATE: every live lot matching the term, as the home list
  // itself (All lots, filtered) — where Enter with no row selected lands
  const live = sections.find(x => x.key === 'live') || null;
  const liveCount = live ? (live.count ?? live.rows.length) : 0;
  const resultsHref = q.trim() ? `/?${new URLSearchParams({ q: q.trim(), tab: 'all' }).toString()}#on-the-block` : null;
  function remember() {
    // the typed term only (never the pick) — on-device (app/lib/recs-signals)
    if (q.trim().length >= 3) recordSignal('search', q);
    pushRecent(q);
  }
  function go(item: Item) {
    remember();
    // a lot opened from search: Previous / Next walk the matches, and "Back to
    // Search" reopens the palette on the same term
    if (item.kind === 'lot' && live) {
      const ids = live.rows.map(r => { try { return new URLSearchParams(r.path.split('?')[1] || '').get('id') || ''; } catch { return ''; } });
      setTrail(ids, 'Search', `${window.location.pathname}${window.location.search}#search=${encodeURIComponent(q.trim())}`);
    }
    setOpen(false);
    router.push(item.path);
  }
  function goResults() {
    if (!resultsHref) return;
    remember();
    setOpen(false);
    router.push(resultsHref);
  }

  function renderRow(item: Item, i: number, className: string, keyPrefix = '') {
    const img = item.kind === 'lot' ? lotImg.get(item.path) : undefined;
    const head = className.includes('kicker');
    return (
      <button
        key={`${keyPrefix}${item.kind}-${item.label}-${item.path}`}
        id={`ray-ck-opt-${i}`}
        role="option"
        aria-selected={i === idx}
        className={className}
        data-kind={item.kind}
        data-active={i === idx}
        onMouseEnter={() => setIdx(i)}
        onClick={() => go(item)}
      >
        {/* the row's face: the lot's photo, a maker's disc, else a quiet mark */}
        {!head && (
          <span className="ray-ck-lead" data-kind={item.kind} aria-hidden="true">
            {img
              ? <><KindGlyph kind="lot" /><img src={sizedImg(httpsImg(img), 120)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={e => { e.currentTarget.style.display = 'none'; }} /></>
              : (item.kind === 'maker' || item.kind === 'entity')
              ? <ArtistAvatar label={item.label} size={32} />
              : <KindGlyph kind={item.kind} />}
          </span>
        )}
        <span className="ray-ck-text">
          <span className="ray-ck-label">{item.label}</span>
          <span className="ray-ck-hint">{(item.kind === 'lot' && lotHint.get(item.path)) || item.hint}</span>
        </span>
      </button>
    );
  }

  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    <div className="ray-ck-overlay" onClick={() => setOpen(false)} role="presentation">
      <div
        ref={dialogRef}
        className="ray-ck"
        role="dialog"
        aria-modal="true"
        aria-label="Search lectr"
        style={{ fontVariantNumeric: 'tabular-nums' }}
        onClick={e => e.stopPropagation()}
      >
        {/* ONE head row: the field, and a close control that is a real
            button at every width (a phone has no esc key) */}
        <div className="ray-ck-head">
          <svg className="ray-ck-ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="M21 21l-4.35-4.35" />
          </svg>
          <span className="sr-only" id="ray-ck-what">Search live lots, makers and players, references, and the sold archive</span>
          <input
            ref={inputRef}
            className="ray-ck-input"
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="Search lots, makers, references"
            aria-label="Search"
            aria-describedby="ray-ck-what"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="search"
            role="combobox"
            aria-expanded="true"
            aria-controls="ray-ck-listbox"
            aria-activedescendant={shown[idx] ? `ray-ck-opt-${idx}` : undefined}
            onKeyDown={e => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setIdx(i => Math.min(i + 1, shown.length - 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setIdx(i => Math.max(i - 1, 0)); }
              // PageDown / PageUp: the next / previous section's first row
              else if (e.key === 'PageDown' && starts.length) { e.preventDefault(); setIdx(i => starts.find(s => s > i) ?? i); }
              else if (e.key === 'PageUp' && starts.length) { e.preventDefault(); setIdx(i => [...starts].reverse().find(s => s < i) ?? 0); }
              else if (e.key === 'Enter') {
                e.preventDefault();
                if (shown[idx]) go(shown[idx]);
                // nothing selected: the results list when live lots match, else the best match
                else if (liveCount > 0) goResults();
                else if (shown[0]) go(shown[0]);
              }
            }}
          />
          {q && (
            <button type="button" className="ray-ck-clear" onClick={() => { setQ(''); inputRef.current?.focus(); }} aria-label="Clear the search">Clear</button>
          )}
          <button type="button" className="ray-ck-close" onClick={() => setOpen(false)} aria-label="Close search">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
              <path d="M2.5 2.5l9 9M11.5 2.5l-9 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        {/* the reader's last searches: one tap puts the term back in the field */}
        {browsing && recent.length > 0 && (
          <div className="ray-ck-recent" role="group" aria-label="Recent searches">
            <span className="lx-kicker">Recent</span>
            <div>
              {recent.map(t => (
                <button key={t} type="button" className="lx-chip" onClick={() => { setQ(t); inputRef.current?.focus(); }}>{t}</button>
              ))}
            </div>
          </div>
        )}
        <div className="ray-ck-list" role="listbox" id="ray-ck-listbox" ref={listRef}>
          {shown.length === 0 ? (
            soldPending ? <div className="ray-ck-empty">Searching the sold archive…</div> : (
              <div className="ray-ck-empty ray-ck-none">
                <p>Nothing matches &ldquo;{q.trim()}&rdquo;.</p>
                <div>
                  <button type="button" className="lx-pill lx-pill--sm" onClick={() => { setOpen(false); router.push('/makers'); }}>Browse makers</button>
                  <button type="button" className="lx-pill lx-pill--sm" onClick={() => { setOpen(false); router.push('/value'); }}>See the value desk</button>
                </div>
              </div>
            )
          ) : browsing ? (
            (() => {
              // browse: "Go to" (the rooms), "Busiest on the block" (the six
              // makers with the most live lots), then the roster — each market
              // row a group header that is still a real option (its lander)
              const nSec = shown.findIndex(x => x.kind !== 'section');
              const secEnd = nSec < 0 ? shown.length : nSec;
              const busyEnd = secEnd + busyCount.current;
              return (
                <>
                  <div className="lx-kicker ray-ck-sec">Go to</div>
                  {shown.slice(0, secEnd).map((item, i) => renderRow(item, i, 'ray-ck-item'))}
                  {busyEnd > secEnd && <div className="lx-kicker ray-ck-sec">Busiest on the block</div>}
                  {shown.slice(secEnd, busyEnd).map((item, i) => renderRow(item, secEnd + i, 'ray-ck-item', 'busy-'))}
                  {shown.slice(busyEnd).map((item, i) => renderRow(item, busyEnd + i, item.kind === 'market' ? 'ray-ck-item kicker' : 'ray-ck-item'))}
                </>
              );
            })()
          ) : (
            sections.map((sec, si) => (
              <div key={sec.key} role="group" aria-labelledby={`ray-ck-sec-${sec.key}`}>
                <div id={`ray-ck-sec-${sec.key}`} className="lx-kicker ray-ck-sec">
                  {/* (Nov 30) the count is the number of rows printed; when
                      more matched than fit, it says so ("4 of 5") — the head
                      read "References · 5" over four rows */}
                  {sec.title} · {sec.rows.length.toLocaleString()}
                  {sec.count != null && sec.count > sec.rows.length ? ` of ${sec.count.toLocaleString()}` : ''}
                  {sec.key === 'sold' && soldNow && Object.keys(soldNow.fixed).length
                    ? ` · read as ${Object.values(soldNow.fixed).map(w => `“${w}”`).join(' ')}`
                    : ''}
                </div>
                {sec.rows.map((item, ri) => renderRow(item, starts[si] + ri, 'ray-ck-item'))}
                {/* the whole answer: every matching live lot, as the list itself */}
                {sec.key === 'live' && liveCount > sec.rows.length && (
                  <button type="button" className="ray-ck-all" onClick={goResults}>
                    See all {liveCount.toLocaleString()} on the block
                    <svg width="7" height="12" viewBox="0 0 8 14" fill="none" aria-hidden="true"><path d="M1.5 1.5 6.5 7l-5 5.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  </button>
                )}
              </div>
            ))
          )}
          {!browsing && shown.length > 0 && soldPending && (
            <div className="lx-kicker ray-ck-sec">Searching the sold archive…</div>
          )}
        </div>
        {/* the keys, on a device that has them (hidden under 600px in CSS) */}
        <div className="ray-ck-foot" aria-hidden="true">
          <span><kbd className="lx-kbd">↑</kbd><kbd className="lx-kbd">↓</kbd> move</span>
          <span><kbd className="lx-kbd">↵</kbd> open</span>
          <span><kbd className="lx-kbd">esc</kbd> close</span>
        </div>
      </div>
    </div>,
    document.body
  );
}
