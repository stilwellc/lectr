'use client';

import { useMemo, type ReactNode } from 'react';
import { LazyMotion, domAnimation } from 'framer-motion';
import Link from 'next/link';
import type { MarketData, DemandByMarket, HedonicHorizon, SubMarketRead } from '../../hooks/useRayData';
import type { RealizedByMarket } from '../../hooks/useRayData';
import type { RealizedPoint } from '../../types';
import type { Market } from '../../constants';
import { MARKETS } from '../../constants';
import { useMarket } from '../../lib/market';
import { CIBeam, DemandLine } from './SubMarketBoard';
import { fmtInt, fmtMoneyCompact } from './hooks';
import { fmtPct, indexVolume, subFrontRow } from './verified';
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

const HORIZON_PREF = ['5Y', '3Y', '1Y'] as const; // the house rule: longest CI-resolved horizon (verified.ts)

interface TapeRowData {
  key: Market;
  label: string;
  read:
    | { kind: 'index'; method: 'repeat-sale' | 'hedonic' | 'composite'; horizon: string;
        changePct: number; ciLo: number; ciHi: number; n: number;
        /** the identity/population the read covers — printed, never implied */
        scope?: string | null }
    | { kind: 'demand'; now: number; series: { period: string; value: number }[]; qN: number; q: string }
    | { kind: 'descriptive'; typicalUsd: number; qN: number; series: { period: string; value: number }[] };
  /** vertical corpus size, for the row sub */
  lots: number;
}

const RS_HORIZON_PREF = ['5Y', '3Y', '1Y'] as const;

