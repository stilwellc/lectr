'use client';

import { useMemo } from 'react';
import { usePersisted } from './return-state';
import dynamic from 'next/dynamic';
import { AuctionLot, MarketStats } from '../../types';
import type { Market } from '../../constants';
import type { MarketSeriesJson } from '../../hooks/useRayData';
import { SecHead } from './parts';

// These four distribution charts are recharts-backed and BELOW the fold (this
// whole section lives well under the analytics hero) — and only ONE renders at
// a time behind the tab row. Dynamic-import them (ssr:false — this is a static
// export, the charts are client-only) so recharts leaves the analytics page's
// initial bundle and only the active tab's chart pulls it. A fixed-height
// skeleton holds the band's height so switching tabs never shifts layout.
const ChartSkeleton = ({ h }: { h: number }) => (
  <div className="ray-chart-skel" style={{ height: h }} aria-hidden />
);
const CategoryBreakdown = dynamic(() => import('./CategoryBreakdown'), { ssr: false, loading: () => <ChartSkeleton h={300} /> });
const AuctionHouseDistribution = dynamic(() => import('./AuctionHouseDistribution'), { ssr: false, loading: () => <ChartSkeleton h={300} /> });
const PriceDistribution = dynamic(() => import('./PriceDistribution'), { ssr: false, loading: () => <ChartSkeleton h={280} /> });
const SportBreakdown = dynamic(() => import('./SportBreakdown'), { ssr: false, loading: () => <ChartSkeleton h={300} /> });

type Tab = 'category' | 'house' | 'price' | 'sport';

const TAB_META: { key: Tab; label: string; sub: string }[] = [
  { key: 'category', label: 'Category', sub: 'Total sales value by category (the bars, in US dollars); the lot counts are listed under the chart' },
  { key: 'house', label: 'House', sub: 'Total sales value by auction house, in US dollars, largest first' },
  { key: 'price', label: 'Price', sub: 'How many sold lots fall in each price bracket' },
  // sports market only — sold value ranked by sport (realized, no estimates)
  { key: 'sport', label: 'Sport', sub: 'Total sold value by sport, in US dollars, largest first' },
];

/**
 * Distributions — the how-the-market-splits charts (category, auction house,
 * price bracket — plus sport, on the sports market only) folded into one
 * section: a small tab row renders one chart at a time instead of stacking
 * full-height sections.
 */
export default function Distributions({ allLots, statsByArtist, market, series }: {
  allLots: AuctionLot[];
  statsByArtist: Record<string, MarketStats>;
  market?: Market;
  series?: MarketSeriesJson | null;
}) {
  const an = series?.analytics;
  const [rawTab, setTab] = usePersisted<Tab>('an:dist:tab', 'category');
  // ≤768px the section folds behind a disclosure header — CSS-gated only,
  // the desktop DOM stays eager and identical. Collapsed is the default.
  const [open, setOpen] = usePersisted<boolean>('an:dist:open', false);
  const tabs = TAB_META.filter(t => t.key !== 'sport' || market === 'sports');
  // if the market switches away from sports while the Sport tab is up, fall
  // back to the first tab rather than rendering a blank band
  const tab: Tab = tabs.some(t => t.key === rawTab) ? rawTab : 'category';
  const active = tabs.find(t => t.key === tab)!;

  // the disclosure's headline stat — how many sold lots the charts count.
  // Prefer the build-time full-corpus histogram's base: on sample verticals
  // (sports/science) the loaded array badly undercounts what the charts show.
  const soldN = useMemo(() => {
    const pb = an?.priceBuckets;
    if (pb?.length) return pb.reduce((s, b) => s + b.count, 0);
    return allLots.filter(l => l.status === 'sold' && l.priceUsd).length;
  }, [an, allLots]);

  return (
    <section className="ray-distributions rail" data-open={open}>
      <style>{`
        .ray-distributions { padding-block: var(--s-7) var(--s-7); }
        .ray-chart-skel {
          width: 100%;
          border-radius: 10px;
          background: linear-gradient(90deg, var(--color-surface) 0%, var(--color-surface-hover, var(--color-surface)) 50%, var(--color-surface) 100%);
          opacity: 0.6;
        }
        /* the mobile disclosure — TopSales' exact grammar (its .ray-disc
           ruleset is page-global once TopSales mounts, but declare the core
           here too so Distributions stands alone) */
        .ray-dist-disc {
          display: none;
          width: 100%;
          align-items: baseline;
          justify-content: space-between;
          gap: 12px;
          padding: 14px 2px;
          border-top: 1px solid var(--hairline);
          border-bottom: 1px solid var(--hairline);
          background: none; border-left: none; border-right: none;
          font-family: var(--font-sans), sans-serif;
          color: var(--color-fg);
          cursor: pointer;
          text-align: left;
        }
        .ray-dist-disc-t { font-size: var(--t-body); font-weight: 500; flex: none; }
        .ray-dist-disc-stat {
          font-family: var(--font-mono), monospace;
          font-size: 11.5px; color: var(--color-text-muted);
          font-variant-numeric: tabular-nums; white-space: normal; text-align: right; min-width: 0; margin-left: auto;
        }
        .ray-dist-chev { flex-shrink: 0; align-self: center; color: var(--color-text-faint); transition: transform var(--duration-fast) var(--ease-signature); }
        .ray-dist-disc[aria-expanded=true] .ray-dist-chev { transform: rotate(180deg); }
        @media (max-width: 768px) {
          .ray-distributions { padding-block: 18px 18px; }
          .ray-distributions[data-open=true] { padding-block: 18px 32px; }
          .ray-dist-disc { display: flex; }
          .ray-dist-body[data-open=false] { display: none; }
          /* the disclosure header owns the title on mobile */
          .ray-dist-body .lx-h2, .ray-dist-body .lx-kicker { display: none; }
          .ray-dist-body .lx-sec-head { border-bottom: 0; padding-bottom: 0; }
          .ray-dist-body { margin-top: 16px; }
        }
      `}</style>

      <button
        type="button"
        className="ray-dist-disc"
        aria-expanded={open}
        aria-controls="ray-dist-body"
        onClick={() => setOpen(!open)}
      >
        <span className="ray-dist-disc-t">How the market splits</span>
        <span className="ray-dist-disc-stat">{soldN.toLocaleString()} sold lots counted</span>
        <svg className="ray-dist-chev" width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <path d="M2.5 4.5L6 8l3.5-3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      <div className="ray-dist-body" id="ray-dist-body" data-open={open}>
      <SecHead
        title="How the market splits"
        note={`${active.sub}, on ${soldN.toLocaleString()} sold lots.`}
        action={(
          <span className="an-seg" role="group" aria-label="Distribution view">
            {tabs.map(t => (
              <button key={t.key} type="button" aria-pressed={tab === t.key} className="lx-chip" onClick={() => setTab(t.key)}>
                {t.label}
              </button>
            ))}
          </span>
        )}
      />

      {tab === 'category' && <CategoryBreakdown allLots={allLots} data={an?.categoryBreakdown} />}
      {tab === 'house' && <AuctionHouseDistribution statsByArtist={statsByArtist} />}
      {tab === 'price' && <PriceDistribution allLots={allLots} buckets={an?.priceBuckets} />}
      {tab === 'sport' && <SportBreakdown allLots={allLots} data={an?.sportBreakdown} />}
      </div>
    </section>
  );
}
