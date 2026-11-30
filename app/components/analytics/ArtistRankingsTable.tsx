'use client';

import { useMemo } from 'react';
import { usePersisted } from './return-state';
import Link from 'next/link';
import { MarketStats, AuctionLot } from '../../types';
import { fmtSignedPct, toneOf, overEstimatePct } from '../../utils';
import { demandSeries, formatDemand } from '../../lib/demand';
import { medianOr, medianSorted } from '../../lib/stats';
import Flick from '../Flick';
import { ARTISTS, marketArtists, Market } from '../../constants';
import { SecHead, fmtMoney3 } from './parts';
import { makerHref } from '../../lib/entity/retired';

interface Props {
  statsByArtist: Record<string, MarketStats>;
  allLots: AuctionLot[];
}

type SortKey = 'name' | 'totalRevenue' | 'avgPrice' | 'recordPrice' | 'demand' | 'overEstimate' | 'totalLots' | 'sellThrough' | 'medianSale' | 'movement' | 'soldLots';

interface ArtistRow {
  slug: string;
  label: string;
  totalRevenue: number;
  avgPrice: number;
  recordPrice: number;
  demand: number;
  overEstimate: number;
  totalLots: number;
  sellThrough: number;
}

/* Realized-only row for the bid market (sports). Goldin publishes no
   estimates, so the vs-estimate columns (demand, % over est.) and the
   sell-through read (a no-reserve market concludes every lot sold — a
   constant 100% is a fake figure) never render here. Both lenses — by
   sport and by collection — share this column set. */
interface BidRow {
  key: string;
  label: string;
  href: string | null;
  totalRevenue: number;
  medianSale: number;   // 0 = window too thin
  recordPrice: number;
  movement: number;     // -9999 = window too thin
  soldLots: number;
  pinLast: boolean;     // 'Other' stays last regardless of sort
}

type BidSortKey = 'name' | 'totalRevenue' | 'medianSale' | 'recordPrice' | 'movement' | 'soldLots';
const BID_SORT_KEYS: readonly BidSortKey[] = ['name', 'totalRevenue', 'medianSale', 'recordPrice', 'movement', 'soldLots'];
const ARTIST_SORT_KEYS: readonly SortKey[] = ['name', 'totalRevenue', 'avgPrice', 'recordPrice', 'demand', 'overEstimate', 'totalLots', 'sellThrough'];

/** The maker-level "% over est." read — median of overEstimatePct across
    sold lots with estimates (the ALL-IN published price vs the estimate mid,
    the same basis as the demand index). −999 abstains under 3 sales. Shared
    by the rankings table, the roster wall and the book header so a maker
    never prints two different numbers for one question. */
export function medianOverEstimatePct(lots: AuctionLot[]): number {
  const pcts = lots
    .filter(l => l.status === 'sold')
    .map(l => overEstimatePct(l))
    .filter((v): v is number => v != null)
    .sort((x, y) => x - y);
  if (pcts.length < 3) return -999;
  return medianSorted(pcts);
}

/** the sentinels the rows carry for "no such figure" (a thin window, no estimates) */
const isMissing = (key: SortKey, v: number): boolean =>
  key === 'demand' || key === 'movement' ? v <= -9999
    : key === 'overEstimate' ? v <= -999
      : key === 'sellThrough' ? v < 0
        : key === 'avgPrice' || key === 'medianSale' || key === 'recordPrice' || key === 'totalRevenue' ? !(v > 0)
          : false;

/** the phone's orders (a card row has no column heads to tap) */
const PHONE_SORTS: [SortKey, string][] = [
  ['totalRevenue', 'Sales value'], ['avgPrice', 'Average'], ['recordPrice', 'Record'], ['demand', 'Demand'],
  ['overEstimate', 'Over estimate'], ['totalLots', 'Lots'], ['sellThrough', 'Sell-through'], ['name', 'A to Z'],
];
const PHONE_SORTS_BID: [SortKey, string][] = [
  ['totalRevenue', 'Sales value'], ['medianSale', 'Median sale'], ['recordPrice', 'Record'], ['movement', '12-month shift'],
  ['soldLots', 'Sold lots'], ['name', 'A to Z'],
];

