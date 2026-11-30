'use client';
/**
 * LongHorizon — the decades read on /analytics: the LONG-memory series nobody
 * else has, one curated chart per market scope on the HeroChart instrument.
 *
 *   sports / all → the card ERA DIVERGENCE: classic vs modern vs vintage
 *                  repeat-sale indexes, rebased to Δ% from their common start
 *   culture      → the 23-year story: yearly typical $ (n-gated medians) for
 *                  the biggest subject domains off the RR archive
 *   watches      → the icon model families' measured demand, ~25 years of
 *                  quarters of %-vs-estimate
 *   art / design → kind & material demand series, same basis
 *   science      → the collections' quarterly sold counts — volume facts,
 *                  never dressed as price movement
 *
 * Honesty: index/demand lines are the real measured series (index rebased to
 * a shared window so eras compare like-for-like); volume plots counts and is
 * labeled as counts; green/red appears ONLY on the legend's verified deltas
 * (CI'd index moves, measured demand); $ and count legend values plain ink;
 * mono type reserved for % figures. A scope with no qualifying series
 * renders nothing.
 */
import React, { useMemo } from 'react';
import type { MarketData, SubMarketRead } from '../../hooks/useRayData';
import HeroChart, { HeroLine } from '../../preview/terminal/HeroChart';
import { LAYER_PALETTE } from '../../lib/heroLayers';
import Link from 'next/link';
import { ChartCard, ChartText, usePhone, STRAIGHT, StraightLines } from './parts';
import { signedPct, dirOf } from '../../lib/signed';
import { formatPrice } from '../../utils';

type DrillRow = SubMarketRead & { parent: string };

interface LegendRow {
  key: string;
  label: string;
  color: string;
  /** the figure: mono+green/red only when it's a verified delta */
  num: string;
  dir: 'up' | 'down' | null; // null = plain ink (descriptive $ / counts)
  pct: boolean;              // mono ONLY for % figures
  sub: string;               // method + n
}
interface Curated {
  anchor: HeroLine;
  layers: HeroLine[];
  method: string;
  /** the figure's one sentence: what the lines measure */
  says: string;
  /** the same, short, for the card */
  short: string;
  /** what the y-axis is, for the note under the plot */
  axis: string;
  legend: LegendRow[];
  caption?: string;
  /** an index chart: each line's own last reading (the change over the
   *  chart's window), printed beside its name — so the line is never read
   *  against the ledger's figure, which is fitted over ITS own window */
  ends?: { by: Record<string, number>; since: string; note: string };
}

const ANCHOR_INK = 'var(--color-fg, #E8EAED)';

// one money format with the sub-market pages and tiles ($369 · $1.2K · $12K · $1.20M)
const fmtUsd = formatPrice;

const fmtLots = (n: number) => `${n.toLocaleString()} lots`;

/* ── per-scope curation ────────────────────────────────────── */

/** sports/all — the era divergence: the three cards-era repeat-sale indexes,
    rebased to Δ% from the LATEST common start so the comparison is honest
    (vintage's series reaches further back than classic/modern). */
