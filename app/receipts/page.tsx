'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { signalMagnitude } from '../lib/comps';
import { useFullLotsOnDemand, retryFullLoad } from '../hooks/useRayData';
import { markFallbackProjections } from '../lib/page-data';
import ArtistNav from '../components/ArtistNav';
import { Colophon } from '../components/Terminal';
import RayEntrance, { RayLoading } from '../components/RayEntrance';
import Masthead, { Accent } from '../components/Masthead';
import Flick from '../components/Flick';
import { closeDayOf, getUpcomingCounts, formatPrice, formatDate, craftTitle, fmtSignedPct, localToday, overEstimatePct } from '../utils';
import { ARTIST_LABEL } from '../constants';
import { makerLineOf } from '../lib/lot-labels';
import type { AuctionLot } from '../types';
import { recordCoverage } from '../lib/record-lead';

/* ============================================================
   /receipts — THE RECORD. Two populations, never blended:

   1. THE FORWARD TAPE — calls the engine logged the night it
      made them (card-comp reads, bid projections), then graded
      against the real hammer. Written BEFORE the outcome was
      knowable; the ledger is append-only, first call wins.
   2. THE REPLAYED RECORD — the historical backtest (every
      estimate-house flag replayed over 26 years). Different
      population, clearly labeled, links to /value for depth.

   Below them, THE SETTLED FLAGS tape: lots that carried a
   Below Market signal while live and have since hammered —
   the flag was stamped in the nightly data before the sale.

   Honesty rules: a metric prints only past its n-gate (the
   gate is stated, not hidden); green/red only on measured
   outcomes; the two records never sum together.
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

  const pending = record && record.card.graded + record.vsbid.graded + (record.gap?.graded || 0) + (record.quiet?.graded || 0) === 0;

  return (
    <div className="terminal-shell" style={{ minHeight: '100vh', fontFamily: 'var(--font-sans), sans-serif' }}>
      <ArtistNav activeSlug="receipts" upcomingCounts={getUpcomingCounts(allLots)} lastCrawl={lastCrawl ? formatDate(lastCrawl) : undefined} />

      {loading ? (
        <RayLoading />
      ) : (
        <RayEntrance animate>
          <section className="rail ray-enter" style={{ paddingTop: 24 }}>
            <Masthead
              kicker="The record"
              serial={lastCrawl || undefined}
              title={<>Every call, <Accent>graded</Accent> against the hammer.</>}
              sub={
                <>
                  A call is logged the night the engine makes it — append-only, first call wins —
                  then judged when the lot actually sells. What we said before, against what happened.
                </>
              }
            />

            {/* ── 1 · THE FORWARD TAPE ── */}
            <div className="rcp-block ray-enter">
              <div className="rcp-head">
                <span className="kicker">The forward tape · calls logged live, graded at the hammer</span>
                <i className="rcp-rule" />
                {record && <span className="kicker" style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>as of {record.asOf}</span>}
              </div>

              {record ? (
                <div className="rcp-tiles">
                  {/* (wave 3) the card-comp ratio, the below-the-floor
                      projections and the Gap shelf tiles are retired: each
                      graded a path the engine no longer serves (player-tier
                      card reads abstain, the vs-bid read ships only inside
                      the last day, Gap rows seat only validated cells) —
                      their calls stay on the tape below */}
                  {record.quiet && (
                    <div className="rcp-tile">
                      <span className="kicker">The Sleepers · fair &amp; quiet</span>
                      <span className="rcp-fig">
                        {record.quiet.medRatio != null
                          ? <>{fmtSignedPct(Math.round((record.quiet.medRatio - 1) * 100))}</>
                          : <span className="rcp-dim">{record.quiet.graded}/{record.quiet.n}</span>}
                      </span>
                      <span className="rcp-sub">
                        {record.quiet.medRatio != null
                          ? <>hammer vs appraisal, median, both all-in · {record.quiet.underPct}% cleared at/below · {record.quiet.graded} graded</>
                          : <>{record.quiet.n} calls on the tape · {record.quiet.graded} settled · the median publishes once 20 have sold · graded vs appraisal, both all-in</>}
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                <p className="rcp-note">The forward ledger opened Aug&nbsp;2026 — its first graded summary lands with the next nightly build.</p>
              )}

              {pending && record && (
                <p className="rcp-note">
                  The tape is accruing: {record.card.n + record.vsbid.n} calls logged, none settled yet.
                  Every row below appears the night its lot hammers — nothing is recomputed after the fact.
                </p>
              )}

              {hiddenFb > 0 && (
                <p className="rcp-note">
                  {hiddenFb} opening-bid {hiddenFb === 1 ? 'projection is' : 'projections are'} left off the tape below — the same starting bid projects the same number for every unbid lot, so it says nothing about the lot. They still count in the record above.
                </p>
              )}
              {rows.length > 0 && (
                <div className="rcp-tape">
                  {(() => {
                    const shown = rows.slice(0, 60);
                    const hits = shown.filter(r => Math.abs(r.r / r.p - 1) <= 0.3).length;
                    return (
                      <p className="rcp-tally">
                        <b>{hits} of {shown.length}</b> calls below landed within 30% of the hammer
                        {' '}<span style={{ color: 'var(--color-up)' }}>(green)</span>; the rest missed by more
                        {' '}<span style={{ color: 'var(--color-down-text, var(--color-down))' }}>(red)</span>.
                      </p>
                    );
                  })()}
                  <div className="rcp-cols kicker" aria-hidden>
                    <span>Hammered</span>
                    <span>Work</span>
                    <span style={{ textAlign: 'right' }}>The call</span>
                    <span style={{ textAlign: 'right' }}>The hammer</span>
                    <span style={{ textAlign: 'right' }}>vs call</span>
                  </div>
                  {rows.slice(0, 60).map(r => {
                    const delta = Math.round((r.r / r.p - 1) * 100);
                    return (
                      <Link key={`${r.id}|${r.k}`} href={`/lot?id=${encodeURIComponent(r.id)}`} className="rcp-cols rcp-row">
                        <span className="rcp-date">{r.sd ? formatDate(r.sd) : '—'}</span>
                        <span className="rcp-work">
                          <b>{r.a ? (ARTIST_LABEL[r.a] || r.a) : '—'}</b> {r.t ? craftTitle(r.t) : r.id}
                        </span>
                        <span className="rcp-num" title={
                          r.k === 'card' ? `Card-comp read, logged ${r.d}`
                          : r.k === 'gap' ? `Gap shelf call, logged ${r.d}${r.f ? ` · floor ${formatPrice(r.f)}` : ''}`
                          : r.k === 'quiet' ? `Sleeper appraisal, logged ${r.d}${r.f ? ` · opened ${formatPrice(r.f)}` : ''}`
                          : `Bid projection, logged ${r.d}${r.f ? ` · floor ${formatPrice(r.f)}` : ''}`}>
                          {formatPrice(r.p)}<span className="rcp-kind">{({ card: 'comps', vsbid: 'proj', gap: 'gap', quiet: 'quiet' } as const)[r.k] || r.k}</span>
                        </span>
                        <span className="rcp-num" style={{ fontWeight: 600 }}>{formatPrice(r.r)}</span>
                        {/* green is good and red is bad (the owner's rule, Nov 30): a call that landed within 30% of the
                            hammer is a hit, one outside it a miss — the reader sees which at a glance */}
                        <span className="rcp-num" title={Math.abs(delta) <= 30 ? 'within 30% of the hammer' : 'more than 30% from the hammer'}
                          style={{ color: Math.abs(delta) <= 30 ? 'var(--color-up)' : 'var(--color-down-text, var(--color-down))', fontWeight: 600 }}>
                          {fmtSignedPct(delta)}
                        </span>
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>

            {/* ── 2 · THE REPLAYED RECORD ── */}
            {F && U && (
              <div className="rcp-block ray-enter">
                <div className="rcp-head">
                  <span className="kicker">The replayed record · every replayed flag{(() => { const c = recordCoverage(backtest as Parameters<typeof recordCoverage>[0]); return `${c.years ? `, ${c.years[0]}–${c.years[1]}` : ''}${c.markets && c.partial ? ` · ${c.markets} only` : ''}`; })()}</span>
                  <i className="rcp-rule" />
                </div>
                <div className="rcp-tiles">
                  {/* (wave 3) lead with the HAMMER — the basis the Flags are called on */}
                  <div className="rcp-tile">
                    <span className="kicker">Flagged below market</span>
                    <span className="rcp-fig" style={{ color: 'var(--color-up)' }}>{fmtSignedPct(fH)}</span>
                    <span className="rcp-sub">{ham ? 'hammer' : 'realized'} vs estimate, median · {F.n.toLocaleString()} settled flags{ham ? <> · all-in {fmtSignedPct(F.medianPerfPct)}</> : null}</span>
                  </div>
                  <div className="rcp-tile">
                    <span className="kicker">Everything unflagged</span>
                    <span className="rcp-fig">{fmtSignedPct(uH)}</span>
                    <span className="rcp-sub">same basis · the edge: {fH - uH} points ·{' '}
                      <Link href="/value" className="rcp-link">the full analysis <Flick size={9} /></Link>
                    </span>
                  </div>
                </div>
              </div>
            )}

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
            <div className="rcp-block ray-enter" style={{ paddingBottom: 48 }} aria-busy={fullRequested && !fullLoaded ? true : undefined}>
              <div className="rcp-head">
                <span className="kicker">Recently settled flags · the signal was in the nightly data before the sale</span>
                <i className="rcp-rule" />
              </div>

              {!fullRequested ? (
                <p className="rcp-note">
                  Every lot that carried a Below Market flag while live and has since hammered, judged against its
                  estimate. Reading them means loading the full sold book, so it waits to be asked for.{' '}
                  <button
                    type="button"
                    className="rcp-link"
                    aria-expanded={false}
                    style={{ background: 'none', border: 'none', padding: 0, font: 'inherit', cursor: 'pointer' }}
                    onClick={requestFullLots}
                  >
                    Show the settled flags <Flick size={9} />
                  </button>
                </p>
              ) : fullError && !fullLoaded ? (
                <p className="rcp-note">
                  The sold book didn&rsquo;t load, so the settled flags can&rsquo;t be read.{' '}
                  <button
                    type="button"
                    className="rcp-link"
                    style={{ background: 'none', border: 'none', padding: 0, font: 'inherit', cursor: 'pointer' }}
                    onClick={() => retryFullLoad()}
                  >
                    Try again
                  </button>
                </p>
              ) : !fullLoaded ? (
                /* the quiet arrival state — the tape's own shape, held at its
                   own height. No spinner, no shifted layout, no partial rows. */
                <>
                  <div className="rcp-tape">
                    <div className="rcp-cols kicker" aria-hidden>
                      <span>Hammered</span>
                      <span>Work</span>
                      <span style={{ textAlign: 'right' }}>Flagged</span>
                      <span style={{ textAlign: 'right' }}>Realized</span>
                      <span style={{ textAlign: 'right' }}>vs est</span>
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
                  <p className="rcp-note" style={{ marginTop: 14 }}>Reading the settled flags off the full book&hellip;</p>
                </>
              ) : settledFlags.length === 0 ? (
                <p className="rcp-note">No flagged lot on the current book has settled yet.</p>
              ) : (
                <>
                  <div className="rcp-tape">
                    <div className="rcp-cols kicker" aria-hidden>
                      <span>Hammered</span>
                      <span>Work</span>
                      <span style={{ textAlign: 'right' }}>Flagged</span>
                      <span style={{ textAlign: 'right' }}>Realized</span>
                      <span style={{ textAlign: 'right' }}>vs est</span>
                    </div>
                    {settledFlags.map(({ l, sig, vsEst }) => (
                      <Link key={l.id} href={`/lot?id=${encodeURIComponent(l.id)}`} className="rcp-cols rcp-row">
                        <span className="rcp-date">{formatDate(closeDayOf(l))}</span>
                        <span className="rcp-work">{makerLineOf(l).name && <><b>{makerLineOf(l).name}</b> </>}{craftTitle(l.title, l.auctionHouse)}</span>
                        <span className="rcp-num" style={{ color: 'var(--color-up)' }}>{signalMagnitude('Below Market', Math.abs(Math.round(sig.pct)))}<span className="rcp-kind">vs comps</span></span>
                        <span className="rcp-num" style={{ fontWeight: 600 }}>{formatPrice(l.priceUsd!)}</span>
                        <span className="rcp-num" style={vsEst != null ? { color: vsEst > 0 ? 'var(--color-up)' : vsEst < 0 ? 'var(--color-down-text)' : 'var(--color-text-muted)', fontWeight: 600 } : { color: 'var(--color-text-faint)' }}>
                          {vsEst != null ? fmtSignedPct(Math.round(vsEst)) : '—'}
                        </span>
                      </Link>
                    ))}
                  </div>
                  <p className="rcp-note" style={{ marginTop: 14 }}>
                    Two different records, never blended: the forward tape grades calls logged before each hammer;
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
