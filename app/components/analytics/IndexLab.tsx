'use client';
/**
 * IndexLab — the research desk's primary instrument. The market's
 * like-for-like cohort index (drift-free, rebased to Δ% over the visible
 * window) as the anchor, with the market's curated sub-market layers behind
 * it — the same curation the lander hero uses (heroLayers), on the full
 * HeroChart instrument (grid, ticks, scrub readout). A horizon toggle
 * windows everything together.
 *
 * Honesty: the anchor is the cohort index — each cohort vs its OWN average,
 * never chained; layers rebase to the window start; the method line names
 * both. Green/red never paints a line (ink only); the legend's current
 * values are the only colored figures, and only for real deltas.
 */
import React, { useMemo } from 'react';
import HeroChart, { type HeroLine } from '../../preview/terminal/HeroChart';
import { resolveHeroLayers, type HeroLayer } from '../../lib/heroLayers';
import type { MarketData } from '../../hooks/useRayData';
import Link from 'next/link';
import { ChartCard, ChartText, marketName, marketNameLc, usePhone, STRAIGHT, StraightLines } from './parts';
import { usePersisted } from './return-state';

const WINDOWS = [
  { key: '1Y', quarters: 4 },
  { key: '3Y', quarters: 12 },
  { key: 'MAX', quarters: Infinity },
] as const;

