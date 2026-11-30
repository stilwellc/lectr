'use client';

import React, { useMemo } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { MARKETS, MAKER_MARKETS, marketArtists, rosterNoun, ROSTER_PHRASE } from '../constants';
import type { Market } from '../constants';
import type { MarketStats } from '../types';
import { useMarket } from '../lib/market';
import { countSubMarkets } from '../lib/submarkets';
import MarketSwitch from '../components/MarketSwitch';
import { useRayData, useFullLots, useSoldArchive, retryArchiveLoad, retryFullLoad } from '../hooks/useRayData';
import { useSavedLots } from '../hooks/useSavedLots';
import ArtistNav from '../components/ArtistNav';
import { formatDate, getUpcomingCounts, fmtSignedPct } from '../utils';
import RayEntrance, { RayLoading } from '../components/RayEntrance';
import DeskNote from '../components/analytics/DeskNote';
import VerifiedMovers from '../components/analytics/VerifiedMovers';
import SubMarketDrills from '../components/analytics/SubMarketDrills';
import IndexLab from '../components/analytics/IndexLab';
import LongHorizon from '../components/analytics/LongHorizon';
import HouseMatrix from '../components/analytics/HouseMatrix';
import GradeLadderPanel from '../components/analytics/GradeLadderPanel';
import SeasonalityStrip from '../components/analytics/SeasonalityStrip';
import MarketCockpit from '../components/analytics/MarketCockpit';
import PortfolioHeader from '../components/analytics/PortfolioHeader';
import ArtistRankingsTable from '../components/analytics/ArtistRankingsTable';
import TopSales from '../components/analytics/TopSales';
import { Colophon } from '../components/Terminal';
import { DeskStyles, Fold, marketName, marketNameLc } from '../components/analytics/parts';
import { useReturnScroll } from '../components/analytics/return-state';
import './analytics.css';
import { recordLead, recordScope, recordCoverage } from '../lib/record-lead';
import meta from '../../public/data/ray/meta.json';

const Distributions = dynamic(() => import('../components/analytics/Distributions'), { ssr: false });
const CalibrationCurve = dynamic(() => import('../components/analytics/CalibrationCurve'), { ssr: false });
const RecordByYear = dynamic(() => import('../components/RecordByYear'), { ssr: false });
const LabFiguresP = {
  CloseCurve: dynamic(() => import('../components/analytics/LabFigures').then(m => m.CloseCurveFigure), { ssr: false }),
  Funnel: dynamic(() => import('../components/analytics/LabFigures').then(m => m.CoverageFunnel), { ssr: false }),
  Venue: dynamic(() => import('../components/analytics/LabFigures').then(m => m.VenueStrip), { ssr: false }),
  Repeat: dynamic(() => import('../components/analytics/LabFigures').then(m => m.RepeatSaleRoom), { ssr: false }),
  Composite: dynamic(() => import('../components/analytics/LabFigures').then(m => m.CompositeParts), { ssr: false }),
  Velocity: dynamic(() => import('../components/analytics/LabFigures').then(m => m.BidVelocityFigure), { ssr: false }),
  Styles: dynamic(() => import('../components/analytics/LabFigures').then(m => m.LabFiguresStyles), { ssr: false }),
};

/* ============================================================
   THE RESEARCH DESK — /analytics rebuilt as the data-science
   home. Two tiers:

   EAGER DESK (paints from phase-1 market.json + backtest —
   instantly, no 12MB wait): the index laboratory, relative
   strength, verified movers, market microstructure (sell-
   through / depth / seasonality / house calibration), engine
   science (the record, the calibration curve, the measured
   grade ladder), the long-horizon reads, and the full
   sub-market book.

   DEEP POOLS (phase-2 corpus, mounted only when the reader
   scrolls to them): maker rankings, top sales, distributions —
   the panels that genuinely need every lot.

   Honesty holds everywhere: every figure names its method and
   base; green/red only on measured deltas; counts are never
   dressed as price movement.
   ============================================================ */

/** a "this · that" line that may wrap only BEFORE a middle dot: each part keeps its words together */
/** the record's edge in points, as /value and the record print it: "+18 pts" */
const ptsText = (d: number): string => `${d >= 0 ? '+' : '−'}${Math.abs(Math.round(d * 10) / 10)} pts`;
const parts = (t: string): string => t.split(' · ').map(x => x.replace(/ /g, '\u00a0')).join(' ·\u00a0');

