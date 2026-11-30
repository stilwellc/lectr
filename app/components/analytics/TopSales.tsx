'use client';

import { useMemo } from 'react';
import { usePersisted } from './return-state';
import { setTrail } from '../../lib/lot-trail';
import Link from 'next/link';
import { AuctionLot, TopSaleRow } from '../../types';
import { formatDate, houseColors, craftTitle, overEstimatePct, toneOf, fmtSignedPct } from '../../utils';
import { Market } from '../../constants';
import { makerLineOf } from '../../lib/lot-labels';
import type { MarketSeriesJson } from '../../hooks/useRayData';
import { SecHead, fmtMoney3 } from './parts';

interface Props {
  allLots: AuctionLot[];
  market?: Market;
  series?: MarketSeriesJson | null;
}

const COLLAPSED_ROWS = 5;

export default function TopSales({ allLots, market, series }: Props) {
  const [expanded, setExpanded] = usePersisted<boolean>('an:top:all', false);
  // ≤768px the whole instrument folds behind a disclosure header (title +
  // headline stat + chevron) — state-gated visibility only, so the desktop
  // DOM stays fully eager and identical. Collapsed is the mobile default.
  const [open, setOpen] = usePersisted<boolean>('an:top:open', false);
  // Prefer the build-time top-sales (ranked over the FULL corpus): the loaded
  // `allLots` is a slim/sample slice, so its #1 "record" and ladder can be
  // wrong for any vertical whose true top lots weren't shipped (esp. cards).
  const fromCorpus = !!series?.analytics?.topSales?.length;
  const topSales = useMemo<TopSaleRow[]>(() => {
    if (series?.analytics?.topSales?.length) return series.analytics.topSales;
    return allLots
      .filter(l => l.status === 'sold' && l.priceUsd)
      .sort((a, b) => (b.priceUsd || 0) - (a.priceUsd || 0))
      .slice(0, 20)
      .map(l => ({
        id: String(l.id), artist: l.artist, title: l.title || '', priceUsd: l.priceUsd || 0,
        url: l.url || '', auctionHouse: l.auctionHouse || '', saleDate: l.saleDate || '',
        sport: (l as AuctionLot & { sport?: string }).sport ?? null, overEst: overEstimatePct(l),
      }));
  }, [series, allLots]);

  if (topSales.length === 0) return null;

  const shown = expanded ? topSales : topSales.slice(0, COLLAPSED_ROWS);
  // a market whose top sales carry no estimates has no such column (never a column of dashes)
  const anyOverEst = shown.some(t => t.overEst != null);

  return (
    <section className="ray-top-sales rail" data-open={open}>
      <style>{`
        .ray-top-sales { padding-block: var(--s-7) 0; }
        /* a link is ink, hover and all (gold is for FIG. marks only) */
        .ray-top-sales .ray-maker-link:hover, .ray-top-sales .ray-maker-link:focus-visible { color: var(--color-fg); text-decoration: underline; text-underline-offset: 3px; }
        .ray-top-row {
          transition: background var(--duration-fast) var(--ease-signature);
        }
        .ray-top-row:hover {
          background: var(--color-hover-item);
        }
        .ray-top-table { min-width: 380px; }
        .ray-top-table[data-est] { min-width: 500px; }
        .ray-top-td {
          padding: 14px 16px;
          font-size: 13px;
          border-bottom: 1px solid var(--color-border);
          vertical-align: middle;
        }
        /* the mobile disclosure — desktop never sees it, and the body is
           only ever CSS-hidden (the DOM underneath stays eager) */
        .ray-disc {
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
        .ray-disc-t { font-size: var(--t-body); font-weight: 500; }
        .ray-disc-stat {
          font-family: var(--font-mono), monospace;
          font-size: 11.5px; color: var(--color-text-muted);
          font-variant-numeric: tabular-nums; white-space: nowrap;
        }
        .ray-disc-chev { flex-shrink: 0; align-self: center; color: var(--color-text-faint); transition: transform var(--duration-fast) var(--ease-signature); }
        .ray-disc[aria-expanded=true] .ray-disc-chev { transform: rotate(180deg); }
        @media (max-width: 768px) {
          .ray-top-sales { padding-block: 18px 18px; }
          .ray-top-sales[data-open=true] { padding-block: 18px 32px; }
          .ray-top-hide-mobile { display: none; }
          .ray-top-td { padding: 12px 8px; font-size: 12px; }
          .ray-top-td:first-child, .ray-top-table th:first-child { padding-left: 14px !important; padding-right: 4px !important; width: 30px; }
          .ray-top-td:last-child, .ray-top-table th:last-child { padding-right: 14px !important; }
          .ray-top-table th { padding-left: 8px !important; padding-right: 8px !important; }
          /* the phone table fits its card: the price is never off the edge */
          .ray-top-table, .ray-top-table[data-est] { min-width: 0; }
          .ray-top-table .ray-maker-link { font-size: 14px !important; overflow-wrap: anywhere; }
          .ray-disc { display: flex; }
          .ray-top-body[data-open=false] { display: none; }
          /* the disclosure header owns the title on mobile */
          .ray-top-body .lx-h2, .ray-top-body .lx-kicker { display: none; }
          .ray-top-body .lx-sec-head { border-bottom: 0; padding-bottom: 0; }
          .ray-top-body { margin-top: 16px; }
        }
      `}</style>

      <button
        type="button"
        className="ray-disc"
        aria-expanded={open}
        aria-controls="ray-topsales-body"
        onClick={() => setOpen(!open)}
      >
        <span className="ray-disc-t">Top sales</span>
        <span className="ray-disc-stat">highest {fmtMoney3(topSales[0].priceUsd || 0)}</span>
        <svg className="ray-disc-chev" width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <path d="M2.5 4.5L6 8l3.5-3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      <div className="ray-top-body" id="ray-topsales-body" data-open={open}>
      <SecHead
        title="Top sales"
        note={<>The {topSales.length} highest prices paid, ranked over {fromCorpus ? 'the full corpus' : 'the loaded lots'}. Price is the published sold price in US dollars{anyOverEst ? <>; &ldquo;vs estimate&rdquo; is that price against the estimate midpoint, blank where the lot carried no estimate</> : null}.</>}
      />

      {/* Glass frame; the table keeps its natural min width and scrolls
          inside the inner wrapper instead of widening the page. */}
      <div className="lx-card" style={{ overflow: 'hidden', padding: 0 }}>
        <div style={{
          overflowX: 'auto',
          WebkitOverflowScrolling: 'touch',
        }}>
        <table className="ray-top-table" data-est={anyOverEst || undefined} style={{ borderCollapse: 'collapse', width: '100%' }}>
          <thead>
            <tr>
              <th style={{
                fontSize: 12.5, letterSpacing: 0, textTransform: 'none',
                color: 'var(--color-text-muted)', fontWeight: 400,
                padding: '14px 16px 10px', textAlign: 'left', width: 56,
                borderBottom: '1px solid var(--color-border)',
              }}>
                Rank
              </th>
              <th style={{
                fontSize: 12.5, letterSpacing: 0, textTransform: 'none',
                color: 'var(--color-text-muted)', fontWeight: 400,
                padding: '14px 16px 10px', textAlign: 'left',
                borderBottom: '1px solid var(--color-border)',
              }}>
                Lot
              </th>
              <th style={{
                fontSize: 12.5, letterSpacing: 0, textTransform: 'none',
                color: 'var(--color-text-muted)', fontWeight: 400,
                padding: '14px 16px 10px', textAlign: 'right',
                borderBottom: '1px solid var(--color-border)',
              }}>
                Price
              </th>
              {anyOverEst && <th style={{
                fontSize: 12.5, letterSpacing: 0, textTransform: 'none',
                color: 'var(--color-text-muted)', fontWeight: 400,
                padding: '14px 16px 10px', textAlign: 'right',
                borderBottom: '1px solid var(--color-border)',
              }}>
                vs estimate
              </th>}
              <th className="ray-top-hide-mobile" style={{
                fontSize: 12.5, letterSpacing: 0, textTransform: 'none',
                color: 'var(--color-text-muted)', fontWeight: 400,
                padding: '14px 16px 10px', textAlign: 'left',
                borderBottom: '1px solid var(--color-border)',
              }}>
                House
              </th>
              <th className="ray-top-hide-mobile" style={{
                fontSize: 12.5, letterSpacing: 0, textTransform: 'none',
                color: 'var(--color-text-muted)', fontWeight: 400,
                padding: '14px 16px 10px', textAlign: 'right',
                borderBottom: '1px solid var(--color-border)',
              }}>
                Date
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((lot, i) => {
              const ct = craftTitle(lot.title, lot.auctionHouse);
              // cut at a word, never mid-word; the full title is the link's title
              const title = ct.length > 56 ? ct.slice(0, 54).replace(/\s+\S*$/, '').replace(/[\s,;:·-]+$/, '') + '…' : ct;
              // precomputed at build — overEstimatePct's basis: the all-in
              // published price vs the estimate mid (null when the lot
              // carries no estimate)
              const overEst = lot.overEst;
              return (
                <tr key={lot.id} className="ray-top-row">
                  <td className="ray-top-td" style={{
                    fontFamily: 'var(--font-mono), monospace',
                    fontSize: 12.5,
                    fontVariantNumeric: 'tabular-nums',
                    color: i === 0 ? 'var(--color-fg)' : 'var(--color-text-faint)',
                  }}>
                    {i + 1}
                  </td>
                  <td className="ray-top-td">
                    {makerLineOf(lot).name && <div style={{
                      fontSize: 12,
                      letterSpacing: '-0.01em',
                      textTransform: 'none',
                      color: 'var(--color-text-muted)',
                      fontWeight: 400,
                      marginBottom: 3,
                    }}>
                      {makerLineOf(lot).name}
                    </div>}
                    {/* canonical in-app lot permalink — /lot?id= resolves any
                        corpus lot client-side; the house link lives on the
                        lot page's own CTA row */}
                    <Link
                      href={`/lot?id=${encodeURIComponent(lot.id)}`}
                      onClick={() => setTrail(topSales.map(t => t.id), 'Top sales')}
                      className="ray-maker-link"
                      title={title !== ct ? ct : undefined}
                      style={{
                        fontFamily: 'var(--font-sans), sans-serif',
                        fontSize: 15,
                        fontWeight: 450,
                        letterSpacing: '-0.01em',
                        lineHeight: 1.3,
                        display: 'inline',
                      }}
                    >
                      {title}
                    </Link>
                  </td>
                  <td className="ray-top-td" style={{
                    textAlign: 'right',
                    fontWeight: 500,
                    fontSize: 15,
                    color: 'var(--color-fg)',
                    whiteSpace: 'nowrap',
                    fontVariantNumeric: 'tabular-nums',
                  }}>
                    {fmtMoney3(lot.priceUsd || 0)}
                  </td>
                  {anyOverEst && <td className="ray-top-td" style={{
                    textAlign: 'right',
                    fontWeight: 500,
                    fontSize: 13,
                    whiteSpace: 'nowrap',
                    fontVariantNumeric: 'tabular-nums',
                    color: overEst == null || toneOf(overEst) === 'flat'
                      ? 'var(--color-text-muted)'
                      : toneOf(overEst) === 'up' ? 'var(--color-up)' : 'var(--color-down-text)',
                  }}>
                    {overEst == null ? null : fmtSignedPct(overEst)}
                  </td>}
                  <td className="ray-top-td ray-top-hide-mobile">
                    <span style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 12,
                      color: houseColors[lot.auctionHouse] || 'var(--color-text-muted)',
                      fontWeight: 500,
                    }}>
                      <span style={{
                        width: 6, height: 6, borderRadius: '50%',
                        background: houseColors[lot.auctionHouse] || 'var(--color-text-muted)',
                        opacity: 0.7, flexShrink: 0,
                      }} />
                      {lot.auctionHouse}
                    </span>
                    {/* sports market only: which sport the lot belongs to —
                        one muted word, no chip */}
                    {market === 'sports' && lot.sport ? (
                      <span style={{ fontSize: 11, color: 'var(--color-text-muted)', fontWeight: 400 }}>
                        {' '}&middot; {lot.sport}
                      </span>
                    ) : null}
                  </td>
                  <td className="ray-top-td ray-top-hide-mobile" style={{
                    textAlign: 'right',
                    fontSize: 12,
                    color: 'var(--color-text-faint)',
                    whiteSpace: 'nowrap',
                  }}>
                    {formatDate(lot.saleDate, { month: 'short', year: 'numeric' })}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </div>
      {!expanded && topSales.length > COLLAPSED_ROWS && (
        <div style={{ display: 'flex', justifyContent: 'center', marginTop: 20 }}>
          <button type="button" className="lx-pill lx-pill--sm" onClick={() => setExpanded(true)}>
            Show all {topSales.length}
          </button>
        </div>
      )}
      </div>
    </section>
  );
}
