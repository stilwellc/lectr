'use client';

/**
 * SubPage — the sub-market dossier. /sub/<group>/<part> renders one tracked
 * sub-market row from market.json's `drills` (per vertical, A-vs-B splits) on
 * the dossier template (components/entity/modules): what it is → the name →
 * ONE stat card led by the strongest honest read → the series on the
 * dossier's chart (the latest reading called out) → the record as tiles.
 *
 * Honesty ladder (sacred, mirrors SubMarketDrills + SubMarketDirectory):
 *   · readType 'index'  → CI'd move, mono %, green/red allowed (a REAL CI'd delta)
 *   · readType 'demand' → measured %-over-estimate, mono %, green/red allowed
 *   · readType 'descriptive' → typical $, plain ink, NEVER colored
 * Reference/volume/count figures are never colored; abstain beats wrong.
 */
import React, { useMemo } from 'react';
import Link from 'next/link';
import ArtistNav from '../components/ArtistNav';
import { LOTPAGE_CSS } from '../components/lotpage-css';
import { Colophon } from '../components/Terminal';
import DossierChart, { type ChartPoint, type ChartUnit } from '../components/entity/DossierChart';
import { useRayData, type SubMarketRead } from '../hooks/useRayData';
import { useSavedLots } from '../hooks/useSavedLots';
import { ARTIST_LABEL, MARKETS } from '../constants';
import { subCatLabel } from '../lib/subcat-labels';
import { formatPrice, formatDate, getUpcomingCounts } from '../utils';
import { signedPct, dirOf } from '../components/SubMarketDirectory';
import { SectionHead, How } from '../components/entity/modules';
import '../northstar-pages.css';

type DrillRow = SubMarketRead & { parent: string };

const MARKET_LABEL: Record<string, string> = {};
for (const m of MARKETS) MARKET_LABEL[m.key] = m.label;


/** Rebase a base-100 level series to Δ% off the first visible reading, so the
    index line reads as a move (labeled Δ%), never an unlabeled level. */
function rebaseToDelta(series: { period: string; value: number; n: number }[]): ChartPoint[] {
  if (!series.length) return [];
  const base = series[0].value || 1;
  return series.map(p => ({ period: p.period, value: (p.value / base - 1) * 100, n: p.n }));
}

interface SubChart { points: ChartPoint[]; unit: ChartUnit; head: string; title: string; say: string; nNoun: string }
const sumN = (pts: ChartPoint[]) => pts.reduce((t, p) => t + (p.n || 0), 0);

/** Pick the strongest honest series for the chart.
    index → Δ% (rebased level); demand → measured % over estimate;
    hist → yearly typical $; vol → sold counts.
    Returns null when no series has four readings. */
function pickChart(row: DrillRow): SubChart | null {
  if (row.readType === 'index' && row.indexSeries && row.indexSeries.length >= 4) {
    // (Oct 21 polish) rebase at the start of the headline's own window ("3Y"),
    // so the line ends at the figure the header prints — rebased to the
    // series' first quarter it ended at a loss under a "+42%" card
    const yrs = parseInt(row.index?.horizon ?? '', 10) || 0;
    const per = /Q\d/i.test(row.indexSeries[0]?.period ?? '') ? 4 : 1;
    const span = yrs * per;
    const src = span > 0 && row.indexSeries.length > span + 1 ? row.indexSeries.slice(-(span + 1)) : row.indexSeries;
    const points = rebaseToDelta(src);
    return {
      points, unit: 'pct', nNoun: 'matched pairs', head: 'How it has moved',
      title: `verified index, change since ${src[0].period}`,
      say: `The price level of the same items sold twice, as a change from ${src[0].period}: ${points.length} readings on ${sumN(points).toLocaleString()} matched pairs.`,
    };
  }
  if (row.readType === 'demand' && row.demandSeries && row.demandSeries.length >= 4) {
    const points = row.demandSeries.map(p => ({ period: p.period, value: p.value, n: p.n }));
    return {
      points, unit: 'pct', nNoun: 'lots', head: 'Demand',
      title: 'against the estimate, by quarter',
      say: `How far the median lot sold above or below its house estimate each quarter (0% is the estimate): ${points.length} quarters on ${sumN(points).toLocaleString()} lots.`,
    };
  }
  if (row.histSeries && row.histSeries.length >= 4) {
    const points = row.histSeries.map(p => ({ period: p.period, value: p.value, n: p.n }));
    return {
      points, unit: 'money', nNoun: 'sales', head: 'What it sells for',
      title: 'typical price, by year',
      say: `The median price of what sold each year: ${sumN(points).toLocaleString()} sales over ${points.length} years. A level that moves with the mix of what came up, not an appreciation rate.`,
    };
  }
  if (row.volSeries && row.volSeries.length >= 4) {
    const points = row.volSeries.map(p => ({ period: p.period, value: p.n, n: p.n }));
    return {
      points, unit: 'count', nNoun: 'lots', head: 'How much sells',
      title: 'lots sold, by quarter',
      say: `How many lots sold each quarter: ${sumN(points).toLocaleString()} over ${points.length} quarters. A count, never a price move.`,
    };
  }
  return null;
}

