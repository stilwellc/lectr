'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useFullLotsOnDemand, retryFullLoad } from '../hooks/useRayData';
import { markFallbackProjections } from '../lib/page-data';
import ArtistNav from '../components/ArtistNav';
import { Colophon } from '../components/Terminal';
import RayEntrance from '../components/RayEntrance';
import { closeDayOf, getUpcomingCounts, formatPrice, formatDate, craftTitle, fmtSignedPct, localToday, overEstimatePct } from '../utils';
import { ARTIST_LABEL } from '../constants';
import { makerLineOf } from '../lib/lot-labels';
import type { AuctionLot } from '../types';
import { recordCoverage } from '../lib/record-lead'; // what the record covers: markets, years
import { callWords } from '../lib/call-figures';
import { setTrail } from '../lib/lot-trail';

/* THE TRUST PATH (Nov 30): a row opens its lot on the record's own trail (the
   lot page's Next walks the tape), and coming Back lands on the same row —
   the page's open state and scroll are kept for this tab. */
const lotHref = (id: string): string => `/lot?id=${encodeURIComponent(id)}`;
const RETURN_KEY = 'lectr:rx-return:v1';
interface ReturnState { y: number; all: boolean; settled: boolean; lanes?: string[] }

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
/* THE LANES (Nov 30). The tape holds different kinds of call, and they are not one record: a comps call is the
   engine's read of what a lot is worth; a bid projection only scales the live bid. Each lane is its own section with
   its own tally, the comps calls first; a projection's "off by 316%" can no longer read as the engine's main record. */
interface Lane { key: string; kinds: ReceiptRow['k'][]; title: string; many: string; note: string }
const LANES: Lane[] = [
  { key: 'comps', kinds: ['card'], title: 'Comps calls', many: 'comps calls', note: 'What comparable lots sold for, logged before the sale and graded once the lot sold.' },
  { key: 'bids', kinds: ['vsbid', 'gap'], title: 'Bid projections', many: 'bid projections', note: 'A separate lane, not the comps record: the live bid scaled by how that room usually closes.' },
  { key: 'sleepers', kinds: ['quiet'], title: 'Sleeper appraisals', many: 'sleeper appraisals', note: 'A separate lane: lots the engine called fairly priced while they had no bids.' },
];
const isHit = (r: { p: number; r: number }): boolean => Math.abs(r.r / r.p - 1) <= HIT_BAND;
const ptsText = (d: number): string => `${d >= 0 ? '+' : '−'}${Math.abs(Math.round(d * 10) / 10)} pts`;
/** how far a call landed from the price paid, in words: "within 5%" (a hit) / "off by 316%" (a miss). The colour and
 *  the words say the same thing; no tick, no cross, no sign to fight them. */
const landedText = (hit: boolean, deltaPct: number): string => `${hit ? 'within' : 'off by'} ${Math.abs(deltaPct).toLocaleString()}%`;
/** "Dec 9" in the reader's year, "Dec 9, 2025" otherwise; a date that does not parse prints nothing wrong */
const dayText = (day: string | null | undefined): string => {
  if (!day || isNaN(new Date(day).getTime())) return 'date not on file';
  const full = formatDate(day);
  return full.endsWith(`, ${localToday().slice(0, 4)}`) ? full.replace(/, \d{4}$/, '') : full;
};
/** a call's grade is only printable when both prices are real */
const gradable = (r: { p: number; r: number }): boolean => r.p > 0 && r.r > 0 && Number.isFinite(r.r / r.p);