function eraChart(md: MarketData, forAll: boolean): Curated | null {
  const rows = (md.drills?.sports || []).filter(
    (r): r is DrillRow => r.slug.startsWith('cards-era:') && r.readType === 'index' && !!r.indexSeries && r.indexSeries.length >= 6,
  );
  if (rows.length < 2) return null;
  const commonStart = rows.map(r => r.indexSeries![0].period).sort().pop()!;
  const rebased = rows
    .map(r => {
      const pts = r.indexSeries!.filter(p => p.period >= commonStart);
      if (pts.length < 4) return null;
      const base = pts[0].value || 1;
      return { row: r, points: pts.map(p => ({ period: p.period, value: (p.value / base - 1) * 100, n: p.n })) };
    })
    .filter((x): x is { row: DrillRow; points: HeroLine['points'] } => x !== null)
    // anchor = the strongest era by its CI'd move
    .sort((a, b) => (b.row.index?.changePct ?? -Infinity) - (a.row.index?.changePct ?? -Infinity));
  if (rebased.length < 2) return null;

  const line = (x: (typeof rebased)[number], color: string): HeroLine => ({
    key: x.row.slug, label: x.row.label, color, unit: 'pct', points: x.points,
  });
  const legend: LegendRow[] = rebased.map((x, i) => {
    const idx = x.row.index!;
    return {
      key: x.row.slug,
      label: x.row.label,
      color: i === 0 ? ANCHOR_INK : LAYER_PALETTE[(i - 1) % LAYER_PALETTE.length],
      num: `${idx.changePct >= 0 ? '+' : ''}${idx.changePct.toFixed(0)}% ${idx.horizon}`,
      dir: idx.changePct >= 0 ? 'up' : 'down',
      pct: true,
      sub: `[${idx.ciLoPct.toFixed(0)}, ${idx.ciHiPct.toFixed(0)}] · ${fmtLots(x.row.lots)}`,
    };
  });
  return {
    anchor: line(rebased[0], ANCHOR_INK),
    layers: rebased.slice(1).map((x, i) => line(x, LAYER_PALETTE[i % LAYER_PALETTE.length])),
    method: `card era indexes · repeat-sale, rebased to ${commonStart}`,
    short: `${forAll ? 'Sports card' : 'Card'} prices by era since ${commonStart}, from the same card selling twice.`,
    says: `Price change since ${commonStart} for cards of each era, from the same card selling twice (repeat-sale index, quarterly), on ${rebased.reduce((s, x) => s + x.row.lots, 0).toLocaleString()} lots.`,
    axis: `change since ${commonStart}, in percent; 0% is the starting level`,
    legend,
    ends: {
      by: Object.fromEntries(rebased.map(x => [x.row.slug, x.points[x.points.length - 1].value])),
      since: commonStart,
      note: `Each figure here is the line's change since ${commonStart}. The ledger below prints each era's verified move over its own window (${Array.from(new Set(rebased.map(x => x.row.index!.horizon))).join(', ')}), so the two differ.`,
    },
    caption: forAll
      ? 'Shown on the total view because it is the longest like-for-like series on file. Each market shows its own long series.'
      : undefined,
  };
}

/** watches/art/design — the longest measured demand series (%-vs-estimate),
    top families/kinds by tracked volume. */
function demandChart(md: MarketData, scope: string, take: number, minLen: number, method: string): Curated | null {
  const rows = (md.drills?.[scope] || [])
    .filter(r => r.readType === 'demand' && r.demandNow != null && r.demandSeries && r.demandSeries.length >= minLen)
    .sort((a, b) => b.lots - a.lots)
    .slice(0, take);
  if (rows.length < 2) return null;
  const line = (r: DrillRow, color: string): HeroLine => ({
    key: r.slug, label: r.label, color, unit: 'pct',
    points: r.demandSeries.map(p => ({ period: p.period, value: p.value, n: p.n })),
  });
  const legend: LegendRow[] = rows.map((r, i) => ({
    key: r.slug,
    label: r.label,
    color: i === 0 ? ANCHOR_INK : LAYER_PALETTE[(i - 1) % LAYER_PALETTE.length],
    // the signed-signal law: a rounded 0 is flat ink, never a green +0%
    num: signedPct(r.demandNow!),
    dir: dirOf(r.demandNow!) ?? null,
    pct: true,
    sub: `vs estimate · ${fmtLots(r.lots)}`,
  }));
  return {
    anchor: line(rows[0], ANCHOR_INK),
    layers: rows.slice(1).map((r, i) => line(r, LAYER_PALETTE[i % LAYER_PALETTE.length])),
    method,
    short: `Sales against estimate, quarter by quarter, for the ${rows.length} largest sub-markets.`,
    says: `How far sales ran over or under their estimates, quarter by quarter, for the ${rows.length} largest sub-markets with a long record, on ${rows.reduce((s, r) => s + r.lots, 0).toLocaleString()} lots.`,
    axis: 'percent against estimate; 0% is a sale at its estimate',
    legend,
  };
}

/** culture — the 23-year yearly typical-$ story for the biggest subject
    domains. Descriptive $ facts: plain-ink legend, never green/red. */
