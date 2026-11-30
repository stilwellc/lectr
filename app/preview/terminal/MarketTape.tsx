'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import type { MarketData, SubMarketRead } from '../../hooks/useRayData';
import type { Market } from '../../constants';
import { MARKETS } from '../../constants';
import { useMarket } from '../../lib/market';
import { fmtInt, fmtMoneyCompact } from './hooks';
import { subFrontRow } from './verified';
import styles from './style.module.css';
import { makerHref } from '../../lib/entity/retired';

/* ============================================================
   THE MARKET TAPE — the hero's stage, in the 02 board's grammar.

   Replaces the multi-line HeroChart, which drew six base-100-rebased
   index lines AND a demand median on one stage: two different measures
   sharing axes, which is why it read as a portfolio but wasn't.

   One row per vertical, on the same honesty ladder as the sub-market
   tape: a CI-gated hedonic index where one publishes (market.hedonic —
   shipped by build-market since Jul 2026, consumed nowhere until now),
   else the measured demand read, else the realized-$ descriptive. As of
   Aug 2026 only Art clears the CI bar at this altitude — that scarcity
   is the point, and the tape says so instead of drawing around it.

   Scoped to a market, the tape becomes that vertical's HORIZON LADDER:
   every horizon is a gated claim (1Y/3Y/5Y/MAX), and an unpublishable
   horizon prints its abstention reason verbatim. This keeps the old
   1Y/3Y/5Y/ALL toggle's *idea* but makes each window an honest claim
   rather than a slice of a demand line.

   Nov 30 2026 — THE TILES. The tape was seven tall rows that outweighed
   the call on a desk and ran a screen and a half on a phone. The same
   reads now print as compact tiles (name, one figure, its instrument,
   one line saying what the figure is): two across on a phone, four on a
   desk. A market tile re-scopes the page (the same setMarket swap as the
   switch above); a sub-market tile opens its dossier.
   ============================================================ */

function subHref(r: SubMarketRead): string {
  return r.slug.includes(':') ? `/sub/${r.slug.replace(':', '/')}` : makerHref(r.slug);
}

/** the tile that closes an odd grid: a door, never a blank cell */
function DoorTile({ href, name, what }: { href: string; name: string; what: string }) {
  return (
    <Link href={href} className={`${styles.mkTile} ${styles.mkDoor}`}>
      <span className={styles.mkName}>{name}</span>
      <span className={styles.mkCap}>{what}</span>
    </Link>
  );
}

/** THE MARKETS AT A GLANCE — ONE MEASURE PER TILE TYPE (Nov 30, critic 19). The tiles used to print each
 *  market's best available read in the same slot: a repeat-sale index on one, "Sold over estimate" on the next, a
 *  bare "At estimate" on a third. Eight tiles, three measures, and the reader had to decode each. Now every tile of
 *  a kind carries the SAME measure and the section head names it once:
 *    - the eight markets (total view): lots live now, and under it how many of them are flagged under comps;
 *    - a market's sub-markets: the typical sale (median, past 12 months), and under it the sales behind it.
 *  The verified price reads (indices, demand) live on Research, one tap from the head. */
export function MarketTiles({ market, activeKey, door, live, flags, pending = false }: {
  market: MarketData | null;
  activeKey: Market;
  /** the closing door tile (makers) */
  door: { href: string; name: string; what: string };
  /** lots on the block per market (the switch's own counts) */
  live: Partial<Record<Market, number>>;
  /** of those, the lots flagged under comps */
  flags: Partial<Record<Market, number>>;
  /** the live book is still loading: the counts hold their place */
  pending?: boolean;
}) {
  const { setMarket } = useMarket();
  const rows = useMemo(() => (activeKey === 'all' ? MARKETS.filter(m => m.key !== 'all' && m.live) : []), [activeKey]);
  // a sub-market with no typical sale on file would need a different measure: it is left to the directory
  const subs = useMemo(() => subFrontRow(market, activeKey).filter(r => r.typicalUsd != null && r.typicalUsd > 0), [market, activeKey]);
  const n = activeKey === 'all' ? rows.length : subs.length;
  if (!n) return null;
  return (
    <div className={styles.mkGrid} data-n={n + 1}>
      {activeKey === 'all'
        ? rows.map(m => {
          const nLive = live[m.key] ?? 0, nFlag = flags[m.key] ?? 0;
          return (
            <button key={m.key} type="button" className={styles.mkTile} onClick={() => { setMarket(m.key); window.scrollTo({ top: 0 }); }}
              aria-label={pending ? `Open ${m.label}` : `${m.label}: ${fmtInt(nLive)} lots live, ${nFlag ? `${fmtInt(nFlag)} under comps` : 'none under comps'}. Open ${m.label}.`}>
              <span className={styles.mkName}>{m.label}</span>
              <span className={styles.mkFig}>{pending ? <span className={`${styles.mkSk} ray-sk`} /> : fmtInt(nLive)}</span>
              <span className={styles.mkCap} data-good={!pending && nFlag > 0 ? '' : undefined}>
                {pending ? <span className={`${styles.mkSk} ${styles.mkSkCap} ray-sk`} /> : nFlag > 0 ? `${fmtInt(nFlag)} under comps` : 'None under comps'}
              </span>
            </button>
          );
        })
        : subs.map(r => (
          <Link key={r.slug} href={subHref(r)} className={styles.mkTile}
            aria-label={`${r.label}: typical sale ${fmtMoneyCompact(r.typicalUsd as number)}, ${fmtInt(r.lots ?? 0)} sales. Open ${r.label}.`}>
            {/* the separator binds to the word before it: a second line never opens on a dot */}
            <span className={styles.mkName} title={r.label}>{r.label.replace(/ · /g, '\u00a0· ')}</span>
            <span className={styles.mkFig}>{fmtMoneyCompact(r.typicalUsd as number)}</span>
            <span className={styles.mkCap}>{fmtInt(r.lots ?? 0)} {(r.lots ?? 0) === 1 ? 'sale' : 'sales'}</span>
          </Link>
        ))}
      <DoorTile {...door} />
    </div>
  );
}