function resolveTape(
  market: MarketData | null,
  demandAll: DemandByMarket,
  realized: RealizedByMarket,
): TapeRowData[] {
  const rows: TapeRowData[] = [];
  for (const m of MARKETS) {
    if (m.key === 'all') continue;
    const lots = market?.markets?.[m.key]?.n ?? 0;

    // ── THE LADDER, best rung first (repeat-sale > hedonic > composite >
    //    demand > typical). Each rung publishes only what its own gates
    //    certified upstream; this file never re-decides statistics.

    // 1 — repeat-sale: the same object/model priced twice. No quality-mix
    //     assumption at all, which is why it outranks the hedonic — with ONE
    //     refinement: at vertical altitude a SCOPED repeat-sale (art's covers
    //     prints & multiples only) yields to an UNSCOPED certified hedonic of
    //     the whole vertical. A prints figure must not wear the Art headline
    //     while a whole-vertical read exists; the scoped read still leads its
    //     own drill row (art:prints) directly below. Sports' cards-scoped read
    //     leads because nothing unscoped certifies there — and says "cards".
    const rs = market?.repeatSale?.[m.key];
    const unscopedHedonicExists = HORIZON_PREF.some((h) => {
      const x = market?.hedonic?.[m.key]?.horizons?.[h];
      return !!(x?.publishable && x.changePct != null);
    });
    let placedRs = false;
    if (rs && !(rs.scope && unscopedHedonicExists)) {
      for (const h of RS_HORIZON_PREF) {
        const x = rs.horizons?.[h];
        if (x?.publishable && x.changePct != null) {
          rows.push({
            key: m.key, label: m.label, lots,
            read: {
              kind: 'index', method: 'repeat-sale', horizon: h, changePct: x.changePct,
              ciLo: x.ciLoPct ?? x.changePct, ciHi: x.ciHiPct ?? x.changePct,
              n: rs.nPairs, scope: rs.scope,
            },
          });
          placedRs = true; break;
        }
      }
    }
    if (placedRs) continue;

    // 2 — the vertical's own CI-gated hedonic read
    const hz = market?.hedonic?.[m.key]?.horizons;
    let pick: HedonicHorizon | null = null;
    let pickKey = '';
    for (const h of HORIZON_PREF) {
      const x = hz?.[h];
      if (x?.publishable && x.changePct != null) { pick = x; pickKey = h; break; }
    }
    if (pick) {
      rows.push({
        key: m.key, label: m.label, lots,
        read: {
          kind: 'index', method: 'hedonic', horizon: pickKey, changePct: pick.changePct as number,
          ciLo: pick.ciLoPct ?? (pick.changePct as number), ciHi: pick.ciHiPct ?? (pick.changePct as number),
          n: pick.nEnd ?? 0,
        },
      });
      continue;
    }

    // 3 — the bottom-up composite (same CI discipline, assembled from the
    //     vertical's publishable makers — watches 5Y ships this today and it
    //     was consumed NOWHERE until Aug 2026)
    const comp = (market?.hedonic?.[m.key] as { composite?: { horizons?: Record<string, HedonicHorizon> } } | undefined)?.composite;
    if (comp) {
      let placed = false;
      for (const h of HORIZON_PREF) {
        const x = comp.horizons?.[h];
        if (x?.publishable && x.changePct != null) {
          rows.push({
            key: m.key, label: m.label, lots,
            read: {
              kind: 'index', method: 'composite', horizon: h, changePct: x.changePct,
              ciLo: x.ciLoPct ?? x.changePct, ciHi: x.ciHiPct ?? x.changePct,
              n: x.nEnd ?? 0,
            },
          });
          placed = true; break;
        }
      }
      if (placed) continue;
    }

    // 2 — measured demand (%-over-estimate), where estimates exist
    const d = demandAll[m.key] || [];
    if (d.length >= 2) {
      rows.push({
        key: m.key, label: m.label, lots,
        read: {
          kind: 'demand', now: d[d.length - 1].value,
          series: d.map((p) => ({ period: p.date, value: p.value })),
          qN: d[d.length - 1].n, q: d[d.length - 1].date,
        },
      });
      continue;
    }

    // 3 — descriptive: the realized-$ cohort median (no estimates to read against)
    const rz = (realized[m.key] as RealizedPoint[] | undefined) || [];
    if (rz.length) {
      rows.push({
        key: m.key, label: m.label, lots,
        read: {
          kind: 'descriptive', typicalUsd: rz[rz.length - 1].value, qN: rz[rz.length - 1].n,
          series: rz.map((p) => ({ period: p.date, value: p.value })),
        },
      });
    }
  }
  // certified first — the scarce tier leads and its scarcity reads as meaning —
  // then demand by strength, then descriptive by size. Same rank as the 02 board.
  const rank = { index: 0, demand: 1, descriptive: 2 } as const;
  return rows.sort((a, b) =>
    rank[a.read.kind] - rank[b.read.kind] ||
    (b.read.kind === 'demand' && a.read.kind === 'demand' ? b.read.now - a.read.now : b.lots - a.lots));
}

const tagFor = (read: TapeRowData['read']): string => {
  if (read.kind === 'index') {
    const m = read.method === 'repeat-sale' ? 'Repeat-sale index'
      : read.method === 'composite' ? 'Hedonic composite' : 'Hedonic index';
    // the '95% CI' suffix retired in the unification pass — the CI range
    // already prints in full under the figure; the kicker names the method.
    // the separator BINDS to the scope (\u00A0) so a wrap reads '· pokémon'
    // on line two — never a dangling middot at a line end
    return `${m}${read.scope ? ` ·\u00A0${read.scope}` : ''}`;
  }
  return read.kind === 'demand' ? 'Demand read' : 'Descriptive';
};

/** (r7, QA2 Q9) a demand read in words: the median sold lot's hammer over
 *  its estimate midpoint. A median that lands ON the midpoint (Art, Watches
 *  and Total since 2026 Q2 — 3–5% of sales hammer exactly at mid and the
 *  rest split evenly) is a real read, not a missing one: it prints "0%" in
 *  ink with "at estimate", never a green "+0.0%" wearing an up arrow. */
function demandFig(v: number): { text: string; dir: 'up' | 'down' | undefined; word: string } {
  // (Nov 30) a flat read prints its WORDS at label size ("At estimate") —
  // a "0%" in display type was the loudest thing on the board and said
  // nothing; a negative read is "under estimate" (it printed "−8.3% · over
  // estimate", which contradicts itself)
  if (Math.abs(v) < 0.5) return { text: 'At estimate', dir: undefined, word: 'at estimate' };
  return { text: fmtPct(v), dir: v > 0 ? 'up' : 'down', word: v > 0 ? 'over estimate' : 'under estimate' };
}

