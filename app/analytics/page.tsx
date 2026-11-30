'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { MARKETS, marketArtists, rosterNoun, ROSTER_PHRASE } from '../constants';
import type { Market } from '../constants';
import type { MarketStats } from '../types';
import { useMarket } from '../lib/market';
import { countSubMarkets } from '../lib/submarkets';
import MarketSwitch from '../components/MarketSwitch';
import { useRayData, useFullLots, useSoldArchive, retryArchiveLoad, retryFullLoad } from '../hooks/useRayData';
import { useSavedLots } from '../hooks/useSavedLots';
import ArtistNav from '../components/ArtistNav';
import { formatDate, getUpcomingCounts, fmtSignedPct } from '../utils';
import Masthead from '../components/Masthead';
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
import { CellGrid, FigureCell, FigGate, FigCalib, FigTape } from '../components/cells';
import PortfolioHeader from '../components/analytics/PortfolioHeader';
import ArtistRankingsTable from '../components/analytics/ArtistRankingsTable';
import TopSales from '../components/analytics/TopSales';
import { Colophon } from '../components/Terminal';
import { SecHead, DeskStyles, marketName, marketNameLc } from '../components/analytics/parts';
import { recordLead, recordScope, recordCoverage, RECORD_MIN_N } from '../lib/record-lead';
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

