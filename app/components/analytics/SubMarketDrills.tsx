'use client';
/**
 * SubMarketDrills — THE sub-market ledger on /analytics (Nov 30 2026). One
 * table where there were three lists of the same rows (the relative-strength
 * board, the long-horizon legend and "the full book"): every tracked
 * sub-market once, with its trend and each read it has in its OWN column —
 * a verified index move, demand against estimate, a typical price — so four
 * different measures are never stacked in one coloured column as if they
 * compared. Rows come from market.json `drills`.
 *
 * Honesty rules: green/red ONLY on the two signed reads (a CI'd index move,
 * measured demand); a typical price and a lot count are ink; a read a row
 * does not have is a blank cell, never a dash dressed as a value.
 */
import React, { useMemo } from 'react';
import { usePersisted } from './return-state';
import Link from 'next/link';
import type { MarketData, SubMarketRead } from '../../hooks/useRayData';
import { signedPct, dirOf } from '../../lib/signed';
import { formatPrice } from '../../utils';
import { How, marketName } from './parts';

type DrillRow = SubMarketRead & { parent: string };

// one money format with the sub-market pages and tiles ($369 · $1.2K · $12K · $1.20M)
const fmtUsd = formatPrice;

const YEARS: Record<string, number> = { '1Y': 1, '3Y': 3, '5Y': 5 };
const COLLAPSED = 8;
const SPARK_MIN = 6; // fewer points is dots and dashes, not a trend

/** the row's honest series for a 90x24 trend: index rows plot the level
    rebased to change-since-start, demand rows the measured %-vs-estimate
    (trailing 24 quarters). Shape only; the figures sit in their columns. */
function sparkValues(r: DrillRow): number[] {
  if (r.indexSeries && r.indexSeries.length >= SPARK_MIN) {
    const base = r.indexSeries[0].value || 1;
    return r.indexSeries.map(p => (p.value / base - 1) * 100);
  }
  if (r.demandSeries && r.demandSeries.length >= SPARK_MIN) {
    return r.demandSeries.slice(-24).map(p => p.value);
  }
  return [];
}

function Spark({ values }: { values: number[] }) {
  if (values.length < SPARK_MIN) return null;
  const w = 90, h = 24, pad = 2;
  let min = Math.min(...values), max = Math.max(...values);
  if (min === max) { min -= 1; max += 1; }
  const yOf = (v: number) => pad + (1 - (v - min) / (max - min)) * (h - pad * 2);
  const pts = values
    .map((v, i) => `${(pad + (i / (values.length - 1)) * (w - pad * 2)).toFixed(1)},${yOf(v).toFixed(1)}`)
    .join(' ');
  // the dashed rule is the window's STARTING level: up or down since then
  const y0 = yOf(values[0]);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} aria-hidden>
      <line x1={pad} x2={w - pad} y1={y0} y2={y0} stroke="var(--chart-ref)" strokeWidth={0.75} strokeDasharray="2 3" />
      <polyline points={pts} fill="none" stroke="var(--lx-ink)" strokeWidth={1.3} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={w - pad} cy={yOf(values[values.length - 1])} r={1.8} fill="var(--lx-ink)" />
    </svg>
  );
}

const tone = (v: number) => { const d = dirOf(v); return d === 'up' ? ' is-good' : d === 'down' ? ' is-bad' : ''; };
/** an index move per year, so a 3Y and a 5Y horizon rank on one scale */
const perYear = (r: DrillRow): number => {
  if (!r.index) return -Infinity;
  const y = YEARS[r.index.horizon];
  return y ? (Math.pow(1 + r.index.changePct / 100, 1 / y) - 1) * 100 : r.index.changePct;
};

type SortKey = 'best' | 'lots' | 'index' | 'demand' | 'typical';
const SORT_VALUE: Record<Exclude<SortKey, 'best'>, (r: DrillRow) => number | null> = {
  lots: r => r.lots,
  index: r => (r.index ? perYear(r) : null),
  demand: r => r.demandNow ?? null,
  typical: r => r.typicalUsd ?? null,
};

