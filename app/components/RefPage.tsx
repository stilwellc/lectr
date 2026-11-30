'use client';

/**
 * RefPage — the reference dossier. /ref?id=<maker:refKey> renders one watch
 * reference/model line from refs.json (build-time aggregates over the sold
 * book): sample size, medians, the yearly monoline, and the recent sales as
 * ledger rows. The page a bidder reads before trusting an estimate.
 *
 * The SAME template as a maker's dossier (components/entity/EntityPage): a
 * thing with a history and live lots. What it is → the reference number as
 * the hero → Follow → photos of its sales → ONE stat card → what is on the
 * block → what it sells for (the dossier's chart) → its sales as photo cells.
 */
import { fmtFace } from '../lib/lot-face';
import React, { useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import ArtistNav from './ArtistNav';
import { LOTPAGE_CSS } from './lotpage-css';
import { Colophon } from './Terminal';
import DossierChart, { usesLogScale } from './entity/DossierChart';
import FollowButton from './FollowButton';
import { useRayData } from '../hooks/useRayData';
import { useSavedLots } from '../hooks/useSavedLots';
// the shared refs fetch (module-cached, one pull per session) — the same hook
// the watch maker dossier's RefLedger mounts, so /ref and /makers/<watch>
// never fetch refs.json twice
import { useRefs, type RefEntry } from '../hooks/useRefs';
import { ARTIST_LABEL } from '../constants';
import { closeDayOf, closeCut, isOnBlock, formatPrice, formatDate, getUpcomingCounts, craftTitle, refLabel } from '../utils';
import { SectionHead, How, HeroStrip, SaleCell, type HeroTile } from './entity/modules';
import '../northstar-pages.css';

export type { RefEntry };

/** The yearly median, on the dossier's chart: a dot a year, a labelled axis,
    a year with too few sales left as a gap, a log axis when the range needs it. */
function RefLine({ yearly, name }: { yearly: RefEntry['yearly']; name: string }) {
  if (yearly.length < 3) return null;
  const points = yearly.map(p => ({ period: String(p.y), value: p.med, n: p.n }));
  const lo = yearly[0].y, hi = yearly[yearly.length - 1].y;
  const axis: string[] = [];
  for (let y = lo; y <= hi; y++) axis.push(String(y));
  const sales = yearly.reduce((t, p) => t + p.n, 0);
  const gaps = axis.length - points.length;
  return (
    <section className="dz-sec" aria-label="Yearly median">
      <SectionHead title="What it sells for" ctx={`yearly median, ${lo}–${hi}`} />
      <figure className="lx-figure dz-card">
        <DossierChart points={points} periods={axis} unit="money" height={220} label={`${name}, yearly median`} />
        <How>
          <p>
            The median price of what sold each year under this reference: {sales.toLocaleString()} {sales === 1 ? 'sale' : 'sales'} over {points.length} years, one dot a year; a year needs three or more sales.
            {' '}Realized, buyer&rsquo;s premium included. A level that moves with the mix of what came up, not an appreciation rate.
            {usesLogScale(points) ? ' Log scale: each step up the axis is the same multiple.' : ''}
            {gaps > 0 ? ` ${gaps} ${gaps === 1 ? 'year' : 'years'} inside the span had fewer than three sales and ${gaps === 1 ? 'is' : 'are'} left as a gap.` : ''}
          </p>
        </How>
      </figure>
    </section>
  );
}

const NO_SUB = () => () => {};
/** the sales (and the live lots) a reference page opens with; the rest one tap away */
const CELLS_FIRST = 6;

export default function RefPage({ refKey }: { refKey: string }) {
  const { allLots, lastCrawl, totalLots } = useRayData();
  const { savedIds } = useSavedLots();
  const { refs, failed } = useRefs();
  const upcomingCounts = useMemo(() => getUpcomingCounts(allLots), [allLots]);
  const entry = useMemo(() => refs?.find(r => r.key === refKey) || null, [refs, refKey]);
  const mounted = useSyncExternalStore(NO_SUB, () => true, () => false);
  const [allSales, setAllSales] = useState(false);

  // live lots of this reference currently on the block (client-derived — the
  // slim payload carries `reference` on watch lots)
  const onBlock = useMemo(() => {
    if (!entry) return [];
    return allLots.filter(l => isOnBlock(l) && l.artist === entry.maker && l.reference === entry.ref);
  }, [allLots, entry]);

  const nav = <ArtistNav activeSlug={entry ? entry.maker : ''} savedCount={savedIds.length} upcomingCounts={upcomingCounts} lastCrawl={lastCrawl ? formatDate(lastCrawl) : undefined} />;

  if (!entry) {
    const loading = refs === null && !failed;
    return (
      <div className="terminal-shell">
        {nav}
        {/* while refs.json loads, fill the viewport so the colophon never
            paints on screen and then gets shoved down by the dossier (CLS).
            Only the loading branch reserves it — the "not in the book" and
            failure copy is the final layout and needs no hold. */}
        <div className="rail nsp-empty" style={{ minHeight: loading ? '100dvh' : undefined }}>
          {loading ? (
            <p>Loading the reference book&hellip;</p>
          ) : (
            <>
              <span className="ns-kicker">Reference dossier</span>
              <h1>Not in the reference book</h1>
              <p>{failed ? 'The reference data didn’t load — try again shortly.' : 'lectr keeps a dossier only where at least eight sales back it.'}</p>
              <div className="nsp-links">
                <Link href="/makers" className="lx-pill">The makers</Link>
              </div>
            </>
          )}
        </div>
        <Colophon lotCount={totalLots || allLots.length} record={null} />
      </div>
    );
  }

  const makerName = ARTIST_LABEL[entry.maker] || entry.maker;
  // the past-year median against the all-time median — a real price move
  // on this reference, so it may wear the lamp (up green / down red)
  const delta = entry.ttmMedianUsd != null && entry.medianUsd > 0
    ? Math.round(100 * (entry.ttmMedianUsd / entry.medianUsd - 1)) : null;
  // ONE SPAN, from every row the page prints: the yearly line only keeps years
  // with 3+ sales, so a reference whose recent hammers are thin read
  // "2010–2023" above rows dated 2026. The span now covers the yearly years
  // AND the recent rows; the chart names its own gated range separately.
  const spanYears = [
    ...entry.yearly.map(y => y.y),
    ...entry.recent.map(r => +String(r.d || '').slice(0, 4)).filter(y => y > 1900),
  ];
  // the headline figure, as on a maker's page: what one typically sells for now
  const typical = entry.ttmMedianUsd ?? entry.medianUsd;
  const liveHouses = new Set(onBlock.map(l => l.auctionHouse)).size;
  // a row with no photo wears the maker's initial (a title's first character read as a rank)
  const initial = makerName.trim().charAt(0).toUpperCase();
  const yearSpan = spanYears.length
    ? (Math.min(...spanYears) === Math.max(...spanYears) ? String(spanYears[0]) : `${Math.min(...spanYears)}–${Math.max(...spanYears)}`)
    : null;

  // THE HERO's photographs: this reference's own sales, the newest first
  const heroTiles: HeroTile[] = [];
  for (const r of entry.recent) {
    if (heroTiles.length >= 5) break;
    if (!r.img || heroTiles.some(t => t.img === r.img)) continue;
    heroTiles.push({ key: r.id, img: r.img, href: `/lot?id=${encodeURIComponent(r.id)}`, cap: r.d ? r.d.slice(0, 4) : 'Sold', fig: formatPrice(r.p), title: craftTitle(r.t) });
  }
  const sales = allSales || entry.recent.length <= CELLS_FIRST + 2 ? entry.recent : entry.recent.slice(0, CELLS_FIRST);

  return (
    <div className="terminal-shell">
      {nav}
      <div className="rail nsp-doss">
        <style dangerouslySetInnerHTML={{ __html: LOTPAGE_CSS }} />

        <p className="dz-crumb">
          <Link href="/makers/m/watches">Watches</Link>
          <span>·</span>
          <Link href={`/makers/${entry.maker}`}>{makerName}</Link>
          <span>· reference</span>
        </p>
        <div className="dz-title-row">
          <h1 className="nsp-h1">{refLabel(entry.ref)}</h1>
          {ARTIST_LABEL[entry.maker] ? <FollowButton slug={entry.maker} name={makerName} short /> : null}
        </div>
        <p className="dz-sub">
          {makerName}{entry.line ? ` ${refLabel(entry.line)}` : ''} · {entry.n.toLocaleString()} sales catalogued{yearSpan ? `, ${yearSpan}` : ''}
        </p>

        <HeroStrip tiles={heroTiles} show={mounted} ready />

        {/* the header figures — the dossier's stat card: the typical sale leads */}
        <div className="dz-stats" style={{ '--n': 3 + (delta != null ? 1 : 0) } as React.CSSProperties}>
          <div className="dz-stat">
            <span className="lx-stat-k">Typical sale</span>
            <span className="lx-stat-v">{formatPrice(typical)}</span>
            <span className="lx-stat-s">{entry.ttmMedianUsd != null ? '12-mo median' : `median of all ${entry.n.toLocaleString()} sales`}</span>
          </div>
          <div className="dz-stat">
            <span className="lx-stat-k">On the block</span>
            <span className="lx-stat-v">{onBlock.length ? <a href="#on-the-block">{onBlock.length.toLocaleString()} live</a> : <span className="lx-stat-v is-words">None live</span>}</span>
            <span className="lx-stat-s">{onBlock.length ? `${liveHouses} ${liveHouses === 1 ? 'house' : 'houses'}` : 'nothing up for sale today'}</span>
          </div>
          {delta != null && (
            <div className="dz-stat">
              <span className="lx-stat-k">Against its all-time median</span>
              <span className={`lx-stat-v${delta > 0 ? ' is-good' : delta < 0 ? ' is-bad' : ''}`}>{delta > 0 ? '+' : delta < 0 ? '−' : ''}{Math.abs(delta)}%</span>
              <span className="lx-stat-s">{formatPrice(entry.ttmMedianUsd!)} now vs {formatPrice(entry.medianUsd)}</span>
            </div>
          )}
          <div className="dz-stat">
            <span className="lx-stat-k">Sales on the book</span>
            <span className="lx-stat-v">{entry.n.toLocaleString()}</span>
            <span className="lx-stat-s" title={entry.houses.join(', ')}>{entry.houses.length} {entry.houses.length === 1 ? 'house' : 'houses'}</span>
          </div>
          {entry.beatHighPct != null && (
            <p className="dz-stats-row">
              <span>Beat the high estimate</span>
              <span><b>{entry.beatHighPct}%</b>of sales with a published estimate</span>
            </p>
          )}
          <How label="How these are measured">
            <dl style={{ margin: 0, display: 'grid', gap: 10 }}>
              <div>
                <dt>Typical sale</dt>
                <dd>{entry.ttmMedianUsd != null ? 'The median of the past 12 months' : `The median of all ${entry.n.toLocaleString()} sales`}. Realized, buyer&rsquo;s premium included. Medians, never means.</dd>
              </div>
              {delta != null && (
                <div>
                  <dt>Against its all-time median</dt>
                  <dd>The past-year median, {formatPrice(entry.ttmMedianUsd!)}, against the median of every sale on the book, {formatPrice(entry.medianUsd)}.</dd>
                </div>
              )}
              <div>
                <dt>Sales on the book</dt>
                <dd>Every {makerName} sale lectr has catalogued under this reference{yearSpan ? `, ${yearSpan}` : ''}: {entry.houses.join(', ')}.</dd>
              </div>
            </dl>
          </How>
        </div>

        {onBlock.length > 0 && (
          <section id="on-the-block" className="dz-sec dz-live" aria-label="On the block now">
            <SectionHead title="On the block" count={onBlock.length} ctx="house estimates, hammer basis" />
            <div className="dz-cells">
              {onBlock.slice(0, CELLS_FIRST).map(l => (
                <SaleCell
                  key={l.id} img={l.imageUrl} initial={initial} href={`/lot?id=${encodeURIComponent(l.id)}`}
                  price={l.estimateLow ? `${formatPrice(l.estimateLow)} est.` : 'No estimate'}
                  title={craftTitle(l.title, l.auctionHouse)}
                  meta={`${l.auctionHouse} · hammers ${formatDate(closeDayOf(l), { month: 'short', day: 'numeric' })}`}
                />
              ))}
            </div>
            {onBlock.length > CELLS_FIRST ? (
              <div className="dz-after">
                <Link href={`/makers/${entry.maker}#upcoming`} className="lx-pill lx-pill--sm">All {onBlock.length} live, in {makerName}&rsquo;s book</Link>
              </div>
            ) : null}
          </section>
        )}

        <RefLine yearly={entry.yearly} name={`${makerName} ${refLabel(entry.ref)}`} />

        <section className="dz-sec" aria-label="Latest sales">
          <SectionHead title={entry.recent.length < entry.n ? 'Latest sales' : 'Every sale'} count={entry.recent.length < entry.n ? null : entry.n} ctx="realized, buyer’s premium included" />
          <div className="dz-cells">
            {sales.map(s => (
              <SaleCell
                key={s.id} img={s.img} initial={initial} href={`/lot?id=${encodeURIComponent(s.id)}`}
                price={fmtFace(s.p)}
                title={(s.t || '').length >= 80 ? closeCut(craftTitle(s.t), 1) : craftTitle(s.t)}
                meta={`${s.h} · ${formatDate(s.d, { month: 'short', year: 'numeric' })}`}
              />
            ))}
          </div>
          <div className="dz-after">
            {sales.length < entry.recent.length ? (
              <button type="button" className="lx-pill lx-pill--sm" aria-expanded={false} onClick={() => setAllSales(true)}>Show all {entry.recent.length} latest sales</button>
            ) : null}
            {entry.recent.length < entry.n ? (
              <Link href={`/makers/${entry.maker}#results`} className="lx-pill lx-pill--sm">The earlier sales, in {makerName}&rsquo;s results</Link>
            ) : null}
          </div>
        </section>

        <div className="nsp-links">
          <Link href={`/makers/${entry.maker}`} className="lx-pill">
            {makerName}, the maker&rsquo;s book
          </Link>
          <Link href="/makers/m/watches" className="lx-pill">
            Every watch maker
          </Link>
        </div>
      </div>
      <Colophon lotCount={totalLots || allLots.length} record={null} />
    </div>
  );
}
