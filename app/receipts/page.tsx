'use client';

import React, { useEffect, useMemo, useState } from 'react';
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
              <h1 className="lx-h1">Every call, graded against the hammer.</h1>
              <p className="lx-lede">
                A call is a price the engine put on a lot before it sold, logged that night and never edited.
                When the lot sells, the call is judged against what was paid: the hammer (the winning bid) or
                the all-in price (the hammer plus the buyer&rsquo;s premium), named beside each figure.
              </p>
            </header>

            {/* ── 1 · THE REPLAYED RECORD — the strongest evidence, first ── */}
            {F && U && (
              <div className="lx-sec rx-first ray-enter">
                <div className="lx-sec-head">
                  <div>
                    <h2 className="lx-h2">The replayed record</h2>
                    <p className="lx-sec-note">
                      Every flag the engine would have raised, replayed over history and scored on what the lot did next
                      {recScope ? <> · {recScope}</> : null}.
                    </p>
                  </div>
                  <Link href="/value#record" className="lx-pill lx-pill--sm">The full analysis</Link>
                </div>
                <div className="lx-stats rx-stats">
                  <div className="lx-stat lx-stat--lead">
                    <span className="lx-stat-k">The edge {ham ? 'at the hammer' : 'all-in'}</span>
                    <span className={`lx-stat-v${fH - uH > 0 ? ' is-good' : fH - uH < 0 ? ' is-bad' : ''}`}>{ptsText(fH - uH)}</span>
                    <span className="lx-stat-s">
                      flagged lots against unflagged lots, median {ham ? 'hammer' : 'all-in price'} vs estimate
                      · n&nbsp;=&nbsp;{F.n.toLocaleString()} flagged, {U.n.toLocaleString()} unflagged
                      {recScope ? <> · {recScope}</> : null}
                    </span>
                  </div>
                  <div className="lx-stat">
                    <span className="lx-stat-k">Flagged below market</span>
                    <span className={`lx-stat-v${fH > 0 ? ' is-good' : fH < 0 ? ' is-bad' : ''}`}>{fmtSignedPct(fH)}</span>
                    <span className="lx-stat-s">median {ham ? 'hammer' : 'all-in price'} vs estimate{ham ? <> · all-in {fmtSignedPct(F.medianPerfPct)}</> : null}</span>
                  </div>
                  <div className="lx-stat">
                    <span className="lx-stat-k">Everything unflagged</span>
                    <span className="lx-stat-v">{fmtSignedPct(uH)}</span>
                    <span className="lx-stat-s">the same measure, the control{ham ? <> · all-in {fmtSignedPct(U.medianPerfPct)}</> : null}</span>
                  </div>
                  {ham && (
                    <div className="lx-stat">
                      <span className="lx-stat-k">The edge all-in</span>
                      <span className="lx-stat-v">{ptsText(F.medianPerfPct - U.medianPerfPct)}</span>
                      <span className="lx-stat-s">the same comparison with the buyer&rsquo;s premium included</span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ── 2 · THE FORWARD TAPE ── */}
            <div className="lx-sec ray-enter">
              <div className="lx-sec-head">
                <div>
                  <h2 className="lx-h2">The forward tape</h2>
                  <p className="lx-sec-note">
                    The forward tape is the ledger of calls logged live, before the sale, and graded once the lot sold.
                    A comps call is the median of comparable sales (comps); a bid projection (proj) is the live bid
                    scaled by how that room usually closes. Both are all-in.
                  </p>
                </div>
                {record && <span className="lx-kicker" style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>as of {formatDate(record.asOf)}</span>}
              </div>

              {record ? (
                /* (wave 3) the card-comp ratio, the below-the-floor projections
                   and the Gap shelf tiles are retired: each graded a path the
                   engine no longer serves — their calls stay on the tape below */
                record.quiet && (
                  <div className="lx-stats rx-stats">
                    <div className="lx-stat">
                      <span className="lx-stat-k">Sleepers: lots the engine called fairly priced, with no bids</span>
                      <span className="lx-stat-v">
                        {record.quiet.medRatio != null
                          ? fmtSignedPct(Math.round((record.quiet.medRatio - 1) * 100))
                          : <>{record.quiet.graded} of {record.quiet.n}</>}
                      </span>
                      <span className="lx-stat-s">
                        {record.quiet.medRatio != null
                          ? <>
                              {record.quiet.medRatio < 1
                                ? <>The median sleeper sold {Math.abs(Math.round((record.quiet.medRatio - 1) * 100))}% under the engine&rsquo;s appraisal: on quiet lots the appraisal has run high.</>
                                : <>The median sleeper sold {Math.round((record.quiet.medRatio - 1) * 100)}% over the engine&rsquo;s appraisal.</>}
                              {' '}Both all-in · {record.quiet.underPct}% sold at or below the appraisal · {record.quiet.graded} graded
                            </>
                          : <>calls settled so far · the median publishes once 20 have sold · graded against the appraisal, both all-in</>}
                      </span>
                    </div>
                  </div>
                )
              ) : (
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
                  <div className="rx-tape-head">
                    <h3 className="lx-h3">The newest {tape60.n} graded calls</h3>
                    <p>
                      <b className="is-good">{tape60.hits} landed within 30%</b> of the price the lot sold for;{' '}
                      <b className="is-bad">{tape60.n - tape60.hits} missed by more</b>.
                      {tape60.lots.length < tape60.n ? <> {tape60.lots.length} lots, some called twice.</> : null}
                    </p>
                  </div>
                  {shownLots.map((g, i) => {
                    const r0 = g.calls.find(c => c.t) || g.calls[0];
                    const newDay = i === 0 || shownLots[i - 1].sd !== g.sd;
                    return (
                      <React.Fragment key={g.id}>
                        {newDay && <div className="rx-day">{g.sd ? <>Sold {formatDate(g.sd)}</> : <>Sale date not on file</>}</div>}
                        <Link href={`/lot?id=${encodeURIComponent(g.id)}`} className="rx-lot">
                          <span className="rx-lot-t">
                            {r0.a ? <b>{ARTIST_LABEL[r0.a] || r0.a}</b> : null}
                            <span>{r0.t ? craftTitle(r0.t) : g.id}</span>
                          </span>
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
                                <span className={`rx-call-d ${hit ? 'is-good' : 'is-bad'}`}>
                                  {fmtSignedPct(delta)}<span className="sr-only"> {hit ? 'within 30% of the price paid' : 'more than 30% from the price paid'}</span>
                                </span>
                              </span>
                            );
                          })}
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
                  {hiddenFb > 0 && (
                    <p className="lx-figure-cap">
                      {hiddenFb} opening-bid {hiddenFb === 1 ? 'projection is' : 'projections are'} left off this list: the same starting bid projects the same number for every unbid lot, so it says nothing about the lot. They still count in the summary above.
                    </p>
                  )}
                </div>
              )}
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
                  <p className="lx-sec-note">
                    Lots that carried a flag while live and have since sold, judged against their estimate. The flag was in the nightly data before the sale.
                  </p>
                </div>
                {!fullRequested && (
                  <button type="button" className="lx-pill lx-pill--sm" aria-expanded={false} onClick={requestFullLots}>
                    Show the settled flags
                  </button>
                )}
              </div>

              {!fullRequested ? (
                <p className="lx-note">Reading them means loading the full sold book, so it waits to be asked for.</p>
              ) : fullError && !fullLoaded ? (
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
                      <Link key={l.id} href={`/lot?id=${encodeURIComponent(l.id)}`} className="rcp-cols rcp-row">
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
                  <p className="lx-figure-cap">
                    Two different records, never blended: the forward tape grades calls logged before each sale;
                    the replayed record re-runs the whole history. Both print their n and abstain below it.
                  </p>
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
  .rx-top { display: flex; flex-direction: column; gap: var(--s-4); }
  .rx-top .lx-h1 { max-width: 16ch; }
  .rx-first { margin-top: var(--s-7); }
  .rx-stats { grid-template-columns: minmax(0, 1.5fr) repeat(3, minmax(0, 1fr)); }
  .rx-stats > .lx-stat:only-child { grid-column: 1 / -1; }
  .rx-stats .lx-stat-s { max-width: 56ch; }
  .rx-gap { margin-top: var(--s-4); }
  .rx-retry { display: flex; align-items: center; gap: var(--s-3); flex-wrap: wrap; }

  /* the tape: a date header per sale day, one row per lot, its calls as lines */
  .rx-tape { margin-top: var(--s-6); }
  .rx-tape-head { display: flex; flex-direction: column; gap: 6px; padding-bottom: var(--s-3); border-bottom: 1px solid var(--lx-line); }
  .rx-tape-head p { margin: 0; font-size: var(--t-ui); line-height: 1.45; color: var(--lx-ink-2); }
  .rx-tape-head p b { font-weight: 500; }
  .rx-day { padding: var(--s-4) 0 var(--s-2); font-size: var(--t-cap); color: var(--lx-ink-3); font-variant-numeric: tabular-nums; }
  .rx-lot {
    display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px;
    padding: var(--s-3) 0; min-height: 56px;
    border-top: 1px solid var(--lx-line);
    color: inherit; text-decoration: none;
    transition: background .18s ease;
  }
  .rx-day + .rx-lot { border-top: 0; }
  .rx-lot:hover { background: var(--color-hover-item, rgba(28, 25, 23, 0.04)); }
  .rx-lot-t { display: flex; align-items: baseline; gap: 8px; min-width: 0; font-size: var(--t-body); color: var(--lx-ink); }
  .rx-lot-t b { flex: none; font-weight: 500; }
  .rx-lot-t > span { min-width: 0; color: var(--lx-ink-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .rx-call {
    display: flex; align-items: baseline; justify-content: space-between; gap: var(--s-4);
    padding-left: var(--s-4);
    font-family: var(--font-mono), monospace; font-size: var(--t-data); font-variant-numeric: tabular-nums;
    color: var(--lx-ink-3);
  }
  .rx-call-w b { font-weight: 400; color: var(--lx-ink); }
  .rx-call-d { flex: none; min-width: 64px; text-align: right; font-weight: 600; }
  .rx-call-d.is-good { color: var(--lx-good); }
  .rx-call-d.is-bad { color: var(--lx-bad); }
  .rx-more { display: flex; justify-content: center; padding-top: var(--s-5); border-top: 1px solid var(--lx-line); }
  .rx-last { padding-bottom: var(--s-5); }
  @media (max-width: 899px) {
    .rx-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .rx-stats .lx-stat--lead { grid-column: 1 / -1; }
  }
  @media (max-width: 640px) {
    .rx-page { padding-top: var(--s-5); padding-bottom: var(--s-7); }
    .rx-first { margin-top: var(--s-6); }
    .rx-lot-t { flex-direction: column; gap: 2px; }
    .rx-lot-t b { font-size: var(--t-cap); font-weight: 400; color: var(--lx-ink-3); }
    .rx-lot-t > span { white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; color: var(--lx-ink); }
    .rx-call { padding-left: var(--s-3); gap: var(--s-3); font-size: 12.5px; }
  }
`;