export default function AnalyticsPage() {
  // EAGER tier only — useRayData does NOT trigger the 12MB phase-2 pull.
  const { allLots, statsByArtist, lastCrawl, fromCache, market: marketData, backtest, totalLots, totalSold, sources } = useRayData();
  // fetched meta.json wins; the build-time import is a first-paint fallback
  // only (build-time counts go stale between deploys; the crawl is nightly)
  const bookLots = totalLots ?? meta.totalLots;
  const bookSold = totalSold ?? meta.totalSold;
  const bookHouses = sources.length || meta.sources.length;
  const { market } = useMarket();
  const activeKey = MARKETS.find(m => m.key === market)?.live ? market : 'all';
  // THE RECORD's one figure + label (lib/record-lead), /value's dial exactly
  const recordLeadNow = recordLead(backtest as Parameters<typeof recordLead>[0], recordScope(activeKey));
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

  const sections: [string, React.ReactNode][] = [
    ['lab', <IndexLab key="lab" marketData={marketData} scope={activeKey} />],
    // the composite-dispersion exhibit rides beside the laboratory: the pooled
    // fit against its vertical parts is a cross-market read, so it renders on
    // the all view only (the flow trio's law — a scoped market must never
    // print a global fit dressed as its own)
    ...(activeKey === 'all'
      ? [['parts', <LabFiguresP.Composite key="parts" marketData={marketData} />] as [string, React.ReactNode]]
      : []),
    // ONE LEDGER (Nov 30 2026): the relative-strength board, the long-horizon
    // legend and "the full book" were the same rows three times. The ledger
    // prints each sub-market once, with the long-view chart of the same rows
    // set above the table.
    ['book', (
      <SubMarketDrills
        key="book"
        marketData={marketData}
        scope={activeKey}
        figure={<LongHorizon marketData={marketData} scope={activeKey} />}
      />
    )],
    ['verified', <VerifiedMovers key="verified" marketData={marketData} scope={activeKey} />],
    ...(marketData ? [['micro', (
      <section key="micro">
        <SecHead
          kicker={`${where} · liquidity`}
          title="How the market trades"
          note="How much of what is offered sells, how much sells each quarter, which months and which houses run above their estimates."
        />
        <div className="an-cards">
          <MarketCockpit marketData={marketData} scope={activeKey} />
          <SeasonalityStrip marketData={marketData} scope={activeKey} />
          {/* bid velocity filters to the scoped market's lots (a measured
              subset, never a global fit re-labelled) and abstains below n=20;
              beside it, the house calibration. A card alone takes the row. */}
          <div className="an-grid" data-wide={activeKey === 'all' ? '' : undefined}>
            <LabFiguresP.Velocity lots={allLots} scope={activeKey} />
            <HouseMatrix marketData={marketData} scope={activeKey} />
          </div>
        </div>
      </section>
    )] as [string, React.ReactNode]] : []),
    // the flow trio are CROSS-MARKET fits (bid histories, conformal bands,
    // venue factors) — they render on the all view only; a scoped market
    // must never print a global fit dressed as its own
    ...(activeKey === 'all' && marketData ? [['flow', (
      <section key="flow">
        <SecHead
          kicker="Every market · inside the engine"
          title="Bids, ranges and rooms"
          note="Three fits the engine uses on every lot: how bids grow before a close, how wide a value range is, and what each house&rsquo;s room adds."
        />
        <div className="ray-lf-grid3">
          <LabFiguresP.CloseCurve marketData={marketData} />
          <LabFiguresP.Funnel backtest={backtest} />
          <LabFiguresP.Venue marketData={marketData} />
        </div>
      </section>
    )] as [string, React.ReactNode]] : []),
    ['repeat', <LabFiguresP.Repeat key="repeat" marketData={marketData} scope={activeKey} />],
    ...(backtest ? [['engine', (
      <section key="engine">
        <SecHead
          kicker={`${activeKey === 'all' ? 'Every market' : where} · the engine, tested`}
          title="The engine&rsquo;s record"
          note="A point-in-time replay of the live engine against what lots then sold for, on both the hammer and the all-in price."
        />
        <div className="an-stack">
          {activeKey === 'all' && (
            <p className="lx-lede" style={{ maxWidth: '78ch' }}>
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
              {(() => { const c = recordCoverage(backtest as Parameters<typeof recordCoverage>[0]); return c.years ? `holds in ${c.nYears - c.lost.length} of the ${c.nYears} years with flags (${c.years[0]}–${c.years[1]}${c.lost.length ? `; not ${c.lost.map(l => l.year).join(', ')}` : ''})` : 'holds across the record'; })()}.
              Indexes publish only where their 95% interval resolves the sign; everything else abstains, and the abstentions are printed.
            </p>
          )}
          {(activeKey === 'all' || activeKey === 'sports') && <GradeLadderPanel marketData={marketData} />}
          <CalibrationCurve backtest={backtest} scope={activeKey} />
          {/* the by-year replay — flagged against unflagged, year by year */}
          {activeKey === 'all' && <div className="ray-rby-host"><RecordByYear backtest={backtest} /></div>}
        </div>
      </section>
    )] as [string, React.ReactNode]] : []),
  ];

  return (
    <div className="terminal-shell" style={{
      minHeight: '100vh',
      fontFamily: 'var(--font-sans), sans-serif',
    }}>
      <DeskStyles />
      <style dangerouslySetInnerHTML={{ __html: `
        /* the hero: the market switch, then ONE row of stats, every label
           naming the market it counts. Cells always render (a dash before
           phase-1 lands) so the row never reflows (CLS). */
        .an-hero-switch { margin-top: var(--s-5); }
        .an-hero-stats { margin-top: var(--s-5); grid-template-columns: minmax(0, 1.5fr) repeat(3, minmax(0, 1fr)); padding-bottom: var(--s-5); border-bottom: 1px solid var(--lx-line); }
        .an-hero-stats .lx-stat { min-height: 96px; }
        .an-hero-acts { display: flex; align-items: center; gap: var(--s-3) var(--s-5); flex-wrap: wrap; margin-top: var(--s-5); }
        .an-b { font-weight: 500; color: var(--lx-ink); font-variant-numeric: tabular-nums; }
        .an-b.is-good { color: var(--lx-good); }
        .an-b.is-bad { color: var(--lx-bad); }
        .an-cards { display: flex; flex-direction: column; gap: var(--s-4); }
        .an-cards > * { min-width: 0; }
        .an-grid[data-wide] > * { grid-column: 1 / -1; }
        .an-grid:empty { display: none; }
        /* the methods colophon as a dotted spec ledger (north-star grammar) */
        .ray-methods { max-width: 860px; padding-bottom: var(--s-2); }
        .ray-methods .ns-ledger-row { align-items: baseline; }
        .ray-methods .ns-ledger-row .k { flex: 0 0 132px; font-size: var(--t-ui); color: var(--lx-ink-3); }
        .ray-methods .ns-ledger-row .val { flex: 1; font-size: var(--t-ui); line-height: 1.6; color: var(--lx-ink-2); }
        /* a room whose instrument abstained (rendered null) must not print
           a stray plate rule — an empty plate erases itself. (Kept as its
           own rule: a selector list sharing :has would drop :empty too on
           engines without :has.) */
        .ns-plate:empty { border-top: none; padding-top: 0 !important; }
        .ns-plate:empty::before, .ns-plate:empty::after { display: none; }
        /* RecordByYear ships as a .rail section for /value — hosted inside
           the engine cell (already inside a rail) it must not double-gutter */
        .ray-rby-host .rail { padding-inline: 0; max-width: none; padding-top: 0 !important; }
        @media (max-width: 900px) { .an-hero-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); } .an-hero-stats .lx-stat--lead { grid-column: 1 / -1; } }
        @media (max-width: 640px) { .an-hero-stats .lx-stat { min-height: 0; } .ray-methods .ns-ledger-row { flex-direction: column; gap: 2px; } .ray-methods .ns-ledger-row .k { flex: none; } }
      ` }} />
      <ArtistNav activeSlug="analytics" savedCount={savedIds.length} upcomingCounts={upcomingCounts} lastCrawl={lastCrawl ? formatDate(lastCrawl) : undefined} />

      <section className="rail" style={{ paddingTop: 28 }}>
        <Masthead
          kicker="The research desk"
          serial={lastCrawl || meta.lastCrawl}
          title={activeKey === 'all' ? <>Every market, read as one book.</> : <>{where}, read as one book.</>}
          sub={<>Price indexes, sub-markets, liquidity and the engine&rsquo;s own record
            {lastCrawl ? <>, read {formatDate(lastCrawl)}</> : null}.</>}
        />

        {/* the market switch sits ABOVE the stat row: it sets the scope of
            every figure under it, and each label below names that scope */}
        <div className="an-hero-switch"><MarketSwitch compact /></div>

        <dl className="lx-stats an-hero-stats">
          {/* THE LEAD: the record (lib/record-lead — /value's dial figure and
              label, the same scope). Always rendered: until backtest lands it
              abstains with an ink dash, never a made-up %. */}
          <div className="lx-stat lx-stat--lead">
            <dt className="lx-stat-k">The record · {whereLc}</dt>
            {recordLeadNow ? (
              <dd className={`lx-stat-v ${recordLeadNow.pct >= 0 ? 'is-good' : 'is-bad'}`} style={{ margin: 0 }}>
                {fmtSignedPct(recordLeadNow.pct)}
              </dd>
            ) : (
              <dd className="lx-stat-v" style={{ margin: 0 }}>&mdash;</dd>
            )}
            <dd className="lx-stat-s" style={{ margin: 0 }}>
              {recordLeadNow
                ? recordLeadNow.sub
                : !backtest
                  ? 'flagged calls, replayed'
                  : activeKey === 'all'
                    ? `n ${backtest.flagged.n.toLocaleString()} · publishes at ${RECORD_MIN_N}`
                    : `no flagged ${whereLc} calls replayed yet`}
            </dd>
          </div>
          <div className="lx-stat">
            <dt className="lx-stat-k">Lots on the book · {whereLc}</dt>
            <dd className="lx-stat-v" style={{ margin: 0 }}>{activeKey === 'all' ? bookLots.toLocaleString() : scopedLots ? scopedLots.toLocaleString() : '—'}</dd>
            <dd className="lx-stat-s" style={{ margin: 0 }}>
              {activeKey === 'all'
                ? `${bookSold.toLocaleString()} sold · ${bookHouses} houses`
                : `of ${bookLots.toLocaleString()} across every market`}
            </dd>
          </div>
          <div className="lx-stat">
            <dt className="lx-stat-k">Sub-markets tracked · {whereLc}</dt>
            <dd className="lx-stat-v" style={{ margin: 0 }}>{drillCount || '—'}</dd>
            <dd className="lx-stat-s" style={{ margin: 0 }}>{activeKey === 'all' ? 'taxonomy splits and maker reads, every vertical' : `taxonomy splits in ${whereLc}`}</dd>
          </div>
          <div className="lx-stat">
            <dt className="lx-stat-k">{activeKey === 'all' ? 'Names ranked' : `${rosterNoun(activeKey).replace(/^./, c => c.toUpperCase())} ranked`} · {whereLc}</dt>
            <dd className="lx-stat-v" style={{ margin: 0 }}>{Object.keys(marketStats).length || '—'}</dd>
            <dd className="lx-stat-s" style={{ margin: 0 }}>{activeKey === 'all' ? ROSTER_PHRASE : `the ${whereLc} roster`}</dd>
          </div>
        </dl>

        <div className="an-hero-acts">
          <Link href="/receipts" className="lx-pill lx-pill--ink">See every call in the record</Link>
          <DeskNote market={activeKey} />
        </div>
      </section>

      {/* ── THE EAGER DESK — paints from phase-1, no corpus wait ──
          The wrapper reserves well over a viewport: before market.json lands
          most panels render nothing, which used to pull the deep-pools kicker
          and the colophon into the first viewport and then shove them ~5
          screens down (the site's worst CLS, 0.53–0.65). The settled desk is
          far taller than the reservation, so it never adds whitespace. */}
      <div style={{ minHeight: '160vh' }}>
        {/* the LabFigures ruleset serves the parts, flow and repeat rooms —
            mounted once here so no plate has to host a bare <style> */}
        <LabFiguresP.Styles />
        <RayEntrance animate={!fromCache}>
          {sections.map(([k, node], i) => (
            <div key={k} className="rail ray-enter an-room" style={{ '--enter-delay': `${Math.min(i, 3) * 90}ms` } as React.CSSProperties}>
              {/* the registration frame: each room is a plate — top rule with
                  crop-mark dots landing on the rail's edges */}
              <div className="ns-plate">
                {node}
              </div>
            </div>
          ))}
        </RayEntrance>
      </div>

      {/* ── DEEP POOLS — corpus-scale panels, mounted on approach ── */}
      <DeepPools activeKey={activeKey} mktSet={mktSet} marketStats={marketStats} />

      {/* HONESTY, BUILT IN — the doctrine room: the ElevenLabs "Safety,
          built in" grammar drawn for OUR laws. Three of the engine's real
          gates as patent-figure cells; every claim below matches measured
          behavior elsewhere on this page. */}
      <section className="rail an-room">
        <div className="ns-plate">
          <SecHead
            kicker="The doctrine"
            title="Honesty, built in"
            note="Every figure on this desk names its method and base. Where the data cannot clear its own bar, the desk abstains, and the abstention is printed. Three of the gates, drawn."
          />
          <CellGrid min={260}>
            <FigureCell
              figure={<FigGate />}
              label="The abstention"
              body={<>Below the floors — too few sales in a cell, a confidence interval that will not
                resolve the sign — the engine prints a dash rather than dress up a number it
                cannot back. Suppressed cells are the method working.</>}
            />
            <FigureCell
              figure={<FigCalib />}
              label="The calibration"
              body={<>What a flag is worth is refit from every nightly replay, recency-weighted and
                shrunk toward the market&rsquo;s own rate where a bucket holds few calls.</>}
            />
            <FigureCell
              figure={<FigTape />}
              label="The printed-bid gate"
              body={<>A bidding read rides only a bid that was actually printed on an exposed book —
                never inferred from an ask. Where a house shows no live bidding, the desk prints
                the ask and says so.</>}
            />
          </CellGrid>
        </div>
      </section>

      {/* THE METHODS — the lab colophon: how every figure on this page is
          made, set as a dotted spec ledger (north-star grammar) */}
      <section className="rail an-room ray-methods">
        <div className="ns-plate">
          <SecHead title="Methods" note="How every figure on this page is made." />
          <div>
            <div className="ns-ledger-row">
              <span className="k">Price movement</span>
              <span className="val">hedonic log-price regression per market (reference/form/size/house controls,
                IRLS-weighted, quarterly time coefficients) and same-object repeat-sale fits where pairs allow; both
                abstain below density, dominance and CI gates, and a ±plausibility ceiling drops implied compound moves
                the controls cannot defend.</span>
            </div>
            <div className="ns-ledger-row">
              <span className="k">The record</span>
              <span className="val">every flag replayed against realized results at both hammer and all-in bases — never backfilled.</span>
            </div>
            <div className="ns-ledger-row">
              <span className="k">Calibration</span>
              <span className="val">beat-rates refit nightly, recency-weighted and shrunk.</span>
            </div>
            <div className="ns-ledger-row">
              <span className="k">Figures</span>
              <span className="val">print their n and basis; suppressed cells mean the data did not clear the bar.</span>
            </div>
            <div className="ns-ledger-row">
              <span className="k">Data</span>
              <span className="val">public auction results across {bookHouses} houses.</span>
            </div>
          </div>
        </div>
      </section>
      <Colophon record={null} />
    </div>
  );
}

