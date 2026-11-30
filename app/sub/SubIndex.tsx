'use client';

/**
 * SubIndex — /sub with no dossier named: the directory of every tracked
 * sub-market, by top-level market. Rows are market.json's drills — the same
 * honesty ladder as every sub-market surface: CI'd index / measured demand /
 * plain descriptive facts; green-red ONLY on real deltas.
 *
 * (Nov 30, the upgrade) A directory of TILES in place of the long ledger (it
 * ran eighteen phone screens): each tile is a lot photo from that sub-market
 * (where the live book has one), its name, ONE figure (the typical sale) and
 * its clearest read as a chip — a verified index move, else demand against the
 * estimate. Every market shows its deepest few with "Show all"; the market
 * switch narrows the page to one market, grouped by maker / kind.
 */
import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import ArtistNav from '../components/ArtistNav';
import MarketIcon from '../components/MarketIcon';
import { Colophon } from '../components/Terminal';
import { groupDrillsByParent } from '../components/SubMarketDirectory';
import { useRayData } from '../hooks/useRayData';
import { useSavedLots } from '../hooks/useSavedLots';
import { ARTIST_LABEL, ARTIST_MARKET, MARKETS, type Market } from '../constants';
import { subCatLabel } from '../lib/subcat-labels';
import { drillSlugFor, type DrillRow } from '../lib/submarkets';
import { signedPct, dirOf } from '../lib/signed';
import { formatDate, formatPrice, getUpcomingCounts, httpsImg, isOnBlock, localToday, sizedImg } from '../utils';
import { usePersisted, useReturnScroll } from '../components/analytics/return-state';
import '../northstar-pages.css';
import './sub-index.css';

/** tiles a market shows before "Show all" (a phone shows the first four) */
const TOP_N = 12;

/** the directory's orders. Each is one plain count or price: no order mixes two kinds of read */
const SORTS = [
  { key: 'lots', label: 'Biggest', title: 'Most lots tracked first' },
  { key: 'live', label: 'Live now', title: 'Most lots on the block first' },
  { key: 'price', label: 'Priciest', title: 'Highest typical sale first' },
] as const;
type SortKey = typeof SORTS[number]['key'];

/** a group's printed name: a proper name, never a raw lowercase slug ("cartier") */
const properName = (t: string): string => {
  if (ARTIST_LABEL[t]) return ARTIST_LABEL[t];
  const l = subCatLabel(t);
  const out = l && l !== t ? l : t.replace(/-/g, ' ');
  return out === out.toLowerCase() ? out.replace(/(^|\s)\S/g, c => c.toUpperCase()) : out;
};
/** the row's own name inside its group (the group already names the maker / kind) */
const rowName = (r: DrillRow, group: string): string => {
  const part = r.slug.split(':')[1];
  const own = part ? subCatLabel(part) : '';
  const base = own && own !== part ? own : r.label;
  // "Submariner · Rolex" under the Rolex group prints "Submariner"
  const tail = ` · ${group}`.toLowerCase();
  const cut = base.toLowerCase().endsWith(tail) ? base.slice(0, base.length - tail.length).trim() : base;
  return cut || base;
};

interface Tile { r: DrillRow; name: string; group: string | null }

