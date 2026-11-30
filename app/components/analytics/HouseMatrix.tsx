'use client';
/**
 * HouseMatrix — the house calibration matrix on /analytics: WHO estimates
 * honestly. Rows are auction houses, cells are the hammer-basis median vs the
 * house's OWN estimate mid per market (from market.json `houseCal`, which the
 * pipeline builds hammer-led per the dual-basis doctrine). Green = the house
 * hammers above its own estimates (runs conservative), red = below (runs
 * rich) — a real measured delta, so it earns color and mono per the honesty
 * doctrine. Cells under n=40 are suppressed as '—' (the pipeline already
 * drops them; we re-gate anyway). Counts stay faint and plain.
 */
import React from 'react';
import type { MarketData } from '../../hooks/useRayData';
import { toneOf, fmtSignedPct } from '../../utils';
import { FigHead, How, marketName, marketNameLc } from './parts';

const LIVE_MARKETS = ['art', 'design', 'watches', 'sports', 'tcg', 'science', 'culture'];
const MIN_N = 40; // statistical floor — matches the pipeline's houseCal gate

const fmtN = (n: number) =>
  n >= 10_000 ? `${Math.round(n / 1000)}K` : n >= 1_000 ? `${(n / 1000).toFixed(1)}K` : `${n}`;

const CSS = `
.ray-hm-scroll{overflow-x:auto;margin:0 -6px;padding:0 6px}
.ray-hm-grid{display:grid;align-items:stretch;column-gap:12px;min-width:min-content}
.ray-hm-corner{font-size:var(--t-cap);color:var(--lx-ink-3)}
.ray-hm-col{font-size:var(--t-cap);color:var(--lx-ink-3);text-align:center;padding:2px 0 8px;white-space:nowrap}
.ray-hm-house{font-size:var(--t-ui);font-weight:var(--w-reg);color:var(--lx-ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:8px 0;border-top:1px solid var(--lx-line);display:flex;align-items:center}
.ray-hm-cell{text-align:center;padding:8px 0;border-top:1px solid var(--lx-line);white-space:nowrap;display:flex;flex-direction:column;justify-content:center}
.ray-hm-cell .num{font-family:var(--font-mono),monospace;font-size:var(--t-data);font-variant-numeric:tabular-nums}
.ray-hm-cell[data-dir="up"] .num{color:var(--color-up)}
.ray-hm-cell[data-dir="down"] .num{color:var(--color-down-text,var(--color-down))}
.ray-hm-cell[data-dir="flat"] .num{color:var(--color-text-muted)}
.ray-hm-cell .n{display:block;font-size:11px;color:var(--color-text-muted);font-variant-numeric:tabular-nums;margin-top:1px}
html:not([data-lectr-light]) .ray-hm-cell[data-dir] .n{color:#a3a8b0}
.ray-hm-empty{font-size:var(--t-data);color:var(--color-text-muted);opacity:0.55}
/* one market: each house is a row with its gap drawn from the zero rule, so
   the card is full of its own data instead of one column and a void */
.ray-hm-bars{display:flex;flex-direction:column}
.ray-hm-bar{display:grid;grid-template-columns:minmax(96px,180px) minmax(0,1fr) 56px 64px;gap:var(--s-3);align-items:center;min-height:44px;border-top:1px solid var(--lx-line)}
.ray-hm-bar:first-child{border-top:0}
.ray-hm-bar .h{font-size:var(--t-ui);color:var(--lx-ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ray-hm-bar .t{position:relative;height:14px}
.ray-hm-bar .t .z{position:absolute;top:-6px;bottom:-6px;border-left:1px dashed var(--chart-ref)}
.ray-hm-bar .t .b{position:absolute;top:4px;height:6px;border-radius:var(--r-bar)}
.ray-hm-bar .v{font-family:var(--font-mono),monospace;font-size:var(--t-data);font-variant-numeric:tabular-nums;text-align:right}
.ray-hm-bar .c{font-size:var(--t-cap);color:var(--lx-ink-3);font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap}
.ray-hm-barhead{display:grid;grid-template-columns:minmax(96px,180px) minmax(0,1fr) 56px 64px;gap:var(--s-3);font-size:var(--t-cap);color:var(--lx-ink-3);padding-bottom:var(--s-2);border-bottom:1px solid var(--lx-line)}
.ray-hm-barhead span:nth-child(n+3){text-align:right}
@media (max-width:640px){.ray-hm-bar,.ray-hm-barhead{grid-template-columns:minmax(84px,1fr) minmax(60px,1fr) 48px 52px;gap:var(--s-2)}}
`;