/* Mounts the phase-2 (and, for sports/science, phase-3) corpus panels only
   when the reader nears them — the desk above never waits on the 12MB pull. */
function DeepPools({ activeKey, mktSet, marketStats }: {
  activeKey: Market;
  mktSet: Set<string>;
  marketStats: Record<string, MarketStats>;
}) {
  const [armed, setArmed] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || armed) return;
    const io = new IntersectionObserver(es => {
      if (es.some(e => e.isIntersecting)) { setArmed(true); io.disconnect(); }
    }, { rootMargin: '900px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [armed]);

  return (
    <div ref={ref} data-pools style={{ minHeight: POOLS_HOLD }}>
      <div className="rail an-room">
        <div className="ns-plate">
          <SecHead
            kicker="Every lot on the book"
            title="The deep pools"
            note="The panels that need every lot: the book&rsquo;s totals, the rankings, the top sales and how the market splits. They load as you reach them."
          />
        </div>
      </div>
      {armed ? <DeepPoolsBody activeKey={activeKey} mktSet={mktSet} marketStats={marketStats} /> : (
        <div className="rail" style={{ paddingTop: 14, paddingBottom: 40 }}>
          <div style={{ height: 260, borderRadius: 16, background: 'var(--color-surface)', opacity: 0.45 }} aria-hidden />
        </div>
      )}
    </div>
  );
}

// CLS: the pools grid lands ~1,740-2,520px tall once the corpus streams in; the
// placeholder used to hold 260-400px, so a reader scrolled to the methods /
// footer watched them get shoved down (0.53 on /analytics). Hold the grid's
// settled height while it loads.
const POOLS_HOLD = 'clamp(1740px, 175vw, 2520px)'; // measured settled: 2,518px @1440 · ~1,740px @390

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
  if (!fullLoaded) return <div className="rail" style={{ paddingTop: 14, paddingBottom: 40 }}><RayLoading /></div>;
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
  if (!ready) return <div className="rail" style={{ paddingTop: 14, paddingBottom: 40 }}><RayLoading /></div>;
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