export default function AnalyticsPage() {
  // EAGER tier only — useRayData does NOT trigger the 12MB phase-2 pull.
  const { allLots, statsByArtist, lastCrawl, fromCache, market: marketData, backtest, totalLots, totalSold, sources, loading } = useRayData();
  // fetched meta.json wins; the build-time import is a first-paint fallback
  // only (build-time counts go stale between deploys; the crawl is nightly)
  const bookLots = totalLots ?? meta.totalLots;
  const bookSold = totalSold ?? meta.totalSold;
  const bookHouses = sources.length || meta.sources.length;
  const { market } = useMarket();
  const activeKey = MARKETS.find(m => m.key === market)?.live ? market : 'all';
  // THE RECORD's one figure + label (lib/record-lead), /value's dial exactly
  const recordLeadNow = recordLead(backtest as Parameters<typeof recordLead>[0], recordScope(activeKey));
  // THE ONE RECORD FIGURE (Nov 30): where the record is the all-market replay, the cell leads with what /value, the
  // home page, /about and the record itself lead with: the EDGE at the hammer, in points (flagged median less
  // unflagged median). It printed the flagged median alone ("+13%") under the same title as "+18 pts" elsewhere;
  // that median is now the labelled secondary. A market with a replay of its own keeps its scoped median, labelled.
  const recEdge = useMemo(() => {
    const F = backtest?.flagged, U = backtest?.unflagged;
    if (!F || !U) return null;
    const ham = F.hammerMedianPct != null && U.hammerMedianPct != null;
    const f = ham ? F.hammerMedianPct! : F.medianPerfPct, u = ham ? U.hammerMedianPct! : U.medianPerfPct;
    return typeof f === 'number' && typeof u === 'number' ? { ham, f, u, edge: f - u } : null;
  }, [backtest]);
  const recPts = recordLeadNow && !recordLeadNow.scope && recEdge ? recEdge : null;
  const mktSet = useMemo(() => marketArtists(activeKey), [activeKey]);
  const marketStats = useMemo(() => {
    const out: typeof statsByArtist = {};
    for (const [k, v] of Object.entries(statsByArtist)) if (mktSet.has(k)) out[k] = v;
    return out;
  }, [statsByArtist, mktSet]);
  const { savedIds } = useSavedLots();
  const upcomingCounts = useMemo(() => getUpcomingCounts(allLots), [allLots]);

  // SUB-MARKETS TRACKED — one definition for the whole app, shared with the
  // home board: countSubMarkets() in lib/submarkets.ts. The desk and the
  // home page must print the same number for the same question.
  const drillCount = useMemo(() => countSubMarkets(marketData, activeKey), [marketData, activeKey]);

  const where = marketName(activeKey);
  const whereLc = marketNameLc(activeKey);
  // the scoped book: the full-corpus count over this market's roster (the
  // figure the deep pools print); the whole book on the all view
  const scopedLots = useMemo(
    () => (activeKey === 'all' ? 0 : Object.values(marketStats).reduce((sum, x) => sum + (x.totalLotsTracked || 0), 0)),
    [activeKey, marketStats],
  );

  // Back to the desk lands where the reader left it (the opened rows, tabs and lists restore themselves)
  useReturnScroll(!!marketData);

  // A KEY FIGURE THAT HAS NOTHING TO SAY IS LEFT OUT (Nov 30): the plate led with "None yet" on every market the
  // record does not cover. The cell waits (a quiet bar) only while its data is still arriving; once the answer is
  // "there is none", the cell is gone and the plate leads with the figures that exist.
  const showRecord = !backtest || !!recordLeadNow;
  const showSubs = !marketData || drillCount > 0;
  const kpiN = 2 + Number(showRecord) + Number(showSubs);

  const cov = recordCoverage(backtest as Parameters<typeof recordCoverage>[0]);
  const all = activeKey === 'all';

  /* MORE FIGURES — the secondary reads, closed until asked for. Each keeps
     its own scope law: the cross-market fits (composite parts, the flow trio,
     the by-year replay) render on the all view only — a scoped market must
     never print a global fit dressed as its own. */
  const more: [string, React.ReactNode][] = [
    ['verified', <VerifiedMovers key="verified" marketData={marketData} scope={activeKey} />],
    ...(marketData ? [
      ['season', <SeasonalityStrip key="season" marketData={marketData} scope={activeKey} />] as [string, React.ReactNode],
      ['houses', (
        <div key="houses" className="an-grid" data-wide={all ? '' : undefined}>
          <LabFiguresP.Velocity lots={allLots} scope={activeKey} />
          <HouseMatrix marketData={marketData} scope={activeKey} />
        </div>
      )] as [string, React.ReactNode],
    ] : []),
    ...(all ? [['parts', <LabFiguresP.Composite key="parts" marketData={marketData} />] as [string, React.ReactNode]] : []),
    ...(all && marketData ? [['flow', (
      <div key="flow" className="ray-lf-grid3">
        <LabFiguresP.CloseCurve marketData={marketData} />
        <LabFiguresP.Funnel backtest={backtest} />
        <LabFiguresP.Venue marketData={marketData} />
      </div>
    )] as [string, React.ReactNode]] : []),
    ['repeat', <LabFiguresP.Repeat key="repeat" marketData={marketData} scope={activeKey} />],
    ...(backtest && (all || activeKey === 'sports') ? [['grade', <GradeLadderPanel key="grade" marketData={marketData} />] as [string, React.ReactNode]] : []),
    ...(backtest && all ? [['byyear', <div key="byyear" className="ray-rby-host"><RecordByYear backtest={backtest} /></div>] as [string, React.ReactNode]] : []),
  ];

  return (
    <div className="terminal-shell an-page" style={{
      minHeight: '100vh',
      fontFamily: 'var(--font-sans), sans-serif',
    }}>
      <DeskStyles />
      <ArtistNav activeSlug="analytics" savedCount={savedIds.length} upcomingCounts={upcomingCounts} lastCrawl={lastCrawl ? formatDate(lastCrawl) : undefined} />

      <section className="rail an-top">
        <header className="an-head">
          <h1 className="lx-h1 an-h1">{all ? 'Every market' : where}, in numbers</h1>
          <p className="an-head-sub">
            Read {formatDate(lastCrawl || meta.lastCrawl)} · {bookHouses} houses
          </p>
        </header>

        {/* the market switch sets the scope of every figure under it */}
        <div className="an-hero-switch"><MarketSwitch compact /></div>

        {/* the four key figures. Cells always render (a quiet bar before the data
            lands) so the block never reflows. ONE short basis line each; the
            full basis is the cell's title and sits under "How this is measured". */}
        <dl className="an-kpis" data-n={kpiN}>
          {/* THE LEAD: the record (lib/record-lead — /value's dial figure and
              label, the same scope). Until backtest lands it abstains with a
              quiet bar, never a made-up %. */}
          {showRecord && <div className="an-kpi" title={recPts
            ? `The edge ${recPts.ham ? 'at the hammer' : 'all-in'}: flagged lots ${fmtSignedPct(recPts.f)} against unflagged lots ${fmtSignedPct(recPts.u)}, median vs estimate · n ${recordLeadNow!.n.toLocaleString()}`
            : recordLeadNow ? recordLeadNow.sub : undefined}>
            <dt><Link href="/receipts" className="an-kpi-a">{recordLeadNow?.scope ? `The ${whereLc} record` : cov.partial && cov.markets && recordLeadNow ? `The ${cov.markets.replace(/ \+ /g, ' and ')} record` : 'The record'}</Link></dt>
            {recPts ? (
              <dd className={`an-kpi-v ${recPts.edge > 0 ? 'is-good' : recPts.edge < 0 ? 'is-bad' : ''}`}>{ptsText(recPts.edge)}</dd>
            ) : recordLeadNow ? (
              <dd className={`an-kpi-v ${recordLeadNow.pct >= 0 ? 'is-good' : 'is-bad'}`}>{fmtSignedPct(recordLeadNow.pct)}</dd>
            ) : (
              <dd className="an-kpi-v"><span className="an-kpi-wait" aria-hidden /></dd>
            )}
            <dd className="an-kpi-s">
              {recPts
                ? parts(`${recPts.ham ? 'at the hammer' : 'all-in'} · n ${recordLeadNow!.n.toLocaleString()}`)
                : recordLeadNow
                ? parts(`${recordLeadNow.basis === 'hammer' ? 'hammer' : 'all-in'} vs est. · n ${recordLeadNow.n.toLocaleString()}`)
                : 'flagged calls, replayed'}
            </dd>
          </div>}
          <div className="an-kpi" title={`Lots on the book · ${whereLc}`}>
            <dt><Link href={all ? '/?tab=all#on-the-block' : `/${activeKey}?tab=all#on-the-block`} className="an-kpi-a">Lots on the book</Link></dt>
            <dd className="an-kpi-v">{all ? bookLots.toLocaleString() : scopedLots ? scopedLots.toLocaleString() : <span className="an-kpi-wait" aria-hidden />}</dd>
            <dd className="an-kpi-s">
              {all
                ? `${bookSold.toLocaleString()} sold`
                : `of ${bookLots.toLocaleString()} in all`}
            </dd>
          </div>
          {showSubs && <div className="an-kpi" title={all ? 'Sub-markets tracked: taxonomy splits and maker reads, every vertical' : `Sub-markets tracked: taxonomy splits in ${whereLc}`}>
            <dt><Link href={all ? '/sub' : `/sub?m=${activeKey}`} className="an-kpi-a">Sub-markets tracked</Link></dt>
            <dd className="an-kpi-v">{drillCount || <span className="an-kpi-wait" aria-hidden />}</dd>
            <dd className="an-kpi-s">{all ? 'splits and maker reads' : `splits in ${whereLc}`}</dd>
          </div>}
          <div className="an-kpi" title={`${all ? 'Names' : rosterNoun(activeKey)} ranked · ${whereLc}`}>
            <dt><Link href={all ? '/makers' : `/makers/m/${activeKey}`} className="an-kpi-a">{all ? 'Names ranked' : `${rosterNoun(activeKey).replace(/^./, c => c.toUpperCase())} ranked`}</Link></dt>
            <dd className="an-kpi-v">{Object.keys(marketStats).length || <span className="an-kpi-wait" aria-hidden />}</dd>
            <dd className="an-kpi-s">{all ? parts(ROSTER_PHRASE) : `the ${whereLc} roster`}</dd>
          </div>
        </dl>

        <div className="an-hero-acts">
          <Link href="/receipts" className="an-link">See every call in the record <span aria-hidden>→</span></Link>
          <DeskNote market={activeKey} />
        </div>
      </section>

      {/* ── THE DASHBOARD — four charts and the ledger, from phase-1 data ── */}
      <RayEntrance animate={!fromCache}>
        <section className="rail an-dash">
          {marketData ? (
            <>
              <IndexLab marketData={marketData} scope={activeKey} />
              <div className="an-two">
                <MarketCockpit marketData={marketData} scope={activeKey} />
                {backtest ? <CalibrationCurve backtest={backtest} scope={activeKey} /> : null}
              </div>
              <LongHorizon marketData={marketData} scope={activeKey} />
              <SubMarketDrills marketData={marketData} scope={activeKey} />
            </>
          ) : !loading ? (
            // the book answered without its market file: say so, with a way to try again
            <div className="an-card an-fail" role="alert">
              <h2 className="an-card-h">The market figures didn&rsquo;t load</h2>
              <p className="an-card-says">The charts on this page read one file, and it did not arrive. Check your connection and try again.</p>
              <div className="an-fail-acts">
                <button type="button" className="lx-pill lx-pill--ink" onClick={() => window.location.reload()}>Try again</button>
                <Link href="/receipts" className="lx-pill">Open the record</Link>
              </div>
            </div>
          ) : (
            <>
              {/* the dashboard's own shape (the heights of the cards that land), so nothing below jumps */}
              <div className="an-card an-skel an-skel--lead" aria-hidden />
              <div className="an-two">
                <div className="an-card an-skel an-skel--half" aria-hidden />
                <div className="an-card an-skel an-skel--half" aria-hidden />
              </div>
              <div className="an-card an-skel an-skel--long" aria-hidden />
              <div className="an-card an-skel an-skel--ledger" aria-hidden />
            </>
          )}
        </section>
      </RayEntrance>

      {/* ── everything else: closed until asked for ── */}
      <section className="an-folds">
        <Fold id="more-figures" title="More figures" note={all ? 'Maker moves, seasons, houses, repeat sales, the record by year' : MAKER_MARKETS.has(activeKey) ? 'Maker moves, seasons, houses, bidding' : 'Seasons, houses, bidding, repeat sales'}>
          {/* the LabFigures ruleset serves the parts, flow and repeat panels */}
          <LabFiguresP.Styles />
          <div className="an-more-stack">
            {backtest && all ? (
              <p className="an-more-lede">
                Across <b className="an-b">{backtest.flagged.n.toLocaleString()}</b> flagged
                lots replayed against history, our below-market calls went{' '}
                {backtest.flagged.hammerMedianPct != null ? (
                  <>
                    <b className={`an-b pct-data ${backtest.flagged.hammerMedianPct >= 0 ? 'is-good' : 'is-bad'}`}>
                      {fmtSignedPct(backtest.flagged.hammerMedianPct)}
                    </b>{' '}
                    hammer vs estimate
                    {backtest.unflagged.hammerMedianPct != null ? <> against {fmtSignedPct(backtest.unflagged.hammerMedianPct)} unflagged</> : null}
                    {' '}(all-in {fmtSignedPct(backtest.flagged.medianPerfPct)} against {fmtSignedPct(backtest.unflagged.medianPerfPct)}) with{' '}
                  </>
                ) : (
                  <>
                    <b className={`an-b pct-data ${backtest.flagged.medianPerfPct >= 0 ? 'is-good' : 'is-bad'}`}>
                      {fmtSignedPct(backtest.flagged.medianPerfPct)}
                    </b>{' '}
                    vs estimate all-in against {fmtSignedPct(backtest.unflagged.medianPerfPct)} unflagged with{' '}
                  </>
                )}
                <b className="an-b">{backtest.flagged.failToSellPct}%</b> failing to sell. The control is the{' '}
                {backtest.unflagged.n.toLocaleString()} unflagged lots. The edge{' '}
                {cov.years ? `holds in ${cov.nYears - cov.lost.length} of the ${cov.nYears} years with flags (${cov.years[0]}–${cov.years[1]}${cov.lost.length ? `; not ${cov.lost.map(l => l.year).join(', ')}` : ''})` : 'holds across the record'}.
              </p>
            ) : null}
            {more.map(([k, node]) => <div key={k} className="an-more-item">{node}</div>)}
          </div>
        </Fold>

        <Fold id="rankings" title="Rankings and top sales" note="Every lot on the book: totals, rankings, top sales, price spread" bare>
          <DeepPoolsBody activeKey={activeKey} mktSet={mktSet} marketStats={marketStats} />
        </Fold>

        <Fold id="methods" title="How this is measured" note="Method and base for every figure on this page">
          <div className="an-methods ray-methods">
            {recordLeadNow ? (
              <div className="ns-ledger-row">
                <span className="k">The record, today</span>
                <span className="val">{recPts
                  ? <>{ptsText(recPts.edge)} {recPts.ham ? 'at the hammer' : 'all-in'}: flagged lots {fmtSignedPct(recPts.f)} against unflagged lots {fmtSignedPct(recPts.u)}, the median vs the estimate · {recordLeadNow.sub}.</>
                  : <>{fmtSignedPct(recordLeadNow.pct)} · {recordLeadNow.sub}.</>}</span>
              </div>
            ) : null}
            <div className="ns-ledger-row">
              <span className="k">Price movement</span>
              <span className="val">hedonic log-price regression per market (reference/form/size/house controls,
                IRLS-weighted, quarterly time coefficients) and same-object repeat-sale fits where pairs allow; both
                abstain below density, dominance and CI gates, and a ±plausibility ceiling drops implied compound moves
                the controls cannot defend.</span>
            </div>
            <div className="ns-ledger-row">
              <span className="k">The record</span>
              <span className="val">every flag replayed against realized results at both hammer and all-in bases — never backfilled. <Link href="/receipts" className="an-m-a">Open the record</Link></span>
            </div>
            <div className="ns-ledger-row">
              <span className="k">Calibration</span>
              <span className="val">beat-rates refit nightly, recency-weighted and shrunk toward the market&rsquo;s own rate where a bucket holds few calls.</span>
            </div>
            <div className="ns-ledger-row">
              <span className="k">Abstention</span>
              <span className="val">below the floors (too few sales in a cell, an interval that will not resolve the sign) the
                desk leaves the cell blank or says so in words, never a number it cannot back. Indexes publish only where their 95% interval resolves the sign.</span>
            </div>
            <div className="ns-ledger-row">
              <span className="k">Bidding reads</span>
              <span className="val">ride only a bid actually printed on an exposed book, never one inferred from an ask.</span>
            </div>
            <div className="ns-ledger-row">
              <span className="k">Figures</span>
              <span className="val">print their n and basis; suppressed cells mean the data did not clear the bar.</span>
            </div>
            <div className="ns-ledger-row">
              <span className="k">Counts</span>
              <span className="val">{bookLots.toLocaleString()} lots on the book, {bookSold.toLocaleString()} sold, across {bookHouses} houses;
                sub-markets are taxonomy splits and maker reads; names ranked are {ROSTER_PHRASE}.</span>
            </div>
            <div className="ns-ledger-row">
              <span className="k">Data</span>
              <span className="val">public auction results across {bookHouses} houses. <Link href="/about" className="an-m-a">How lectr works</Link></span>
            </div>
          </div>
        </Fold>
      </section>
      <Colophon record={null} />
    </div>
  );
}