/** The lead stat: the strongest honest figure the row supports. An index move
    and measured demand are signed and judged (green up, red down); a typical
    price is a level and stays ink. */
function leadOf(row: DrillRow): { k: string; v: string; tone: '' | ' is-good' | ' is-bad'; s: string; how: string } {
  const tone = (v: number) => (dirOf(v) === 'up' ? ' is-good' : dirOf(v) === 'down' ? ' is-bad' : '') as '' | ' is-good' | ' is-bad';
  if (row.readType === 'index' && row.index) {
    const v = row.index.changePct;
    return {
      k: `Verified index, ${row.index.horizon}`, v: signedPct(v), tone: tone(v),
      s: `95% interval [${row.index.ciLoPct.toFixed(0)}, ${row.index.ciHiPct.toFixed(0)}]`,
      how: `The price level of the same items sold twice${row.indexMethod ? ` (a ${row.indexMethod === 'repeat-sale' ? 'repeat-sale' : 'hedonic'} fit)` : ''}, 95% interval [${row.index.ciLoPct.toFixed(0)}, ${row.index.ciHiPct.toFixed(0)}]. The move is a CI-resolved index — it publishes only when the confidence interval clears the sign.`,
    };
  }
  if (row.readType === 'demand' && row.demandNow != null) {
    const v = row.demandNow;
    return {
      k: 'Demand against the estimate', v: signedPct(v), tone: tone(v), s: 'realized vs estimate, past year',
      how: 'Demand is the measured median realized price over the house estimate, trailing year — an observed fact, not a forecast.',
    };
  }
  return row.typicalUsd != null
    ? { k: 'Typical price', v: formatPrice(row.typicalUsd), tone: '', s: 'median sale, past 12 months', how: 'A descriptive read: the typical price (the median sale of the last 12 months) and the record, with no move claimed where the evidence can’t verify one.' }
    : { k: 'No verified read', v: '—', tone: '', s: 'nothing clears the evidence gate', how: 'No split here clears the evidence gate, so no figure is printed.' };
}

