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
import { ARTIST_LABEL, ARTIST_MARKET, MAKER_MARKETS, MARKETS, type Market } from '../constants';
import { subCatLabel } from '../lib/subcat-labels';
import { lotInDrill } from '../lib/submarkets';
import { makerHref } from '../lib/entity/retired';
import { playerHrefOf } from '../lib/entity/aliases';
import { setTrail } from '../lib/lot-trail';
import { MARKET_PATH } from '../lib/market';
import FollowButton from '../components/FollowButton';
import MarketIcon from '../components/MarketIcon';
import { usePersisted, useReturnScroll } from '../components/analytics/return-state';
import { usePhone } from '../components/analytics/parts';
import { closeDayOf, craftTitle, formatPrice, formatDate, getUpcomingCounts, httpsImg, isOnBlock, localToday, sizedImg } from '../utils';
import { withoutPastClose } from '../components/entity/open-now';
import { callWords } from '../lib/call-figures';
import { signedPct, dirOf } from '../components/SubMarketDirectory';
import { SectionHead, How } from '../components/entity/modules';
import '../northstar-pages.css';
import './sub-index.css';

/** live lots a page shows before "Show more", and how many each tap adds */
const LIVE_FIRST = 6;
const LIVE_STEP = 24;
/** names and neighbours shown before "Show all" */
const CHIPS_FIRST = 8;

/** a title cut at a word (never mid-word) with an ellipsis; the two-line clamp is only the fallback */
const clipWords = (t: string, max: number): string =>
  t.length <= max ? t : `${t.slice(0, max).replace(/\s+\S*$/, '').replace(/[\s,;:·|(-]+$/, '')}…`;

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

interface SubChart { points: ChartPoint[]; unit: ChartUnit; head: string; title: string; say: string; nNoun: string; settledTo?: string }
/** "2026 Q2" as a quarter count, so two periods can be told N years apart */
const quarterNo = (period: string): number => { const m = /^(\d{4})\D+(\d)/.exec(period); return m ? Number(m[1]) * 4 + Number(m[2]) - 1 : NaN; };
const sumN = (pts: ChartPoint[]) => pts.reduce((t, p) => t + (p.n || 0), 0);

/** Pick the strongest honest series for the chart.
    index → Δ% (rebased level); demand → measured % over estimate;
    hist → yearly typical $; vol → sold counts.
    Returns null when no series has four readings. */