function cultureChart(md: MarketData): Curated | null {
  const rows = (md.drills?.culture || [])
    .filter(r => r.histSeries && r.histSeries.length >= 10)
    .sort((a, b) => b.lots - a.lots)
    .slice(0, 5);
  if (rows.length < 2) return null;
  const line = (r: DrillRow, color: string): HeroLine => ({
    key: r.slug, label: r.label, color, unit: 'money',
    points: r.histSeries!.map(p => ({ period: p.period, value: p.value, n: p.n })),
  });
  const legend: LegendRow[] = rows.map((r, i) => {
    const last = r.histSeries![r.histSeries!.length - 1];
    return {
      key: r.slug,
      label: r.label,
      color: i === 0 ? ANCHOR_INK : LAYER_PALETTE[(i - 1) % LAYER_PALETTE.length],
      // the year's own median (the ledger below prints the trailing 12 months: the year says which this is)
      num: `${fmtUsd(last.value)} in ${last.period}`,
      dir: null,
      pct: false,
      sub: `${last.period} · n=${last.n.toLocaleString()}`,
    };
  });
  return {
    anchor: line(rows[0], ANCHOR_INK),
    layers: rows.slice(1).map((r, i) => line(r, LAYER_PALETTE[i % LAYER_PALETTE.length])),
    method: '23-year typical price · yearly median · n-gated',
    short: `The typical sale price each year in the ${rows.length} largest subject areas.`,
    says: `The typical (median) sale price each year for the ${rows.length} largest subject areas, on ${rows.reduce((s, r) => s + r.lots, 0).toLocaleString()} lots. Years with too few sales are left out.`,
    axis: 'median sale price, US dollars',
    legend,
  };
}

/** science — the collections' sold counts, BY YEAR. Volume facts only.
    (Nov 30) The quarterly counts drew a sawtooth: the big science sales fall
    in the same two quarters every year, so the line was the auction calendar,
    not the market. Each line is now the year's total; the year in progress
    (and a first year that starts mid-year) is left out, and the card says so. */
function scienceChart(md: MarketData): Curated | null {
  const pool = md.subMarkets?.science?.length ? md.subMarkets.science : md.drills?.science || [];
  const picked = pool
    .filter(r => r.volSeries && r.volSeries.length >= 8)
    .sort((a, b) => b.lots - a.lots)
    .slice(0, 5);
  if (picked.length < 2) return null;
  const latest = picked.map(r => r.volSeries![r.volSeries!.length - 1].period).sort().pop()!;
  const openYear = /Q4/i.test(latest) ? '' : latest.slice(0, 4);
  const yearly = (r: SubMarketRead): { period: string; value: number; n: number }[] => {
    const ser = r.volSeries!;
    const firstYear = /Q1/i.test(ser[0].period) ? '' : ser[0].period.slice(0, 4);
    const by = new Map<string, number>();
    for (const p of ser) {
      const y = p.period.slice(0, 4);
      if (y === openYear || y === firstYear) continue;
      by.set(y, (by.get(y) || 0) + p.n);
    }
    return Array.from(by.entries()).sort((a, b) => a[0].localeCompare(b[0])).map(([period, n]) => ({ period, value: n, n }));
  };
  const rows = picked.map(r => ({ r, points: yearly(r) })).filter(x => x.points.length >= 3);
  if (rows.length < 2) return null;
  const line = (x: (typeof rows)[number], color: string): HeroLine => ({
    key: x.r.slug, label: x.r.label, color, unit: 'count', points: x.points,
  });
  const legend: LegendRow[] = rows.map((x, i) => {
    const last = x.points[x.points.length - 1];
    return {
      key: x.r.slug,
      label: x.r.label,
      color: i === 0 ? ANCHOR_INK : LAYER_PALETTE[(i - 1) % LAYER_PALETTE.length],
      num: `${last.n.toLocaleString()} in ${last.period}`,
      dir: null,
      pct: false,
      sub: fmtLots(x.r.lots),
    };
  });
  const total = rows.reduce((s, x) => s + x.r.lots, 0).toLocaleString();
  return {
    anchor: line(rows[0], ANCHOR_INK),
    layers: rows.slice(1).map((x, i) => line(x, LAYER_PALETTE[i % LAYER_PALETTE.length])),
    method: 'sales volume · yearly totals · counts, not prices',
    short: `Lots sold each year in the ${rows.length} largest collections: counts, not prices.`,
    says: `Lots sold each year in the ${rows.length} largest collections, on ${total} lots. These are counts, not prices${openYear ? `; ${openYear}, the year in progress, is left out` : ''}.`,
    axis: 'lots sold per year',
    legend,
  };
}