export default function HouseMatrix({ marketData, scope }: {
  marketData: MarketData | null;
  /** the active MarketSwitch key — 'all' shows the full house×market matrix */
  scope: string;
}) {
  const cal = marketData?.houseCal;
  if (!cal) return null;

  const allCols = scope === 'all' ? [...LIVE_MARKETS, 'all'] : [scope];
  const houses = Object.keys(cal)
    .filter(h => allCols.some(c => (cal[h][c]?.n ?? 0) >= MIN_N))
    .sort((a, b) => (cal[b].all?.n ?? 0) - (cal[a].all?.n ?? 0));
  if (!houses.length) return null;
  // a market no house clears the floor in has no column (never a column of blanks)
  const cols = allCols.filter(c => houses.some(h => (cal[h][c]?.n ?? 0) >= MIN_N));

  const wide = cols.length > 2;
  const totalN = houses.reduce((sum, h) => sum + (cal[h][wide ? 'all' : cols[0]]?.n ?? 0), 0);
  const how = (
    <How>
      <p>
        The median hammer against the house&rsquo;s own estimate midpoint{wide ? ', by market' : ` in ${marketNameLc(scope)}`}, on{' '}
        {totalN.toLocaleString()} sales. Green is a house that hammers above its estimates, red below; a cell needs {MIN_N} sales
        to print a figure.
      </p>
    </How>
  );
  const head = (
    <FigHead title="House calibration">
      Which houses estimate low and which estimate high: the median hammer against the house&rsquo;s own estimate midpoint.
    </FigHead>
  );

  if (!wide) {
    // ONE MARKET — a ranked bar list on a shared scale around the zero rule
    const c = cols[0];
    const rows = houses
      .map(h => ({ h, cell: cal[h][c] }))
      .filter((r): r is { h: string; cell: { n: number; hammerMedPct: number; allInMedPct: number } } => !!r.cell && r.cell.n >= MIN_N)
      .sort((a, b) => b.cell.hammerMedPct - a.cell.hammerMedPct);
    const ext = Math.max(5, ...rows.map(r => Math.abs(r.cell.hammerMedPct)));
    const X = (v: number) => 50 + (v / ext) * 46;
    return (
      <figure className="ray-hm lx-figure lx-card">
        <style dangerouslySetInnerHTML={{ __html: CSS }} />
        {head}
        <div className="ray-hm-barhead" aria-hidden>
          <span>House</span><span>Below · above estimate</span><span>Hammer</span><span>Sales</span>
        </div>
        <div className="ray-hm-bars">
          {rows.map(({ h, cell }) => {
            const dir = toneOf(cell.hammerMedPct);
            const ink = dir === 'up' ? 'var(--color-up)' : dir === 'down' ? 'var(--color-down)' : 'var(--color-text-muted)';
            return (
              <div key={h} className="ray-hm-bar" title={`${cell.n.toLocaleString()} sales · hammers ${fmtSignedPct(cell.hammerMedPct)} vs the house's estimate mid`}>
                <span className="h">{h}</span>
                <span className="t" aria-hidden>
                  <i className="z" style={{ left: '50%' }} />
                  <i className="b" style={{ left: `${Math.min(50, X(cell.hammerMedPct))}%`, width: `${Math.max(0.6, Math.abs(X(cell.hammerMedPct) - 50))}%`, background: ink, opacity: 0.55 }} />
                </span>
                <span className="v" style={{ color: dir === 'up' ? 'var(--color-up)' : dir === 'down' ? 'var(--color-down-text, var(--color-down))' : 'var(--lx-ink-3)' }}>{fmtSignedPct(cell.hammerMedPct)}</span>
                <span className="c">{fmtN(cell.n)}</span>
              </div>
            );
          })}
        </div>
        {how}
      </figure>
    );
  }

  return (
    <figure className="ray-hm lx-figure lx-card an-wide" data-wide="">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      {head}
      <div className="ray-hm-scroll">
        <div
          className="ray-hm-grid"
          style={{ gridTemplateColumns: `minmax(84px, 1.4fr) repeat(${cols.length}, minmax(58px, 1fr))` }}
        >
          <span className="ray-hm-corner">House</span>
          {cols.map(c => <span key={c} className="ray-hm-col">{c === 'all' ? 'All' : marketName(c)}</span>)}
          {houses.map(h => (
            <React.Fragment key={h}>
              <span className="ray-hm-house" title={h}>{h}</span>
              {cols.map(c => {
                const cell = cal[h][c];
                if (!cell || cell.n < MIN_N) {
                  return <span key={c} className="ray-hm-cell ray-hm-empty" title={`Fewer than ${MIN_N} sales: no figure`} />;
                }
                // HEAT: the cell's ground carries the magnitude (|pct| capped
                // at 15 → alpha ramp) so the matrix pattern reads at a glance —
                // the diverging-heatmap grammar, in the two signal inks only
                const heat = Math.min(Math.abs(cell.hammerMedPct), 15) / 15;
                const dir = toneOf(cell.hammerMedPct);
                const bg = dir === 'up'
                  ? `color-mix(in srgb, var(--color-up) ${Math.round(heat * 26)}%, transparent)`
                  : dir === 'down'
                    ? `color-mix(in srgb, var(--color-down) ${Math.round(heat * 26)}%, transparent)`
                    : undefined;
                return (
                  <span
                    key={c}
                    className="ray-hm-cell"
                    data-dir={dir}
                    style={bg ? { background: bg, borderRadius: 6 } : undefined}
                    title={`${cell.n.toLocaleString()} sales · hammers ${fmtSignedPct(cell.hammerMedPct)} vs the house's estimate mid`}
                  >
                    <span className="num">{fmtSignedPct(cell.hammerMedPct)}</span>
                    <span className="n">{fmtN(cell.n)}</span>
                  </span>
                );
              })}
            </React.Fragment>
          ))}
        </div>
      </div>
      {how}
    </figure>
  );
}