/** (r8, QA3 N8) a demand read's OWN n, in words: the estimated sales in its
 *  trailing 12-month window and the quarter that window ends — never the
 *  vertical's all-time corpus beside a one-window figure. */
const demandNTitle = (r: { qN: number; q: string }) =>
  `Median hammer over estimate across the ${fmtInt(r.qN)} estimated ${r.qN === 1 ? 'sale' : 'sales'} of the 12 months to the end of ${r.q}`;

const fmtCI = (v: number) => { const r = Math.round(v); return r === 0 ? '0' : `${r > 0 ? '+' : '−'}${Math.abs(r)}`; }; // never '−0'

/** the phone tag — same claim, fewer letters (the two-line tracker gives the
    tag ~120px; 'REPEAT-SALE INDEX · POKÉMON' clipped at any honest size) */
const tagShortFor = (read: TapeRowData['read']): string => {
  if (read.kind === 'index') {
    const m = read.method === 'repeat-sale' ? 'Repeat-sale' : read.method === 'composite' ? 'Composite' : 'Hedonic';
    // the separator BINDS to the scope (\u00A0) so a wrap reads '· pokémon'
    // on line two — never a dangling middot at a line end
    return `${m}${read.scope ? ` ·\u00A0${read.scope}` : ''}`;
  }
  return read.kind === 'demand' ? 'Demand read' : 'Descriptive';
};

function subHref(r: SubMarketRead): string {
  return r.slug.includes(':') ? `/sub/${r.slug.replace(':', '/')}` : makerHref(r.slug);
}

/** what a tile prints: one figure (signed and coloured only when it is a
 *  certified or measured move), its instrument, and one line of basis */
interface TileFace {
  fig: string;
  dir?: 'up' | 'down';
  /** the horizon of an index figure ("1Y") */
  hz?: string;
  /** one short line: what the figure is */
  cap: string;
  /** the long form of the basis, on hover / long-press */
  title?: string;
  spark: ReactNode;
}

function Tile({ label, face, children }: { label: string; face: TileFace; children?: ReactNode }) {
  return (
    <>
      {/* the separator binds to the word before it: a second line never opens on a dot */}
      <span className={styles.mkName} title={label}>{label.replace(/ · /g, '\u00a0· ')}</span>
      <span className={styles.mkMid}>
        <span className={styles.mkFig} data-dir={face.dir}>
          {face.fig}{face.hz && <span className={styles.mkHz}>{face.hz}</span>}
        </span>
        <span className={styles.mkSpark} aria-hidden>{face.spark}</span>
      </span>
      <span className={styles.mkCap} title={face.title}>{face.cap}</span>
      {children}
    </>
  );
}

function marketFace(r: TapeRowData, play: boolean, i: number): TileFace {
  const read = r.read;
  if (read.kind === 'index') {
    const dir = read.changePct >= 0 ? 'up' : 'down';
    return {
      fig: fmtPct(read.changePct), dir, hz: read.horizon,
      cap: tagShortFor(read),
      title: `${tagFor(read)} · 95% confidence range ${fmtCI(read.ciLo)} to ${fmtCI(read.ciHi)} · ${read.method === 'repeat-sale' ? `${fmtInt(read.n)} pairs` : `${fmtInt(r.lots)} lots`}`,
      spark: <CIBeam mini lo={read.ciLo} hi={read.ciHi} point={read.changePct} dir={dir} play={play} delay={i * 0.05} />,
    };
  }
  if (read.kind === 'demand') {
    const f = demandFig(read.now);
    return {
      fig: f.text, dir: f.dir,
      cap: f.dir ? `Sold ${f.word}` : 'Median sale',
      title: demandNTitle(read),
      spark: read.series.length >= 2 ? <DemandLine mini series={read.series} dir={f.dir} /> : null,
    };
  }
  return {
    fig: fmtMoneyCompact(read.typicalUsd),
    cap: 'Typical at hammer',
    title: `Median price at hammer · ${fmtInt(r.lots)} lots`,
    // a typical-$ drift earns no green/red: the line draws neutral
    spark: read.series.length >= 2 ? <DemandLine mini series={read.series} /> : null,
  };
}