/** one sub-market: photo · name · the typical sale · its clearest read */
function SubTile({ t, img, market, live }: { t: Tile; img: string | undefined; market: Market; live: number }) {
  const { r } = t;
  const idx = r.readType === 'index' && r.index ? r.index : null;
  const dem = r.readType === 'demand' && r.demandNow != null ? r.demandNow : null;
  const lots = `${r.lots.toLocaleString('en-US')} lots tracked`;
  // no photo: the plate draws the read's own series (the index level, else
  // demand against the estimate, by period) — the line behind the chip
  const line = useMemo(() => {
    const ser = (idx ? r.indexSeries : dem != null ? r.demandSeries : null) ?? [];
    // the last 16 periods: a longer run is noise at this size
    const vals = ser.map(p => p.value).filter(v => Number.isFinite(v)).slice(-16);
    if (vals.length < 4) return null;
    const lo = Math.min(...vals), span = (Math.max(...vals) - lo) || 1;
    return vals.map((v, i) => `${((i / (vals.length - 1)) * 100).toFixed(1)},${(34 - ((v - lo) / span) * 28).toFixed(1)}`).join(' ');
  }, [r, idx, dem]);
  return (
    <Link href={`/sub/${r.slug.replace(':', '/')}`} className="sbx-tile" title={`${r.label} · ${lots}${live > 0 ? ` · ${live.toLocaleString('en-US')} on the block now` : ''}`}>
      <span className="sbx-plate" aria-hidden>
        {line ? (
          <svg className="sbx-plate-line" viewBox="0 0 100 40" preserveAspectRatio="none">
            <polyline points={line} fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </svg>
        ) : <span className="sbx-plate-mark"><MarketIcon market={market} size={20} /></span>}
        {img && (
          <img src={sizedImg(img, 400)} alt="" referrerPolicy="no-referrer" loading="lazy" decoding="async"
            ref={el => { if (el?.complete && el.naturalWidth > 0) el.dataset.on = '1'; }}
            onLoad={e => { e.currentTarget.dataset.on = '1'; }}
            onError={e => e.currentTarget.remove()} />
        )}
        {live > 0 ? <span className="sbx-live">{live.toLocaleString('en-US')} live</span> : null}
      </span>
      <span className="sbx-text">
        <span className="sbx-name">{t.name}</span>
        {t.group ? <span className="sbx-group">{t.group}</span> : null}
      </span>
      <span className="sbx-foot">
        <span className="sbx-fig" title="Typical sale: the median price of the past 12 months">
          {r.typicalUsd != null ? formatPrice(r.typicalUsd) : <span className="sbx-none">No typical yet</span>}
        </span>
        {idx ? (
          <span className="sbx-read" title={`Verified index, ${idx.horizon}, 95% interval [${idx.ciLoPct.toFixed(0)}%, ${idx.ciHiPct.toFixed(0)}%]`}>
            <span className="sbx-chip" data-dir={dirOf(idx.changePct)}>{signedPct(idx.changePct)}</span> index, {idx.horizon}
          </span>
        ) : dem != null ? (
          <span className="sbx-read" title="Median realized price over the house estimate, trailing year">
            <span className="sbx-chip" data-dir={dirOf(dem)}>{signedPct(dem)}</span> vs estimate
          </span>
        ) : (
          <span className="sbx-read">{r.lots.toLocaleString('en-US')} lots</span>
        )}
      </span>
    </Link>
  );
}

