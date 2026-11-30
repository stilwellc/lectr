'use client';

/**
 * VerifiedMovers — the ONLY maker price-movement reads the hedonic engine will
 * stand behind: a maker publishes a horizon only when its 95% CI resolves the
 * sign. A plain system table (Nov 30 2026: the one-row whisker bar read as a
 * broken chart) — maker, move, horizon, interval, lots behind the fit. Where a
 * market has none, we say so plainly rather than dress up a number the engine
 * won't back. Scope follows the active MarketSwitch.
 */
import React, { useMemo } from 'react';
import Link from 'next/link';
import type { MarketData } from '../../hooks/useRayData';
import { MAKER_MARKETS, type Market } from '../../constants';
import { verifiedMovers, fmtPct } from '../../preview/terminal/verified';
import { makerHref } from '../../lib/entity/retired';
import { FigHead, marketName } from './parts';

const CSS = `
.an-vm a{color:inherit;text-decoration:none}
.an-vm a:hover{text-decoration:underline;text-decoration-color:var(--color-border-mid);text-underline-offset:3px}
@media (max-width:640px){
  .an-vm .an-vm-n{display:none}
  .an-vm thead th,.an-vm tbody td{padding-left:0;padding-right:var(--s-2)}
}
`;

export default function VerifiedMovers({
  marketData,
  scope,
}: {
  marketData: MarketData | null;
  /** the active MarketSwitch key — 'all' returns every publishable maker */
  scope?: Market;
  /** kept for callers; the table has one form */
  variant?: 'panel' | 'card';
}) {
  const movers = useMemo(() => verifiedMovers(marketData, scope), [marketData, scope]);
  const where = !scope || scope === 'all' ? 'the market' : marketName(scope);
  const shown = movers.slice(0, 8);
  // a market with no makers (sports, TCG, science, pop culture) has no maker
  // moves to wait for: the figure is left out, never an empty promise
  if (!movers.length && scope && scope !== 'all' && !MAKER_MARKETS.has(scope)) return null;

  return (
    <figure className="lx-figure">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <FigHead title="Verified maker moves">
        The makers whose price index moved by an amount the data can resolve: the 95% interval sits wholly above or below zero.
        {movers.length ? <> {movers.length} in {where} today.</> : null}
      </FigHead>
      {movers.length ? (
        <table className="lx-table an-vm">
          <thead>
            <tr>
              <th>Maker</th>
              <th className="num">Price move</th>
              <th className="num">Over</th>
              <th className="num">95% interval</th>
              <th className="num an-vm-n">Lots in the fit</th>
            </tr>
          </thead>
          <tbody>
            {shown.map(mv => (
              <tr key={mv.slug}>
                <td><Link href={makerHref(mv.slug)}>{mv.label}</Link></td>
                <td className={`num ${mv.dir === 'up' ? 'is-good' : 'is-bad'}`}>{fmtPct(mv.changePct)}</td>
                <td className="num">{mv.horizon}</td>
                <td className="num">{mv.ciLoPct.toFixed(0).replace('-', '−')}% to {mv.ciHiPct.toFixed(0).replace('-', '−')}%</td>
                <td className="num an-vm-n">{mv.n ? mv.n.toLocaleString() : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="lx-note">
          No maker in {where} clears the 95% confidence bar yet. Only a move the data can resolve is printed.
        </p>
      )}
    </figure>
  );
}
