'use client';
/**
 * EntityPage — ONE page for every entity (makers overhaul P2, Oct 10 2026):
 * a maker (/makers/<slug>), a player (/player?id=), and every Pokémon, film,
 * franchise, mission, person, set or collection (/entity?id=<entity id>).
 *
 * The section order (mk-overhaul audit 05 §5), the same for every kind:
 *   1. header   what it is → the name → Follow → the hero strip (the record's
 *               photo, then photos of what is live, else of what sold) → ONE
 *               stat card: typical sale, on the block, year on year, record —
 *               one short basis line each; the verified index on its own
 *               labelled row; the full basis of every figure behind "How
 *               these are measured"
 *   2. live     the shared LotBrowser over the entity's live lots — the exact
 *               pool its /makers row counts (entity key `ek`, one function)
 *   3. line     "What it sells for": ONE yearly median, n-gated, gaps as gaps
 *   4. kind     the decision unit as tiles: medium / form / families →
 *               references / category / era + grade + language / object
 *   5. results  latest / top sales as photo cells
 *   6. context  the sub-markets it trades in, labeled as context
 *   7. colophon
 *
 * One source per number: every figure is the entity's summary
 * (pages/entities-<market>.json) or its detail (pages/entity-<bb>.json) —
 * both written by the one entityFigures pass the /makers ledger reads.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import ArtistNav from '../ArtistNav';
import { LOTPAGE_CSS } from '../lotpage-css';
import { Colophon } from '../Terminal';
import FollowButton from '../FollowButton';
import LotBrowser from '../LotBrowser';
import { FEED_DEFAULTS, feedFromParams, feedToParams, type FeedFilters } from '../FeedToolbar';
import { useRayDataFirst, useHouseBaselines } from '../../hooks/useRayData';
import { entityFsKey, fsVersion, fetchFirstScreen } from '../../lib/first-screen';
import FirstPaintIsland, { useFirstPaint, useFirstPaintShown } from '../FirstPaint';
import type { EntitySeed } from './seed-server';
import { useSavedLots } from '../../hooks/useSavedLots';
import { useEntity } from '../../hooks/useEntities';
import { useMarket } from '../../lib/market';
import SectionBoundary from '../SectionBoundary';
import { useLearnVisit } from '../../lib/recs-signals';
import { useUrlState, useLastVisit } from '../../lib/feed-filters';
import { useBackScroll } from '../../lib/use-back-scroll';
import { livePool } from '../../lib/maker-pool';
import { entityIdOf } from '../../lib/entity/live';
import { parseEntityId, subEntityLabel } from '../../lib/entity/key';
import { followKeyOf } from '../../lib/entity/kinds';
import { catFollow, entityFollow, makerFollow, useFollows } from '../../lib/follows';
import { setTrail } from '../../lib/lot-trail';
import { lotSubjectOf } from '../../lib/maker-subjects';
import { isFlagged } from '../../lib/flags';
import { withoutPastClose } from './open-now';
import { callWords } from '../../lib/call-figures';
import { taxonOf, SPORTS, type CatKey } from '../../lib/taxonomy';
import { ARTIST_LABEL, ARTIST_MARKET, MAKER_MARKETS, MARKETS, type Market } from '../../constants';
import { closeDayOf, formatDate, formatPrice, getUpcomingCounts, httpsImg, tidyTitle, trueSaleDay, unshoutTitle } from '../../utils';
import { signedPct } from '../SubMarketDirectory';
import { yoyIntervalText } from '../../lib/entity/ledger';
import type { AuctionLot } from '../../types';
import type { VerifiedMover } from '../../preview/terminal/verified';
import { KindModule, YearlyLine, Results, Context, SectionHead, How, HeroStrip, type HeroTile } from './modules';
import { RayLoading } from '../RayEntrance';
import { recordOf } from '../../lib/entity/model';
import { displayName, KIND_NOUN, entityDocTitle } from '../../lib/entity/display';
import { useLotLinks } from '../../lib/lot-resolve';
import '../../northstar-pages.css';

// the maker's full sold book (the maker shard + PastResults) mounts only on
// "Every result" — never part of the first load
const EveryResult = dynamic(() => import('./EveryResult'), { ssr: false });

// displayName / KIND_NOUN / the tab title live in a pure module so the static
// aliases (/p, /e) print the same name and title in their build-time head
export { displayName };
/** the live book's page on an entity page: 12 rows, then Show more (round 7 —
 *  the page scans first; home keeps its 24) */