function subFace(r: SubMarketRead, play: boolean, i: number): TileFace {
  const idx = r.readType === 'index' ? r.index : null;
  if (idx && idx.changePct != null) {
    const dir = idx.changePct >= 0 ? 'up' : 'down';
    const lo = idx.ciLoPct ?? idx.changePct, hi = idx.ciHiPct ?? idx.changePct;
    return {
      fig: fmtPct(idx.changePct), dir, hz: idx.horizon || undefined,
      cap: r.indexMethod === 'repeat-sale' ? 'Repeat-sale' : 'Hedonic',
      title: `${r.indexMethod === 'repeat-sale' ? 'Repeat-sale index' : 'Hedonic index'} · 95% confidence range ${fmtCI(lo)} to ${fmtCI(hi)} · ${indexVolume(r)}`,
      spark: <CIBeam mini lo={lo} hi={hi} point={idx.changePct} dir={dir} play={play} delay={i * 0.05} />,
    };
  }
  if (r.readType === 'demand') {
    const f = demandFig(r.demandNow ?? 0);
    const series = (r.demandSeries ?? []) as { period: string; value: number }[];
    return {
      fig: f.text, dir: f.dir,
      cap: f.dir ? `Sold ${f.word}` : 'Median sale',
      title: r.lots ? `Median hammer over estimate · ${fmtInt(r.lots)} lots` : undefined,
      spark: series.length >= 2 ? <DemandLine mini series={series} dir={f.dir} /> : null,
    };
  }
  return {
    fig: r.typicalUsd ? fmtMoneyCompact(r.typicalUsd) : `${fmtInt(r.lots ?? 0)}`,
    cap: r.typicalUsd ? 'Typical at hammer' : 'lots on file',
    title: `${r.record?.usd ? `Record ${fmtMoneyCompact(r.record.usd)} · ` : ''}${fmtInt(r.lots ?? 0)} lots`,
    spark: null,
  };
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

/** THE MARKETS AT A GLANCE — the seven verticals (total view) or the scoped
 *  market's leading sub-markets, one honest read each. */
export function MarketTiles({ market, demandAll, realized, activeKey, play, door }: {
  market: MarketData | null;
  demandAll: DemandByMarket;
  realized: RealizedByMarket;
  activeKey: Market;
  play: boolean;
  /** the closing door tile (makers) */
  door: { href: string; name: string; what: string };
}) {
  const { setMarket } = useMarket();
  const rows = useMemo(() => (activeKey === 'all' ? resolveTape(market, demandAll, realized) : []), [market, demandAll, realized, activeKey]);
  const subs = useMemo(() => subFrontRow(market, activeKey), [market, activeKey]);
  const n = activeKey === 'all' ? rows.length : subs.length;
  if (!n) return null;
  return (
    <LazyMotion features={domAnimation} strict>
      <div className={styles.mkGrid} data-n={n + 1}>
        {activeKey === 'all'
          ? rows.map((r, i) => {
            const face = marketFace(r, play, i);
            return (
              <button key={r.key} type="button" className={styles.mkTile} onClick={() => { setMarket(r.key); window.scrollTo({ top: 0 }); }}
                aria-label={`${r.label}: ${face.fig}${face.hz ? ` over ${face.hz}` : ''}, ${face.cap}. Open ${r.label}.`}>
                <Tile label={r.label} face={face} />
              </button>
            );
          })
          : subs.map((r, i) => (
            <Link key={r.slug} href={subHref(r)} className={styles.mkTile}>
              <Tile label={r.label} face={subFace(r, play, i)} />
            </Link>
          ))}
        <DoorTile {...door} />
      </div>
    </LazyMotion>
  );
}