export default function ReceiptsPage() {
  // LAZY CORPUS (Sep 2026 perf pass). Everything on this page except the
  // Settled-flags tape — the forward ledger (receipts.json, 1KB), the replayed
  // record (backtest.json), the market summary — is phase-1 eager. Only
  // section 3 reads the sold corpus, so the corpus now opens on the reader's
  // ask (see the block below) instead of streaming at first paint. Measured:
  // 256.4MB → 10.8-11.0MB before network idle.
  const ray = useFullLotsOnDemand(false);
  const { allLots, lastCrawl, loading, fullLoaded, fullError, fullRequested, requestFullLots, backtest, market } = ray;
  // the eager payload failed outright: the scorecard cannot print, and the page says so
  const loadError = !loading && !backtest && !!(ray as { error?: string | null }).error;

  const [tape, setTape] = useState<ReceiptsFile | null | 'missing'>(null);
  const [tapeTry, setTapeTry] = useState(0);
  useEffect(() => {
    let dead = false;
    fetch('/data/ray/receipts.json', tapeTry ? { cache: 'reload' } : undefined)
      .then(r => (r.ok ? r.json() : 'missing'))
      .then(j => { if (!dead) setTape(j && typeof j === 'object' && Array.isArray((j as ReceiptsFile).rows) ? (j as ReceiptsFile) : 'missing'); })
      .catch(() => { if (!dead) setTape('missing'); });
    return () => { dead = true; };
  }, [tapeTry]);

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
    const kept = marked.filter(r => !(r as { fb?: 1 }).fb && gradable(r));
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
    // the tape's own day order (newest sale first); inside a day the hits come first
    const dayAt = new Map<string, number>();
    for (const r of listed) { const d = r.sd || ''; if (!dayAt.has(d)) dayAt.set(d, dayAt.size); }
    const lanes = LANES.map(L => {
      const calls = listed.filter(r => L.kinds.includes(r.k));
      const lots: { id: string; sd: string; calls: ReceiptRow[]; hit: boolean; at: number }[] = [];
      const at = new Map<string, number>();
      for (const r of calls) {
        const i = at.get(r.id);
        if (i != null) { lots[i].calls.push(r); lots[i].hit = lots[i].hit || isHit(r); }
        else { at.set(r.id, lots.length); lots.push({ id: r.id, sd: r.sd || '', calls: [r], hit: isHit(r), at: lots.length }); }
      }
      lots.sort((a, b) => (dayAt.get(a.sd)! - dayAt.get(b.sd)!) || (Number(b.hit) - Number(a.hit)) || (a.at - b.at));
      return { ...L, lots, n: calls.length, hits: calls.filter(isHit).length };
    }).filter(l => l.n > 0);
    return { lanes, n: listed.length, nLots: new Set(listed.map(r => r.id)).size };
  }, [rows]);
  /** the lane the page leads with (the comps calls, where the tape holds any) and the lanes under it */
  const lead = tape60.lanes[0] ?? null;
  const others = tape60.lanes.slice(1);
  const [openLanes, setOpenLanes] = useState<string[]>([]);
  const [showAll, setShowAll] = useState(false);
  const shownLots = lead ? (showAll ? lead.lots : lead.lots.slice(0, TAPE_CAP)) : [];
  const [measOpen, setMeasOpen] = useState(false);
  const tapeTop = useRef<HTMLDivElement | null>(null);
  /** folding the tape back must not strand the reader far below it */
  const toggleAll = () => {
    const closing = showAll;
    setShowAll(v => !v);
    if (!closing) return;
    requestAnimationFrame(() => {
      const el = tapeTop.current;
      if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'start', behavior: 'instant' as ScrollBehavior });
    });
  };

  // ── THE WAY BACK. `canBack`: the reader arrived from another page of the
  // site, so the page offers the way back to it. The page's own history entry
  // carries a mark; finding it on mount means this is a return, and the open
  // state and scroll saved for this tab are put back.
  const [canBack, setCanBack] = useState(false);
  const returning = useRef<boolean | null>(null);
  const canSave = useRef(false);
  const live = useRef<{ all: boolean; settled: boolean; lanes: string[] }>({ all: false, settled: false, lanes: [] });
  useEffect(() => { live.current = { all: showAll, settled: fullRequested, lanes: openLanes }; }, [showAll, fullRequested, openLanes]);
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
      if (Array.isArray(saved.lanes) && saved.lanes.length) setOpenLanes(saved.lanes.filter(x => typeof x === 'string'));
      if (saved.settled) requestFullLots();
      pendingY.current = typeof saved.y === 'number' ? saved.y : 0;
    } catch { /* nothing kept */ }
    // requestFullLots is the hook's stable opener
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const saveReturn = useCallback(() => {
    if (!canSave.current || window.location.pathname.replace(/\/+$/, '') !== '/receipts') return;
    // the router can rewrite this entry's state after mount and drop the mark: put it back before leaving
    try { if (!(window.history.state as { rxReturn?: unknown } | null)?.rxReturn) window.history.replaceState({ ...window.history.state, rxReturn: 1 }, ''); } catch { /* ignore */ }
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

  /** a lane's rows: a date header per sale day, one cell per lot, its calls as lines */
  const tapeRows = (list: { id: string; sd: string; calls: ReceiptRow[] }[]) => list.map((g, i) => {
    const r0 = g.calls.find(c => c.t) || g.calls[0];
    const newDay = i === 0 || list[i - 1].sd !== g.sd;
    return (
      <React.Fragment key={g.id}>
        {newDay && <h3 className="rx-day">{g.sd ? <>Sold {dayText(g.sd)}</> : <>Sale date not on file</>}</h3>}
        <Link href={lotHref(g.id)} className="rx-lot" onClick={() => openFrom(list.map(x => x.id))}>
          <span className="rx-lot-t">
            <span title={r0.t ? craftTitle(r0.t) : undefined}>{r0.t ? craftTitle(r0.t) : r0.h ? `${r0.h} lot (title not on file)` : 'Untitled lot'}</span>
            {(r0.a || r0.h) ? <b>{[r0.a ? (ARTIST_LABEL[r0.a] || r0.a) : null, r0.h].filter(Boolean).join(' · ')}</b> : null}
          </span>
          <span className="rx-calls">
            {g.calls.map(r => {
              const delta = Math.round((r.r / r.p - 1) * 100);
              const hit = isHit(r);
              return (
                <span key={r.k} className="rx-call" title={
                  r.k === 'card' ? `Comps read, logged ${dayText(r.d)}`
                  : r.k === 'gap' ? `Gap shelf call, logged ${dayText(r.d)}${r.f ? ` · floor ${formatPrice(r.f)}` : ''}`
                  : r.k === 'quiet' ? `Sleeper appraisal, logged ${dayText(r.d)}${r.f ? ` · opened ${formatPrice(r.f)}` : ''}`
                  : `Bid projection, logged ${dayText(r.d)}${r.f ? ` · floor ${formatPrice(r.f)}` : ''}`}>
                  <span className="rx-call-w">{KIND[r.k] || r.k} <b>{formatPrice(r.p)}</b> → sold <b>{formatPrice(r.r)}</b></span>
                  {/* green is good and red is bad (the owner's rule): within 30% is a hit */}
                  <span className={`lx-signal rx-call-d ${hit ? 'is-good' : 'is-bad'}`}>
                    {landedText(hit, delta)}<span className="sr-only"> {delta === 0 ? 'of' : delta > 0 ? 'under' : 'over'} the price paid, {hit ? 'a hit' : 'a miss'}</span>
                  </span>
                </span>
              );
            })}
          </span>
        </Link>
      </React.Fragment>
    );
  });

  const pending = record && record.card.graded + record.vsbid.graded + (record.gap?.graded || 0) + (record.quiet?.graded || 0) === 0;

  return (
    <div className="terminal-shell" style={{ minHeight: '100vh', fontFamily: 'var(--font-sans), sans-serif' }}>
      <style dangerouslySetInnerHTML={{ __html: RECEIPTS_CSS }} />
      <ArtistNav activeSlug="receipts" upcomingCounts={getUpcomingCounts(allLots)} lastCrawl={lastCrawl ? formatDate(lastCrawl) : undefined} />

      {(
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
            {loading && !(F && U) && (
              <div className="lx-card rx-score rx-score-sk" aria-busy="true" aria-label="Loading the record">
                <div className="rx-tally" aria-hidden="true">
                  <span className="lx-skel lx-skel-line" style={{ width: 240, marginTop: 0 }} />
                  <span className="lx-skel rx-sk-bar" />
                  <span className="lx-skel lx-skel-line" style={{ width: 160 }} />
                </div>
                <div className="rx-score-lead" aria-hidden="true">
                  <span className="lx-skel lx-skel-line" style={{ width: 130, marginTop: 0 }} />
                  <span className="lx-skel rx-sk-fig" />
                  <span className="lx-skel lx-skel-line" style={{ width: '82%' }} />
                  <span className="lx-skel lx-skel-line" style={{ width: '56%' }} />
                </div>
                <div className="rx-score-pair" aria-hidden="true">
                  {[0, 1, 2].map(i => (
                    <div key={i} className="lx-stat">
                      <span className="lx-skel rx-sk-stat" />
                      <span className="lx-skel lx-skel-line" style={{ width: '80%' }} />
                    </div>
                  ))}
                </div>
                <div className="rx-score-ctas" aria-hidden="true"><span className="lx-skel rx-sk-pill" /><span className="lx-skel rx-sk-pill" /></div>
              </div>
            )}
            {loadError && (
              <div className="rx-state" role="status">
                <p>The replayed record didn&rsquo;t load.</p>
                <div className="rx-state-links">
                  <button type="button" className="lx-pill lx-pill--sm lx-pill--ink" onClick={() => retryFullLoad()}>Try again</button>
                </div>
              </div>
            )}
            {F && U && (
              <div className="lx-card rx-score ray-enter">
                {/* THE LEAD (Nov 30, critic 24): how the comps calls landed, hits first. The replayed edge follows it. */}
                {lead && (
                  <div className="rx-tally">
                    <div className="rx-tally-head">
                      <span>The forward tape · {lead.many}</span>
                      {record && <i>as of {dayText(record.asOf)}</i>}
                    </div>
                    <p className="rx-tally-lead"><b>{lead.hits} of {lead.n}</b> landed within 30% of the price paid</p>
                    <div className="rx-bar" role="img" aria-label={`${lead.hits} of ${lead.n} ${lead.many} landed within 30% of the price paid; ${lead.n - lead.hits} missed by more`}>
                      {lead.hits > 0 && <span className="rx-bar-hit" style={{ flexGrow: lead.hits }} />}
                      {lead.n - lead.hits > 0 && <span className="rx-bar-miss" style={{ flexGrow: lead.n - lead.hits }} />}
                    </div>
                    <div className="rx-tally-foot">
                      <span className="is-good"><b>{lead.hits}</b> landed</span>
                      {lead.n - lead.hits > 0 && <span className="is-bad"><b>{lead.n - lead.hits}</b> missed by more</span>}
                    </div>
                    <p className="rx-tally-scope">
                      From the newest {tape60.n} graded calls{others.length ? <>; the {others.map(o => `${o.n} ${o.many}`).join(' and ')} are tallied on their own below</> : null}.
                    </p>
                  </div>
                )}
                <div className="rx-score-lead">
                  <h2 className="rx-score-k">The replayed record</h2>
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
                      <span className="lx-stat-k">the edge all&#8209;in, premium included</span>
                    </div>
                  )}
                </div>
                <div className="rx-score-ctas">
                  <Link href="/value" className="lx-pill lx-pill--ink">See today&rsquo;s flags</Link>
                  <Link href="/value#record" className="lx-pill">The record by year</Link>
                </div>
              </div>
            )}

            {/* ── THE FORWARD TAPE ── */}
            <div className="lx-sec ray-enter rx-tapesec" ref={tapeTop}>
              <div className="lx-sec-head rx-sec-head">
                <div>
                  <h2 className="lx-h2">{lead ? lead.title : 'The forward tape'}</h2>
                  <p className="lx-sec-note">{lead ? lead.note : 'Calls logged live, before the sale, graded once the lot sold.'}</p>
                </div>
                {record && !(F && U && lead) && <span className="lx-kicker" style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>as of {dayText(record.asOf)}</span>}
              </div>

              {/* the tape is still arriving: its own rows, held at their own height */}
              {tape === null && (
                <div className="rx-tape" aria-busy="true" aria-label="Loading the tape">
                  <div className="rx-day" aria-hidden="true"><span className="lx-skel lx-skel-line" style={{ width: 110, marginTop: 0 }} /></div>
                  {[0, 1, 2, 3, 4, 5].map(i => (
                    <div key={i} className="rx-lot" aria-hidden="true">
                      <span className="rx-lot-t">
                        <span className="lx-skel lx-skel-line" style={{ width: `${78 - (i % 3) * 14}%`, marginTop: 0, height: 14 }} />
                        <span className="lx-skel lx-skel-line" style={{ width: 150 }} />
                      </span>
                      <span className="rx-calls"><span className="lx-skel lx-skel-line" style={{ width: '100%', height: 24, marginTop: 0 }} /></span>
                    </div>
                  ))}
                </div>
              )}
              {/* the tape did not load: say so, offer the retry and the record that did */}
              {tape === 'missing' && (
                <div className="rx-state" role="status">
                  <p>The tape didn&rsquo;t load.{F && U ? <> The replayed record above is unaffected.</> : null}</p>
                  <div className="rx-state-links">
                    <button type="button" className="lx-pill lx-pill--sm lx-pill--ink" onClick={() => { setTape(null); setTapeTry(n => n + 1); }}>Try again</button>
                    <Link href="/value" className="lx-pill lx-pill--sm">See today&rsquo;s flags</Link>
                  </div>
                </div>
              )}
              {/* loaded, and nothing graded is on it yet */}
              {tape !== null && tape !== 'missing' && tape60.n === 0 && !(pending && record) && (
                <div className="rx-state">
                  <p>No graded call is on the tape yet. A row prints the night its lot sells.</p>
                  <div className="rx-state-links">
                    <Link href="/value" className="lx-pill lx-pill--sm lx-pill--ink">See today&rsquo;s flags</Link>
                  </div>
                </div>
              )}

              {pending && record && (
                <p className="lx-note rx-gap">
                  The tape is accruing: {record.card.n + record.vsbid.n} calls logged, none settled yet.
                  Every row below appears the night its lot hammers. Nothing is recomputed after the fact.
                </p>
              )}

              {lead && (
                <div className="rx-tape">
                  {tapeRows(shownLots)}
                  {lead.lots.length > TAPE_CAP && (
                    <div className="rx-more">
                      <button type="button" className="lx-pill" aria-expanded={showAll} onClick={toggleAll}>
                        {showAll ? `Show the first ${TAPE_CAP}` : `Show all ${lead.lots.length} lots`}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* the other lanes: each its own labelled block with its own tally, closed until asked for */}
              {others.map(L => {
                const open = openLanes.includes(L.key);
                return (
                  <section key={L.key} className="rx-lane" aria-label={L.title}>
                    <div className="rx-lane-head">
                      <div>
                        <h2 className="lx-h3 rx-lane-h">{L.title}</h2>
                        <p className="lx-sec-note">{L.note} {L.hits} of {L.n} landed within 30%.</p>
                      </div>
                      <button type="button" className="lx-pill lx-pill--sm" aria-expanded={open} aria-controls={`rx-lane-${L.key}`}
                        onClick={() => setOpenLanes(v => (v.includes(L.key) ? v.filter(x => x !== L.key) : [...v, L.key]))}>
                        {open ? 'Hide' : `Show the ${L.n}`}
                      </button>
                    </div>
                    {open && <div className="rx-tape" id={`rx-lane-${L.key}`}>{tapeRows(L.lots)}</div>}
                  </section>
                );
              })}

              {/* the definitions, the sleepers' figure and what is left off: one disclosure */}
              <details className="rx-disc">
                <summary>How the record is measured</summary>
                <div className="rx-disc-in">
                  <dl className="rx-defs">
                    <div><dt>A call</dt><dd>A price the engine put on a lot before it sold, logged that night and never edited. When the lot sells, the call is judged against what was paid.</dd></div>
                    <div><dt>Hammer and all-in</dt><dd>The hammer is the winning bid; all-in is the hammer plus the buyer&rsquo;s premium. Each figure names which it uses. Tape calls are all-in.</dd></div>
                    <div><dt>Comps call</dt><dd>The median of comparable sales (comps) for the lot. This is the engine&rsquo;s read of the lot, and the tally the page leads with.</dd></div>
                    <div><dt>Bid projection</dt><dd>The live bid scaled by how that room usually closes. It follows the bidding, not the lot, so it is tallied on its own.</dd></div>
                    <div><dt>Green and red</dt><dd>A call that landed within 30% of the price the lot sold for is a hit (green); outside it, a miss (red).{tape60.nLots < tape60.n ? <> The newest {tape60.n} calls cover {tape60.nLots} lots; some were called twice.</> : null}</dd></div>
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
                        <span className="rcp-date">{dayText(closeDayOf(l))}</span>
                        <span className="rcp-work">{makerLineOf(l).name && <><b>{makerLineOf(l).name}</b> </>}{craftTitle(l.title, l.auctionHouse)}</span>
                        <span className="rcp-num">{callWords(sig.label, Math.abs(Math.round(sig.pct))).replace(/ (under|over) comps$/, '')}<span className="rcp-kind">{sig.label === 'Below Market' ? 'under' : 'over'} comps</span></span>
                        <span className="rcp-num" style={{ fontWeight: 600 }}>{formatPrice(l.priceUsd!)}</span>
                        <span className="rcp-num" style={vsEst != null ? { color: vsEst > 0 ? 'var(--color-up)' : vsEst < 0 ? 'var(--color-down-text)' : 'var(--color-text-muted)', fontWeight: 600 } : { color: 'var(--color-text-faint)' }}>
                          {vsEst != null ? fmtSignedPct(Math.round(vsEst)) : 'no est.'}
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
    align-self: flex-start; min-height: 44px; padding: 4px 0 0; border: 0; background: none; cursor: pointer;
    font-family: var(--font-sans), sans-serif; font-size: 12.5px; color: var(--lx-ink-2);
    text-decoration: underline; text-decoration-color: var(--color-border-mid, var(--lx-line)); text-underline-offset: 3px;
  }
  .rx-meas:hover { color: var(--lx-ink); }
  .rx-meas-note { margin: 4px 0 0; font-size: 13px; line-height: 1.55; }
  .rx-top .lx-lede { max-width: 56ch; font-size: 16px; line-height: 1.5; }
  .rx-gap { margin-top: var(--s-4); }
  .rx-retry { display: flex; align-items: center; gap: var(--s-3); flex-wrap: wrap; }

  /* THE SCORECARD */
  .rx-score { margin-top: var(--s-5); padding: var(--s-6); display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); gap: var(--s-6) 56px; align-items: center; }
  @media (min-width: 641px) { .rx-page .lx-h2 { font-size: 28px; letter-spacing: -0.02em; } }
  .rx-score-lead { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .rx-score-k { margin: 0; font-size: 13px; font-weight: 400; letter-spacing: 0; line-height: 1.4; color: var(--lx-ink-3); }
  .rx-top .lx-h1 { text-wrap: balance; }
  /* the scorecard while the record loads: the same grid, the same heights */
  .rx-sk-fig { display: block; width: min(320px, 80%); height: 86px; margin: 4px 0 6px; border-radius: 12px; }
  .rx-sk-stat { display: block; width: 70%; height: 30px; }
  .rx-sk-bar { display: block; height: 10px; margin-top: 14px; border-radius: 3px; }
  .rx-sk-pill { display: block; width: 150px; height: 44px; border-radius: 999px; }
  .rx-score-sk .rx-tally .lx-skel-line { margin-top: 10px; }
  .rx-score-sk .rx-tally .lx-skel-line:first-child { margin-top: 0; }
  /* loaded with nothing to show, or not loaded: one line and the next step */
  .rx-state { margin-top: var(--s-4); padding: var(--s-6) var(--s-4); text-align: center; border: 1px solid var(--lx-line); border-radius: var(--r-card); background: var(--lx-raised); }
  .rx-state p { margin: 0 auto var(--s-4); max-width: 52ch; font-size: 15px; line-height: 1.5; color: var(--lx-ink-2); text-wrap: pretty; }
  .rx-state-links { display: flex; flex-wrap: wrap; gap: var(--s-2); justify-content: center; }
  .rx-score-v { font-size: 72px; font-weight: 300; letter-spacing: -0.04em; line-height: 1; color: var(--lx-ink); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .rx-score-v.is-good { color: var(--lx-good); }
  .rx-score-v.is-bad { color: var(--lx-bad); }
  .rx-score-w { margin-top: 6px; font-size: 17px; line-height: 1.35; color: var(--lx-ink); text-wrap: balance; max-width: 36ch; }
  .rx-score-s { font-size: 13px; color: var(--lx-ink-3); font-variant-numeric: tabular-nums; }
  .rx-score-pair { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--s-5); min-width: 0; }
  .rx-score-pair .lx-stat { gap: 5px; padding-left: var(--s-4); border-left: 1px solid var(--lx-line); }
  .rx-score-pair .lx-stat-v { font-size: 28px; }
  .rx-score-pair .lx-stat-k { font-size: 12.5px; line-height: 1.4; }
  .rx-tally { grid-column: 1 / -1; padding-bottom: var(--s-5); border-bottom: 1px solid var(--lx-line); }
  .rx-tally-head { display: flex; align-items: baseline; justify-content: space-between; gap: 2px 12px; flex-wrap: wrap; font-size: 14px; color: var(--lx-ink); }
  .rx-tally-head i { font-style: normal; font-size: 12.5px; color: var(--lx-ink-3); font-variant-numeric: tabular-nums; }
  .rx-bar { display: flex; gap: 3px; height: 10px; margin-top: 12px; }
  .rx-bar span { flex: 1 1 0; min-width: 4px; border-radius: 3px; }
  .rx-bar-hit { background: var(--lx-good); }
  .rx-bar-miss { background: var(--lx-bad); opacity: 0.85; }
  .rx-tally-lead { margin: 10px 0 0; font-size: 26px; font-weight: 400; line-height: 1.3; letter-spacing: -0.01em; color: var(--lx-ink); text-wrap: balance; }
  .rx-tally-lead b { font-weight: 500; color: var(--lx-good); font-variant-numeric: tabular-nums; }
  .rx-tally-scope { margin: 8px 0 0; font-size: 12.5px; line-height: 1.45; color: var(--lx-ink-3); font-variant-numeric: tabular-nums; text-wrap: pretty; }
  /* a lane of its own under the comps calls: labelled, tallied, closed until asked for */
  .rx-lane { margin-top: var(--s-6); padding-top: var(--s-5); border-top: 1px solid var(--lx-line); }
  .rx-lane-head { display: flex; align-items: center; justify-content: space-between; gap: var(--s-3) var(--s-5); flex-wrap: wrap; }
  .rx-lane-head > div { flex: 1 1 320px; min-width: 0; }
  .rx-lane-h { margin: 0; }
  .rx-lane-head .lx-sec-note { margin-top: 4px; max-width: 64ch; }
  .rx-lane-head .lx-pill { flex: none; }
  .rx-tally-foot { display: flex; justify-content: space-between; gap: 12px; margin-top: 8px; font-size: 13px; font-variant-numeric: tabular-nums; }
  .rx-tally-foot b { font-weight: 600; }
  .rx-tally-foot .is-good { color: var(--lx-good); }
  .rx-tally-foot .is-bad { color: var(--lx-bad); }
  .rx-score-ctas { grid-column: 1 / -1; display: flex; gap: var(--s-2); flex-wrap: wrap; }

  /* the tape: a date header per sale day, one cell per lot, its calls as lines */
  .rx-tapesec { margin-top: var(--s-7); }
  .rx-sec-head { border-bottom: 0; padding-bottom: 0; margin-bottom: var(--s-2); }
  /* the sale day stays in view while its lots scroll under it (the open tape is five screens on a phone) */
  .rx-day {
    position: sticky; top: var(--lx-top, 64px); z-index: 5; margin: var(--s-4) 0 0; padding: 10px 0 8px;
    font-size: 13px; font-weight: 500; letter-spacing: 0; line-height: 1.4; color: var(--lx-ink);
    background: var(--lx-ground); border-bottom: 1px solid var(--lx-line); font-variant-numeric: tabular-nums;
    transition: top 260ms cubic-bezier(0.2, 0.7, 0.2, 1);
  }
  @media (prefers-reduced-motion: reduce) { .rx-day, .rx-lot, .rx-disc > summary::after { transition: none; } }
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
  .rx-call-d { min-width: 96px; white-space: nowrap; font-family: var(--font-sans), sans-serif; font-variant-numeric: tabular-nums; font-weight: 500; }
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
    .rx-last .lx-sec-head .lx-pill, .rx-retry .lx-pill, .rx-state-links .lx-pill { min-height: 44px; }
    .rx-score { grid-template-columns: minmax(0, 1fr); gap: var(--s-5); padding: var(--s-5); }
    .rx-score-v { font-size: 64px; }
    .rx-sk-fig { height: 62px; }
    .rx-lot { grid-template-columns: minmax(0, 1fr); }
    .rx-defs { grid-template-columns: minmax(0, 1fr); }
  }
  @media (max-width: 640px) {
    .rx-page { padding-top: var(--s-5); padding-bottom: var(--s-7); }
    .rx-top .lx-lede { font-size: 15px !important; }
    .rx-score { margin-top: var(--s-4); padding: 18px 16px; gap: 18px; }
    .rx-score-v { font-size: 32px; letter-spacing: -0.03em; line-height: 1.05; }
    .rx-sk-fig { height: 34px; margin: 0; }
    .rx-sk-stat { height: 22px; }
    .rx-sk-pill { flex: 1 1 0; width: auto; }
    .rx-state { padding: var(--s-5) var(--s-4); }
    .rx-state-links .lx-pill { min-height: 44px; }
    .rx-score-w { font-size: 15px; margin-top: 2px; }
    .rx-score-pair { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0; border-top: 1px solid var(--lx-line); padding-top: 14px; }
    .rx-score-pair .lx-stat { padding: 0 10px; }
    .rx-score-pair .lx-stat:first-child { padding-left: 0; border-left: 0; }
    .rx-score-pair .lx-stat-v { font-size: 20px; }
    .rx-score-pair .lx-stat-k { font-size: 12px; }
    .rx-tally { padding-bottom: 16px; }
    .rx-tally-head { font-size: 13.5px; }
    .rx-score-ctas { flex-wrap: nowrap; }
    .rx-score-ctas .lx-pill { flex: 1 1 0; padding: 0 10px; min-height: 44px; }
    .rx-tapesec { margin-top: var(--s-6); }
    .rx-lot { padding: 12px 0; }
    .rx-call { font-size: 13px; }
    .rx-more .lx-pill { width: 100%; min-height: 48px; }
    .rx-last .lx-sec-head .lx-pill { width: 100%; }
    .rx-lane-head .lx-pill { width: 100%; min-height: 44px; }
    .rx-tally-lead { font-size: 21px; }
  }
`;
