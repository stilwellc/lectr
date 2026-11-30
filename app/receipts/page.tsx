'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useFullLotsOnDemand, retryFullLoad } from '../hooks/useRayData';
import { markFallbackProjections } from '../lib/page-data';
import ArtistNav from '../components/ArtistNav';
import { Colophon } from '../components/Terminal';
import RayEntrance, { RayLoading } from '../components/RayEntrance';
import { closeDayOf, getUpcomingCounts, formatPrice, formatDate, craftTitle, fmtSignedPct, localToday, overEstimatePct } from '../utils';
import { ARTIST_LABEL } from '../constants';
import { makerLineOf } from '../lib/lot-labels';
import type { AuctionLot } from '../types';
import { recordCoverage } from '../lib/record-lead';
import { setTrail } from '../lib/lot-trail';

/* THE TRUST PATH (Nov 30): a row opens its lot on the record's own trail (the
   lot page's Next walks the tape), and coming Back lands on the same row —
   the page's open state and scroll are kept for this tab. */
const lotHref = (id: string): string => `/lot?id=${encodeURIComponent(id)}`;
const RETURN_KEY = 'lectr:rx-return:v1';
interface ReturnState { y: number; all: boolean; settled: boolean }

/* ============================================================
   /receipts — THE RECORD. Two populations, never blended:

   1. THE REPLAYED RECORD — the historical backtest (every
      flag the engine would have raised, replayed over history).
      The strongest evidence, so it leads the page: one figure
      (the edge at the hammer) with its n, markets and years.
   2. THE FORWARD TAPE — calls the engine logged the night it
      made them (comps reads, bid projections), then graded
      against the price the lot sold for. Written BEFORE the
      outcome was knowable; the ledger is append-only, first
      call wins. One row per LOT, its calls as lines under it,
      one date header per sale day, twelve lots until asked.

   Below them, THE SETTLED FLAGS tape: lots that carried a
   Below Market signal while live and have since hammered —
   the flag was stamped in the nightly data before the sale.

   Honesty rules: a metric prints only past its n-gate (the
   gate is stated, not hidden); green is a hit and red a miss
   (the owner's rule); the two records never sum together.
   ============================================================ */

interface ReceiptRow {
  id: string; k: 'card' | 'vsbid' | 'gap' | 'quiet'; d: string; sd?: string;
  p: number; r: number; f?: number; m?: string;
  t: string | null; a: string | null; h: string | null;
}
interface CallsRecord {
  card: { n: number; graded: number; medRatio: number | null; within30Pct: number | null };
  vsbid: { n: number; graded: number; medRatio: number | null; belowHit: number | null };
  /** THE GAP + THE SLEEPERS (multi-lane engine, Aug 25) — optional so an
      older cached receipts.json renders the two original tiles unharmed */
  gap?: { n: number; graded: number; medRatio: number | null; floorHit: number | null };
  quiet?: { n: number; graded: number; medRatio: number | null; underPct: number | null };
  asOf: string;
}
interface ReceiptsFile { record: CallsRecord; rows: ReceiptRow[]; generatedAt: string }

/** a call within this share of the price paid is a hit (green); outside it, a miss (red) */
const HIT_BAND = 0.3;
/** the tape opens on this many lots; the rest wait behind "Show all" */
const TAPE_CAP = 12;
const KIND: Record<ReceiptRow['k'], string> = { card: 'comps call', vsbid: 'bid projection', gap: 'gap call', quiet: 'sleeper appraisal' };
const ptsText = (d: number): string => `${d >= 0 ? '+' : '−'}${Math.abs(Math.round(d * 10) / 10)} pts`;
/** a flag's gap in one unit: comps over the ask as a multiple (the /value column's) */
const gapMultiple = (pct: number): string => (pct > 400 ? '5×+' : `${(pct / 100 + 1).toFixed(1)}×`);