export default function SubMarketDrills({ marketData, scope, parentFilter, title, method, limit, figure }: {
  marketData: MarketData | null; scope: string;
  /** show only rows whose parent matches (e.g. a watch maker's families) */
  parentFilter?: string;
  title?: string; method?: string;
  /** rows shown before "Show all"; pass Infinity to print every row at once */
  limit?: number;
  /** a chart of the same rows, set above the table */
  figure?: React.ReactNode;
}) {
  // the opened list and the chosen order come back with Back
  const [expanded, setExpanded] = usePersisted<boolean>(`an:subs:open:${parentFilter ?? ''}`, false);
  const [sort, setSort] = usePersisted<{ key: SortKey; asc: boolean }>(`an:subs:sort:${parentFilter ?? ''}`, { key: 'best', asc: false });
  const drills = marketData?.drills;
  const ranked = useMemo<DrillRow[]>(() => {
    if (!drills) return [];
    const pool: DrillRow[] = parentFilter
      ? (drills[scope] || []).filter(r => r.parent === parentFilter)
      : scope === 'all' ? Object.values(drills).flat() : (drills[scope] || []);
    // strongest honest read first: verified index moves (per year), then
    // measured demand, then the rest by size
    const rank = (r: DrillRow) => (r.index ? 0 : r.demandNow != null ? 1 : 2);
    return pool.slice().sort((a, b) =>
      rank(a) - rank(b)
      || (rank(a) === 0 ? perYear(b) - perYear(a) : rank(a) === 1 ? (b.demandNow! - a.demandNow!) : 0)
      || b.lots - a.lots);
  }, [drills, scope, parentFilter]);
  // a chosen column re-orders the same rows; a row with no such read goes last
  const rows = useMemo<DrillRow[]>(() => {
    if (sort.key === 'best') return ranked;
    const val = SORT_VALUE[sort.key];
    return ranked.slice().sort((a, b) => {
      const va = val(a), vb = val(b);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      return sort.asc ? va - vb : vb - va;
    });
  }, [ranked, sort]);

  // no table to print: the chart of this market's long series still stands
  if (rows.length < 2) return figure ? <div className="an-l-fig an-l-solo">{figure}</div> : null;

  const cap = limit ?? COLLAPSED;
  const shown = expanded ? rows : rows.slice(0, cap);
  const nIndex = rows.filter(r => r.index).length;
  const demand = rows.filter(r => r.demandNow != null).map(r => r.demandNow!);
  const totalLots = rows.reduce((s, r) => s + r.lots, 0);
  const anyIndex = nIndex > 0;
  const anyDemand = demand.length > 0;
  const anyTypical = rows.some(r => r.typicalUsd != null);
  // a market with no index or demand series has no trend to draw: no empty column
  const anySpark = rows.some(r => sparkValues(r).length >= SPARK_MIN);

  const pick = (key: SortKey) => setSort(s => (key === 'best' ? { key, asc: false } : s.key === key ? { key, asc: !s.asc } : { key, asc: false }));
  const arrow = (key: SortKey) => (sort.key === key ? <span className="an-l-arrow" aria-hidden>{sort.asc ? '↑' : '↓'}</span> : null);
  const ariaSort = (key: SortKey) => (sort.key === key ? (sort.asc ? 'ascending' : 'descending') : 'none') as 'ascending' | 'descending' | 'none';
  const th = (key: SortKey, label: string, tip?: string) => (
    <th className="num" aria-sort={ariaSort(key)} title={tip}>
      <button type="button" className="an-l-th" onClick={() => pick(key)}>{label}{arrow(key)}</button>
    </th>
  );
  const sorts: [SortKey, string][] = [
    ['best', 'Strongest'],
    ['lots', 'Lots'],
    ...(anyIndex ? [['index', 'Index'] as [SortKey, string]] : []),
    ...(anyDemand ? [['demand', 'vs estimate'] as [SortKey, string]] : []),
    ...(anyTypical ? [['typical', 'Typical'] as [SortKey, string]] : []),
  ];

  return (
    <section className="an-card an-ledger-card">
      {figure ? <div className="an-l-fig">{figure}</div> : null}
      <div className="an-card-head">
        <h2 className="an-card-h">{title ?? 'Sub-markets'}</h2>
      </div>
      <p className="an-card-says">
        {method ?? <>{rows.length} tracked in {scope === 'all' ? 'every market' : marketName(scope)}, {totalLots.toLocaleString()} lots. Tap a row for its live lots and names.</>}
      </p>
      {/* the phone's sort control (a stacked row has no column heads to tap) */}
      <div className="an-l-sorts" role="group" aria-label="Sort sub-markets">
        {sorts.map(([k, label]) => (
          <button key={k} type="button" className="lx-chip" aria-pressed={sort.key === k} onClick={() => pick(k)}>
            {label}{k !== 'best' ? arrow(k) : null}
          </button>
        ))}
      </div>
      <table className="lx-table an-ledger">
        <thead>
          <tr>
            <th aria-sort={sort.key === 'best' ? 'descending' : 'none'}>
              <button type="button" className="an-l-th" onClick={() => pick('best')} title="Strongest read first">Sub-market</button>
            </th>
            {th('lots', 'Lots')}
            {anySpark && <th className="num">Trend</th>}
            {anyIndex && th('index', 'Index', 'A price index move whose 95% interval resolves the sign')}
            {anyDemand && th('demand', 'vs estimate', 'How far sales ran over or under their estimates, trailing year')}
            {anyTypical && th('typical', 'Typical', 'Median price, last 12 months')}
          </tr>
        </thead>
        <tbody>
          {shown.map(r => {
            // the phone row prints ONE read on the right: the verified index
            // move, else demand against estimate, else the typical price
            const lead = r.index
              ? { v: signedPct(r.index.changePct), t: tone(r.index.changePct), k: `index, ${r.index.horizon}`, tip: `95% CI ${r.index.ciLoPct.toFixed(0)} to ${r.index.ciHiPct.toFixed(0)}` }
              : r.demandNow != null
                ? { v: signedPct(r.demandNow), t: tone(r.demandNow), k: 'vs estimate', tip: 'How far sales ran over or under their estimates, trailing year' }
                : r.typicalUsd != null
                  ? { v: fmtUsd(r.typicalUsd), t: '', k: 'typical', tip: 'Median price, last 12 months' }
                  : null;
            const meta = [
              scope === 'all' && !parentFilter ? marketName(r.vertical) : null,
              `${r.lots.toLocaleString()} lots`,
              lead && lead.k !== 'typical' && r.typicalUsd != null ? `${fmtUsd(r.typicalUsd)} typical` : null,
            ].filter(Boolean).join(' · ');
            return (
              <tr key={r.slug}>
                <td className="an-l-name">
                  <Link href={`/sub/${r.slug.replace(':', '/')}`}>{r.label}</Link>
                  {scope === 'all' && !parentFilter ? <span className="sub an-l-desk">{marketName(r.vertical)}</span> : null}
                  <span className="sub an-l-meta">{meta}</span>
                </td>
                <td className="num an-l-col" data-k="Lots">{r.lots.toLocaleString()}</td>
                {anySpark && <td className="num an-l-spark an-l-col"><Spark values={sparkValues(r)} /></td>}
                {anyIndex && (
                  <td className="num an-l-col" data-k="Index">
                    {r.index ? (
                      <>
                        <span className={tone(r.index.changePct).trim() || undefined}>{signedPct(r.index.changePct)}</span>
                        <span className="sub">{r.index.horizon} · 95% CI {r.index.ciLoPct.toFixed(0)} to {r.index.ciHiPct.toFixed(0)}</span>
                      </>
                    ) : null}
                  </td>
                )}
                {anyDemand && (
                  <td className="num an-l-col" data-k="vs estimate">
                    {r.demandNow != null ? <span className={tone(r.demandNow).trim() || undefined}>{signedPct(r.demandNow)}</span> : null}
                  </td>
                )}
                {anyTypical && (
                  <td className="num an-l-col" data-k="Typical">{r.typicalUsd != null ? fmtUsd(r.typicalUsd) : null}</td>
                )}
                <td className="num an-l-read" title={lead?.tip}>
                  {lead ? (
                    <>
                      <span className={`an-l-read-v${lead.t}`}>{lead.v}</span>
                      <span className="sub">{lead.k}</span>
                    </>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.length > cap && (
        <div className="an-more">
          <button type="button" className="lx-pill lx-pill--sm" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? `Show the top ${cap}` : `Show all ${rows.length} sub-markets`}
          </button>
        </div>
      )}
      <How>
        <p>
          Every tracked sub-market once, strongest read first
          {anyIndex ? <>: {nIndex} with a verified index move</> : null}
          {demand.length >= 2 ? <>{anyIndex ? ', and' : ':'} demand runs from {signedPct(Math.max(...demand))} to {signedPct(Math.min(...demand))} against estimate</> : null}.
        </p>
        <p>
          Index: a price index move over the horizon shown, printed only where its 95% interval resolves the sign.
          vs estimate: how far sales ran over or under their estimates, trailing year. Typical: median price, last 12 months.
          A blank cell means the sub-market has no such read. Each name opens its page.
        </p>
      </How>
    </section>
  );
}