const COLLAPSED_ROWS = 10;
/** concluded (sold + bought-in) lots a sell-through needs — the same floor as
 *  scripts/sub-markets.ts */
const SELL_THROUGH_MIN = 40;
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

const medianOf = (xs: number[]): number => medianOr(xs, 0);

function Tile({ label }: { label: string }) {
  return <span className="ray-rank-tile" aria-hidden>{(label.trim()[0] || '·').toUpperCase()}</span>;
}

export default function ArtistRankingsTable({ statsByArtist, allLots, market }: Props & { market?: Market }) {
  const [sortKey, setSortKey] = usePersisted<SortKey>('an:rank:key', 'totalRevenue');
  const [sortDir, setSortDir] = usePersisted<'asc' | 'desc'>('an:rank:dir', 'desc');
  const [expanded, setExpanded] = usePersisted<boolean>('an:rank:all', false);
  // sports lens: rank the market by sport (default) or by the three
  // collections. Only the bid market carries the toggle.
  const isBid = market === 'sports';
  const [lens, setLens] = usePersisted<'sport' | 'collection'>('an:rank:lens', 'sport');

  const rows = useMemo<ArtistRow[]>(() => {
    if (isBid) return []; // the bid market renders bidRows instead
    const roster = market ? ARTISTS.filter(a => marketArtists(market).has(a.slug)) : ARTISTS;
    return roster.map(a => {
      const stats = statsByArtist[a.slug];
      const artistLots = allLots.filter(l => l.artist === a.slug);
      const concluded = artistLots.filter(l => l.status === 'sold' || l.status === 'bought_in');
      const soldCount = concluded.filter(l => l.status === 'sold').length;
      // n-gated like the sub-market rows (SELL_THROUGH_MIN): five concluded
      // lots printed 100%/80% sell-throughs off a single sale
      const sellThrough = concluded.length >= SELL_THROUGH_MIN
        ? Math.round((soldCount / concluded.length) * 100)
        : -1;

      // ONE number, everywhere: the engine's realized-vs-estimate read
      // (overEstimatePct — the all-in published price against the estimate
      // mid, the demand index's own basis), median over the maker's sold
      // lots that carry estimates. The roster wall and the book header
      // print this same helper.
      const overEstimate = medianOverEstimatePct(artistLots);

      return {
        slug: a.slug,
        label: a.label,
        totalRevenue: stats?.totalAuctionRevenue || 0,
        avgPrice: stats?.avgPriceLast12Months || 0,
        recordPrice: stats?.recordPrice || 0,
        demand: (() => { const ds = demandSeries(artistLots); return ds.length ? ds[ds.length - 1].value : -9999; })(),
        overEstimate,
        totalLots: stats?.totalLotsTracked ?? artistLots.length, // full corpus, not the loaded sample
        sellThrough,
      };
    });
  }, [statsByArtist, allLots, market, isBid]);

  // bid-market rows: the same realized computation grouped on `sport`
  // (lens = by sport) or on the collection slug (lens = by collection)
  const bidRows = useMemo<BidRow[]>(() => {
    if (!isBid) return [];
    // BY COLLECTION (slug): read the authoritative full-corpus stats.json row
    // per slug — the loaded `allLots` is the ~38k sold-archive SAMPLE, so
    // summing it undercounts the 433k-sold verticals (cards showed a fraction
    // of their real $612M revenue / $2.93M record).
    if (lens === 'collection') {
      const roster = ARTISTS.filter(a => marketArtists('sports').has(a.slug));
      return roster.map(a => {
        const st = statsByArtist[a.slug];
        return {
          key: a.slug,
          label: a.label,
          href: makerHref(a.slug),
          pinLast: false,
          totalRevenue: st?.totalAuctionRevenue || 0,
          medianSale: st?.medianPriceLast12Months || 0,
          recordPrice: st?.recordPrice || 0,
          movement: st && st.appreciationRate != null ? st.appreciationRate : -9999,
          // SOLD lots, not every lot tracked (bought-in / upcoming rows are not sales)
          soldLots: st?.totalSoldTracked || 0,
        };
      });
    }
    // BY SPORT: no per-sport stats row exists, so this view still aggregates
    // the loaded lots (a sample). It's a secondary lens; the collection view
    // above is the authoritative one.
    const now = Date.now();
    const groups = new Map<string, { label: string; href: string | null; pinLast: boolean; sales: { t: number; p: number }[] }>();
    for (const l of allLots) {
      if (l.status !== 'sold' || !l.priceUsd) continue;
      const key = l.sport ?? 'Other'; // this branch is the by-sport lens only
      let g = groups.get(key);
      if (!g) {
        g = { label: key, href: null, pinLast: key === 'Other', sales: [] };
        groups.set(key, g);
      }
      const t = new Date(l.saleDate).getTime();
      if (isNaN(t)) continue;
      g.sales.push({ t, p: l.priceUsd });
    }
    return Array.from(groups.entries()).map(([key, g]) => {
      let totalRevenue = 0;
      let recordPrice = 0;
      for (const s of g.sales) { totalRevenue += s.p; if (s.p > recordPrice) recordPrice = s.p; }
      const last12 = g.sales.filter(s => s.t >= now - YEAR_MS).map(s => s.p);
      const prior12 = g.sales.filter(s => s.t < now - YEAR_MS && s.t >= now - 2 * YEAR_MS).map(s => s.p);
      const med12 = medianOf(last12);
      const medPrior = medianOf(prior12);
      return {
        key,
        label: g.label,
        href: g.href,
        pinLast: g.pinLast,
        totalRevenue,
        medianSale: last12.length >= 3 ? med12 : 0,
        recordPrice,
        movement: last12.length >= 5 && prior12.length >= 5 && medPrior > 0
          ? (med12 / medPrior - 1) * 100
          : -9999,
        soldLots: g.sales.length,
      };
    });
  }, [isBid, lens, allLots, statsByArtist]);

  const sorted = useMemo(() => {
    const key = ARTIST_SORT_KEYS.includes(sortKey) ? sortKey : 'totalRevenue';
    return [...rows].sort((a, b) => {
      let cmp: number;
      if (key === 'name') {
        cmp = a.label.localeCompare(b.label);
      } else {
        const va = a[key as keyof ArtistRow] as number, vb = b[key as keyof ArtistRow] as number;
        // a row with no such figure goes last in BOTH directions
        const ma = isMissing(key, va), mb = isMissing(key, vb);
        if (ma || mb) return ma === mb ? 0 : ma ? 1 : -1;
        cmp = va - vb;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [rows, sortKey, sortDir]);

  const sortedBid = useMemo(() => {
    const key: BidSortKey = (BID_SORT_KEYS as readonly SortKey[]).includes(sortKey) ? sortKey as BidSortKey : 'totalRevenue';
    const s = [...bidRows].sort((a, b) => {
      if (key !== 'name') {
        const ma = isMissing(key, a[key] as number), mb = isMissing(key, b[key] as number);
        if (ma || mb) return ma === mb ? 0 : ma ? 1 : -1;
      }
      const cmp = key === 'name'
        ? a.label.localeCompare(b.label)
        : (a[key] as number) - (b[key] as number);
      return sortDir === 'asc' ? cmp : -cmp;
    });
    // Other = the unattributed remainder — pinned last, never ranked
    return [...s.filter(r => !r.pinLast), ...s.filter(r => r.pinLast)];
  }, [bidRows, sortKey, sortDir]);

  function handleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    } else {
      setSortKey(key);
      setSortDir(key === 'name' ? 'asc' : 'desc');
    }
  }

  // the active sort is INK with an ink rule (no beige, no gold)
  const thStyle = (key: SortKey, align: 'left' | 'right' = 'right'): React.CSSProperties => ({
    fontSize: 12.5,
    letterSpacing: 0,
    textTransform: 'none',
    color: sortKey === key ? 'var(--color-fg)' : 'var(--color-text-muted)',
    fontWeight: sortKey === key ? 500 : 400,
    padding: '14px 16px 10px',
    textAlign: align,
    whiteSpace: 'nowrap',
    borderBottom: sortKey === key ? '2px solid var(--color-fg)' : '1px solid var(--color-border)',
  });

  // sort-direction glyph: the Flick, not a dingbat triangle — up = asc,
  // flipped for desc
  const sortGlyph = (key: SortKey) =>
    sortKey === key
      ? <Flick size={10} style={sortDir === 'desc' ? { transform: 'scaleY(-1)' } : undefined} />
      : null;

  // Real buttons inside the th, styled to inherit, so sorting is
  // focusable and keyboard-operable.
  const sortBtnStyle: React.CSSProperties = {
    background: 'none',
    border: 'none',
    padding: 0,
    margin: 0,
    font: 'inherit',
    color: 'inherit',
    letterSpacing: 'inherit',
    textTransform: 'inherit',
    whiteSpace: 'inherit',
    cursor: 'pointer',
    userSelect: 'none',
  };

  const ariaSort = (key: SortKey): 'ascending' | 'descending' | undefined =>
    sortKey === key ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined;

  const sortTh = (key: SortKey, label: string, opts?: { align?: 'left' | 'right'; hideMobile?: boolean; sticky?: boolean; title?: string }) => (
    <th
      className={[opts?.hideMobile ? 'ray-rankings-hide-mobile' : '', opts?.sticky ? 'ray-rankings-sticky' : ''].filter(Boolean).join(' ') || undefined}
      style={thStyle(key, opts?.align)}
      aria-sort={ariaSort(key)}
      title={opts?.title}
    >
      <button type="button" style={sortBtnStyle} onClick={() => handleSort(key)}>
        {label} {sortGlyph(key)}
      </button>
    </th>
  );

  const shownRows = isBid ? sortedBid : sorted;
  // the order actually applied (a stored key the other lens does not carry falls back to sales value)
  const phoneKey: SortKey = (isBid ? (BID_SORT_KEYS as readonly SortKey[]) : ARTIST_SORT_KEYS).includes(sortKey) ? sortKey : 'totalRevenue';
  const rowNoun = isBid && lens === 'sport' ? 'sports' : 'makers';

  return (
    <section id="artist-rankings" className="ray-rankings rail">
      <style>{`
        .ray-rankings { padding-block: var(--s-7) 0; }
        /* a link is ink, hover and all (gold is for FIG. marks only) */
        .ray-rankings .ray-maker-link:hover, .ray-rankings .ray-maker-link:focus-visible { color: var(--color-fg); text-decoration: underline; text-underline-offset: 3px; }
        .ray-rankings-row {
          transition: background var(--duration-fast) var(--ease-signature);
        }
        .ray-rankings-row:hover {
          background: var(--color-hover-item);
        }
        .ray-rankings-td {
          padding: 12px 16px;
          font-size: 13.5px;
          border-bottom: 1px solid var(--color-border);
          white-space: nowrap;
          font-variant-numeric: tabular-nums;
        }
        /* the maker column stays pinned while the table scrolls sideways so
           rows remain identifiable — solid ground + a right hairline seam */
        .ray-rankings-sticky {
          position: sticky;
          left: 0;
          z-index: 2;
          background: var(--color-bg-elevated);
          border-right: 1px solid var(--color-border);
        }
        /* the row tile: the same square as the roster (makers.css .mk-mono), with the initial */
        .ray-rank-tile {
          display: inline-flex; align-items: center; justify-content: center;
          width: 28px; height: 28px; flex: none; border-radius: 8px;
          background: var(--lx-raised); border: 1px solid var(--lx-line);
          font-size: 13px; font-weight: 500; color: var(--lx-ink-2);
        }
        .ray-rankings-card-k { display: block; font-family: var(--font-sans), sans-serif; font-size: 11px; font-weight: 400; color: var(--lx-ink-3); margin-bottom: 2px; }
        @media (max-width: 768px) {
          .ray-rankings-hide-mobile { display: none; }
          .ray-rankings-td { padding: 10px 12px; font-size: 12.5px; }
        }
        /* ── PHONE COMPOSITION (≤768px) ───────────────────────────────
           The table is a desktop instrument — on phones its minWidth-600
           scroll trap clipped headers mid-word. Below 768px the table
           yields to ranked card rows: rank · maker · sales value +
           movement pill. Both live in the DOM; the media query picks. */
        .ray-rankings-cards { display: none; }
        .ray-rankings-card {
          display: grid;
          grid-template-columns: 28px minmax(0, 1fr) auto;
          align-items: center;
          gap: 12px;
          width: 100%;
          padding: 12px 14px;
          background: transparent;
          border: none;
          border-bottom: 1px solid var(--color-border);
          text-decoration: none;
          color: var(--color-fg);
          font-family: var(--font-sans), sans-serif;
          text-align: left;
          transition: background var(--duration-fast) var(--ease-signature);
        }
        .ray-rankings-card:last-child { border-bottom: none; }
        .ray-rankings-card:active { background: var(--color-hover-item); }
        .ray-rankings-card-rank {
          font-family: var(--font-mono), monospace;
          font-size: 11.5px;
          font-variant-numeric: tabular-nums;
          color: var(--color-text-faint);
        }
        .ray-rankings-card-name {
          display: inline-flex;
          align-items: center;
          gap: 10px;
          min-width: 0;
          font-size: 14px;
          font-weight: 500;
          letter-spacing: -0.01em;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .ray-rankings-card-metric {
          font-family: var(--font-mono), monospace;
          font-size: 13.5px;
          font-weight: 500;
          font-variant-numeric: tabular-nums;
          color: var(--color-fg);
          text-align: right;
          white-space: nowrap;
        }
        .ray-rankings-card-trend {
          display: block;
          margin-top: 2px;
          font-size: 11.5px;
          font-weight: 500;
          font-variant-numeric: tabular-nums;
        }
        .ray-rankings-card-none { font-family: var(--font-sans), sans-serif; font-size: 12px; font-weight: 400; color: var(--lx-ink-3); }
        .ray-rankings-sorts { display: none; }
        @media (max-width: 768px) {
          .ray-rankings-scroll { display: none; }
          .ray-rankings-cards { display: block; }
          .ray-rankings-sorts { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 var(--s-3); }
          /* the chosen chip names the figure: the rows do not repeat it */
          .ray-rankings-card-k { display: none; }
          .ray-rankings-card-trend { font-family: var(--font-sans), sans-serif; font-weight: 400; }
          .ray-rankings-sorts .lx-chip { min-height: 44px; padding: 0 14px; font-size: 13px; }
        }
      `}</style>

      <SecHead
        title={rowNoun === 'sports' ? 'Sport rankings' : 'Maker rankings'}
        note={<>{shownRows.length} {rowNoun}, ranked by any figure. Sales value is every sold lot&rsquo;s price added up, in US dollars.</>}
        action={(
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            {isBid && (
              <span className="an-seg" role="group" aria-label="Rankings lens">
                {([['sport', 'By sport'], ['collection', 'By collection']] as const).map(([k, label]) => (
                  <button key={k} type="button" aria-pressed={lens === k} className="lx-chip" onClick={() => setLens(k)}>
                    {label}
                  </button>
                ))}
              </span>
            )}
            {/* rank-and-slice is this table's job; the roster itself lives on /makers */}
            <Link href="/makers" className="lx-pill lx-pill--sm">The roster <Flick size={12} /></Link>
          </div>
        )}
      />

      {/* the phone's order: every option in view, wrapped (the cards have no column heads) */}
      <div className="ray-rankings-sorts" role="group" aria-label="Order the rankings by">
        {(isBid ? PHONE_SORTS_BID : PHONE_SORTS).map(([k, label]) => (
          <button key={k} type="button" className="lx-chip" aria-pressed={phoneKey === k} onClick={() => handleSort(k)}>
            {label}{phoneKey === k && k !== 'name' ? <span aria-hidden> {sortDir === 'asc' ? '↑' : '↓'}</span> : null}
          </button>
        ))}
      </div>

      {/* Glass frame; the table keeps its natural min width and scrolls
          inside the inner wrapper instead of widening the page. On ≤768px
          the CSS swaps the whole scroll wrapper for the card list below. */}
      <div className="lx-card" style={{ overflow: 'hidden', padding: 0 }}>
        <div className="ray-rankings-scroll" style={{
          overflowX: 'auto',
          WebkitOverflowScrolling: 'touch',
        }}>
        {isBid ? (
          <table style={{ borderCollapse: 'collapse', width: '100%', minWidth: 600 }}>
            <thead>
              <tr>
                {sortTh('name', lens === 'sport' ? 'Sport' : 'Maker', { align: 'left', sticky: true })}
                {sortTh('totalRevenue', 'Sales value')}
                {sortTh('medianSale', 'Median sale (12mo)')}
                {sortTh('recordPrice', 'Record', { hideMobile: true })}
                {/* Named per lens — the lenses compute DIFFERENT things and the
                    caption must match the actual source (the collection lens
                    reads stats.appreciationRate, not a 12-mo median compare).
                    Both are descriptive: plain ink in the cells — a shift in
                    what sold is not appreciation (PlayerPage's rule), and
                    green here would claim it is. */}
                {lens === 'sport'
                  ? sortTh('movement', '12-mo median shift', { title: 'Median sale price, trailing year vs the year before, over the loaded sample — a mix-sensitive descriptive shift, not appreciation' })
                  : sortTh('movement', 'Value trend · est.', { title: 'Coarse annualized appreciation estimate from median realized prices — descriptive, not a verified index read' })}
                {sortTh('soldLots', 'Sold lots')}
              </tr>
            </thead>
            <tbody>
              {(expanded ? sortedBid : sortedBid.slice(0, COLLAPSED_ROWS)).map((row) => (
                <tr key={row.key} className="ray-rankings-row">
                  <td className="ray-rankings-td ray-rankings-sticky" style={{ fontWeight: 500 }}>
                    {row.href ? (
                      <Link
                        href={row.href}
                        className="ray-maker-link"
                      >
                        <Tile label={row.label} />
                        {row.label}
                      </Link>
                    ) : (
                      // sport rows are not links — no sport pages exist
                      <span style={{ color: row.pinLast ? 'var(--color-text-muted)' : 'var(--color-fg)' }}>{row.label}</span>
                    )}
                  </td>
                  <td className="ray-rankings-td" style={{ textAlign: 'right', color: 'var(--color-fg)' }}>
                    {row.totalRevenue > 0 ? fmtMoney3(row.totalRevenue) : null}
                  </td>
                  <td className="ray-rankings-td" style={{ textAlign: 'right', color: 'var(--color-fg)' }}>
                    {row.medianSale > 0 ? fmtMoney3(row.medianSale) : null}
                  </td>
                  <td className="ray-rankings-td ray-rankings-hide-mobile" style={{ textAlign: 'right' }}>
                    {row.recordPrice > 0 ? fmtMoney3(row.recordPrice) : null}
                  </td>
                  <td className="ray-rankings-td" style={{
                    textAlign: 'right',
                    fontWeight: 500,
                    // plain ink — descriptive shift (see the column caption),
                    // never the measured-delta green/red
                    color: 'var(--color-text-muted)',
                  }}>
                    {row.movement <= -9999 ? null : fmtSignedPct(row.movement)}
                  </td>
                  <td className="ray-rankings-td" style={{ textAlign: 'right', color: 'var(--color-text-muted)' }}>
                    {row.soldLots.toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
        <table style={{ borderCollapse: 'collapse', width: '100%', minWidth: 600 }}>
          <thead>
            <tr>
              {sortTh('name', 'Maker', { align: 'left', sticky: true })}
              {sortTh('totalRevenue', 'Sales value')}
              {sortTh('avgPrice', 'Avg (12mo)')}
              {sortTh('recordPrice', 'Record', { hideMobile: true })}
              {sortTh('demand', 'Demand')}
              {sortTh('overEstimate', '% over est.', { title: "All-in price vs. estimate — the published sold price (buyer's premium included where the house reports it) against the estimate mid; median across the maker's sold lots with estimates" })}
              {sortTh('totalLots', 'Lots')}
              {sortTh('sellThrough', 'Sell-through', { hideMobile: true })}
            </tr>
          </thead>
          <tbody>
            {(expanded ? sorted : sorted.slice(0, COLLAPSED_ROWS)).map((row) => (
              <tr key={row.slug} className="ray-rankings-row">
                <td className="ray-rankings-td ray-rankings-sticky" style={{ fontWeight: 500 }}>
                  <Link href={makerHref(row.slug)} className="ray-maker-link">
                    <Tile label={row.label} />
                    {row.label}
                  </Link>
                </td>
                <td className="ray-rankings-td" style={{ textAlign: 'right', color: 'var(--color-fg)' }}>
                  {fmtMoney3(row.totalRevenue)}
                </td>
                <td className="ray-rankings-td" style={{ textAlign: 'right', color: 'var(--color-fg)' }}>
                  {row.avgPrice > 0 ? fmtMoney3(row.avgPrice) : null}
                </td>
                <td className="ray-rankings-td ray-rankings-hide-mobile" style={{ textAlign: 'right' }}>
                  {row.recordPrice > 0 ? fmtMoney3(row.recordPrice) : null}
                </td>
                <td className="ray-rankings-td" style={{
                  textAlign: 'right',
                  fontWeight: 500,
                  color: row.demand <= -9999 || toneOf(row.demand) === 'flat'
                    ? 'var(--color-text-muted)'
                    : toneOf(row.demand) === 'up' ? 'var(--color-up)' : 'var(--color-down)',
                }}>
                  {row.demand <= -9999 ? null : toneOf(row.demand) === 'flat' ? '0%' : formatDemand(row.demand)}
                </td>
                <td className="ray-rankings-td" style={{
                  textAlign: 'right',
                  fontWeight: 500,
                  color: row.overEstimate <= -999 || toneOf(row.overEstimate) === 'flat'
                    ? 'var(--color-text-muted)'
                    : toneOf(row.overEstimate) === 'up' ? 'var(--color-up)' : 'var(--color-down)',
                }}>
                  {row.overEstimate <= -999 ? null : fmtSignedPct(row.overEstimate, 1)}
                </td>
                <td className="ray-rankings-td" style={{ textAlign: 'right', color: 'var(--color-text-muted)' }}>
                  {row.totalLots.toLocaleString()}
                </td>
                <td className="ray-rankings-td ray-rankings-hide-mobile" style={{ textAlign: 'right', color: 'var(--color-text-muted)' }}>
                  {row.sellThrough >= 0 ? `${row.sellThrough}%` : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        )}
        </div>

        {/* Ranked card rows — the phone reading of the same sort. One
            headline metric (sales value) + the movement read; tap goes to
            the maker page. Sport rows have no page, so they stay inert. */}
        <div className="ray-rankings-cards">
          {isBid
            ? (expanded ? sortedBid : sortedBid.slice(0, COLLAPSED_ROWS)).map((row, i) => {
                const inner = (
                  <>
                    <span className="ray-rankings-card-rank">{row.pinLast ? null : String(i + 1)}</span>
                    <span className="ray-rankings-card-name" style={row.pinLast ? { color: 'var(--color-text-muted)' } : undefined}>
                      {row.href && <Tile label={row.label} />}
                      {row.label}
                    </span>
                    {(() => {
                      // the figure the list is ordered by, then sales value (or the 12-month shift) under it
                      const k = phoneKey === 'medianSale' || phoneKey === 'recordPrice' || phoneKey === 'movement' || phoneKey === 'soldLots' ? phoneKey : 'totalRevenue';
                      const lead = k === 'medianSale' ? (row.medianSale > 0 ? fmtMoney3(row.medianSale) : null)
                        : k === 'recordPrice' ? (row.recordPrice > 0 ? fmtMoney3(row.recordPrice) : null)
                          : k === 'movement' ? (row.movement <= -9999 ? null : fmtSignedPct(row.movement))
                            : k === 'soldLots' ? row.soldLots.toLocaleString()
                              : (row.totalRevenue > 0 ? fmtMoney3(row.totalRevenue) : null);
                      const under = k === 'totalRevenue'
                        ? (row.movement <= -9999 ? null : `${fmtSignedPct(row.movement)} in 12 months`)
                        : (row.totalRevenue > 0 ? `${fmtMoney3(row.totalRevenue)} sold` : null);
                      return (
                        <span className="ray-rankings-card-metric">
                          <span className="ray-rankings-card-k">{PHONE_SORTS_BID.find(x => x[0] === k)?.[1]}</span>
                          {lead ?? <span className="ray-rankings-card-none">too few sales</span>}
                          {/* plain ink: a descriptive shift, see the caption */}
                          {under ? <span className="ray-rankings-card-trend" style={{ color: 'var(--color-text-muted)' }}>{under}</span> : null}
                        </span>
                      );
                    })()}
                  </>
                );
                return row.href ? (
                  <Link key={row.key} href={row.href} className="ray-rankings-card">{inner}</Link>
                ) : (
                  <div key={row.key} className="ray-rankings-card">{inner}</div>
                );
              })
            : (expanded ? sorted : sorted.slice(0, COLLAPSED_ROWS)).map((row, i) => (
                <Link key={row.slug} href={makerHref(row.slug)} className="ray-rankings-card">
                  <span className="ray-rankings-card-rank">{String(i + 1)}</span>
                  <span className="ray-rankings-card-name">
                    <Tile label={row.label} />
                    {row.label}
                  </span>
                  {(() => {
                    // the figure the list is ordered by, then sales value (or demand) under it
                    const k = phoneKey === 'avgPrice' || phoneKey === 'recordPrice' || phoneKey === 'demand' || phoneKey === 'overEstimate' || phoneKey === 'totalLots' || phoneKey === 'sellThrough' ? phoneKey : 'totalRevenue';
                    const signed = k === 'demand' ? row.demand : k === 'overEstimate' ? row.overEstimate : null;
                    const lead = k === 'avgPrice' ? (row.avgPrice > 0 ? fmtMoney3(row.avgPrice) : null)
                      : k === 'recordPrice' ? (row.recordPrice > 0 ? fmtMoney3(row.recordPrice) : null)
                        : k === 'demand' ? (row.demand <= -9999 ? null : toneOf(row.demand) === 'flat' ? '0%' : formatDemand(row.demand))
                          : k === 'overEstimate' ? (row.overEstimate <= -999 ? null : fmtSignedPct(row.overEstimate, 1))
                            : k === 'totalLots' ? row.totalLots.toLocaleString()
                              : k === 'sellThrough' ? (row.sellThrough >= 0 ? `${row.sellThrough}%` : null)
                                : (row.totalRevenue > 0 ? fmtMoney3(row.totalRevenue) : null);
                    const tone = (v: number) => (toneOf(v) === 'up' ? 'var(--color-up)' : toneOf(v) === 'down' ? 'var(--color-down-text, var(--color-down))' : 'var(--color-text-muted)');
                    return (
                      <span className="ray-rankings-card-metric" style={signed != null && lead ? { color: tone(signed) } : undefined}>
                        <span className="ray-rankings-card-k">{PHONE_SORTS.find(x => x[0] === k)?.[1]}</span>
                        {lead ?? <span className="ray-rankings-card-none">too few sales</span>}
                        {k === 'totalRevenue'
                          ? (row.demand <= -9999 ? null : (
                            <span className="ray-rankings-card-trend" style={{ color: tone(row.demand) }}>
                              {toneOf(row.demand) === 'flat' ? '0%' : formatDemand(row.demand)} demand
                            </span>
                          ))
                          : (row.totalRevenue > 0 ? <span className="ray-rankings-card-trend" style={{ color: 'var(--color-text-muted)' }}>{fmtMoney3(row.totalRevenue)} sold</span> : null)}
                      </span>
                    );
                  })()}
                </Link>
              ))}
        </div>
      </div>
      {!expanded && shownRows.length > COLLAPSED_ROWS && (
        <div style={{ display: 'flex', justifyContent: 'center', marginTop: 20 }}>
          <button type="button" className="lx-pill lx-pill--sm" onClick={() => setExpanded(true)}>
            Show all {shownRows.length} {rowNoun}
          </button>
        </div>
      )}
      {isBid ? (
        <p className="an-foot">
          Realized figures only — these auctions publish no estimates. 12-mo movement compares the median sale over the trailing year to the year before; Other = lots whose title names no sport.
        </p>
      ) : (
        <p className="an-foot">
          % over est. is the all-in price vs. estimate — the published sold price (buyer&rsquo;s premium included where the house reports it) against the estimate mid (the demand index reads hammer vs the same mid); median across each maker&rsquo;s sold lots with estimates.
        </p>
      )}
    </section>
  );
}