function curate(md: MarketData, scope: string): Curated | null {
  switch (scope) {
    case 'all': return eraChart(md, true);
    case 'sports': return eraChart(md, false);
    case 'tcg': return null; // long-horizon panel earns its place once pokemon-era drills accrue
    case 'culture': return cultureChart(md);
    case 'watches': return demandChart(md, 'watches', 4, 60, 'model-family demand · % vs estimate, trailing year');
    case 'art': return demandChart(md, 'art', 4, 40, 'kind demand · % vs estimate, trailing year');
    case 'design': return demandChart(md, 'design', 4, 40, 'kind & material demand · % vs estimate, trailing year');
    case 'science': return scienceChart(md);
    default: return null;
  }
}

export default function LongHorizon({ marketData, scope }: {
  marketData: MarketData | null;
  /** the active MarketSwitch key */
  scope: string;
}) {
  const phone = usePhone();
  const curated = useMemo(() => (marketData ? curate(marketData, scope) : null), [marketData, scope]);
  if (!curated) return null;

  const isPct = curated.anchor.unit === 'pct';
  const endOf = (k: string): React.ReactNode => {
    const v = curated.ends?.by[k];
    if (v == null || !Number.isFinite(v)) return null;
    return <span className={`v an-key-end${dirOf(v) === 'up' ? ' is-good' : dirOf(v) === 'down' ? ' is-bad' : ''}`}>{signedPct(v)}</span>;
  };
  return (
    <ChartCard
      title="The long view"
      says={curated.short}
      how={(
        <>
          <p>{curated.says}</p>
          <p>Y-axis: {curated.axis}. Basis: {curated.method}.{curated.caption ? ` ${curated.caption}` : ''}</p>
          <ul className="an-how-list">
            {curated.legend.map(l => (
              <li key={l.key}>
                <span>{l.label}</span>
                <span className={l.dir === 'up' ? 'is-good' : l.dir === 'down' ? 'is-bad' : undefined}>{l.num}</span>
                <span>{l.sub}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    >
      <div className="an-chart">
        <StraightLines>
        <HeroChart anchor={curated.anchor} layers={curated.layers} play={false} height={phone ? 220 : 240} compact hideLineLabels zeroNote="" {...STRAIGHT} />
        </StraightLines>
        <ChartText
          lines={[curated.anchor, ...curated.layers].map(l => ({ label: l.label, points: l.points }))}
          fmt={curated.anchor.unit === 'money' ? fmtUsd : isPct ? (v => `${v > 0 ? '+' : ''}${Math.round(v)}%`) : (v => Math.round(v).toLocaleString())}
        />
      </div>
      {/* the key names the lines; each line's figure is in the ledger below
          (a count or a price the ledger does not carry stays beside its name) */}
      <div className={`an-key${isPct ? '' : ' an-key--cols an-key--one an-key--vals'}`}>
        {curated.legend.map(l => (
          // each line is a sub-market: its name opens its page
          l.key.includes(':') ? (
            <Link key={l.key} href={`/sub/${l.key.replace(':', '/')}`} className="an-key-a">
              <i style={{ background: l.color }} aria-hidden />
              <em>{l.label}</em>
              {!isPct ? <span className="v">{l.num}</span> : endOf(l.key)}
            </Link>
          ) : (
            <span key={l.key}>
              <i style={{ background: l.color }} aria-hidden />
              <em>{l.label}</em>
              {!isPct ? <span className="v">{l.num}</span> : endOf(l.key)}
            </span>
          )
        ))}
      </div>
      {curated.ends ? <p className="an-key-note">{curated.ends.note}</p> : null}
    </ChartCard>
  );
}
