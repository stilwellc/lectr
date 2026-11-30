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
import { isOnBlock, localToday, closeDayOf, craftTitle, httpsImg, sizedImg } from '../../utils';
import { marketArtists, type Market } from '../../constants';
import { MARKET_PATH } from '../../lib/market';
import { liveSignalOf } from '../../lib/lot-face';
import { callWords } from '../../lib/call-figures';
import { formatEstimate } from '../../lib/estimate-text';
import { imageOf } from '../../lib/house-images';
import { closeMsOf } from '../../lib/priority';
import { makerHref } from '../../lib/entity/retired';
import { setTrail } from '../../lib/lot-trail';
import NoteThumb from './NoteThumb';
import { cutWords } from './text';

const LOTS_N = 4;

export default function NoteNext({ title, market, marketLabel, makers, links = [] }: {
  /** the note's title — the trail's label on the lot page */
  title: string;
  /** the note's market (null: a method note — it has no lots of its own) */
  market: Market | null;
  marketLabel?: string;
  /** the makers the note discusses, in the order it names them */
  makers: { slug: string; label: string }[];
  /** a note's own next steps (a method note has no lots: these are its way onward) */
  links?: { href: string; label: string }[];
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
    if (!market || !near || ray.loading) return null;
    const today = localToday(), now = Date.now();
    const named = new Set(makers.map(m => m.slug));
    const inMarket = marketArtists(market);
    // on the block AND still open (its close instant ahead, its sale day not behind the reader's): a lot past its
    // close is never listed as "on the block now"
    const live = ray.allLots.filter(l => l.status === 'upcoming' && inMarket.has(l.artist) && isOnBlock(l, today, now) && (closeMsOf(l) ?? Infinity) > now && !(closeDayOf(l) < today));
    const rank = (l: (typeof live)[number]) => (named.has(l.artist) ? 0 : 2) + (liveSignalOf(l)?.label === 'Below Market' ? 0 : 1);
    return live
      .map(l => ({ l, r: rank(l), ms: closeMsOf(l) ?? Infinity }))
      .sort((a, b) => a.r - b.r || a.ms - b.ms)
      .slice(0, LOTS_N)
      .map(x => x.l);
  }, [market, near, ray.loading, ray.allLots, makers]);
  // the live book could not be read at all: say so and keep the ways onward
  const failed = near && !ray.loading && !!ray.error && !ray.allLots?.length;
  const here = () => (typeof window !== 'undefined' ? `${window.location.pathname}#next` : undefined);
  // a market inside a sentence is lower case ("all live watches"); an acronym keeps its capitals ("TCG")
  const inWords = !marketLabel ? 'this market' : marketLabel === marketLabel.toUpperCase() ? marketLabel : marketLabel.toLowerCase();
  const byNamed = lots?.some(l => makers.some(m => m.slug === l.artist));

  return (
    <section ref={ref} id="next" className="nt-next" aria-labelledby="nt-next-h">
      <h2 id="nt-next-h" className="nt-h2">What to do with this</h2>
      {market && (
        <>
          <p className="nt-next-k" aria-live="polite">
            {failed ? 'The live lots could not be read just now. The links below still work.' : lots == null ? 'Reading the block…' : lots.length === 0 ? `Nothing in ${inWords} is on the block right now.` : byNamed ? 'On the block now, by the makers in this note' : `On the block now in ${inWords}`}
          </p>
          {lots == null && !failed && (
            <ul className="nt-lots" aria-hidden>
              {Array.from({ length: LOTS_N }, (_, i) => (
                <li key={i} className="nt-lot nt-lot--skel">
                  <span className="nt-lot-ph lx-skel" />
                  <span className="nt-lot-t"><span className="lx-skel lx-skel-line" style={{ width: i % 2 ? '58%' : '74%' }} /></span>
                  <span className="nt-lot-m"><span className="lx-skel lx-skel-line" style={{ width: '38%', height: 10 }} /></span>
                </li>
              ))}
            </ul>
          )}
          {!failed && lots && lots.length > 0 && (
            <ul className="nt-lots">
              {lots.map(l => {
                const t = craftTitle(l.title, l.auctionHouse);
                // the engine's call in the one grammar every surface prints ("2.6× under comps", lib/call-figures)
                const sig = liveSignalOf(l);
                const call = sig && sig.label === 'Below Market' ? callWords(sig.label, sig.pct) : null;
                const img = imageOf(l);
                return (
                  <li key={l.id} className="nt-lot">
                    <Link href={`/lot?id=${encodeURIComponent(l.id)}`} className="nt-lot-ph" tabIndex={-1} aria-hidden onClick={() => setTrail(lots.map(x => x.id), title, here())}>
                      {(l.auctionHouse || t).charAt(0)}
                      {img && <NoteThumb src={sizedImg(httpsImg(img), 160)} size={56} />}
                    </Link>
                    <Link href={`/lot?id=${encodeURIComponent(l.id)}`} className="nt-lot-t" title={t} onClick={() => setTrail(lots.map(x => x.id), title, here())}><span className="nt-t-s">{cutWords(t, 48)}</span><span className="nt-t-l">{cutWords(t, 110)}</span></Link>
                    <span className="nt-lot-m">{[l.auctionHouse, formatEstimate(l)].filter(Boolean).join(' · ')}</span>
                    <span className="nt-lot-v">{call ? <span className="lx-signal is-good">{call}</span> : null}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
      <div className="nt-next-pills">
        {links.map(l => <Link key={l.href} href={l.href} className="lx-pill lx-pill--sm">{l.label}</Link>)}
        {makers.slice(0, 4).map(m => <Link key={m.slug} href={makerHref(m.slug)} className="lx-pill lx-pill--sm">{m.label}</Link>)}
        {market && <Link href={MARKET_PATH[market]} className="lx-pill lx-pill--sm">All live {marketLabel ? inWords : 'lots'}</Link>}
        <Link href="/value" className="lx-pill lx-pill--sm lx-pill--ink">The value desk</Link>
      </div>
    </section>
  );
}