export default function ReceiptsPage() {
  // LAZY CORPUS (Sep 2026 perf pass). Everything on this page except the
  // Settled-flags tape — the forward ledger (receipts.json, 1KB), the replayed
  // record (backtest.json), the market summary — is phase-1 eager. Only
  // section 3 reads the sold corpus, so the corpus now opens on the reader's
  // ask (see the block below) instead of streaming at first paint. Measured:
  // 256.4MB → 10.8-11.0MB before network idle.
  const { allLots, lastCrawl, loading, fullLoaded, fullError, fullRequested, requestFullLots, backtest, market } =
    useFullLotsOnDemand(false);

  const [tape, setTape] = useState<ReceiptsFile | null | 'missing'>(null);
  useEffect(() => {
    let dead = false;
    fetch('/data/ray/receipts.json')
      .then(r => (r.ok ? r.json() : 'missing'))
      .then(j => { if (!dead) setTape(j as ReceiptsFile | 'missing'); })
      .catch(() => { if (!dead) setTape('missing'); });
    return () => { dead = true; };
  }, []);

  // the summary also rides market.json — the freshest of the two wins
  const record: CallsRecord | null = useMemo(() => {
    const fromMarket = (market?.markets?.all?.analytics as { callsRecord?: CallsRecord } | undefined)?.callsRecord ?? null;
    const fromTape = tape && tape !== 'missing' ? tape.record : null;
    if (fromMarket && fromTape) return fromMarket.asOf >= fromTape.asOf ? fromMarket : fromTape;
    return fromMarket ?? fromTape;
  }, [market, tape]);

  // FALLBACK PROJECTIONS HIDDEN (Sep 27 2026): a bid projection run off an
  // opening bid nobody has touched prints the SAME number for every such lot
  // ($691 ×3 on one night) — that is the ladder, not a read of the lot. One
  // rule (page-data markFallbackProjections), shared with /value's tape.
  const { rows, hiddenFb } = useMemo(() => {
    const all: ReceiptRow[] = tape && tape !== 'missing' ? tape.rows : [];
    const marked = markFallbackProjections(all);
    const kept = marked.filter(r => !(r as { fb?: 1 }).fb);
    return { rows: kept, hiddenFb: marked.length - kept.length };
  }, [tape]);

  /* ── settled flags — signals stamped while live, now hammered ── */
  const settledFlags = useMemo(() => {
    if (!fullLoaded) return [];
    const today = localToday();
    return (allLots as AuctionLot[])
      .filter(l => (l.priceUsd || 0) > 0 && (l.saleDate || '').slice(0, 10) < today)
      .map(l => ({ l, sig: l.signal ?? null }))
      .filter((x): x is { l: AuctionLot; sig: NonNullable<AuctionLot['signal']> } =>
        !!x.sig && x.sig.label === 'Below Market')
      .sort((a, b) => (b.l.saleDate || '').localeCompare(a.l.saleDate || ''))
      .slice(0, 20)
      .map(({ l, sig }) => ({ l, sig, vsEst: overEstimatePct(l) }));
  }, [allLots, fullLoaded]);

  const F = backtest?.flagged;
  const U = backtest?.unflagged;
  // (wave 3) the record leads on the hammer where both buckets carry it
  const ham = F?.hammerMedianPct != null && U?.hammerMedianPct != null;
  const fH = (ham ? F!.hammerMedianPct : F?.medianPerfPct) ?? 0;
  const uH = (ham ? U!.hammerMedianPct : U?.medianPerfPct) ?? 0;

  const cov = useMemo(() => recordCoverage(backtest as Parameters<typeof recordCoverage>[0]), [backtest]);
  const recScope = [
    cov.markets ? cov.markets.replace(/ \+ /g, ' and ') : null,
    cov.years ? `${cov.years[0]}–${cov.years[1]}` : null,
  ].filter(Boolean).join(' · ');

  // THE TAPE, ONE ROW PER LOT. A lot the engine called twice (its comps read
  // and its bid projection) printed as two full rows that read as duplicates;
  // its calls are lines under the one title now. A call is a HIT when it
  // landed within 30% of the price the lot sold for (the tape's own rule).
  const tape60 = useMemo(() => {
    const listed = rows.slice(0, 60);
    const lots: { id: string; sd: string; calls: ReceiptRow[] }[] = [];
    const at = new Map<string, number>();
    for (const r of listed) {
      const i = at.get(r.id);
      if (i != null) lots[i].calls.push(r);
      else { at.set(r.id, lots.length); lots.push({ id: r.id, sd: r.sd || '', calls: [r] }); }
    }
    const hits = listed.filter(r => Math.abs(r.r / r.p - 1) <= HIT_BAND).length;
    return { lots, n: listed.length, hits };
  }, [rows]);
  const [showAll, setShowAll] = useState(false);
  const shownLots = showAll ? tape60.lots : tape60.lots.slice(0, TAPE_CAP);
  const [measOpen, setMeasOpen] = useState(false);

  // ── THE WAY BACK. `canBack`: the reader arrived from another page of the
  // site, so the page offers the way back to it. The page's own history entry
  // carries a mark; finding it on mount means this is a return, and the open
  // state and scroll saved for this tab are put back.
  const [canBack, setCanBack] = useState(false);
  const returning = useRef<boolean | null>(null);
  const canSave = useRef(false);
  const live = useRef({ all: false, settled: false });
  useEffect(() => { live.current = { all: showAll, settled: fullRequested }; }, [showAll, fullRequested]);
  const pendingY = useRef(0);
  useEffect(() => {
    if (returning.current != null) return;
    const nav = (window as unknown as { navigation?: { canGoBack?: boolean } }).navigation;
    let sameSite = false;
    try { sameSite = !!document.referrer && new URL(document.referrer).origin === window.location.origin && new URL(document.referrer).pathname !== window.location.pathname; } catch { sameSite = false; }
    setCanBack(nav?.canGoBack ?? sameSite);
    returning.current = !!(window.history.state as { rxReturn?: unknown } | null)?.rxReturn;
    try { window.history.replaceState({ ...window.history.state, rxReturn: 1 }, ''); } catch { /* ignore */ }
    if (!returning.current) return;
    try {
      const saved = JSON.parse(window.sessionStorage.getItem(RETURN_KEY) || 'null') as Partial<ReturnState> | null;
      if (!saved) return;
      if (saved.all) setShowAll(true);
      if (saved.settled) requestFullLots();
      pendingY.current = typeof saved.y === 'number' ? saved.y : 0;
    } catch { /* nothing kept */ }
    // requestFullLots is the hook's stable opener
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const saveReturn = useCallback(() => {
    if (!canSave.current || window.location.pathname.replace(/\/+$/, '') !== '/receipts') return;
    try { window.sessionStorage.setItem(RETURN_KEY, JSON.stringify({ y: Math.round(window.scrollY), ...live.current })); } catch { /* private mode */ }
  }, []);
  const tapeReady = !loading && tape !== null;
  useEffect(() => {
    if (!tapeReady || canSave.current) return;
    const y = pendingY.current;
    const done = () => { canSave.current = true; };
    if (!(y > 0)) { done(); return; }
    let tries = 0;
    let timer = 0;
    const go = () => {
      window.scrollTo({ top: y, behavior: 'instant' as ScrollBehavior });
      if (Math.abs(window.scrollY - y) > 4 && tries++ < 25) timer = window.setTimeout(go, 80);
      else done();
    };
    timer = window.setTimeout(go, 30);
    return () => window.clearTimeout(timer);
  }, [tapeReady]);
  useEffect(() => {
    let raf = 0;
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; saveReturn(); }); };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); if (raf) cancelAnimationFrame(raf); };
  }, [saveReturn]);
  /** a row is being opened: keep the place, record the list as the trail */
  const openFrom = (ids: string[]) => {
    saveReturn();
    canSave.current = false;
    window.setTimeout(() => { canSave.current = true; }, 1500);
    setTrail(ids, 'The record', `${window.location.pathname}${window.location.search}`);
  };

  const pending = record && record.card.graded + record.vsbid.graded + (record.gap?.graded || 0) + (record.quiet?.graded || 0) === 0;

  return (
    <div className="terminal-shell" style={{ minHeight: '100vh', fontFamily: 'var(--font-sans), sans-serif' }}>
      <style dangerouslySetInnerHTML={{ __html: RECEIPTS_CSS }} />
      <ArtistNav activeSlug="receipts" upcomingCounts={getUpcomingCounts(allLots)} lastCrawl={lastCrawl ? formatDate(lastCrawl) : undefined} />

      {loading ? (
        <RayLoading />
      ) : (
        <RayEntrance animate>
          <section className="rail ray-enter rx-page">
            <header className="rx-top">
              {canBack && (
                <button type="button" className="rx-back" onClick={() => window.history.back()}>
                  <span aria-hidden="true">‹</span> Back
                </button>
              )}
              <h1 className="lx-h1">The public record</h1>
              <p className="lx-lede">
                Every call is a price the engine put on a lot before it sold, logged that night, never edited, then graded against what was paid.
              </p>
            </header>

            {/* ── THE SCORECARD: the replayed record's lead figure, its two
                supporting figures, then the forward tape's hit and miss tally.
                Two populations, each under its own label, never summed. ── */}
            {F && U && (
              <div className="lx-card rx-score ray-enter">
                <div className="rx-score-lead">
                  <span className="rx-score-k">The replayed record</span>
                  <span className={`rx-score-v${fH - uH > 0 ? ' is-good' : fH - uH < 0 ? ' is-bad' : ''}`}>{ptsText(fH - uH)}</span>
                  <span className="rx-score-w">the edge {ham ? 'at the hammer' : 'all-in'}, flagged over unflagged lots</span>
                  <span className="rx-score-s">n&nbsp;=&nbsp;{F.n.toLocaleString()} flags{recScope ? <> · {recScope}</> : null}</span>
                  <button type="button" className="rx-meas" aria-expanded={measOpen} aria-controls="rx-meas" onClick={() => setMeasOpen(v => !v)}>
                    How this is measured
                  </button>
                  {measOpen && (
                    <p id="rx-meas" className="lx-note rx-meas-note">
                      Every flag the engine would have raised is replayed over history and scored on what the lot did next:
                      flagged lots {fmtSignedPct(fH)} against unflagged lots {fmtSignedPct(uH)}, the median {ham ? 'hammer' : 'all-in price'} vs
                      the estimate. The edge is the difference. n&nbsp;=&nbsp;{F.n.toLocaleString()} flagged, {U.n.toLocaleString()} unflagged.
                    </p>
                  )}
                </div>
                <div className="rx-score-pair">
                  <div className="lx-stat" title={ham ? `All-in ${fmtSignedPct(F.medianPerfPct)}` : undefined}>
                    <span className={`lx-stat-v${fH > 0 ? ' is-good' : fH < 0 ? ' is-bad' : ''}`}>{fmtSignedPct(fH)}</span>
                    <span className="lx-stat-k">flagged lots, {ham ? 'hammer' : 'all-in'} vs estimate</span>
                  </div>
                  <div className="lx-stat" title={ham ? `All-in ${fmtSignedPct(U.medianPerfPct)}` : undefined}>
                    <span className="lx-stat-v">{fmtSignedPct(uH)}</span>
                    <span className="lx-stat-k">unflagged lots, the control</span>
                  </div>
                  {ham && (
                    <div className="lx-stat">
                      <span className="lx-stat-v">{ptsText(F.medianPerfPct - U.medianPerfPct)}</span>
                      <span className="lx-stat-k">the edge all-in, premium included</span>
                    </div>
                  )}
                </div>
                {tape60.n > 0 && (
                  <div className="rx-tally">
                    <div className="rx-tally-head">
                      <span>The forward tape · newest {tape60.n} graded calls</span>
                      {record && <i>as of {formatDate(record.asOf)}</i>}
                    </div>
                    <div className="rx-bar" role="img" aria-label={`${tape60.hits} of ${tape60.n} calls landed within 30% of the price paid; ${tape60.n - tape60.hits} missed by more`}>
                      <span className="rx-bar-hit" style={{ flexGrow: tape60.hits }} />
                      <span className="rx-bar-miss" style={{ flexGrow: tape60.n - tape60.hits }} />
                    </div>
                    <div className="rx-tally-foot">
                      <span className="is-good"><b>{tape60.hits}</b> landed within 30%</span>
                      <span className="is-bad"><b>{tape60.n - tape60.hits}</b> missed by more</span>
                    </div>
                  </div>
                )}
                <div className="rx-score-ctas">
                  <Link href="/value" className="lx-pill lx-pill--ink">See today&rsquo;s flags</Link>
                  <Link href="/value#record" className="lx-pill">The record by year</Link>
                </div>
              </div>
            )}

            {/* ── THE FORWARD TAPE ── */}
            <div className="lx-sec ray-enter rx-tapesec">
              <div className="lx-sec-head rx-sec-head">
                <div>
                  <h2 className="lx-h2">The forward tape</h2>
                  <p className="lx-sec-note">Calls logged live, before the sale, graded once the lot sold.</p>
                </div>
                {record && !(F && U && tape60.n > 0) && <span className="lx-kicker" style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>as of {formatDate(record.asOf)}</span>}
              </div>

              {!record && (
                <p className="lx-note">The forward ledger opened Aug&nbsp;2026. Its first graded summary lands with the next nightly build.</p>
              )}

              {pending && record && (
                <p className="lx-note rx-gap">
                  The tape is accruing: {record.card.n + record.vsbid.n} calls logged, none settled yet.
                  Every row below appears the night its lot hammers. Nothing is recomputed after the fact.
                </p>
              )}

              {tape60.n > 0 && (
                <div className="rx-tape">
                  {shownLots.map((g, i) => {
                    const r0 = g.calls.find(c => c.t) || g.calls[0];
                    const newDay = i === 0 || shownLots[i - 1].sd !== g.sd;
                    return (
                      <React.Fragment key={g.id}>
                        {newDay && <div className="rx-day">{g.sd ? <>Sold {formatDate(g.sd)}</> : <>Sale date not on file</>}</div>}
                        <Link href={lotHref(g.id)} className="rx-lot" onClick={() => openFrom(shownLots.map(x => x.id))}>
                          <span className="rx-lot-t">
                            <span>{r0.t ? craftTitle(r0.t) : g.id}</span>
                            {(r0.a || r0.h) ? <b>{[r0.a ? (ARTIST_LABEL[r0.a] || r0.a) : null, r0.h].filter(Boolean).join(' · ')}</b> : null}
                          </span>
                          <span className="rx-calls">
                            {g.calls.map(r => {
                              const delta = Math.round((r.r / r.p - 1) * 100);
                              const hit = Math.abs(r.r / r.p - 1) <= HIT_BAND;
                              return (
                                <span key={r.k} className="rx-call" title={
                                  r.k === 'card' ? `Comps read, logged ${r.d}`
                                  : r.k === 'gap' ? `Gap shelf call, logged ${r.d}${r.f ? ` · floor ${formatPrice(r.f)}` : ''}`
                                  : r.k === 'quiet' ? `Sleeper appraisal, logged ${r.d}${r.f ? ` · opened ${formatPrice(r.f)}` : ''}`
                                  : `Bid projection, logged ${r.d}${r.f ? ` · floor ${formatPrice(r.f)}` : ''}`}>
                                  <span className="rx-call-w">{KIND[r.k] || r.k} <b>{formatPrice(r.p)}</b> → sold <b>{formatPrice(r.r)}</b></span>
                                  {/* green is good and red is bad (the owner's rule): within 30% is a hit */}
                                  <span className={`lx-signal rx-call-d ${hit ? 'is-good' : 'is-bad'}`}>
                                    {fmtSignedPct(delta)}<span className="sr-only"> {hit ? 'within 30% of the price paid' : 'more than 30% from the price paid'}</span>
                                  </span>
                                </span>
                              );
                            })}
                          </span>
                        </Link>
                      </React.Fragment>
                    );
                  })}
                  {tape60.lots.length > TAPE_CAP && (
                    <div className="rx-more">
                      <button type="button" className="lx-pill" aria-expanded={showAll} onClick={() => setShowAll(v => !v)}>
                        {showAll ? `Show the first ${TAPE_CAP}` : `Show all ${tape60.lots.length} lots`}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* the definitions, the sleepers' figure and what is left off: one disclosure */}
              <details className="rx-disc">
                <summary>How the record is measured</summary>
                <div className="rx-disc-in">
                  <dl className="rx-defs">
                    <div><dt>A call</dt><dd>A price the engine put on a lot before it sold, logged that night and never edited. When the lot sells, the call is judged against what was paid.</dd></div>
                    <div><dt>Hammer and all-in</dt><dd>The hammer is the winning bid; all-in is the hammer plus the buyer&rsquo;s premium. Each figure names which it uses. Tape calls are all-in.</dd></div>
                    <div><dt>Comps call</dt><dd>The median of comparable sales (comps) for the lot.</dd></div>
                    <div><dt>Bid projection</dt><dd>The live bid scaled by how that room usually closes.</dd></div>
                    <div><dt>Green and red</dt><dd>A call that landed within 30% of the price the lot sold for is a hit (green); outside it, a miss (red).{tape60.lots.length < tape60.n ? <> The newest {tape60.n} calls cover {tape60.lots.length} lots; some were called twice.</> : null}</dd></div>
                    <div><dt>The replayed record</dt><dd>Every flag the engine would have raised, replayed over history and scored on what the lot did next: flagged lots against unflagged lots, median {ham ? 'hammer' : 'all-in price'} vs estimate{F && U ? <> · n&nbsp;=&nbsp;{F.n.toLocaleString()} flagged, {U.n.toLocaleString()} unflagged</> : null}{recScope ? <> · {recScope}</> : null}.</dd></div>
                    {record?.quiet && (
                      <div>
                        <dt>Sleepers</dt>
                        <dd>
                          Lots the engine called fairly priced, with no bids.{' '}
                          {record.quiet.medRatio != null
                            ? <>
                                {record.quiet.medRatio < 1
                                  ? <>The median sleeper sold <b className="is-bad">{Math.abs(Math.round((record.quiet.medRatio - 1) * 100))}% under</b> the engine&rsquo;s appraisal: on quiet lots the appraisal has run high.</>
                                  : <>The median sleeper sold <b>{Math.round((record.quiet.medRatio - 1) * 100)}% over</b> the engine&rsquo;s appraisal.</>}
                                {' '}Both all-in · {record.quiet.underPct}% sold at or below the appraisal · {record.quiet.graded} graded.
                              </>
                            : <>{record.quiet.graded} of {record.quiet.n} calls settled so far; the median publishes once 20 have sold, graded against the appraisal, both all-in.</>}
                        </dd>
                      </div>
                    )}
                    {hiddenFb > 0 && (
                      <div><dt>Left off the list</dt><dd>{hiddenFb} opening-bid {hiddenFb === 1 ? 'projection' : 'projections'}: the same starting bid projects the same number for every unbid lot, so it says nothing about the lot. They still count in the summary.</dd></div>
                    )}
                    <div><dt>Two records</dt><dd>Never blended: the forward tape grades calls logged before each sale; the replayed record re-runs the whole history. Both print their n and abstain below it.</dd></div>
                  </dl>
                </div>
              </details>
            </div>

            {/* ── 3 · SETTLED FLAGS — stamped live, judged at the hammer ──
                THE ONE corpus-fed block on this page (everything above is
                receipts.json + backtest.json + market.json, all eager). It is
                also the page's cheapest content to defer: at most 20 rows of
                already-settled history, against the whole sold book. So it
                opens on the ask — home's "Show the archive" pattern — instead
                of streaming the corpus at first paint. Nothing is withheld:
                the head, the promise and the button are always printed, and
                the tape is one click away.

                HONESTY: the list is `fullLoaded`-gated, never drawn from a
                half-arrived corpus — a settled-flags tape missing shards is a
                silently short record, not a slow one. */}
            <div className="lx-sec ray-enter rx-last" aria-busy={fullRequested && !fullLoaded ? true : undefined}>
              <div className="lx-sec-head">
                <div>
                  <h2 className="lx-h2">Recently settled flags</h2>
                  <p className="lx-sec-note">Flagged while live, since sold, judged against the estimate.</p>
                </div>
                {!fullRequested && (
                  <button type="button" className="lx-pill lx-pill--sm" aria-expanded={false} onClick={requestFullLots}>
                    Show the settled flags
                  </button>
                )}
              </div>

              {!fullRequested ? null : fullError && !fullLoaded ? (
                <div className="rx-retry">
                  <p className="lx-note is-bad">The sold book didn&rsquo;t load, so the settled flags can&rsquo;t be read.</p>
                  <button type="button" className="lx-pill lx-pill--sm" onClick={() => retryFullLoad()}>Try again</button>
                </div>
              ) : !fullLoaded ? (
                /* the quiet arrival state — the tape's own shape, held at its
                   own height. No spinner, no shifted layout, no partial rows. */
                <>
                  <div className="rcp-tape">
                    <div className="rcp-cols kicker" aria-hidden>
                      <span>Sold</span>
                      <span>Lot</span>
                      <span style={{ textAlign: 'right' }}>Flagged</span>
                      <span style={{ textAlign: 'right' }}>Sold for</span>
                      <span style={{ textAlign: 'right' }}>vs estimate</span>
                    </div>
                    {[0, 1, 2, 3, 4, 5].map(i => (
                      <div key={i} className="rcp-cols rcp-row" aria-hidden>
                        <span className="ray-sk" style={{ width: 68, height: 11 }} />
                        <span className="ray-sk" style={{ width: '58%', height: 11 }} />
                        <span className="ray-sk" style={{ width: 52, height: 11, marginLeft: 'auto' }} />
                        <span className="ray-sk" style={{ width: 62, height: 11, marginLeft: 'auto' }} />
                        <span className="ray-sk" style={{ width: 44, height: 11, marginLeft: 'auto' }} />
                      </div>
                    ))}
                  </div>
                  <p className="lx-figure-cap">Reading the settled flags off the full book&hellip;</p>
                </>
              ) : settledFlags.length === 0 ? (
                <p className="lx-note">No flagged lot on the current book has settled yet.</p>
              ) : (
                <>
                  <div className="rcp-tape">
                    <div className="rcp-cols kicker" aria-hidden>
                      <span>Sold</span>
                      <span>Lot</span>
                      <span style={{ textAlign: 'right' }}>Flagged</span>
                      <span style={{ textAlign: 'right' }}>Sold for</span>
                      <span style={{ textAlign: 'right' }}>vs estimate</span>
                    </div>
                    {settledFlags.map(({ l, sig, vsEst }) => (
                      <Link key={l.id} href={lotHref(l.id)} className="rcp-cols rcp-row" onClick={() => openFrom(settledFlags.map(x => x.l.id))}>
                        <span className="rcp-date">{formatDate(closeDayOf(l))}</span>
                        <span className="rcp-work">{makerLineOf(l).name && <><b>{makerLineOf(l).name}</b> </>}{craftTitle(l.title, l.auctionHouse)}</span>
                        <span className="rcp-num">{gapMultiple(Math.abs(Math.round(sig.pct)))}<span className="rcp-kind">under comps</span></span>
                        <span className="rcp-num" style={{ fontWeight: 600 }}>{formatPrice(l.priceUsd!)}</span>
                        <span className="rcp-num" style={vsEst != null ? { color: vsEst > 0 ? 'var(--color-up)' : vsEst < 0 ? 'var(--color-down-text)' : 'var(--color-text-muted)', fontWeight: 600 } : { color: 'var(--color-text-faint)' }}>
                          {vsEst != null ? fmtSignedPct(Math.round(vsEst)) : '—'}
                        </span>
                      </Link>
                    ))}
                  </div>
                </>
              )}
            </div>
          </section>
        </RayEntrance>
      )}
      <Colophon record={F ? { n: F.n, medianPerfPct: F.medianPerfPct, hammerMedianPct: F.hammerMedianPct ?? null } : null} />
    </div>
  );
}

/* The page's own styles, built from the shared layer's tokens (lectr-system.css). */
const RECEIPTS_CSS = `
  /* the shared roles re-resolved in the shell's scope */
  .terminal-shell {
    --lx-ground: var(--color-bg);
    --lx-raised: var(--color-bg-elevated, var(--color-bg));
    --lx-ink: var(--color-fg);
    --lx-ink-2: var(--color-text-secondary);
    --lx-ink-3: var(--color-text-muted);
    --lx-line: var(--hairline, rgba(28, 25, 23, 0.10));
    --lx-good: var(--color-up);
    --lx-bad: var(--color-down-text, var(--color-down));
  }
  .rx-page { padding-top: var(--s-6); padding-bottom: var(--s-8); }
  .rx-top { display: flex; flex-direction: column; gap: 10px; }
  .rx-top .lx-h1 { font-size: 40px; letter-spacing: -0.025em; }
  .rx-back {
    align-self: flex-start; display: inline-flex; align-items: center; gap: 6px; min-height: 44px; margin: -10px 0 -6px -4px; padding: 0 10px 0 4px;
    border: 0; background: none; cursor: pointer; font-family: var(--font-sans), sans-serif; font-size: 14px; color: var(--lx-ink-2);
  }
  .rx-back span { font-size: 20px; line-height: 1; margin-top: -2px; }
  .rx-back:hover { color: var(--lx-ink); }
  .rx-back:focus-visible, .rx-meas:focus-visible { outline: 2px solid var(--lx-ink); outline-offset: 2px; border-radius: 6px; }
  .rx-meas {
    align-self: flex-start; min-height: 36px; padding: 4px 0 0; border: 0; background: none; cursor: pointer;
    font-family: var(--font-sans), sans-serif; font-size: 12.5px; color: var(--lx-ink-3);
    text-decoration: underline; text-decoration-color: var(--color-border-mid, var(--lx-line)); text-underline-offset: 3px;
  }
  .rx-meas:hover { color: var(--lx-ink); }
  .rx-meas-note { margin: 4px 0 0; font-size: 13px; line-height: 1.55; }
  .rx-top .lx-lede { max-width: 56ch; font-size: 16px; line-height: 1.5; }
  .rx-gap { margin-top: var(--s-4); }
  .rx-retry { display: flex; align-items: center; gap: var(--s-3); flex-wrap: wrap; }

  /* THE SCORECARD */
  .rx-score { margin-top: var(--s-5); padding: var(--s-6); display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); gap: var(--s-6) 56px; align-items: end; }
  .rx-score-lead { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .rx-score-k { font-size: 13px; color: var(--lx-ink-3); }
  .rx-score-v { font-size: 88px; font-weight: 300; letter-spacing: -0.045em; line-height: 0.98; color: var(--lx-ink); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .rx-score-v.is-good { color: var(--lx-good); }
  .rx-score-v.is-bad { color: var(--lx-bad); }
  .rx-score-w { margin-top: 6px; font-size: 17px; line-height: 1.35; color: var(--lx-ink); }
  .rx-score-s { font-size: 13px; color: var(--lx-ink-3); font-variant-numeric: tabular-nums; }
  .rx-score-pair { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--s-5); min-width: 0; }
  .rx-score-pair .lx-stat { gap: 5px; padding-left: var(--s-4); border-left: 1px solid var(--lx-line); }
  .rx-score-pair .lx-stat-v { font-size: 28px; }
  .rx-score-pair .lx-stat-k { font-size: 12.5px; line-height: 1.4; }
  .rx-tally { grid-column: 1 / -1; padding-top: var(--s-5); border-top: 1px solid var(--lx-line); }
  .rx-tally-head { display: flex; align-items: baseline; justify-content: space-between; gap: 2px 12px; flex-wrap: wrap; font-size: 14px; color: var(--lx-ink); }
  .rx-tally-head i { font-style: normal; font-size: 12.5px; color: var(--lx-ink-3); font-variant-numeric: tabular-nums; }
  .rx-bar { display: flex; gap: 3px; height: 10px; margin-top: 12px; }
  .rx-bar span { flex: 1 1 0; min-width: 4px; border-radius: 3px; }
  .rx-bar-hit { background: var(--lx-good); }
  .rx-bar-miss { background: var(--lx-bad); opacity: 0.85; }
  .rx-tally-foot { display: flex; justify-content: space-between; gap: 12px; margin-top: 8px; font-size: 13px; font-variant-numeric: tabular-nums; }
  .rx-tally-foot b { font-weight: 600; }
  .rx-tally-foot .is-good { color: var(--lx-good); }
  .rx-tally-foot .is-bad { color: var(--lx-bad); }
  .rx-score-ctas { grid-column: 1 / -1; display: flex; gap: var(--s-2); flex-wrap: wrap; }

  /* the tape: a date header per sale day, one cell per lot, its calls as lines */
  .rx-tapesec { margin-top: var(--s-7); }
  .rx-sec-head { border-bottom: 0; padding-bottom: 0; margin-bottom: var(--s-2); }
  .rx-day {
    padding: var(--s-5) 0 var(--s-2); font-size: 13px; font-weight: 500; color: var(--lx-ink);
    border-bottom: 1px solid var(--lx-line); font-variant-numeric: tabular-nums;
  }
  .rx-lot {
    display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 420px); gap: 8px 40px; align-items: center;
    padding: 14px 0; min-height: 56px;
    border-bottom: 1px solid var(--lx-line);
    color: inherit; text-decoration: none;
    transition: background .18s ease;
  }
  @media (hover: hover) { .rx-lot:hover { background: var(--color-hover-item, rgba(28, 25, 23, 0.04)); } }
  .rx-lot-t { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .rx-lot-t > span { font-size: 15px; font-weight: 450; line-height: 1.35; color: var(--lx-ink); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .rx-lot-t b { font-size: 12.5px; font-weight: 400; color: var(--lx-ink-3); }
  .rx-calls { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .rx-call { display: flex; align-items: center; justify-content: space-between; gap: var(--s-3); font-size: 13.5px; color: var(--lx-ink-3); font-variant-numeric: tabular-nums; }
  .rx-call-w { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .rx-call-w b { font-family: var(--font-mono), monospace; font-size: 13px; font-weight: 400; color: var(--lx-ink); }
  .rx-call-d { flex: none; min-width: 66px; justify-content: center; font-family: var(--font-mono), monospace; font-size: 12.5px; min-height: 24px; padding: 0 9px; }
  .rx-call-d::before { display: none; }
  .rx-more { display: flex; justify-content: center; padding-top: var(--s-5); }

  /* the definitions: one disclosure */
  .rx-disc { margin-top: var(--s-6); border-block: 1px solid var(--lx-line); }
  .rx-disc > summary {
    position: relative; display: flex; align-items: center; min-height: 52px; padding-right: 28px;
    cursor: pointer; list-style: none; font-size: 15px; color: var(--lx-ink);
  }
  .rx-disc > summary::-webkit-details-marker { display: none; }
  .rx-disc > summary::after {
    content: ''; position: absolute; right: 4px; top: 20px; width: 8px; height: 8px;
    border-right: 1.5px solid var(--lx-ink-2); border-bottom: 1.5px solid var(--lx-ink-2); transform: rotate(45deg);
    transition: transform .18s ease;
  }
  .rx-disc[open] > summary::after { transform: rotate(-135deg); top: 24px; }
  .rx-disc > summary:focus-visible { outline: 2px solid var(--lx-ink); outline-offset: 2px; }
  .rx-disc-in { padding-bottom: var(--s-4); }
  .rx-defs { margin: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 48px; }
  .rx-defs > div { padding: 12px 0; border-top: 1px solid var(--lx-line); }
  .rx-defs dt { font-size: 13.5px; font-weight: 500; color: var(--lx-ink); margin-bottom: 3px; }
  .rx-defs dd { margin: 0; font-size: 13.5px; line-height: 1.5; color: var(--lx-ink-2); }
  .rx-defs dd b { font-weight: 500; }
  .rx-last { padding-bottom: var(--s-5); }
  .rx-last .lx-sec-head { border-bottom: 0; padding-bottom: 0; align-items: center; }

  @media (max-width: 899px) {
    .rx-score { grid-template-columns: minmax(0, 1fr); gap: var(--s-5); padding: var(--s-5); }
    .rx-score-v { font-size: 64px; }
    .rx-lot { grid-template-columns: minmax(0, 1fr); }
    .rx-defs { grid-template-columns: minmax(0, 1fr); }
  }
  @media (max-width: 640px) {
    .rx-page { padding-top: var(--s-5); padding-bottom: var(--s-7); }
    .rx-top .lx-lede { font-size: 15px !important; }
    .rx-score { margin-top: var(--s-4); padding: 18px 16px; gap: 18px; }
    .rx-score-v { font-size: 32px; letter-spacing: -0.03em; line-height: 1.05; }
    .rx-score-w { font-size: 15px; margin-top: 2px; }
    .rx-score-pair { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0; border-top: 1px solid var(--lx-line); padding-top: 14px; }
    .rx-score-pair .lx-stat { padding: 0 10px; }
    .rx-score-pair .lx-stat:first-child { padding-left: 0; border-left: 0; }
    .rx-score-pair .lx-stat-v { font-size: 20px; }
    .rx-score-pair .lx-stat-k { font-size: 12px; }
    .rx-tally { padding-top: 16px; }
    .rx-tally-head { font-size: 13.5px; }
    .rx-score-ctas { flex-wrap: nowrap; }
    .rx-score-ctas .lx-pill { flex: 1 1 0; padding: 0 10px; min-height: 44px; }
    .rx-tapesec { margin-top: var(--s-6); }
    .rx-lot { padding: 12px 0; }
    .rx-call { font-size: 13px; }
    .rx-more .lx-pill { width: 100%; min-height: 48px; }
    .rx-last .lx-sec-head .lx-pill { width: 100%; }
  }
`;