export default function SubPage({ slug }: { slug: string }) {
  const { market, allLots, lastCrawl, totalLots } = useRayData();
  const { savedIds } = useSavedLots();
  const upcomingCounts = useMemo(() => getUpcomingCounts(allLots), [allLots]);

  // scan every vertical's drills for the matching slug
  const row = useMemo<DrillRow | null>(() => {
    const drills = market?.drills;
    if (!drills) return null;
    for (const vertical of Object.keys(drills)) {
      const hit = drills[vertical].find(r => r.slug === slug);
      if (hit) return hit;
    }
    return null;
  }, [market, slug]);

  // hooks must precede any early return — compute the chart null-safely here
  const chart = useMemo(() => (row ? pickChart(row) : null), [row]);

  const nav = <ArtistNav activeSlug="analytics" savedCount={savedIds.length} upcomingCounts={upcomingCounts} lastCrawl={lastCrawl ? formatDate(lastCrawl) : undefined} />;

  if (!row) {
    const loading = market === null;
    return (
      <div className="terminal-shell">
        {nav}
        {/* while market.json loads, fill the viewport so the colophon never
            paints on screen and then gets shoved down by the dossier (CLS) */}
        <div className="rail nsp-empty" style={{ minHeight: loading ? '100dvh' : undefined }}>
          {loading ? (
            <p>Loading the sub-market book&hellip;</p>
          ) : (
            <>
              <span className="ns-kicker">Sub-market dossier</span>
              <h1>Not a tracked sub-market</h1>
              <p>lectr keeps a dossier only where a split clears its evidence gate.</p>
              <div className="nsp-links">
                <Link href="/sub" className="lx-pill">Every sub-market</Link>
                <Link href="/analytics" className="lx-pill">The research desk</Link>
              </div>
            </>
          )}
        </div>
        <Colophon lotCount={totalLots || allLots.length} record={null} />
      </div>
    );
  }

  // human label: prefer the drill's own label, else the slug's part label
  const part = slug.split(':')[1] || slug;
  const label = row.label || subCatLabel(part);
  const verticalLabel = MARKET_LABEL[row.vertical] || row.vertical;
  // the parent names a grouping only when it isn't the vertical itself
  // ('tcg' under TCG, 'art' under Art print nothing); a watch family's parent
  // is its maker, printed by name ("Cartier", never the slug "cartier")
  const rawParent = ARTIST_LABEL[row.parent] || subCatLabel(row.parent);
  const parentIsMaker = !!ARTIST_LABEL[row.parent];
  const parentLabel = rawParent.toLowerCase() === row.vertical.toLowerCase() || rawParent.toLowerCase() === verticalLabel.toLowerCase() || rawParent === row.parent ? '' : rawParent;
  const lead = leadOf(row);
  const typicalInRow = row.typicalUsd != null && row.readType !== 'descriptive';
  const hasCoverage = row.estCoverage != null && row.estCoverage > 0;
  const cells = 2 + (typicalInRow ? 1 : 0) + (row.sellThroughPct != null ? 1 : 0);

  return (
    <div className="terminal-shell">
      {nav}
      <div className="rail nsp-doss">
        <style dangerouslySetInnerHTML={{ __html: LOTPAGE_CSS }} />

        <p className="dz-crumb">
          <Link href="/sub">Sub-markets</Link>
          <span>·</span>
          <Link href={`/analytics/${row.vertical}`}>{verticalLabel}</Link>
          {parentLabel && parentLabel !== label ? (
            <><span>·</span>{parentIsMaker ? <Link href={`/makers/${row.parent}`}>{parentLabel}</Link> : <span>{parentLabel}</span>}</>
          ) : null}
        </p>
        <div className="dz-title-row">
          <h1 className="nsp-h1">{label}</h1>
        </div>

        {/* the header figures — the dossier's stat card: the strongest honest read leads */}
        <div className="dz-stats" style={{ '--n': cells } as React.CSSProperties}>
          <div className="dz-stat">
            <span className="lx-stat-k">{lead.k}</span>
            <span className={`lx-stat-v${lead.tone}`}>{lead.v === '—' ? <span className="lx-stat-v is-words">Not yet</span> : lead.v}</span>
            <span className="lx-stat-s">{lead.s}</span>
          </div>
          {typicalInRow && (
            <div className="dz-stat">
              <span className="lx-stat-k">Typical price</span>
              <span className="lx-stat-v">{formatPrice(row.typicalUsd!)}</span>
              <span className="lx-stat-s">median, past 12 months</span>
            </div>
          )}
          <div className="dz-stat">
            <span className="lx-stat-k">Lots tracked</span>
            <span className="lx-stat-v">{row.lots.toLocaleString()}</span>
            <span className="lx-stat-s">observed volume</span>
          </div>
          {row.sellThroughPct != null && (
            <div className="dz-stat">
              <span className="lx-stat-k">Sell-through</span>
              <span className="lx-stat-v">{Math.round(row.sellThroughPct)}%</span>
              <span className="lx-stat-s">of lots offered</span>
            </div>
          )}
          {hasCoverage && (
            <p className="dz-stats-row">
              <span>Carry a house estimate</span>
              <span><b>{Math.round(row.estCoverage * 100)}%</b>of lots</span>
            </p>
          )}
          <How label="How these are measured">
            <p>{lead.how}</p>
            <p>Lots tracked, sell-through and estimate coverage are counts of what was observed, never a price move. Typical prices are medians, realized, buyer&rsquo;s premium included.</p>
          </How>
        </div>

        {chart && (
          <section className="dz-sec" aria-label={`${label} series`}>
            <SectionHead title={chart.head} ctx={chart.title} />
            <figure className="lx-figure dz-card">
              <DossierChart points={chart.points} unit={chart.unit} height={220} label={`${label}: ${chart.title}`} nNoun={chart.nNoun} />
              <How><p>{chart.say} Every point is a real reading.</p></How>
            </figure>
          </section>
        )}

        {(row.record || row.bidCompNow != null) && (
          <section className="dz-sec" aria-label="The record behind the read">
            <SectionHead title="What the book shows" ctx="measured, never modeled" />
            <div className="dz-tiles">
              {row.record && (
                <div className="dz-t" title={row.record.title || undefined}>
                  <span className="dz-t-top"><span className="dz-t-name">{row.record.title || 'Top result'}</span></span>
                  <span className="dz-t-figs"><span className="dz-t-fig">{formatPrice(row.record.usd)}</span></span>
                  <span className="dz-t-sub">{['top result', row.record.house || null, row.record.date ? formatDate(row.record.date, { month: 'short', year: 'numeric' }) : null].filter(Boolean).join(' · ')}</span>
                </div>
              )}
              {row.bidCompNow != null && (
                <div className="dz-t">
                  <span className="dz-t-top"><span className="dz-t-name">Bid competition</span></span>
                  <span className="dz-t-figs"><span className="dz-t-fig">{row.bidCompNow.toLocaleString()}</span></span>
                  <span className="dz-t-sub">median bids per lot, latest quarter</span>
                </div>
              )}
            </div>
          </section>
        )}

        <div className="nsp-links">
          <Link href="/sub" className="lx-pill">Every sub-market</Link>
          <Link href={`/analytics/${row.vertical}`} className="lx-pill">{verticalLabel} on the desk</Link>
          <Link href="/makers" className="lx-pill">The taxonomy on Makers</Link>
        </div>
      </div>
      <Colophon lotCount={totalLots || allLots.length} record={null} />
    </div>
  );
}
