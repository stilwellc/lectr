'use client';

/**
 * RefPage — the reference dossier. /ref?id=<maker:refKey> renders one watch
 * reference/model line from refs.json (build-time aggregates over the sold
 * book): sample size, medians, the yearly monoline, and the recent sales as
 * ledger rows. The page a bidder reads before trusting an estimate.
 *
 * The SAME template as a maker's dossier (components/entity/EntityPage): a
 * thing with a history and live lots. Kicker → display title → Follow → ONE
 * row of system stats led by the typical sale → what is on the block → the
 * yearly line (the dossier's own chart and rules) → the latest sales.
 */
import { fmtFace } from '../lib/lot-face';
import React, { useMemo } from 'react';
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
import { closeDayOf, closeCut, isOnBlock, formatPrice, formatDate, getUpcomingCounts, craftTitle, refLabel, httpsImg, sizedImg } from '../utils';
import PlateImg from './PlateImg';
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
    <section className="nsp-section ns-plate" aria-label="Yearly median">
      <div className="nsp-shead">
        <div>
          <span className="ns-kicker">The line</span>
          <h2 className="nsp-h2">Yearly median, {lo}–{hi}</h2>
        </div>
        <span className="nsp-shctx">a year needs 3+ sales · gaps left open</span>
      </div>
      <figure className="lx-figure nsp-figure">
        <div className="lx-figure-head">
          <p>
            The median price of what sold each year under this reference: {sales.toLocaleString()} {sales === 1 ? 'sale' : 'sales'} over {points.length} years, one dot a year.
            {usesLogScale(points) ? ' Log scale: each step up the axis is the same multiple.' : ''}
          </p>
        </div>
        <DossierChart points={points} periods={axis} unit="money" height={220} label={`${name}, yearly median`} />
        <figcaption className="lx-figure-cap">
          Realized, buyer&rsquo;s premium included. A level that moves with the mix of what came up, not an appreciation rate.
          {gaps > 0 ? ` ${gaps} ${gaps === 1 ? 'year' : 'years'} inside the span had fewer than three sales and ${gaps === 1 ? 'is' : 'are'} left as a gap.` : ''}
        </figcaption>
      </figure>
    </section>
  );
}

