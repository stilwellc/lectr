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
import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import type { MarketData, SubMarketRead } from '../../hooks/useRayData';
import { signedPct, dirOf } from '../../lib/signed';
import { SecHead, marketName } from './parts';

type DrillRow = SubMarketRead & { parent: string };

const fmtUsd = (n: number) =>
  n >= 1_000_000 ? `$${(n / 1_000_000).toFixed(1)}M` : n >= 10_000 ? `$${Math.round(n / 1000)}K` : `$${n.toLocaleString()}`;

const YEARS: Record<string, number> = { '1Y': 1, '3Y': 3, '5Y': 5 };
const COLLAPSED = 12;
const SPARK_MIN = 6; // fewer points is dots and dashes, not a trend

const CSS = `
.an-ledger .an-l-name a{color:inherit;text-decoration:none}
.an-ledger .an-l-name a:hover{text-decoration:underline;text-decoration-color:var(--color-border-mid);text-underline-offset:3px}
.an-ledger .an-l-spark{width:106px;padding-right:0}
.an-ledger .an-l-spark svg{display:block;margin-left:auto}
.an-ledger td.num .sub{font-family:var(--font-sans),sans-serif;white-space:nowrap}
.an-ledger tbody tr:hover td{background:var(--color-hover-item,rgba(28,25,23,0.03))}
@media (max-width:700px){
  .an-ledger,.an-ledger tbody{display:block}
  .an-ledger thead{display:none}
  .an-ledger tbody tr{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 16px;padding:12px 0;border-bottom:1px solid var(--lx-line)}
  .an-ledger tbody tr:last-child{border-bottom:0}
  .an-ledger tbody td{border:0;padding:0;min-height:0;text-align:left}
  .an-ledger tbody tr:hover td{background:none}
  .an-ledger td.an-l-name{flex:1 1 100%}
  .an-ledger td.an-l-spark,.an-ledger td:empty{display:none}
  .an-ledger td[data-k]::before{content:attr(data-k);margin-right:6px;font-family:var(--font-sans),sans-serif;font-size:var(--t-cap);color:var(--lx-ink-3)}
  .an-ledger td.num .sub{display:inline;margin:0 0 0 6px}
}
`;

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

export default function SubMarketDrills({ marketData, scope, parentFilter, title, method, limit, figure }: {
  marketData: MarketData | null; scope: string;
  /** show only rows whose parent matches (e.g. a watch maker's families) */
  parentFilter?: string;
  title?: string; method?: string;
  /** rows shown before "Show all"; pass Infinity to print every row at once */
  limit?: number;
  /** a chart of the same rows, set between the head and the table */
  figure?: React.ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const drills = marketData?.drills;
  const rows = useMemo<DrillRow[]>(() => {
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

  return (
    <section>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <SecHead
        kicker={`${marketName(scope)} · ${rows.length} sub-markets · ${totalLots.toLocaleString()} lots`}
        title={title ?? 'Sub-markets'}
        note={method ?? (
          <>
            Every tracked sub-market once, strongest read first
            {anyIndex ? <>: {nIndex} with a verified index move</> : null}
            {demand.length >= 2 ? <>{anyIndex ? ', and' : ':'} demand runs from {signedPct(Math.max(...demand))} to {signedPct(Math.min(...demand))} against estimate</> : null}.
          </>
        )}
      />
      {figure ? <div className="an-l-fig">{figure}</div> : null}
      <table className="lx-table an-ledger">
        <thead>
          <tr>
            <th>Sub-market</th>
            <th className="num">Lots</th>
            <th className="num">Trend</th>
            {anyIndex && <th className="num" title="A price index move whose 95% interval resolves the sign">Index</th>}
            {anyDemand && <th className="num" title="How far sales ran over or under their estimates, trailing year">vs estimate</th>}
            {anyTypical && <th className="num" title="Median price, last 12 months">Typical</th>}
          </tr>
        </thead>
        <tbody>
          {shown.map(r => (
            <tr key={r.slug}>
              <td className="an-l-name">
                <Link href={`/sub/${r.slug.replace(':', '/')}`}>{r.label}</Link>
                {scope === 'all' && !parentFilter ? <span className="sub">{marketName(r.vertical)}</span> : null}
              </td>
              <td className="num" data-k="Lots">{r.lots.toLocaleString()}</td>
              <td className="num an-l-spark"><Spark values={sparkValues(r)} /></td>
              {anyIndex && (
                <td className="num" data-k="Index">
                  {r.index ? (
                    <>
                      <span className={tone(r.index.changePct).trim() || undefined}>{signedPct(r.index.changePct)}</span>
                      <span className="sub">{r.index.horizon} · 95% CI {r.index.ciLoPct.toFixed(0)} to {r.index.ciHiPct.toFixed(0)}</span>
                    </>
                  ) : null}
                </td>
              )}
              {anyDemand && (
                <td className="num" data-k="vs estimate">
                  {r.demandNow != null ? <span className={tone(r.demandNow).trim() || undefined}>{signedPct(r.demandNow)}</span> : null}
                </td>
              )}
              {anyTypical && (
                <td className="num" data-k="Typical">{r.typicalUsd != null ? fmtUsd(r.typicalUsd) : null}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {!expanded && rows.length > cap && (
        <div className="an-more">
          <button type="button" className="lx-pill lx-pill--sm" onClick={() => setExpanded(true)}>
            Show all {rows.length} sub-markets
          </button>
        </div>
      )}
      <p className="an-foot">
        Index: a price index move over the horizon shown, printed only where its 95% interval resolves the sign.
        vs estimate: how far sales ran over or under their estimates, trailing year. Typical: median price, last 12 months.
        A blank cell means the sub-market has no such read. Each name opens its page.
      </p>
    </section>
  );
}