export default function SubIndex() {
  const { market, allLots, lastCrawl, totalLots, loading: bookLoading } = useRayData();
  const { savedIds } = useSavedLots();
  const upcomingCounts = useMemo(() => getUpcomingCounts(allLots), [allLots]);

  useEffect(() => {
    const prev = document.title;
    document.title = 'Sub-markets — lectr';
    return () => { document.title = prev; };
  }, []);

  // one section per live vertical, in MARKETS order; inside, wells by parent
  const sections = useMemo(() => {
    const drills = market?.drills as Record<string, DrillRow[]> | undefined;
    if (!drills) return [];
    return MARKETS
      .filter(m => m.key !== 'all' && drills[m.key]?.length)
      .map(m => {
        const rows = drills[m.key];
        const wells = groupDrillsByParent(rows).map(w => {
          const group = properName(w.title);
          // the market's own key as a group ("tcg") is headed by the market's name ("TCG"), never "Tcg"
          const head = group.toLowerCase() === m.key ? m.label : group;
          return { group: head, tiles: w.rows.map<Tile>(r => ({ r, name: rowName(r, group), group: head })) };
        });
        const solo = wells.length < 2;
        // the directory's order: the deepest books first, whatever their group
        // (a "By form" / "By material" group is a heading, not a name: it prints only as a heading)
        // (a group that only repeats the market's own name, "Tcg" under TCG, says nothing: it is not printed)
        const echo = (g: string | null) => !!g && (g.toLowerCase() === m.key || g.toLowerCase() === m.label.toLowerCase());
        const flat = wells.flatMap(w => w.tiles.map(t => ({ ...t, group: solo || t.name === t.group || /^by /i.test(t.group ?? '') || echo(t.group) ? null : t.group })))
          .sort((a, b) => b.r.lots - a.r.lots);
        return { key: m.key as Market, label: m.label, n: rows.length, wells, flat };
      });
  }, [market]);
  const total = sections.reduce((s, v) => s + v.n, 0);

  // a photo per sub-market: the live book's highest-estimate lot that sits in it
  const photos = useMemo(() => {
    const best = new Map<string, { u: string; v: number }>();
    for (const l of allLots) {
      if (!l.imageUrl) continue;
      const d = drillSlugFor(l);
      if (!d) continue;
      const v = l.estimateHigh || l.estimateLow || l.currentBid || 0;
      const hit = best.get(d.slug);
      if (!hit || v > hit.v) best.set(d.slug, { u: l.imageUrl, v });
    }
    const out = new Map<string, string>();
    best.forEach((b, k) => { const u = httpsImg(b.u); if (u) out.set(k, u); });
    // a split the lots carry no stamp for (design by material: Walnut, Teak…):
    // the market's highest-estimate lot whose title names it
    const want: { slug: string; market: string; re: RegExp }[] = [];
    for (const sec of sections) for (const t of sec.flat) {
      if (!out.has(t.r.slug) && /^[A-Za-z]{4,}$/.test(t.name)) want.push({ slug: t.r.slug, market: sec.key, re: new RegExp(`\\b${t.name}\\b`, 'i') });
    }
    if (want.length) {
      const top = new Map<string, { u: string; v: number }>();
      for (const l of allLots) {
        if (!l.imageUrl) continue;
        const m = ARTIST_MARKET[l.artist];
        for (const w of want) {
          if (w.market !== m || !w.re.test(l.title || '')) continue;
          const v = l.estimateHigh || l.estimateLow || l.currentBid || 0;
          const hit = top.get(w.slug);
          if (!hit || v > hit.v) top.set(w.slug, { u: l.imageUrl, v });
        }
      }
      top.forEach((b, k) => { const u = httpsImg(b.u); if (u) out.set(k, u); });
    }
    return out;
  }, [allLots, sections]);

  // lots on the block now, per sub-market: where a tile leads
  const liveBy = useMemo(() => {
    const out = new Map<string, number>();
    const today = localToday(), now = Date.now();
    for (const l of allLots) {
      const d = drillSlugFor(l);
      if (d && isOnBlock(l, today, now)) out.set(d.slug, (out.get(d.slug) || 0) + 1);
    }
    return out;
  }, [allLots]);

  // THE STATE LIVES IN THE ADDRESS: /sub?m=watches&s=live is that market in that
  // order, so Back, a reload and a shared link all show the same page. The
  // opened "Show all" lists and the scroll position come back with Back too.
  const [query, setQueryState] = useState<{ m: string; s: string | null; q: string }>({ m: 'all', s: null, q: '' });
  useEffect(() => {
    const readUrl = () => {
      const q = new URLSearchParams(window.location.search);
      setQueryState({ m: q.get('m') || 'all', s: q.get('s'), q: q.get('q') || '' });
    };
    readUrl();
    window.addEventListener('popstate', readUrl);
    return () => window.removeEventListener('popstate', readUrl);
  }, []);
  const mParam = query.m;
  const sParam = query.s;
  const only: string = sections.some(s => s.key === mParam) ? mParam : 'all';
  const sort: SortKey = SORTS.some(x => x.key === sParam) ? (sParam as SortKey) : 'lots';
  const setQuery = (k: 'm' | 's' | 'q', v: string | null) => {
    const q = new URLSearchParams(window.location.search);
    if (v) q.set(k, v); else q.delete(k);
    const qs = q.toString();
    // a filter is not a place: it replaces the entry, so Back leaves the page
    window.history.replaceState(window.history.state, '', qs ? `/sub?${qs}` : '/sub');
    setQueryState({ m: q.get('m') || 'all', s: q.get('s'), q: q.get('q') || '' });
  };
  const setOnly = (m: string) => setQuery('m', m === 'all' ? null : m);
  const [openList, setOpenList] = usePersisted<string[]>('sub:open', []);
  const openSecs = useMemo(() => new Set(openList), [openList]);
  useReturnScroll(market !== null);
  const order = useMemo(() => {
    if (sort === 'live') return (a: Tile, b: Tile) => (liveBy.get(b.r.slug) || 0) - (liveBy.get(a.r.slug) || 0) || b.r.lots - a.r.lots;
    if (sort === 'price') return (a: Tile, b: Tile) => (b.r.typicalUsd ?? -1) - (a.r.typicalUsd ?? -1) || b.r.lots - a.r.lots;
    return null; // the book's own order: the deepest first
  }, [sort, liveBy]);
  const shown = only === 'all' ? sections : sections.filter(s => s.key === only);
  // THE SEARCH: a name typed narrows the directory to the sub-markets (and the
  // makers / kinds) that carry every word of it, inside the chosen market
  const needle = query.q.trim().toLowerCase();
  const found = useMemo(() => {
    if (!needle) return null;
    const words = needle.split(/\s+/);
    const out: { t: Tile; market: Market }[] = [];
    for (const sec of shown) for (const w of sec.wells) for (const t of w.tiles) {
      const hay = `${t.r.label} ${t.name} ${t.group ?? ''} ${sec.label}`.toLowerCase();
      if (words.every(x => hay.includes(x))) out.push({ t: { ...t, group: t.name === t.group || /^by /i.test(t.group ?? '') || (t.group ?? '').toLowerCase() === sec.label.toLowerCase() ? (only === 'all' ? sec.label : null) : t.group }, market: sec.key });
    }
    return order ? out.sort((a, b) => order(a.t, b.t)) : out.sort((a, b) => b.t.r.lots - a.t.r.lots);
  }, [needle, shown, order, only]);
  const liveTotal = useMemo(() => { let n = 0; liveBy.forEach(v => { n += v; }); return n; }, [liveBy]);

  const nav = <ArtistNav activeSlug="analytics" savedCount={savedIds.length} upcomingCounts={upcomingCounts} lastCrawl={lastCrawl ? formatDate(lastCrawl) : undefined} />;

  return (
    <div className="terminal-shell sbx-shell">
      {nav}
      <div className="rail sbx" style={{ minHeight: market === null ? '100dvh' : undefined }}>
        <header className="sbx-head">
          <h1 className="lx-h2 sbx-h1">Sub-markets</h1>
          <p className="sbx-lede">
            {total > 0 ? <><b>{total.toLocaleString('en-US')}</b> tracked splits{liveTotal > 0 ? <>, <b>{liveTotal.toLocaleString('en-US')}</b> lots on the block in them</> : null}. </> : null}
            Tap one for its live lots and its names.
          </p>
          <details className="sbx-how">
            <summary>How this is measured</summary>
            <p>
              Cards by era and sport, watch model families, art and design kinds, the culture and science collections,
              each read at the strength its data supports: a verified index move, measured demand against the estimate,
              or the plain typical price (the median sale of the past 12 months). Where a split can&rsquo;t clear its
              evidence gate, it isn&rsquo;t here.
            </p>
          </details>
        </header>

        {sections.length > 0 && (
          <div className="sbx-find" role="search">
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden><circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" strokeWidth="1.4" /><path d="m10.6 10.6 3.2 3.2" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
            <input type="search" value={query.q} onChange={e => setQuery('q', e.target.value || null)}
              placeholder="Find a sub-market" aria-label="Find a sub-market by name" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search" />
            {query.q ? <button type="button" className="sbx-find-x" aria-label="Clear the search" onClick={() => setQuery('q', null)}>Clear</button> : null}
          </div>
        )}
        {sections.length > 1 && (
          <div className="sbx-switch" role="group" aria-label="Which market">
            <button type="button" className="lx-chip" aria-pressed={only === 'all'} onClick={() => setOnly('all')}>
              <span>All</span> <i>{total.toLocaleString('en-US')}</i>
            </button>
            {sections.map(sec => (
              <button key={sec.key} type="button" className="lx-chip" aria-pressed={only === sec.key} onClick={() => setOnly(sec.key)}>
                <span>{sec.key === 'culture' ? 'Culture' : sec.label}</span> <i>{sec.n.toLocaleString('en-US')}</i>
              </button>
            ))}
          </div>
        )}
        {sections.length > 0 && (
          <div className="sbx-sort" role="group" aria-label="Order">
            {SORTS.map(x => (
              <button key={x.key} type="button" aria-pressed={sort === x.key} title={x.title} onClick={() => setQuery('s', x.key === 'lots' ? null : x.key)}>
                {x.label}
              </button>
            ))}
          </div>
        )}

        {market === null && !bookLoading ? (
          <div className="sbx-none-found sbx-fail" role="alert">
            <h2 className="lx-h3 sbx-h2">The sub-market book didn&rsquo;t load</h2>
            <p>The directory reads one file, and it did not arrive. Check your connection and try again.</p>
            <div className="sbx-links">
              <button type="button" className="lx-pill lx-pill--ink" onClick={() => window.location.reload()}>Try again</button>
            </div>
          </div>
        ) : market === null ? (
          <div className="sbx-grid sbx-skel" aria-busy="true" aria-label="Loading the sub-market book">
            {Array.from({ length: 8 }, (_, i) => <span key={i} className="sbx-tile"><span className="sbx-plate" /><span className="sbx-skel-l" /><span className="sbx-skel-l" /></span>)}
          </div>
        ) : sections.length === 0 ? (
          <p className="sbx-empty">No tracked sub-markets in this book yet.</p>
        ) : found ? (
          <section className="sbx-sec" aria-label="Search results" aria-live="polite">
            {found.length > 0 ? (
              <>
                <div className="sbx-sec-head">
                  <h2 className="lx-h3 sbx-h2">{found.length === 1 ? '1 match' : `${found.length} matches`}</h2>
                  <span className="sbx-sec-w">{only === 'all' ? 'in every market' : `in ${shown[0]?.label ?? ''}`}</span>
                </div>
                <div className="sbx-grid">
                  {found.map(f => <SubTile key={f.t.r.slug} t={f.t} img={photos.get(f.t.r.slug)} market={f.market} live={liveBy.get(f.t.r.slug) || 0} />)}
                </div>
              </>
            ) : (
              <div className="sbx-none-found">
                <h2 className="lx-h3 sbx-h2">No sub-market matches &ldquo;{query.q.trim()}&rdquo;</h2>
                <p>{only === 'all' ? 'Try a maker, a model family, a sport or a kind: Rolex, Daytona, baseball, ceramics.' : `Nothing in ${shown[0]?.label ?? 'this market'} carries that name.`}</p>
                <div className="sbx-links">
                  <button type="button" className="lx-pill lx-pill--ink" onClick={() => setQuery('q', null)}>Clear the search</button>
                  {only !== 'all' ? <button type="button" className="lx-pill" onClick={() => setOnly('all')}>Search every market</button> : null}
                </div>
              </div>
            )}
          </section>
        ) : shown.map(sec => {
          const one = only !== 'all';
          const open = one || openSecs.has(sec.key);
          return (
            <section key={sec.key} id={`sub-${sec.key}`} className="sbx-sec" data-open={open || undefined} aria-label={`${sec.label} sub-markets`}>
              <div className="sbx-sec-head">
                <span className="sbx-sec-mark" aria-hidden><MarketIcon market={sec.key} size={15} /></span>
                <h2 className="lx-h3 sbx-h2">
                  {one
                    ? <Link href={`/analytics/${sec.key}`}>{sec.label}</Link>
                    : <a href={`/sub?m=${sec.key}`} onClick={e => { e.preventDefault(); setOnly(sec.key); window.scrollTo(0, 0); }}>{sec.label}</a>}
                </h2>
                <span className="sbx-sec-n">{sec.n}</span>
                {!open && sec.n > 4 && (
                  <button type="button" className="sbx-sec-go" data-wide={sec.n > TOP_N || undefined}
                    aria-label={`Show all ${sec.n} ${sec.label} sub-markets`}
                    onClick={() => setOpenList(s => (s.includes(sec.key) ? s : [...s, sec.key]))}>
                    Show all {sec.n}
                  </button>
                )}
              </div>
              {one && !order && sec.wells.length > 1 ? sec.wells.map(w => (
                <div key={w.group} className="sbx-well">
                  <h3 className="sbx-h3">{w.group}</h3>
                  <div className="sbx-grid">
                    {w.tiles.map(t => <SubTile key={t.r.slug} t={{ ...t, group: null }} img={photos.get(t.r.slug)} market={sec.key} live={liveBy.get(t.r.slug) || 0} />)}
                  </div>
                </div>
              )) : (
                <div className="sbx-grid">
                  {((list: Tile[]) => (open ? list : list.slice(0, TOP_N)))(order ? sec.flat.slice().sort(order) : sec.flat)
                    .map(t => <SubTile key={t.r.slug} t={t} img={photos.get(t.r.slug)} market={sec.key} live={liveBy.get(t.r.slug) || 0} />)}
                </div>
              )}
            </section>
          );
        })}

        <div className="sbx-links">
          <Link href={only === 'all' ? '/analytics' : `/analytics/${only}`} className="lx-pill">{only === 'all' ? 'The research desk' : `${shown[0]?.label ?? 'This market'} in numbers`}</Link>
          <Link href="/makers" className="lx-pill">The makers roster</Link>
        </div>
      </div>
      <Colophon lotCount={totalLots || allLots.length} record={null} />
    </div>
  );
}