function DeepPoolsBody(props: {
  activeKey: Market;
  mktSet: Set<string>;
  marketStats: Record<string, MarketStats>;
}) {
  // sports/science aggregate over the Goldin sold-archive — ONLY those
  // markets may mount useSoldArchive (its mount triggers the phase-3 fetch)
  const isArchiveMarket = props.activeKey === 'sports' || props.activeKey === 'science';
  return isArchiveMarket ? <ArchivePoolsBody {...props} /> : <PlainPoolsBody {...props} />;
}

function PlainPoolsBody({ activeKey, mktSet, marketStats }: {
  activeKey: Market;
  mktSet: Set<string>;
  marketStats: Record<string, MarketStats>;
}) {
  // mounting THIS component triggers phase 2
  const { allLots, fullLoaded, fullError, fromCache, market: marketData } = useFullLots();
  const marketLots = useMemo(() => allLots.filter(l => mktSet.has(l.artist)), [allLots, mktSet]);
  if (fullError) return <PoolsError />;
  if (!fullLoaded) return <div className="rail" style={{ paddingTop: 14, paddingBottom: 40 }}><RayLoading shape="band" /></div>;
  return <PoolsGrid activeKey={activeKey} marketLots={marketLots} marketStats={marketStats} marketData={marketData} fromCache={fromCache} />;
}