export default function RefPage({ refKey }: { refKey: string }) {
  const { allLots, lastCrawl, totalLots } = useRayData();
  const { savedIds } = useSavedLots();
  const { refs, failed } = useRefs();
  const upcomingCounts = useMemo(() => getUpcomingCounts(allLots), [allLots]);
  const entry = useMemo(() => refs?.find(r => r.key === refKey) || null, [refs, refKey]);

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

  return (
    <div className="terminal-shell">
      {nav}
      <div className="rail nsp-doss">
        <style dangerouslySetInnerHTML={{ __html: LOTPAGE_CSS }} />

        <div className="nsp-kicker-row">
          <span className="ns-kicker">
            <Link href="/makers/m/watches">Watches</Link>
            {' · '}
            <Link href={`/makers/${entry.maker}`}>{makerName}</Link>
            {' · reference'}
          </span>
        </div>
        <div className="nsp-title-row">
          <h1 className="nsp-h1">{refLabel(entry.ref)}</h1>
          {ARTIST_LABEL[entry.maker] ? <FollowButton slug={entry.maker} name={makerName} /> : null}
        </div>
        <p className="nsp-dek">
          Every {makerName} sale lectr has catalogued under this reference{yearSpan ? `, ${yearSpan}` : ''}. Medians, never means.
        </p>

        {/* the header figures — the dossier's stat row: the typical sale leads */}
        <div className="lx-stats nsp-stats" style={{ '--n': 2 + (delta != null ? 1 : 0) + (entry.beatHighPct != null ? 1 : 0) } as React.CSSProperties}>
          <div className="lx-stat lx-stat--lead">
            <span className="lx-stat-k">Typical sale</span>
            <span className="lx-stat-v">{formatPrice(typical)}</span>
            <span className="lx-stat-s">{entry.ttmMedianUsd != null ? 'median of the past 12 months' : `median of all ${entry.n.toLocaleString()} sales`} · realized, buyer&rsquo;s premium included</span>
          </div>
          <div className="lx-stat">
            <span className="lx-stat-k">On the block</span>
            <span className="lx-stat-v">{onBlock.length ? <a href="#on-the-block">{onBlock.length.toLocaleString()} live</a> : 'None live'}</span>
            <span className="lx-stat-s">{onBlock.length ? `${liveHouses} ${liveHouses === 1 ? 'house' : 'houses'}` : 'nothing up for sale today'}</span>
          </div>
          {delta != null && (
            <div className="lx-stat">
              <span className="lx-stat-k">Against its all-time median</span>
              <span className={`lx-stat-v${delta > 0 ? ' is-good' : delta < 0 ? ' is-bad' : ''}`}>{delta > 0 ? '+' : delta < 0 ? '−' : ''}{Math.abs(delta)}%</span>
              <span className="lx-stat-s">past-year median {formatPrice(entry.ttmMedianUsd!)} vs {formatPrice(entry.medianUsd)} all-time</span>
            </div>
          )}
          <div className="lx-stat">
            <span className="lx-stat-k">Sales on the book</span>
            <span className="lx-stat-v">{entry.n.toLocaleString()}</span>
            <span className="lx-stat-s">{entry.houses.join(', ')}</span>
          </div>
          {entry.beatHighPct != null && (
            <div className="lx-stat">
              <span className="lx-stat-k">Beat the high estimate</span>
              <span className="lx-stat-v">{entry.beatHighPct}%</span>
              <span className="lx-stat-s">of sales with a published estimate</span>
            </div>
          )}
        </div>

        {onBlock.length > 0 && (
          <section id="on-the-block" className="nsp-section nsp-live ns-plate" aria-label="On the block now">
            <div className="nsp-shead">
              <div>
                <span className="ns-kicker">Live</span>
                <h2 className="nsp-h2">On the block now, {onBlock.length}</h2>
              </div>
              <span className="nsp-shctx">house estimates, hammer basis</span>
            </div>
            <div className="nsp-rows">
              {onBlock.slice(0, 6).map(l => {
                const img = httpsImg(l.imageUrl ?? null);
                return (
                  <Link key={l.id} href={`/lot?id=${encodeURIComponent(l.id)}`} className="lectr-lot-comp">
                    <span className="lectr-lot-comp-thumb" aria-hidden>
                      <span>{initial}</span>
                      {img && <PlateImg src={sizedImg(img, 160)} alt="" loading="lazy" referrerPolicy="no-referrer" />}
                    </span>
                    <span className="lectr-lot-comp-t">
                      <span className="lectr-lot-comp-title" style={{ display: 'block' }}>{craftTitle(l.title, l.auctionHouse)}</span>
                      <span className="lectr-lot-comp-meta" style={{ display: 'block' }}>
                        {l.auctionHouse}{' · hammers '}{formatDate(closeDayOf(l))}
                      </span>
                    </span>
                    <span className="lectr-lot-comp-p">
                      {l.estimateLow ? `${formatPrice(l.estimateLow)} est.` : '—'}
                    </span>
                  </Link>
                );
              })}
            </div>
            {onBlock.length > 6 ? (
              <div className="nsp-after">
                <Link href={`/makers/${entry.maker}#upcoming`} className="lx-pill lx-pill--sm">All {onBlock.length} live, in {makerName}&rsquo;s book</Link>
              </div>
            ) : null}
          </section>
        )}

        <RefLine yearly={entry.yearly} name={`${makerName} ${refLabel(entry.ref)}`} />

        <section className="nsp-section ns-plate" aria-label="Latest sales">
          <div className="nsp-shead">
            <div>
              <span className="ns-kicker">Results</span>
              <h2 className="nsp-h2">{entry.recent.length < entry.n ? 'Latest sales' : 'Every sale'}</h2>
            </div>
            <span className="nsp-shctx">{entry.recent.length < entry.n ? `the ${entry.recent.length} most recent · ` : ''}realized, buyer&rsquo;s premium included</span>
          </div>
          <div className="nsp-rows">
            {entry.recent.map(s => (
              <Link key={s.id} href={`/lot?id=${encodeURIComponent(s.id)}`} className="lectr-lot-comp">
                <span className="lectr-lot-comp-thumb" aria-hidden>
                  <span>{initial}</span>
                  {/* .lectr-lot-comp-thumb is a 40×40 well (LotPage CSS) —
                      ask the resizer for 160 rather than hauling the 2880 px
                      master into an avatar (measured 672 KB → ~4 KB each) */}
                  {/* PlateImg, not a bare <img>: an ORB-blocked host (christies)
                      fires no error event, so the old onError-only fallback left
                      a dead opaque box over the monogram. Same well, same fix as
                      the LotPage/modal comp rows. */}
                  {s.img && <PlateImg src={sizedImg(httpsImg(s.img)!, 160)} alt="" loading="lazy" referrerPolicy="no-referrer" />}
                </span>
                <span className="lectr-lot-comp-t">
                  <span className="lectr-lot-comp-title" style={{ display: 'block' }}>{(s.t || '').length >= 80 ? closeCut(craftTitle(s.t), 1) : craftTitle(s.t)}</span>
                  <span className="lectr-lot-comp-meta" style={{ display: 'block' }}>
                    {s.h}{' · '}{formatDate(s.d, { month: 'short', year: 'numeric' })}
                  </span>
                </span>
                <span className="lectr-lot-comp-p">{fmtFace(s.p)}</span>
              </Link>
            ))}
          </div>
          {entry.recent.length < entry.n ? (
            <div className="nsp-after">
              <Link href={`/makers/${entry.maker}#results`} className="lx-pill lx-pill--sm">The earlier sales, in {makerName}&rsquo;s results</Link>
            </div>
          ) : null}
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