export default function IndexLab({ marketData, scope }: { marketData: MarketData | null; scope: string }) {
  const [tf, setTf] = usePersisted<'1Y' | '3Y' | 'MAX'>('an:tf', '3Y');
  const phone = usePhone();
  // THE OBSERVATORY UPGRADE (Aug 29): the anchor is the HEDONIC index when
  // the market publishes one — the statistically-defensible read, and its
  // per-quarter confidence interval rides the chart as a shaded ribbon
  // (uncertainty as a shape, the lab grammar). Cohort index remains the
  // fallback for markets the hedonic engine can't yet carry.
  //
  // THE MIX GATE (Sep 27 2026). The hedonic series is emitted for every
  // quarter, but only its HORIZONS are gated — and /analytics drew the raw
  // series regardless. On 'all' every horizon abstains (2023-Q2 is 75% one
  // maker-slug, sports-cards; Goldin/Christie's composition breaks), so the
  // 3Y window rebased to that mix trough and printed +791%, flattening every
  // layer under it. Now: the hedonic line is drawn ONLY over a window whose
  // horizon published, ONLY through the last complete quarter; otherwise the
  // cohort index anchors and the abstention is printed verbatim.
  const hEntry = marketData?.hedonic?.[scope] as (NonNullable<MarketData['hedonic']>[string] & { lastCompleteQuarter?: string }) | undefined;
  const hed = hEntry?.series;
  const lastQ = hEntry?.lastCompleteQuarter;
  const horizon = hEntry?.horizons?.[tf === 'MAX' ? 'MAX' : tf];
  const hedonicOk = Array.isArray(hed) && hed.length >= 8 && !!horizon?.publishable;
  const hedonicAbstain = Array.isArray(hed) && hed.length >= 8 && !hedonicOk ? (horizon?.reason || 'the interval does not resolve over this window') : null;
  const hasHedonic = hedonicOk;
  const idx = useMemo(() => {
    const norm = (p: string) => p.replace(/^(\d{4})-Q(\d)$/, '$1 Q$2');
    const src = (hasHedonic
      ? hed!.filter(p => !lastQ || p.period <= lastQ)
      : (marketData?.markets?.[scope]?.index || [])) as { period: string; value: number }[];
    // ONE period grammar on the axis ('2023 Q3') — hedonic ships '2023-Q3',
    // the layers ship '2023 Q3'; mixed, the x axis interleaved both
    return src.map(p => ({ ...p, period: norm(p.period) }));
  }, [hasHedonic, hed, lastQ, marketData, scope]);

  const layerDefs = useMemo(() => resolveHeroLayers(scope, marketData), [scope, marketData]);

  const built = useMemo(() => {
    if (idx.length < 6) return null;
    const q = WINDOWS.find(w => w.key === tf)!.quarters;
    const startI = q === Infinity ? 0 : Math.max(0, idx.length - 1 - q);
    const win = idx.slice(startI);
    const base = win[0]?.value;
    if (!(base > 0)) return null;
    const reb = (v: number) => ((v / base) - 1) * 100;
    const anchor: HeroLine = {
      key: '_idx', label: hasHedonic ? 'Hedonic index' : 'Cohort index', color: '', unit: 'pct',
      points: win.map(p => {
        const w = p as { period: string; value: number; n?: number; ciLo?: number; ciHi?: number };
        return {
          period: w.period, value: reb(w.value), n: w.n ?? 0,
          ...(hasHedonic && w.ciLo != null && w.ciHi != null && w.ciLo > 0
            ? { lo: reb(w.ciLo), hi: reb(w.ciHi) } : {}),
        };
      }),
    };
    const startPeriod = win[0].period;
    const windowLayer = (l: HeroLayer): { line: HeroLine; last: number; kind: HeroLayer['kind']; mix: boolean } | null => {
      let pts = l.points.filter(p => p.period >= startPeriod);
      if (pts.length < 2) return null;
      let mix = false;
      if (l.kind === 'index') {
        const b = pts[0].value;
        if (!(b > 0)) return null;
        // the same guard as the anchor's (3, below): an index line that reaches four times its starting level
        // (or a quarter of it) anywhere in the window is its book's mix changing, not a price move
        mix = pts.some(p => p.value / b > 4 || p.value / b < 0.25);
        pts = pts.map(p => ({ ...p, value: ((p.value / b) - 1) * 100 }));
      }
      return { line: { key: l.key, label: l.label, color: l.color, unit: l.kind === 'volume' ? 'count' : 'pct', points: pts }, last: pts[pts.length - 1].value, kind: l.kind, mix };
    };
    const mainAll = layerDefs.main.map(windowLayer).filter((x): x is NonNullable<typeof x> => !!x);
    const subAll = layerDefs.sub.map(windowLayer).filter((x): x is NonNullable<typeof x> => !!x);
    // (3) A LAYER LINE UNDER THE SAME GUARD (Nov 30): on the all-market chart the TCG line ran to +400% in three
    // years and flattened every other market against the axis. Such a line is not drawn; the key still names it
    // (and still opens its page) and says "mix change" where its figure would be.
    const mixed = [...mainAll, ...subAll].filter(x => x.mix);
    const main = mainAll.filter(x => !x.mix);
    const sub = subAll.filter(x => !x.mix);
    // PRESENTATION GUARDS (Nov 30 2026). (1) A series shorter than the window
    // asked for is "since <its first quarter>", never "3Y". (2) A cohort index
    // that multiplies or divides by four inside the window is not a price
    // move anyone paid: it is the book's mix changing under it (TCG printed
    // "+806% like for like" over eleven quarters as its houses changed). The
    // line stays; the headline and the key print no figure for it, and the
    // card says why.
    const endRatio = win[win.length - 1].value / base;
    const short = q !== Infinity && idx.length - 1 < q;
    const suspect = !hasHedonic && (endRatio > 4 || endRatio < 0.25);
    return { anchor, main, sub, mixed, anchorLast: anchor.points[anchor.points.length - 1].value, short, suspect };
  }, [idx, tf, layerDefs, hasHedonic]);

  // thin history: keep the card (a silent gap reads as a bug) and say why
  if (!built) {
    return (
      <ChartCard title="Price index">
        <p className="an-card-abstain">Not enough settled history to chart a price index for this market yet.</p>
      </ChartCard>
    );
  }

  const segs = (
    <span className="an-seg" role="group" aria-label="Time window">
      {WINDOWS.map(w => (
        <button key={w.key} type="button" className="lx-chip"
          aria-pressed={tf === w.key} onClick={() => setTf(w.key)}>{w.key === 'MAX' ? 'Max' : w.key}</button>
      ))}
    </span>
  );
  // A CHART THAT ABSTAINS IS ONE SENTENCE (Nov 30). The TCG card drew its line to "+1000%" under a caption saying the
  // line was not prices. Where the index is its book's mix changing, nothing is plotted: the card says so once, and
  // keeps the window switch (a shorter window may publish).
  if (built.suspect) {
    const since = built.anchor.points[0].period;
    return (
      <ChartCard
        className="an-card--lead"
        title="Price index"
        action={segs}
        go={{ href: scope === 'all' ? '/sub' : `/sub?m=${scope}`, label: scope === 'all' ? 'Every sub-market' : `${marketName(scope)} sub-markets` }}
      >
        <p className="an-card-abstain">
          No price index is drawn for {scope === 'all' ? 'the total market' : marketNameLc(scope)} {tf === 'MAX' || built.short ? `since ${since}` : `over ${tf}`}: what
          sold changed too much over the window for its prices to be compared like for like.
        </p>
      </ChartCard>
    );
  }

  const fmtLast = (last: number, kind: HeroLayer['kind'] | 'anchor') =>
    kind === 'volume'
      ? `${Math.round(last).toLocaleString()}/qtr`
      // a true minus sign, as every other signed figure on the site prints
      : `${last > 0 ? '+' : last < 0 ? '−' : ''}${Math.abs(last) >= 100 ? Math.round(Math.abs(last)) : Math.abs(last).toFixed(1)}%`;
  // green/red on a signed price move only; a volume count is ink
  // a line in the key opens the thing it draws: a market's own desk on the
  // all view, the sub-market's page inside a market
  const hrefOf = (k: string): string | null => {
    if (k === '_idx') return null;
    if (scope === 'all') return marketData?.markets?.[k] ? `/analytics/${k}` : null;
    const hit = (marketData?.drills?.[scope] || []).find(r => r.slug === k || r.slug.endsWith(`:${k}`));
    return hit ? `/sub/${hit.slug.replace(':', '/')}` : null;
  };
  const key = (label: string, color: string, last: number, kind: HeroLayer['kind'] | 'anchor', k = '_idx') => {
    const href = hrefOf(k);
    const body = (
      <>
        <i style={color ? { background: color } : undefined} aria-hidden />
        <em>{label}</em>
        <span className={`v${kind === 'volume' || Math.abs(last) < 0.05 ? '' : last > 0 ? ' is-good' : ' is-bad'}`}>{fmtLast(last, kind)}</span>
      </>
    );
    return href ? <Link key={label} href={href} className="an-key-a">{body}</Link> : <span key={label}>{body}</span>;
  };
  const first = built.anchor.points[0];
  const lastPt = built.anchor.points[built.anchor.points.length - 1];
  const nSales = built.anchor.points.reduce((s2, p) => s2 + (p.n || 0), 0);
  const hasDemandLayer = [...built.main, ...built.sub].some(x => x.kind === 'demand');
  const indexName = hasHedonic ? 'Hedonic index' : 'Cohort index';
  const flat = Math.abs(built.anchorLast) < 0.05;
  const hasLayers = built.main.length + built.sub.length > 0;

  return (
    <ChartCard
      className="an-card--lead"
      title="Price index"
      go={{ href: scope === 'all' ? '/sub' : `/sub?m=${scope}`, label: scope === 'all' ? 'Every sub-market' : `${marketName(scope)} sub-markets` }}
      says={<>Like-for-like prices in {scope === 'all' ? 'every market' : marketNameLc(scope)} since {first.period}{hasLayers ? <>; coloured lines are {scope === 'all' ? 'the markets' : 'its sub-markets'}</> : null}.</>}
      value={fmtLast(built.anchorLast, 'anchor')}
      tone={flat ? null : built.anchorLast > 0 ? 'good' : 'bad'}
      valueNote={<>{indexName.toLowerCase()} · {tf === 'MAX' || built.short ? `since ${first.period}` : tf}</>}
      action={segs}
      how={(
        <>
          {hedonicAbstain && (
            <p>
              The hedonic index isn’t drawn over {tf === 'MAX' ? 'the full history' : tf} — {hedonicAbstain}. The cohort index is shown instead.
            </p>
          )}
          <p>
            {hasHedonic
              ? <>Hedonic price index, quarterly — log-price regression with reference/form/size/house controls, IRLS-weighted,
                  refit nightly; the shaded ribbon is the model&rsquo;s own per-quarter 95% interval. Rebased to the window start; {idx.length} quarters on file{nSales > 0 ? <>, {nSales.toLocaleString()} lots in this window</> : null}.</>
              : <>Like-for-like cohort index, quarterly — each cohort measured against its own average, never chained;
                  {' '}{idx.length} quarters on file{nSales > 0 ? <>, {nSales.toLocaleString()} lots in this window</> : null}.</>}
          </p>
          <p>
            Y-axis: percent. The index is its change since {first.period} (0% is the starting level)
            {hasDemandLayer ? <>; a sub-market line with no index of its own is its demand, percent against estimate</> : null}.
            Figures in the key are each line at {lastPt.period}.
          </p>
          {built.mixed.length > 0 && (
            <p>
              {built.mixed.map(x => x.line.label).join(' and ')} {built.mixed.length === 1 ? 'is' : 'are'} not drawn: {built.mixed.length === 1 ? 'its index moves' : 'their indices move'} more
              than fourfold inside this window, which is the mix of what sold changing (new houses, new kinds of lot), not a price move anyone paid.
            </p>
          )}
        </>
      )}
    >
      <div className="an-chart">
        <StraightLines>
        <HeroChart
          anchor={built.anchor}
          layers={built.main.map(x => x.line)}
          subLayers={built.sub.map(x => x.line)}
          subLabel={built.sub.length ? (built.sub[0].line.unit === 'count' ? 'sales volume · quarterly' : 'rebased Δ%') : null}
          height={phone ? 220 : 320}
          subHeight={phone ? 56 : 72}
          compact
          play={false}
          band={hasHedonic}
          {...STRAIGHT}
          hideLineLabels
          zeroNote=""
        />
        </StraightLines>
        <ChartText
          lines={[built.anchor, ...built.main.map(x => x.line), ...built.sub.map(x => x.line)]
            .filter(l => l.unit !== 'count').map(l => ({ label: l.key === '_idx' ? `${indexName}, change since ${first.period}` : l.label, points: l.points }))}
          fmt={(v: number) => `${v > 0 ? '+' : ''}${Math.abs(v) >= 100 ? Math.round(v) : v.toFixed(1)}%`}
        />
      </div>
      <div className={`an-key an-key--cols${[...built.main, ...built.sub].some(x => x.kind === 'volume') ? ' an-key--one' : ''}`}>
        {key(indexName, '', built.anchorLast, 'anchor')}
        {built.main.map(x => key(x.line.label, x.line.color, x.last, x.kind, x.line.key))}
        {built.sub.map(x => key(x.line.label, x.line.color, x.last, x.kind, x.line.key))}
        {built.mixed.map(x => {
          const href = hrefOf(x.line.key);
          const body = <><i className="is-off" aria-hidden /><em>{x.line.label}</em><span className="v" title="This index moves more than fourfold inside the window: the mix of what sold changing, not prices. It is not drawn.">mix change</span></>;
          return href ? <Link key={x.line.label} href={href} className="an-key-a">{body}</Link> : <span key={x.line.label}>{body}</span>;
        })}
      </div>
    </ChartCard>
  );
}