function pickChart(row: DrillRow): SubChart | null {
  if (row.readType === 'index' && row.indexSeries && row.indexSeries.length >= 4) {
    // THE HEADLINE'S OWN WINDOW. The card prints the fitted move over "5Y",
    // ending on the last quarter the build trusts to end a read on — which is
    // often NOT the series' last quarter (the quarter in progress, or a thin
    // one, trails it). Rebased blindly to "the last 21 readings" the Daytona
    // line ended at +114% under a "+67%" card. So: find the two readings,
    // exactly the horizon apart on the calendar, whose ratio IS the headline;
    // the line is a change from that start, rests on that end, and every later
    // quarter is drawn as not final.
    const yrs = parseInt(row.index?.horizon ?? '', 10) || 0;
    const quarterly = /Q\d/i.test(row.indexSeries[0]?.period ?? '');
    const ser = row.indexSeries;
    // THE BUILD NAMES THE WINDOW (index.from / index.to): cut the line to exactly those periods, so it starts at the
    // headline's start and ends ON the figure the header prints — nothing after it is drawn
    if (row.index?.from && row.index.to) {
      const a = ser.findIndex(p => p.period === row.index!.from), b = ser.findIndex(p => p.period === row.index!.to);
      if (a >= 0 && b - a >= 3 && ser[a].value > 0) {
        const src = ser.slice(a, b + 1);
        const points = rebaseToDelta(src);
        return {
          points, unit: 'pct', nNoun: 'matched pairs', head: 'How it has moved',
          title: `verified index, ${src[0].period} to ${ser[b].period}`,
          say: `The price level of the same items sold twice, as a change from ${src[0].period} to ${ser[b].period}, the window the headline ${row.index.horizon} figure is read over: ${points.length} readings on ${sumN(points).toLocaleString()} matched pairs.`,
        };
      }
    }
    let from = -1, to = -1;
    if (yrs > 0 && quarterly && row.index) {
      const want = 1 + row.index.changePct / 100;
      for (let e = ser.length - 1; e >= 1 && to < 0; e--) {
        const s0 = ser.findIndex(p => quarterNo(p.period) === quarterNo(ser[e].period) - yrs * 4);
        if (s0 >= 0 && ser[s0].value > 0 && Math.abs(ser[e].value / ser[s0].value - want) < 0.006) { from = s0; to = e; }
      }
    }
    if (from >= 0) {
      const src = ser.slice(from);
      const points = rebaseToDelta(src);
      const lateN = ser.length - 1 - to;
      return {
        points, unit: 'pct', nNoun: 'matched pairs', head: 'How it has moved', settledTo: ser[to].period,
        title: `verified index, change since ${src[0].period}`,
        say: `The price level of the same items sold twice, as a change from ${src[0].period}. The headline ${row.index!.horizon} figure is this line at ${ser[to].period}, the last quarter with enough pairs to end a read on.${lateN > 0 ? ` The ${lateN === 1 ? 'quarter' : `${lateN} quarters`} after it (hollow dots) ${lateN === 1 ? 'is' : 'are'} still filling in and can move.` : ''} ${points.length} readings on ${sumN(points).toLocaleString()} matched pairs.`,
      };
    }
    // no pair of readings reproduces the headline: the line keeps its own
    // start, and says outright that it is not the headline's window
    const per = quarterly ? 4 : 1;
    const span = yrs * per;
    const src = span > 0 && ser.length > span + 1 ? ser.slice(-(span + 1)) : ser;
    const points = rebaseToDelta(src);
    return {
      points, unit: 'pct', nNoun: 'matched pairs', head: 'How it has moved',
      title: `index readings, change since ${src[0].period}`,
      say: `The price level of the same items sold twice, as a change from ${src[0].period}: ${points.length} readings on ${sumN(points).toLocaleString()} matched pairs. The headline${row.index ? ` ${row.index.horizon}` : ''} figure is fitted over its own window and need not equal this line's last point.`,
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

/** Fewer than four readings is not a line: it is one sentence. */
function thinSeries(row: DrillRow): { head: string; say: string } | null {
  const hist = row.histSeries ?? [];
  const vol = row.volSeries ?? [];
  if (hist.length >= 1 && hist.length < 4) {
    const z = hist[hist.length - 1];
    return { head: 'What it sells for', say: `Too few years of sales to draw a line yet: ${hist.length === 1 ? 'one year' : `${hist.length} years`} on file, the latest a typical ${formatPrice(z.value)} in ${z.period}.` };
  }
  if (vol.length >= 1 && vol.length < 4) {
    const total = vol.reduce((t, p) => t + (p.n || 0), 0);
    const z = vol[vol.length - 1];
    return { head: 'How much sells', say: `Too few quarters of sales to draw a line yet: ${total.toLocaleString('en-US')} ${total === 1 ? 'lot' : 'lots'} sold over ${vol.length === 1 ? 'one quarter' : `${vol.length} quarters`}, the latest in ${z.period}.` };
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
      k: 'Demand vs estimate', v: signedPct(v), tone: tone(v), s: 'realized, past year',
      how: 'Demand is the measured median realized price over the house estimate, trailing year — an observed fact, not a forecast.',
    };
  }
  return row.typicalUsd != null
    ? { k: 'Typical price', v: formatPrice(row.typicalUsd), tone: '', s: 'median sale, past 12 months', how: 'A descriptive read: the typical price (the median sale of the last 12 months) and the record, with no move claimed where the evidence can’t verify one.' }
    : { k: 'No verified read', v: '—', tone: '', s: 'nothing clears the evidence gate', how: 'No split here clears the evidence gate, so no figure is printed.' };
}

export default function SubPage({ slug }: { slug: string }) {
  const { market, allLots: bookLots, lastCrawl, totalLots, loading: bookLoading } = useRayData();
  // a lot past its close day is never counted or listed as on the block (components/entity/open-now)
  const allLots = useMemo(() => withoutPastClose(bookLots), [bookLots]);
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

  // ON THE BLOCK: this sub-market's live lots, in hammer order (the soonest first)
  const live = useMemo(() => {
    if (!row) return [];
    const today = localToday(), now = Date.now();
    return allLots
      .filter(l => isOnBlock(l, today, now) && lotInDrill(l, slug))
      .sort((a, b) => closeDayOf(a).localeCompare(closeDayOf(b)) || (b.estimateHigh || 0) - (a.estimateHigh || 0) || a.id.localeCompare(b.id));
  }, [allLots, row, slug]);
  const liveIds = useMemo(() => live.map(l => l.id), [live]);

  // WHO TRADES HERE: the makers (art, design, watches) and the players whose
  // lots are on the block in this sub-market, the busiest first
  const names = useMemo(() => {
    const by = new Map<string, { key: string; name: string; href: string; n: number }>();
    const add = (key: string, name: string, href: string, n: number) => {
      const hit = by.get(key);
      if (hit) hit.n += n; else by.set(key, { key, name, href, n });
    };
    for (const l of live) {
      if (l.playerSlug && l.playerName) add(`pl:${l.playerSlug}`, l.playerName, playerHrefOf(l.playerSlug), 1);
      else if (ARTIST_LABEL[l.artist] && MAKER_MARKETS.has(ARTIST_MARKET[l.artist])) add(`mk:${l.artist}`, ARTIST_LABEL[l.artist], makerHref(l.artist), 1);
    }
    // a watch family always has its maker, live lots or not
    if (row && ARTIST_LABEL[row.parent] && MAKER_MARKETS.has(ARTIST_MARKET[row.parent]) && !by.has(`mk:${row.parent}`)) {
      add(`mk:${row.parent}`, ARTIST_LABEL[row.parent], makerHref(row.parent), 0);
    }
    return Array.from(by.values()).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  }, [live, row]);

  // ACROSS: the same maker's / kind's other sub-markets, else the market's, the deepest first
  const sibs = useMemo(() => {
    if (!row) return { rows: [] as DrillRow[], same: false, total: 0 };
    const all = (market?.drills?.[row.vertical] || []) as DrillRow[];
    const same = all.filter(r => r.parent === row.parent && r.slug !== slug);
    const pool = same.length >= 2 ? same : all.filter(r => r.slug !== slug);
    return { rows: pool.slice().sort((a, b) => b.lots - a.lots), same: same.length >= 2, total: all.length };
  }, [market, row, slug]);

  // what the reader opened comes back with Back: how far the live list was
  // run out, the opened name and neighbour lists, and the scroll position
  // a phone row holds about 48 characters on its two lines; a wider row twice that
  const phone = usePhone();
  const titleMax = phone ? 52 : 96;
  const [liveCap, setLiveCap] = usePersisted<number>('sub:live', LIVE_FIRST);
  const [namesOpen, setNamesOpen] = usePersisted<boolean>('sub:names', false);
  const [sibsOpen, setSibsOpen] = usePersisted<boolean>('sub:sibs', false);
  useReturnScroll(!!row);

  const nav = <ArtistNav activeSlug="analytics" savedCount={savedIds.length} upcomingCounts={upcomingCounts} lastCrawl={lastCrawl ? formatDate(lastCrawl) : undefined} />;

  if (!row) {
    const loading = market === null && bookLoading;
    const failed = market === null && !bookLoading;
    // the words of the address, for the search that might find what was meant
    const wanted = (slug.split(':').pop() || '').replace(/[^a-z0-9]+/gi, ' ').trim().slice(0, 40);
    return (
      <div className="terminal-shell">
        {nav}
        {/* while market.json loads, fill the viewport so the colophon never
            paints on screen and then gets shoved down by the dossier (CLS) */}
        <div className="rail nsp-empty" style={{ minHeight: loading ? '100dvh' : undefined }}>
          {loading ? (
            // the page's own shape, quiet: the trail, the name, the two ways on, the figures
            <div className="sbp-skel" aria-busy="true" aria-label="Loading the sub-market book">
              <span className="sbp-skel-l" style={{ width: 150, height: 12 }} />
              <span className="sbp-skel-l" style={{ width: 'min(70%, 320px)', height: 30, marginTop: 14 }} />
              <span className="sbp-skel-row"><span className="sbp-skel-l" style={{ width: 130, height: 44 }} /><span className="sbp-skel-l" style={{ width: 110, height: 44 }} /></span>
              <span className="sbp-skel-plate" />
            </div>
          ) : failed ? (
            <div className="sbp-gone" role="alert">
              <h1>The sub-market book didn&rsquo;t load</h1>
              <p>This page reads one file, and it did not arrive. Check your connection and try again.</p>
              <div className="nsp-links">
                <button type="button" className="lx-pill lx-pill--ink" onClick={() => window.location.reload()}>Try again</button>
                <Link href="/" className="lx-pill">Lots on the block now</Link>
              </div>
            </div>
          ) : (
            <div className="sbp-gone">
              <h1>Not a tracked sub-market</h1>
              <p>
                {wanted ? <>Nothing is tracked under &ldquo;{wanted}&rdquo;. </> : null}
                lectr keeps a page only where a split has enough sales to read.
              </p>
              <div className="nsp-links">
                {wanted ? <Link href={`/sub?q=${encodeURIComponent(wanted)}`} className="lx-pill lx-pill--ink">Search sub-markets for {wanted}</Link> : null}
                <Link href="/sub" className={`lx-pill${wanted ? '' : ' lx-pill--ink'}`}>Every sub-market</Link>
                <Link href="/?tab=all#on-the-block" className="lx-pill">Lots on the block now</Link>
              </div>
            </div>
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
  // the crumb already names the maker: "Chronograph · Patek Philippe" heads its page as "Chronograph"
  const tailCut = parentLabel && label.toLowerCase().endsWith(` · ${parentLabel}`.toLowerCase()) ? label.slice(0, label.length - parentLabel.length - 3).trim() : '';
  const title = tailCut || label;
  const typicalInRow = row.typicalUsd != null && row.readType !== 'descriptive';
  const hasCoverage = row.estCoverage != null && row.estCoverage > 0;
  // a row with no read and no typical price leads with what IS measured (its
  // volume): never a figure cell that says "not yet"
  const hasLead = lead.v !== '—';
  const thin = chart ? null : thinSeries(row);
  const cells = 1 + (hasLead ? 1 : 0) + (typicalInRow ? 1 : 0) + (row.sellThroughPct != null ? 1 : 0);
  const vertical = row.vertical as Market;
  const marketFeed = `${MARKET_PATH[vertical] || '/'}?tab=all#on-the-block`;
  const shownLive = live.slice(0, Math.max(LIVE_FIRST, liveCap));
  const liveLeft = live.length - shownLive.length;
  const nameNoun = names.every(n => n.key.startsWith('pl:')) ? (names.length === 1 ? 'player' : 'players')
    : names.every(n => n.key.startsWith('mk:')) ? (names.length === 1 ? 'maker' : 'makers') : (names.length === 1 ? 'name' : 'names');
  const shownNames = namesOpen || names.length <= CHIPS_FIRST + 1 ? names : names.slice(0, CHIPS_FIRST);
  const shownSibs = sibsOpen || sibs.rows.length <= CHIPS_FIRST + 1 ? sibs.rows : sibs.rows.slice(0, CHIPS_FIRST);
  const sibName = (r: DrillRow): string => {
    const tail = parentLabel ? ` · ${parentLabel}`.toLowerCase() : '';
    return tail && sibs.same && r.label.toLowerCase().endsWith(tail) ? r.label.slice(0, r.label.length - tail.length).trim() : r.label;
  };
  const sibRead = (r: DrillRow): { v: string; dir: string | undefined } | null =>
    r.readType === 'index' && r.index ? { v: signedPct(r.index.changePct), dir: dirOf(r.index.changePct) }
      : r.readType === 'demand' && r.demandNow != null ? { v: signedPct(r.demandNow), dir: dirOf(r.demandNow) }
        : r.typicalUsd != null ? { v: formatPrice(r.typicalUsd), dir: undefined } : null;
  const makerSlug = parentIsMaker && MAKER_MARKETS.has(ARTIST_MARKET[row.parent]) ? row.parent : null;

  return (
    <div className="terminal-shell">
      {nav}
      <div className="rail nsp-doss">
        <style dangerouslySetInnerHTML={{ __html: LOTPAGE_CSS }} />

        <nav className="dz-crumb" aria-label="Breadcrumb">
          <Link href="/sub">Sub-markets</Link>
          <span aria-hidden>·</span>
          <Link href={`/sub?m=${row.vertical}`}>{verticalLabel}</Link>
          {parentLabel && parentLabel !== label ? (
            <><span aria-hidden>·</span>{parentIsMaker ? <Link href={makerHref(row.parent)}>{parentLabel}</Link> : <span>{parentLabel}</span>}</>
          ) : null}
        </nav>
        <div className="dz-title-row">
          <h1 className="nsp-h1">{title}</h1>
          {makerSlug ? <FollowButton slug={makerSlug} name={parentLabel || ARTIST_LABEL[makerSlug]} short /> : null}
        </div>

        {/* where to go from here, on the first screen: the live lots and the names,
            or — nothing live — one honest sentence and the most useful way on */}
        {live.length > 0 ? (
          <nav className="sbp-jump" aria-label="On this page">
            <a href="#on-the-block" className="lx-pill lx-pill--ink">
              <b>{live.length.toLocaleString('en-US')}</b> live {live.length === 1 ? 'lot' : 'lots'}
            </a>
            {names.length > 0 ? (
              names.length === 1
                ? <Link href={names[0].href} className="lx-pill">{names[0].name}</Link>
                : <a href="#names" className="lx-pill"><b>{names.length.toLocaleString('en-US')}</b> {nameNoun}</a>
            ) : null}
          </nav>
        ) : (
          <div className="sbp-none">
            <p>Nothing in {title} is on the block right now.</p>
            <div className="sbp-jump">
              {makerSlug
                ? <Link href={`${makerHref(makerSlug)}#upcoming`} className="lx-pill lx-pill--ink">See {parentLabel || ARTIST_LABEL[makerSlug]}</Link>
                : <Link href={marketFeed} className="lx-pill lx-pill--ink">Live {verticalLabel} lots</Link>}
              {sibs.rows.length > 0 ? <a href="#across" className="lx-pill">{sibs.same && parentLabel ? `More ${parentLabel}` : `More in ${verticalLabel}`}</a> : null}
            </div>
          </div>
        )}

        {/* the header figures — the dossier's stat card: the strongest honest read leads */}
        <div className="dz-stats" data-odd={cells % 2 === 1 && row.sellThroughPct != null ? '' : undefined} style={{ '--n': cells } as React.CSSProperties}>
          {hasLead && (
            <div className="dz-stat">
              <span className="lx-stat-k">{lead.k}</span>
              <span className={`lx-stat-v${lead.tone}`}>{lead.v}</span>
              <span className="lx-stat-s">{lead.s}</span>
            </div>
          )}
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
            <div className="dz-stat sbp-st-cell">
              <span className="lx-stat-k">Sell-through</span>
              <span className="lx-stat-v">{Math.round(row.sellThroughPct)}%</span>
              <span className="lx-stat-s">of lots offered</span>
            </div>
          )}
          {/* a phone lays the cells two to a row: an odd one out (sell-through) becomes a line, not an orphan cell */}
          {row.sellThroughPct != null && (
            <p className="dz-stats-row sbp-st-row">
              <span>Sell-through</span>
              <span><b>{Math.round(row.sellThroughPct)}%</b>of lots offered</span>
            </p>
          )}
          {hasCoverage && (
            <p className="dz-stats-row">
              <span>Carry a house estimate</span>
              <span><b>{Math.round(row.estCoverage * 100)}%</b>of lots</span>
            </p>
          )}
          <How label="How these are measured">
            <p>{hasLead ? lead.how : 'Too few sales in the past 12 months to print a typical price, and no price move clears the evidence gate here: the counts are what is measured.'}</p>
            <p>Lots tracked, sell-through and estimate coverage are counts of what was observed, never a price move. Typical prices are medians, realized, buyer&rsquo;s premium included.</p>
          </How>
        </div>

        {live.length > 0 && (
          <section id="on-the-block" className="dz-sec dz-live" aria-label={`${label} lots on the block now`}>
            <SectionHead title="On the block" count={live.length} ctx="the soonest to close first" />
            <div className="sbp-lots">
              {shownLive.map(l => {
                const call = l.signal && typeof l.signal.pct === 'number' ? l.signal : null;
                const sig = call ? callWords(call.label, call.pct) : null;
                const src = httpsImg(l.imageUrl);
                const bid = l.currentBid && l.currentBid > 0 ? l.currentBid : null;
                const fig = bid ?? l.estimateLow ?? null;
                const full = craftTitle(l.title, l.auctionHouse);
                return (
                  <Link key={l.id} href={`/lot?id=${encodeURIComponent(l.id)}`} className="sbp-lot" title={full.length > titleMax ? full : undefined} onClick={() => setTrail(liveIds, label)}>
                    <span className="sbp-lot-img" aria-hidden>
                      <span className="sbp-lot-mark"><MarketIcon market={vertical} size={18} /></span>
                      {src ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={sizedImg(src, 200)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer"
                          ref={el => { if (el?.complete && el.naturalWidth > 0) el.dataset.on = '1'; }}
                          onLoad={e => { if (e.currentTarget.naturalWidth > 0) e.currentTarget.dataset.on = '1'; }}
                          onError={e => { e.currentTarget.style.display = 'none'; }} />
                      ) : null}
                    </span>
                    <span className="sbp-lot-main">
                      <span className="sbp-lot-t">{clipWords(full, titleMax)}</span>
                      <span className="sbp-lot-m">
                        {sig ? <span className={`lx-signal ${call!.label === 'Below Market' ? 'is-good' : 'is-bad'}`}>{sig}</span> : null}
                        <span>{l.auctionHouse} · closes {formatDate(closeDayOf(l), { month: 'short', day: 'numeric' })}</span>
                      </span>
                    </span>
                    <span className="sbp-lot-fig">
                      {fig != null ? <><b>{formatPrice(fig)}</b><span>{bid ? 'bid' : 'est.'}</span></> : <span>No estimate</span>}
                    </span>
                  </Link>
                );
              })}
            </div>
            <div className="dz-after">
              {liveLeft > 0 ? (
                <button type="button" className="lx-pill lx-pill--sm" aria-expanded={false} onClick={() => setLiveCap(Math.max(LIVE_FIRST, liveCap) + LIVE_STEP)}>
                  {liveLeft <= LIVE_STEP ? `Show all ${live.length.toLocaleString('en-US')} live lots` : `Show ${LIVE_STEP} more of ${live.length.toLocaleString('en-US')}`}
                </button>
              ) : live.length > LIVE_FIRST ? (
                <button type="button" className="lx-pill lx-pill--sm" aria-expanded onClick={() => setLiveCap(LIVE_FIRST)}>Show fewer</button>
              ) : null}
              <Link href={marketFeed} className="lx-pill lx-pill--sm">Every live {verticalLabel} lot</Link>
            </div>
          </section>
        )}

        {names.length > 1 && (
          <section id="names" className="dz-sec" aria-label={`The ${nameNoun} in ${label}`}>
            <SectionHead title={`The ${nameNoun} here`} count={names.length} ctx="by lots on the block now" />
            <div className="sbp-chips">
              {shownNames.map(n => (
                <Link key={n.key} href={n.href} className="sbp-chip">
                  <span>{n.name}</span>{n.n > 0 ? <i>{n.n.toLocaleString('en-US')}</i> : null}
                </Link>
              ))}
            </div>
            {names.length > CHIPS_FIRST + 1 ? (
              <div className="dz-after">
                <button type="button" className="lx-pill lx-pill--sm" aria-expanded={namesOpen} onClick={() => setNamesOpen(!namesOpen)}>
                  {namesOpen ? 'Show fewer' : `Show all ${names.length.toLocaleString('en-US')} ${nameNoun}`}
                </button>
              </div>
            ) : null}
          </section>
        )}

        {chart && (
          <section className="dz-sec" aria-label={`${label} series`}>
            <SectionHead title={chart.head} ctx={chart.title} />
            <figure className="lx-figure dz-card">
              <DossierChart points={chart.points} unit={chart.unit} height={220} label={`${label}: ${chart.title}`} nNoun={chart.nNoun} settledTo={chart.settledTo} />
              <How><p>{chart.say} Every point is a real reading.</p></How>
            </figure>
          </section>
        )}

        {!chart && thin ? (
          <section className="dz-sec" aria-label={`${label} series`}>
            <SectionHead title={thin.head} />
            <p className="sbp-thin">{thin.say}</p>
          </section>
        ) : null}

        {(row.record || row.bidCompNow != null) && (
          <section className="dz-sec sbp-book" aria-label="The record behind the read">
            <SectionHead title="What the book shows" ctx="measured, never modeled" />
            <div className="dz-tiles">
              {row.record && (
                <div className="dz-t" title={row.record.title ? craftTitle(row.record.title, row.record.house || '') : undefined}>
                  <span className="dz-t-top"><span className="dz-t-name">{row.record.title ? clipWords(craftTitle(row.record.title, row.record.house || ''), 90) : 'Top result'}</span></span>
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

        {sibs.rows.length > 0 && (
          <section id="across" className="dz-sec" aria-label="Neighbouring sub-markets">
            <SectionHead title={sibs.same && parentLabel ? `More ${parentLabel}` : `More in ${verticalLabel}`} count={sibs.rows.length} ctx="by lots tracked" />
            <div className="sbp-chips">
              {shownSibs.map(r => {
                const read = sibRead(r);
                return (
                  <Link key={r.slug} href={`/sub/${r.slug.replace(':', '/')}`} className="sbp-chip">
                    <span>{sibName(r)}</span>{read ? <i data-dir={read.dir}>{read.v}</i> : null}
                  </Link>
                );
              })}
            </div>
            <div className="dz-after">
              {sibs.rows.length > CHIPS_FIRST + 1 ? (
                <button type="button" className="lx-pill lx-pill--sm" aria-expanded={sibsOpen} onClick={() => setSibsOpen(!sibsOpen)}>
                  {sibsOpen ? 'Show fewer' : `Show all ${sibs.rows.length}`}
                </button>
              ) : null}
              <Link href={`/sub?m=${row.vertical}`} className="lx-pill lx-pill--sm">All {sibs.total} {verticalLabel} sub-markets</Link>
            </div>
          </section>
        )}

        <div className="nsp-links">
          <Link href="/sub" className="lx-pill">Every sub-market</Link>
          <Link href={`/analytics/${row.vertical}`} className="lx-pill">{verticalLabel} in numbers</Link>
          {makerSlug ? <Link href={makerHref(makerSlug)} className="lx-pill">{parentLabel || ARTIST_LABEL[makerSlug]}</Link> : <Link href="/makers" className="lx-pill">Makers</Link>}
        </div>
      </div>
      <Colophon lotCount={totalLots || allLots.length} record={null} />
    </div>
  );
}
