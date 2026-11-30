'use client';
/**
 * WHAT TO DO WITH THIS (Nov 30 2026) — the end of a note is a way onward, not
 * a dead end: the lots on the block right now by the makers the note
 * discusses (the engine's flagged ones first, then the soonest to close), the
 * makers themselves, and the market's live page.
 *
 * The lots come from the live book — read only once the reader is near the
 * end of the note (useRayDataWhen), so a note that is skimmed never pays for
 * it. Each lot link records the note as the list it was opened from
 * (lib/lot-trail), so the lot page's Back reads "‹ <the note's title>" and
 * Next walks these same lots.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRayDataWhen } from '../../hooks/useRayData';
import { isOnBlock, localToday, craftTitle, httpsImg, sizedImg } from '../../utils';
import { marketArtists, type Market } from '../../constants';
import { MARKET_PATH } from '../../lib/market';
import { liveSignalOf } from '../../lib/lot-face';
import { formatEstimate } from '../../lib/estimate-text';
import { imageOf } from '../../lib/house-images';
import { closeMsOf } from '../../lib/priority';
import { makerHref } from '../../lib/entity/retired';
import { setTrail } from '../../lib/lot-trail';
import PlateImg from '../PlateImg';

const LOTS_N = 4;

export default function NoteNext({ title, market, marketLabel, makers }: {
  /** the note's title — the trail's label on the lot page */
  title: string;
  /** the note's market (null: a method note — it has no lots of its own) */
  market: Market | null;
  marketLabel?: string;
  /** the makers the note discusses, in the order it names them */
  makers: { slug: string; label: string }[];
}) {
  const ref = useRef<HTMLElement | null>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || !market || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { setNear(true); io.disconnect(); } }, { rootMargin: '100% 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [market]);
  const ray = useRayDataWhen(near);
  const lots = useMemo(() => {
    if (!market || !near || !ray.allLots?.length) return null;
    const today = localToday(), now = Date.now();
    const named = new Set(makers.map(m => m.slug));
    const inMarket = marketArtists(market);
    const live = ray.allLots.filter(l => l.status === 'upcoming' && inMarket.has(l.artist) && isOnBlock(l, today, now));
    const rank = (l: (typeof live)[number]) => (named.has(l.artist) ? 0 : 2) + (liveSignalOf(l)?.label === 'Below Market' ? 0 : 1);
    return live
      .map(l => ({ l, r: rank(l), ms: closeMsOf(l) ?? Infinity }))
      .sort((a, b) => a.r - b.r || a.ms - b.ms)
      .slice(0, LOTS_N)
      .map(x => x.l);
  }, [market, near, ray.allLots, makers]);
  const here = () => (typeof window !== 'undefined' ? `${window.location.pathname}#next` : undefined);
  const byNamed = lots?.some(l => makers.some(m => m.slug === l.artist));

  return (
    <section ref={ref} id="next" className="nt-next" aria-labelledby="nt-next-h">
      <h2 id="nt-next-h" className="nt-h2">What to do with this</h2>
      {market && (
        <>
          <p className="nt-next-k">
            {lots == null ? 'Reading the block…' : lots.length === 0 ? `Nothing from ${marketLabel ?? 'this market'} is on the block right now.` : byNamed ? 'On the block now, by the makers in this note' : `On the block now in ${marketLabel ?? 'this market'}`}
          </p>
          {lots && lots.length > 0 && (
            <ul className="nt-lots">
              {lots.map(l => {
                const t = craftTitle(l.title, l.auctionHouse);
                const flagged = liveSignalOf(l)?.label === 'Below Market';
                const img = imageOf(l);
                return (
                  <li key={l.id} className="nt-lot">
                    <Link href={`/lot?id=${encodeURIComponent(l.id)}`} className="nt-lot-ph" tabIndex={-1} aria-hidden onClick={() => setTrail(lots.map(x => x.id), title, here())}>
                      {(l.auctionHouse || t).charAt(0)}
                      {img && <PlateImg src={sizedImg(httpsImg(img), 160)} alt="" referrerPolicy="no-referrer" loading="lazy" />}
                    </Link>
                    <Link href={`/lot?id=${encodeURIComponent(l.id)}`} className="nt-lot-t" title={t} onClick={() => setTrail(lots.map(x => x.id), title, here())}>{t}</Link>
                    <span className="nt-lot-m">{[l.auctionHouse, formatEstimate(l)].filter(Boolean).join(' · ')}</span>
                    <span className="nt-lot-v">{flagged ? <span className="lx-signal is-good">Below market</span> : null}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
      <div className="nt-next-pills">
        {makers.slice(0, 4).map(m => <Link key={m.slug} href={makerHref(m.slug)} className="lx-pill lx-pill--sm">{m.label}</Link>)}
        {market && <Link href={MARKET_PATH[market]} className="lx-pill lx-pill--sm">All live {marketLabel ?? 'lots'}</Link>}
        <Link href="/value" className="lx-pill lx-pill--sm lx-pill--ink">The value desk</Link>
      </div>
    </section>
  );
}