function ArchivePoolsBody({ activeKey, mktSet, marketStats }: {
  activeKey: Market;
  mktSet: Set<string>;
  marketStats: Record<string, MarketStats>;
}) {
  const { fullLoaded, fullError, fromCache, market: marketData } = useFullLots();
  const { allLotsWithArchive, archiveLoaded, archiveError } = useSoldArchive();
  const marketLots = useMemo(() => allLotsWithArchive.filter(l => mktSet.has(l.artist)), [allLotsWithArchive, mktSet]);
  const ready = fullLoaded && archiveLoaded;
  const errored = fullError || archiveError;
  if (errored) return <PoolsError />;
  if (!ready) return <div className="rail" style={{ paddingTop: 14, paddingBottom: 40 }}><RayLoading shape="band" /></div>;
  return <PoolsGrid activeKey={activeKey} marketLots={marketLots} marketStats={marketStats} marketData={marketData} fromCache={fromCache} />;
}

function PoolsError() {
  return (
    <div style={{ padding: '60px 24px 100px', textAlign: 'center' }}>
      <p style={{ fontSize: 14, color: 'var(--color-text-muted)', marginBottom: 20 }}>
        The sold archive didn&rsquo;t load. Check your connection and try again.
      </p>
      <button type="button" className="lx-pill lx-pill--ink" onClick={() => { retryFullLoad(); retryArchiveLoad(); }}>
        Retry
      </button>
    </div>
  );
}

function PoolsGrid({ activeKey, marketLots, marketStats, marketData, fromCache }: {
  activeKey: Market;
  marketLots: import('../types').AuctionLot[];
  marketStats: Record<string, MarketStats>;
  marketData: import('../hooks/useRayData').MarketData | null;
  fromCache: boolean;
}) {
  const marketSeries = marketData?.markets?.[activeKey] || null;
  const nodes = [
    <PortfolioHeader key="header" statsByArtist={marketStats} allLots={marketLots} />,
    <ArtistRankingsTable key="rank" statsByArtist={marketStats} allLots={marketLots} market={activeKey} />,
    <TopSales key="top" allLots={marketLots} market={activeKey} series={marketSeries} />,
    <Distributions key="dist" allLots={marketLots} statsByArtist={marketStats} market={activeKey} series={marketSeries} />,
  ];
  return (
    <RayEntrance animate={!fromCache}>
      {nodes.map((node, i) => (
        <div key={node.key} className="ray-enter" style={{ '--enter-delay': `${Math.min(i, 3) * 90}ms` } as React.CSSProperties}>
          {node}
        </div>
      ))}
    </RayEntrance>
  );
}