const LIVE_PAGE = 12;
/** (r8, QA3 E1) …and 8 on a phone, where every row is a full-width card */
const LIVE_PAGE_PHONE = 8;

const ENTITY_CSS = '';

const NO_COUNTS: Record<string, number> = {};
const MARKET_LABEL: Record<string, string> = Object.fromEntries(MARKETS.map(m => [m.key, m.key === 'tcg' ? 'TCG' : m.label]));

const NO_SUB = () => () => {};
/** a reader who asked for less motion gets a jump, not a glide */
const calm = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
/** (W30) the entity pages' first-paint step: ~640 static pages each render
 *  every step into their HTML at build time, so they step at 40 minutes
 *  (≈1.1GB of steps folded, not ≈2.2GB) — W27's pages keep 20 */
const FP_ENTITY_STEP_MIN = 40;

export default function EntityPage({ id, seed }: { id: string; seed?: EntitySeed | null }) {
  const ref = useMemo(() => parseEntityId(id), [id]);
  // (perf W13) the header + live book paint from this entity's first-screen
  // slice — every eager lot whose entity key shares its bucket, so `live`
  // below is the book's exact list — then the whole book replaces it
  const fsKey = ref && fsVersion() ? entityFsKey(id) : null;
  // (W30) a static page's build also draws the live book into its HTML (the
  // W27 first paint, app/components/FirstPaint): each step renders THIS page
  // from a pinned snapshot of the same slice and keeps only the live book
  const snap = useFirstPaint();
  const liveRay = useRayDataFirst(snap ? null : fsKey);
  const ray = snap ? snap.ray : liveRay;
  const { allLots: bookLots, lastCrawl, totalLots, sources, market: marketData, loading: booting, partial } = ray;
  // a lot past its close day is never in the live book (./open-now)
  const allLots = useMemo(() => withoutPastClose(bookLots), [bookLots]);
  // the first-paint copy already on screen is replaced in place, resolved
  const fpShown = useFirstPaintShown(fsKey);
  const fromCache = ray.fromCache || fpShown;
  const { savedIds, toggle } = useSavedLots();
  const { setMarket } = useMarket();
  // (W30) a static page's header is the build's (./seed-server): the same
  // summary file the page would fetch, so it prints with the HTML and is
  // never fetched again; the detail still loads (the sections below)
  // A query route's shell carries none: its first-screen slice does (the
  // build's `hdr`, the same seed per entity of the bucket) — read off the
  // slice fetch the page already makes, before the summary file is asked for
  const own = seed && seed.id === id ? seed : null;
  const [hdr, setHdr] = useState<{ id: string; seed: EntitySeed | null } | null>(null);
  // (latched: the page that mounted booting reads it, even once the slice lands)
  const [bootedAtMount] = useState(booting);
  const hdrWanted = !own && !snap && !!fsKey && bootedAtMount;
  useEffect(() => {
    if (!hdrWanted || !fsKey) return;
    let on = true;
    fetchFirstScreen(fsKey).then(p => {
      const h = (p as { hdr?: Record<string, Omit<EntitySeed, 'id'>> } | null)?.hdr?.[id];
      if (on) setHdr({ id, seed: h ? { id, ...h } : null });
    });
    return () => { on = false; };
  }, [hdrWanted, fsKey, id]);
  const sd = own ?? (hdr?.id === id ? hdr.seed : null);
  // no summary fetch while the slice may still hand the header over
  const hdrSettled = !hdrWanted || hdr?.id === id;
  const known = useMemo(() => (sd ? { s: sd.s, detail: null } : undefined), [sd]);
  const { summary, detail, summaryPending: sumPending, loading: detailLoading } = useEntity(ref && hdrSettled ? id : null, true, known, booting ? undefined : lastCrawl || undefined);
  const summaryPending = sumPending || !hdrSettled;
  // the build prints counts in its own locale; the reader's own once mounted
  // (a hydration must match the HTML byte for byte)
  const mounted = useSyncExternalStore(NO_SUB, () => true, () => false);
  const nf = (n: number) => (mounted || snap ? n.toLocaleString() : n.toLocaleString('en-US'));
  const market: Market = ref?.market ?? 'all';

  // the page IS its market: the nav's market lights it (once per entity)
  useEffect(() => { if (ref) setMarket(market); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [id]);

  // THE LIVE BOOK — every live lot whose entity key is this id (the /makers
  // row's exact pool: the build's `ek` stamp, else the same entityKeyOf), in
  // hammer order; the lot browser applies the reader's filters
  // (a stamped lot compares its `ek`; on an unstamped book the cheap test runs
  // first — a maker's lots carry its slug or sit on a collectibles desk (r8: a
  // tracked artist's signed pieces there are the maker's), a subject's sit on a
  // collection desk (r8: a public figure's sports-desk piece is their person's)
  const live = useMemo(() => livePool(allLots)
    .filter(l => {
      const ek = (l as AuctionLot & { ek?: string | null }).ek;
      if (ek !== undefined) return ek === id;
      const m = ARTIST_MARKET[l.artist];
      const near = ref?.kind === 'maker' ? l.artist === ref.slug || !MAKER_MARKETS.has(m) : !MAKER_MARKETS.has(m);
      return near && entityIdOf(l) === id;
    })
    .sort((a, b) => (trueSaleDay(a) < trueSaleDay(b) ? -1 : trueSaleDay(a) > trueSaleDay(b) ? 1 : 0)), [allLots, id, ref, market]);

  // the name: the summary's, else (before it lands, or a live-only subject)
  // the spelling its live lots use most
  const name = useMemo(() => {
    if (!ref) return '';
    if (ref.kind === 'maker') return ARTIST_LABEL[ref.slug!] || summary?.label || ref.slug!;
    if (summary?.label) return displayName(summary.label);
    if (ref.kind === 'sub') return subEntityLabel(ref.cat!, ref.sub!);
    const n = new Map<string, number>();
    for (const l of live) { const s = lotSubjectOf(l); if (s) n.set(s.name, (n.get(s.name) || 0) + 1); }
    let best = '', c = 0;
    n.forEach((k, nm) => { if (k > c) { c = k; best = nm; } });
    return displayName(best);
  }, [ref, summary, live]);

  // on-device memory (app/lib/recs-signals): a visited page leans "Lots you
  // may like" toward this name, below any follow — never sent anywhere
  useLearnVisit('entity', ref && name ? id : null, () => ({ label: name }));

  useEffect(() => {
    if (!name) return;
    const prev = document.title;
    document.title = entityDocTitle(name, ref?.kind);
    return () => { document.title = prev; };
  }, [name, ref]);

  const [filters, setFilters] = useUrlState<FeedFilters>(FEED_DEFAULTS, feedFromParams, feedToParams);
  const prevVisitDay = useLastVisit();
  const baselines = useHouseBaselines(ray);
  const scope = useMemo(() => {
    if (!ref) return null;
    if (ref.kind === 'maker') return { maker: ref.slug!, named: true };
    if (ref.kind === 'player') return { subj: `p:${ref.slug}`, named: true };
    if (ref.subjectKey) return { subj: ref.subjectKey, named: true };
    return { named: false };
  }, [ref]);
  const toggleSave = useCallback((lotId: string, lot?: AuctionLot) => { toggle(lotId, lot ?? allLots.find(l => l.id === lotId)); }, [toggle, allLots]);
  useBackScroll(live.length > 0);
  const anchorId = ref?.kind === 'maker' ? 'upcoming' : 'on-the-block';

  // a split row's "N live" narrows the live book to that cut and lands on it
  const liveByLens = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of live) { const t = taxonOf(l); const k = `${t.cat}:${t.sub}`; m.set(k, (m.get(k) || 0) + 1); }
    return m;
  }, [live]);
  const onLive = useCallback((lens: string) => {
    const i = lens.indexOf(':');
    setFilters(f => ({ ...f, cat: lens.slice(0, i) as CatKey, sub: lens.slice(i + 1), tab: 'all' }));
    document.getElementById(anchorId)?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' });
  }, [setFilters, anchorId]);

  // the header's "N below market": the live book narrowed to exactly those lots,
  // so the count the header prints is the count of rows the reader lands on
  const showFlagged = useCallback(() => {
    setFilters(f => ({ ...f, belowOnly: true, tab: 'all' }));
    document.getElementById(anchorId)?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' });
  }, [setFilters, anchorId]);

  // FOLLOWING, AS A STEP ON A PATH (Nov 30, the flows): the pill answers in
  // place and with a toast (FollowButton); the page then says, under the name,
  // what following does and where it lands
  const followObj = useMemo(() => {
    if (!ref || !name) return null;
    const k = ref.kind === 'maker' || ref.kind === 'player' ? followKeyOf(id, { playerDossier: true }) : null;
    if (k) return makerFollow(k, name);
    return ref.kind === 'sub' && ref.cat ? catFollow(ref.cat as CatKey, ref.sub ?? null) : entityFollow(id, name);
  }, [ref, id, name]);
  const { isFollowing } = useFollows();
  const following = followObj ? isFollowing(followObj) : false;

  // THE COMPACT HEADER: once the name has scrolled away it stays in reach —
  // the name, the live count and Follow, under the top bar
  const titleRef = useRef<HTMLDivElement | null>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const el = titleRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting && e.boundingClientRect.top < 120), { rootMargin: '-72px 0px 0px 0px' });
    io.observe(el);
    return () => io.disconnect();
    // (the title row mounts once the header's facts are in)
  }, [name, booting, summaryPending, detailLoading]);

  const [every, setEvery] = useState(false);
  // the record's lot link: its alias, or none when no lot page answers (r8)
  // (W30) before the detail lands, a static page's header holds the build's
  // record — recordOf over the same detail bucket (./seed-server)
  const recOf = (s: typeof summary, d: typeof detail) => (d || !sd ? recordOf(s?.record ?? null, d) : sd.rec);
  const recRow = useMemo(() => {
    const r = recOf(summary, detail);
    const rows = r?.id ? [{ id: r.id, img: r.img ?? null }] : [];
    // with nothing live the hero shows what sold highest: those link to their lots too
    if (!live.length && detail) for (const t of detail.top.slice(0, 6)) if (t.id && !rows.some(x => x.id === t.id)) rows.push({ id: t.id, img: t.img ?? null });
    return rows;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summary, detail, sd, live.length]);
  const recLinkOf = useLotLinks(recRow);

  // the nav's per-maker live counts read the whole book: none while partial
  const upcomingCounts = useMemo(() => (partial ? NO_COUNTS : getUpcomingCounts(allLots)), [allLots, partial]);
  const houseCount = sources.length || new Set(allLots.map(l => l.auctionHouse)).size;
  const nav = <ArtistNav activeSlug={ref?.kind === 'maker' ? ref.slug! : ''} savedCount={savedIds.length} upcomingCounts={upcomingCounts} lastCrawl={lastCrawl ? formatDate(lastCrawl) : undefined} />;
  const colophon = <Colophon lotCount={totalLots || allLots.length} houseCount={houseCount} record={null} />;

  // nothing at this address: no summary, no sold history, nothing live
  const settled = !booting && !partial && !summaryPending && !detailLoading;
  if (!ref || (settled && !summary && !detail && live.length === 0)) {
    return (
      <div className="terminal-shell">
        {nav}
        <div className="rail nsp-empty">
          <span className="ns-kicker">{ref?.kind === 'player' ? 'Player' : 'Name'}</span>
          <h1>Nothing tracked here yet</h1>
          <p>lectr keeps a page where at least ten sales back it, or something is on the block.</p>
          <div className="nsp-links">
            <button type="button" className="lx-pill lx-pill--ink" onClick={() => window.dispatchEvent(new Event('lectr:open-ck'))}>Search lots, makers, references</button>
            <Link href={ref ? `/makers/m/${market}` : '/makers'} className="lx-pill">Browse the roster</Link>
          </div>
        </div>
        {colophon}
      </div>
    );
  }

  const kindNoun = KIND_NOUN[ref.kind === 'subject' ? (ref.subKind || 'subject') : ref.kind] || 'name';
  const followKey = ref.kind === 'maker' || ref.kind === 'player' ? followKeyOf(id, { playerDossier: true }) : null;
  // a collection follows its clean category; a subject / set its entity id
  // (app/lib/follows — "For you" ranks its lots, the nightly alerts on them)
  const follow = followKey ? null
    : ref.kind === 'sub' && ref.cat ? catFollow(ref.cat as CatKey, ref.sub ?? null)
    : name ? entityFollow(id, name) : null;
  const followBtn = followKey && name ? <FollowButton slug={followKey} name={name} short /> : follow && name ? <FollowButton follow={follow} name={name} short /> : null;
  const sportKey = market === 'sports' ? (SPORTS.find(s => s.label === summary?.discipline)?.key ?? null) : null;
  const flags = live.reduce((n, l) => n + (isFlagged(l) ? 1 : 0), 0);
  const liveHouses = new Set(live.map(l => l.auctionHouse)).size;
  // the record once: the summary's [price, day], its title / house / photo
  // from the detail's top results (model recordOf — matched, never assumed)
  const rec = recOf(summary, detail);
  const recImg = httpsImg(rec?.img ?? null);
  // a feed title scraped all-lowercase reads as a typo in the header: case it
  const recTitle = (() => { const t = tidyTitle(rec?.t); return t && t === t.toLowerCase() ? unshoutTitle(t) : t; })();
  const recId = rec?.id ? recLinkOf(rec.id) : null;
  const houses = detail?.houses ?? sd?.houses ?? [];
  const verified = (summary?.verified as VerifiedMover | null) ?? null;
  const defaultLens = (() => {
    const ml = summary?.medLens;
    if (!ml || !detail?.lensSplit) return null;
    return detail.lensSplit.find(l => ml === l.key || ml.startsWith(`${l.key}:`))?.key ?? null;
  })();
  const pending = summaryPending || (!summary && !detail && detailLoading);
  // with nothing live, the cell says when one last sold (the newest row of the sold book)
  const lastSoldDay = detail?.recent.reduce<string>((d, r) => (r.d && r.d > d ? r.d : d), '') || '';
  const lastSold = lastSoldDay ? formatDate(lastSoldDay, { month: 'short', year: 'numeric' }) : '';
  // THE HERO's photographs: the record, then up to four live lots (the ones
  // priced below their comparables first), else the top results
  // the strip shows five; three more stand by to take the slot of a photo whose host refuses it
  const HERO_POOL = 8;
  const heroTiles: HeroTile[] = [];
  if (rec && recImg) heroTiles.push({ key: `rec:${recImg}`, img: recImg, href: recId ? `/lot?id=${encodeURIComponent(recId)}` : null, cap: 'Record', fig: formatPrice(rec.p), title: recTitle || undefined });
  {
    const seen = new Set<string>(recImg ? [recImg] : []);
    // a live photo opened from the strip: the lot page walks this name's live lots
    const trailLive = () => setTrail(live.map(l => l.id), name || 'Live lots', `${window.location.pathname}${window.location.search}#${anchorId}`);
    const pick = (img: string | null | undefined, t: Omit<HeroTile, 'img'>) => {
      const u = httpsImg(img ?? null);
      if (!u || seen.has(u) || heroTiles.length >= HERO_POOL) return;
      seen.add(u);
      heroTiles.push({ ...t, img: u });
    };
    // flagged first, then one house at a time in turn (a strip from four houses
    // reads as the market, and one house's blocked photo host never blanks it)
    const withImg = live.filter(l => l.imageUrl);
    const byHouse = new Map<string, AuctionLot[]>();
    for (const l of withImg) if (!isFlagged(l)) byHouse.set(l.auctionHouse, [...(byHouse.get(l.auctionHouse) || []), l]);
    const turns: AuctionLot[] = [];
    for (let i = 0; i < 5; i++) byHouse.forEach(ls => { if (ls[i]) turns.push(ls[i]); });
    for (const l of [...withImg.filter(isFlagged).slice(0, 2), ...turns]) {
      if (heroTiles.length >= HERO_POOL) break;
      const good = isFlagged(l);
      pick(l.imageUrl, { key: l.id, href: `/lot?id=${encodeURIComponent(l.id)}`, onOpen: trailLive, cap: good ? (l.signal && typeof l.signal.pct === 'number' ? callWords(l.signal.label, l.signal.pct) : 'Under comps') : `Live · ${formatDate(closeDayOf(l), { month: 'short', day: 'numeric' })}`, good, title: tidyTitle(l.title) });
    }
    if (!live.length && detail) {
      for (const r of detail.top) {
        if (heroTiles.length >= HERO_POOL) break;
        if (rec && Math.round(r.p) === Math.round(rec.p) && r.d === rec.d) continue;
        const soldId = r.id ? recLinkOf(r.id) : null;
        pick(r.img, { key: `top:${r.id}`, href: soldId ? `/lot?id=${encodeURIComponent(soldId)}` : null, cap: r.d ? r.d.slice(0, 4) : 'Sold', fig: formatPrice(r.p), title: tidyTitle(r.t) });
      }
    }
  }

  // §2 THE LIVE BOOK
  const liveBook = live.length > 0 && (
    <section id={anchorId} className="dz-sec dz-live" aria-label="On the block now">
      <SectionHead title="On the block" count={live.length} ctx={`${liveHouses} ${liveHouses === 1 ? 'house' : 'houses'}`} />
      <LotBrowser
        lots={live}
        compLots={allLots}
        filters={filters}
        onFiltersChange={next => setFilters(next)}
        market={market}
        scope={scope}
        savedIds={savedIds}
        onToggleSave={toggleSave}
        lastCrawl={lastCrawl}
        fromCache={fromCache}
        prevVisitDay={prevVisitDay}
        baselines={baselines}
        anchorId={anchorId}
        trailLabel={name || undefined}
        persistKey={`/entity/${id}`}
        pageSize={LIVE_PAGE}
        phonePageSize={LIVE_PAGE_PHONE}
        slice={partial ? 'comps' : null}
      />
    </section>
  );
  // (W30) a first-paint step keeps the live book and what follows it while
  // the page holds its slice (the loading plate) — the copy is the page's
  // own partial render of that span, so it is replaced in place
  if (snap) return <>{liveBook}<RayLoading shape="list" rows={6} /></>;
  // the live count is not claimed either way until the book that could contradict it is in
  const liveHeld = booting || (partial && live.length === 0);
  // (W30) a page without the build's header (the query routes) holds the
  // header and the live book together until its facts are in — a ledger
  // that fills in piece by piece pushed the live book down twice
  const headerHeld = !sd && (booting || summaryPending || detailLoading);

  return (
    <div className="terminal-shell">
      {nav}
      <div className="rail nsp-doss" data-stuck={stuck && !headerHeld ? '' : undefined}>
        <style dangerouslySetInnerHTML={{ __html: LOTPAGE_CSS + ENTITY_CSS }} />
        {!headerHeld && name ? (
          <div className="dz-stick" data-on={stuck || undefined}>
            <div className="rail dz-stick-in">
              <button type="button" className="dz-stick-name" onClick={() => window.scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' })} title="Back to the top">{name}</button>
              {live.length > 0 && !booting ? <a href={`#${anchorId}`} className="dz-stick-live">{nf(live.length)} live</a> : null}
              {followBtn}
            </div>
          </div>
        ) : null}

        {headerHeld ? <RayLoading shape="page" /> : (
          <>
            {/* §1 THE HEADER */}
            <nav className="dz-crumb" aria-label="Where this page sits">
              <Link href="/makers">Makers</Link>
              <span aria-hidden>›</span>
              <Link href={`/makers/m/${market}`}>{MARKET_LABEL[market] || market}</Link>
              <span aria-hidden>›</span>
              <span aria-current="page">{name || kindNoun}</span>
              <span className="dz-crumb-kind">{summary?.discipline ? `${summary.discipline} · ` : ''}{kindNoun}</span>
            </nav>
            <div className="dz-title-row" ref={titleRef}>
              <h1 className="nsp-h1">{name || ' '}</h1>
              {followBtn}
            </div>
            {following && name ? (
              <p className="dz-following">
                <span>New {name} lots land on your desk</span>
                <Link href="/profile">See your desk</Link>
              </p>
            ) : null}
            {summary?.sold ? (
              <p className="dz-sub" title={houses.length ? houses.map(h => `${h.h} ${nf(h.n)}`).join(' · ') : undefined}>
                {nf(summary.sold)} sales tracked{houses.length ? ` · ${houses.length} ${houses.length === 1 ? 'house' : 'houses'}` : ''}
              </p>
            ) : null}

            {/* THE HERO — the record's photograph, then what is live (the lots
                priced below their comparables first), else what sold highest.
                (W30) photos wait for the page's JS: printed in the HTML they
                took the slow pipe from the scripts */}
            <HeroStrip tiles={heroTiles} show={mounted} ready={mounted && !booting && !partial && (!!detail || !detailLoading)}
              settled={mounted && !booting && (sd ? true : (!!detail || !detailLoading) && !summaryPending)} />

            {/* THE HEADER FIGURES — one card, four cells, ONE short basis line
                each; the rest is behind "How these are measured". Green and red
                only on the signed, judged moves (a rising price level is green). */}
            <div className="dz-stats" style={{ '--n': 2 + (summary?.yoy ? 1 : 0) + (rec ? 1 : 0) } as React.CSSProperties} aria-busy={pending || undefined}>
              <div className="dz-stat">
                <span className="lx-stat-k">Typical sale</span>
                <span className="lx-stat-v">{pending ? ' ' : summary?.med12m != null ? formatPrice(summary.med12m) : <span className="lx-stat-v is-words">Too few sales</span>}</span>
                <span className="lx-stat-s">
                  {pending ? ' ' : summary?.med12m != null
                    ? `median${summary.medScope ? ` · ${summary.medScope.toLowerCase()}` : ', past 12 months'}`
                    : 'under 5 in the past 12 months'}
                </span>
              </div>
              <div className="dz-stat">
                <span className="lx-stat-k">On the block</span>
                <span className="lx-stat-v">{liveHeld ? ' ' : live.length ? <a href={`#${anchorId}`}>{nf(live.length)} live</a> : <span className="lx-stat-v is-words">None live</span>}</span>
                {/* (W30) nothing claimed while the book loads: a held line */}
                <span className="lx-stat-s">
                  {liveHeld ? ' ' : live.length ? (
                    flags
                      ? <button type="button" className="nsp-stat-act dz-below" onClick={showFlagged} title="Show only the lots priced below their comparables">{flags} under comps</button>
                      : <>{liveHouses} {liveHouses === 1 ? 'house' : 'houses'}</>
                  ) : lastSold ? `last sale ${lastSold}` : 'nothing up for sale today'}
                </span>
              </div>
              {/* (r8, QA3 N7) the YoY and the verified index are two reads on two
                  bases — each prints under its own label, the index never stands
                  in the YoY's slot (Rolex: row "+9% YoY" vs page "5Y +25%") */}
              {summary?.yoy ? (
                <div className="dz-stat">
                  <span className="lx-stat-k">Year on year</span>
                  <span className={`lx-stat-v${summary.yoy.pct > 0 ? ' is-good' : summary.yoy.pct < 0 ? ' is-bad' : ''}`}>{signedPct(summary.yoy.pct)}</span>
                  <span className="lx-stat-s">{summary.yoy.basis === 'matched' ? `same items · n=${nf(summary.yoy.n)}` : `median · n=${nf(summary.yoy.n)}`}</span>
                </div>
              ) : null}
              {rec ? (
                <div className="dz-stat">
                  <span className="lx-stat-k">Record</span>
                  <span className="lx-stat-v">
                    {recId ? <Link href={`/lot?id=${encodeURIComponent(recId)}`}>{formatPrice(rec.p)}</Link> : formatPrice(rec.p)}
                  </span>
                  <span className="lx-stat-s" title={recTitle || undefined}>{[rec.h, rec.d ? rec.d.slice(0, 4) : null].filter(Boolean).join(' · ') || ' '}</span>
                </div>
              ) : null}
              {verified ? (
                <p className="dz-stats-row">
                  <span>Verified index, {verified.horizon}</span>
                  <span><b className={verified.changePct > 0 ? 'is-good' : verified.changePct < 0 ? 'is-bad' : ''}>{signedPct(verified.changePct)}</b>95% interval [{signedPct(verified.ciLoPct)}, {signedPct(verified.ciHiPct)}]</span>
                </p>
              ) : null}
              {!pending && (summary || rec) ? (
                <How label="How these are measured">
                  <dl style={{ margin: 0, display: 'grid', gap: 10 }}>
                    <div>
                      <dt>Typical sale</dt>
                      <dd>{summary?.med12m != null
                        ? `The median sale of the past 12 months${summary.medScope ? ` (${summary.medScope.toLowerCase()})` : ''}${summary.med12mN ? `, n=${nf(summary.med12mN)}` : ''}. Realized, buyer’s premium included.`
                        : 'Fewer than 5 sales in the past 12 months: no median is printed.'}</dd>
                    </div>
                    {summary?.yoy ? (
                      <div>
                        <dt>Year on year</dt>
                        <dd>
                          {summary.yoy.basis === 'matched'
                            ? `${summary.medScope ? `${summary.medScope}, ` : ''}same items · 4 qtrs vs 4 · ${nf(summary.yoy.n)} matched${yoyIntervalText(summary.yoy) ? ` · ${yoyIntervalText(summary.yoy)}` : ''}. Like for like: each item (the same card at the same grade, the same reference, the same edition) that sold in both years gives its price ratio; this is the median ratio, the last four complete quarters against the four before. The 90% interval is on that median (order statistics, no shape assumed); a read prints only when the interval is within about ±30% or clear of no change.`
                            : `${summary.medScope ? `${summary.medScope} median` : 'Median'} · 4 qtrs vs 4 · n=${nf(summary.yoy.n)}${yoyIntervalText(summary.yoy) ? ` · ${yoyIntervalText(summary.yoy)}` : ''}. The median of the last four complete quarters against the four before, printed only when both years sold a similar number of lots — a level the mix of what sold moves too, not an appreciation rate. The 90% interval covers sampling noise only, never a change in what sold.`}
                        </dd>
                      </div>
                    ) : null}
                    {verified ? (
                      <div>
                        <dt>Verified index, {verified.horizon}</dt>
                        <dd>The price level of the same items sold twice, over {verified.horizon}: {nf(verified.n)} lots, 95% interval [{signedPct(verified.ciLoPct)}, {signedPct(verified.ciHiPct)}]. Published only when the interval clears the sign.</dd>
                      </div>
                    ) : null}
                    {rec ? (
                      <div>
                        <dt>Record</dt>
                        <dd>{[recTitle || null, rec.h, rec.d ? formatDate(rec.d, { month: 'short', year: 'numeric' }) : null].filter(Boolean).join(' · ') || 'The highest sale on the book.'}</dd>
                      </div>
                    ) : null}
                    {houses.length ? (
                      <div>
                        <dt>Sales tracked</dt>
                        <dd>{houses.map(h => `${h.h} ${nf(h.n)}`).join(' · ')}</dd>
                      </div>
                    ) : null}
                  </dl>
                </How>
              ) : null}
            </div>

            {/* §2 THE LIVE BOOK — (W30) while the page boots, the build's copy of
                it (the gated W27 first paint) or the loading plate, which holds
                everything below off the first screen until the rows land */}
            {/* (Nov 30) the first slice in hand but no live lot in it yet is still a wait, not "nothing live":
                the rows hold the screen until the whole book answers (the page used to collapse for a frame and
                print "None live" before the lots landed) */}
            {booting ? (
              <>
                <FirstPaintIsland fsKey={fsKey} stepMin={FP_ENTITY_STEP_MIN} render={() => <EntityPage id={id} seed={seed} />} />
                {/* under a real header the wait is the live book's own shape: rows, not a second page title */}
                <RayLoading shape="list" rows={8} />
              </>
            ) : liveBook || (partial ? <RayLoading shape="list" rows={8} /> : (
              /* NOTHING LIVE is not a dead end: follow to hear, or read what sold */
              <section id={anchorId} className="dz-sec dz-live dz-none" aria-label="On the block now">
                <p className="dz-none-s">
                  {following
                    ? <>You follow {name}: the next lot lands on your desk.</>
                    : followBtn
                      ? <>{detail || detailLoading ? 'Nothing is live.' : 'Nothing is live and no sale is on file yet.'} Follow {name} to hear when a lot lands.</>
                      : <>Nothing is live under {name} today.</>}
                </p>
                <div className="dz-none-acts">
                  {following ? <Link href="/profile" className="lx-pill lx-pill--sm">See your desk</Link> : followBtn}
                  {detail?.recent.length || detail?.top.length ? <a href="#results" className="lx-pill lx-pill--sm">Latest sales</a> : null}
                </div>
              </section>
            ))}
          </>
        )}

        {detail && !booting && !partial && (
          <>
            {/* §3 THE LINE */}
            <SectionBoundary label="The price line"><YearlyLine detail={detail} name={name} defaultLens={defaultLens} /></SectionBoundary>
            {/* §4 THE KIND MODULE */}
            <SectionBoundary label="This section">
            <KindModule
              id={id} kind={ref.kind} subKind={ref.subKind} market={market} slug={ref.slug} label={name}
              detail={detail} marketData={marketData} liveByLens={liveByLens} onLive={onLive} sportKey={sportKey}
            />
            </SectionBoundary>
            {/* §5 RESULTS */}
            <Results detail={detail} sold={summary?.sold ?? null} name={name} onEvery={ref.kind === 'maker' && !every ? () => setEvery(true) : null} />
          </>
        )}
        {!detail && live.length > 0 && !booting && !partial && !detailLoading && !pending && (
          <p className="dz-empty" style={{ marginTop: 28 }}>No sold history is filed under {name} yet — the live book above is the whole record.</p>
        )}
        {/* §6 CONTEXT */}
        {booting ? null : partial ? <RayLoading shape="band" /> : <Context name={name} detail={detail} marketData={marketData} sportKey={sportKey} discipline={summary?.discipline ?? null} market={market} />}
        <div className="nsp-links">
          <Link href={`/makers/m/${market}`} className="lx-pill">The {MARKET_LABEL[market] || market} roster</Link>
          <Link href={market === 'all' ? '/' : `/${market}`} className="lx-pill">The {MARKET_LABEL[market] || market} market</Link>
          <Link href="/sub" className="lx-pill">Every sub-market</Link>
        </div>
      </div>

      {/* "Every result": the maker's whole sold book, on request */}
      {every && ref.kind === 'maker' && <EveryResult slug={ref.slug!} />}
      {colophon}
    </div>
  );
}
