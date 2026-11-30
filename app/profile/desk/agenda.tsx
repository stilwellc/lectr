'use client';
/**
 * THE AGENDA (Nov 30 2026) — the desk's first screen on a phone: what to do
 * today, in order of urgency, as one short list.
 *
 *   Closing today   your watches inside 24 hours of the hammer (week.closingNowOf —
 *                   the read the Closing-now strip and the Next-hammer cell made),
 *                   each with the live bid, My max against it (the pill is green
 *                   with room and red once the bid has passed it, mymax.tsx) and
 *                   a "Bid at <house>" pill. With nothing inside 24 hours the
 *                   one next close stands here instead, named as such.
 *   New for you     picks first seen since the last visit (the return loop's
 *                   `fresh`); on a visit with none, the day's strongest picks,
 *                   named as that. Watch and Not for me answer in place.
 *   Results in      watched lots that hammered and wait on "did you win": the
 *                   price, against My max and against the call (edge.gradeDesk).
 *                   This is the push's #results landing (Today's inbox moved up).
 *
 * Every row opens its lot; the group names itself (`data-trail`), so the lot
 * page's Next walks that same list (desk/trail). Nothing here is a new figure:
 * the bid is lot-face liveBidUsd, the max words are words.ts, the call is Edge's.
 *
 * The Needs-you count (derive.needsYouOf) rides the head — the same number the
 * old lead cell printed, with its facts as chips.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import type { AuctionLot } from '../../types';
import type { Rec } from '../../lib/recs';
import { fmtFace, liveBidUsd } from '../../lib/lot-face';
import { imageOf } from '../../lib/house-images';
import { safeHref } from '../../lib/safe-href';
import { fmtSignedPct, closeDayOf } from '../../utils';
import { craftTitle, onePerSubject, subjectKey } from './title';
import { displayMakerOf } from '../../lib/maker-subjects';
import { markLot, unmarkLot } from '../../lib/recs-signals';
import { track } from '../../lib/analytics';
import { closingNowOf, localDayOf, type WeekRow } from '../week/week';
import type { EdgeReport } from '../edge/edge';
import { EDGE_HIT_PCT } from '../edge/edge';
import { useDesk, useDeskInternals } from './provider';
import { MyMax, useMyMax } from './mymax';
import { vsMaxText, dayText } from './words';
import { Plate } from './thumb';
import { closeFigureOf, countdownOf, lotHref, priceFigureOf, useRowNow } from './row';
import { say, sayUndo } from './undo';
import { flagWords, openAt } from './call';
import { awaitingResult, isPastPending } from './derive';
import { picksLiveOf } from './cockpit-logic';

/** rows a group opens on (the rest are one tap, in place) */
const OPEN = 3;
/** how long one toast lives (components/Toast LIFE_MS): taps inside it share its Undo */
const BURST_MS = 3000;

export interface AgendaRead {
  /** watches inside 24h, soonest first — or the one next close when none are */
  closing: WeekRow[];
  /** what the closing group is called */
  closingLabel: string;
  picks: Rec<AuctionLot>[];
  picksLabel: string;
  /** the picks are new since the last visit (else: the day's strongest) */
  picksFresh: boolean;
  results: AuctionLot[];
  /** watches inside 24 hours of their close */
  closingSoonN: number;
  /** picks that close before today ends */
  picksClosingToday: number;
}

/** the agenda's three groups, read from the desk — the Today band reads the
 *  same ids so no lot prints in both */
export function useAgenda(): AgendaRead {
  const { desk } = useDesk();
  const i = useDeskInternals();
  return useMemo(() => {
    const cn = closingNowOf(desk.saved, desk.now);
    const today = localDayOf(desk.now);
    const closing = cn.rows.length ? cn.rows : cn.next ? [cn.next] : [];
    const closingLabel = cn.rows.length
      // "today" only when every row is today's (the head counts today's closes: the two must agree)
      ? (cn.rows.every(r => r.day === today) ? 'Closing today' : 'Closing within 24 hours')
      : 'Next to close';
    const fresh = i.deal.loop?.fresh ?? [];
    const picksFresh = fresh.length > 0;
    // a pick is a lot that can still be bid on (call.openAt): one past its close is never "new for you" or a top pick
    // ONE PER SUBJECT (title.onePerSubject): never a pick that is a watched lot at another denomination, never two
    // clones of each other in a three-row list
    const keyOf = (l: AuctionLot) => subjectKey(l.title, l.auctionHouse, l.artist);
    const picks = onePerSubject(
      (picksFresh ? fresh : i.todayTop).filter(r => !desk.savedIds.has(r.lot.id) && openAt(r.lot, desk.now)),
      r => keyOf(r.lot), desk.saved.map(keyOf));
    const mine = (l: AuctionLot) => desk.ownedIds.has(i.savedIdOf(l.id)) || desk.ownedIds.has(l.id);
    // the results first, then the watches that closed and wait on the house ("awaiting the result": derive.awaitingResult —
    // the day's closes only; an older un-resulted row lives under History)
    const results = i.sold.filter(l => l.status === 'sold' && !mine(l) && !i.metaFor(l.id)?.dismissed)
      .concat(i.sold.filter(l => awaitingResult(l, desk.now) && !isPastPending(l) && !mine(l)));
    // picks (not watches) that close before today ends — the Today band lists them; the head counts them
    const picksClosingToday = (i.deal.loop?.closing ?? []).filter(r => !desk.savedIds.has(r.lot.id) && openAt(r.lot, desk.now)).length;
    return { closing, closingLabel, closingSoonN: cn.rows.length, picksClosingToday, picks, picksLabel: picksFresh ? 'New for you' : 'Top picks today', picksFresh, results };
  }, [desk.saved, desk.now, desk.savedIds, desk.ownedIds, i.deal.loop, i.todayTop, i.sold, i.savedIdOf, i.metaFor]);
}

/** every lot id the agenda prints (the Today band leaves these to it) */
export function agendaIdsOf(a: AgendaRead): Set<string> {
  const ids = new Set<string>();
  for (const r of a.closing) ids.add(r.lot.id);
  for (const r of a.picks.slice(0, OPEN)) ids.add(r.lot.id);
  return ids;
}

const whoOf = (l: AuctionLot): string | null => displayMakerOf(l)?.name ?? null;

function Group({ id, label, n, trail, right, children }: { id?: string; label: string; n?: number; trail: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div id={id} className="ag-group" role="group" aria-label={label} data-trail={trail} data-trail-href="/profile">
      <div className="ag-head">
        <h2 className="ag-h">{label}{n != null && n > 1 ? <i>{n}</i> : null}</h2>
        {right}
      </div>
      <div className="ag-list">{children}</div>
    </div>
  );
}

/** a watch on the clock: the close and the bid on the row, My max and the house's bid page under it */
function ClosingRow({ row }: { row: WeekRow }) {
  const { lot } = row;
  const now = useRowNow();
  const max = useMyMax(lot.id);
  const clock = closeFigureOf(lot, now);
  const left = row.timed ? countdownOf(row.closeMs, now) : null;
  const bid = lot.priceUsd == null ? liveBidUsd(lot) : null;
  const price = priceFigureOf(lot);
  const title = craftTitle(lot.title, lot.auctionHouse);
  const when = [clock.main, clock.sub && clock.sub !== left ? clock.sub : null].filter(Boolean).join(' ').replace(/^Tomorrow/, 'tomorrow');
  const est = bid == null && price.kind === 'est' && !price.quiet ? `est. ${price.fig}` : null;
  const over = max != null && bid != null && bid > max;
  const bidUrl = safeHref(lot.url);
  return (
    <article className="ag-row" data-over={over || undefined}>
      <span className="ag-photo" aria-hidden><Plate src={imageOf(lot)} label={lot.title} px={200} eager /></span>
      <div className="ag-main">
        <Link href={lotHref(lot)} className="ag-t" title={title}
          aria-label={[title, lot.auctionHouse, `closes ${when}`, left, bid != null ? `bid ${fmtFace(bid)}` : null, max != null ? `my max ${fmtFace(max)}${over ? ', the bid has passed it' : ''}` : null].filter(Boolean).join('. ')}>{title}</Link>
        <span className="ag-meta">{[lot.auctionHouse, when, est].filter(Boolean).join(' · ')}</span>
      </div>
      <div className="ag-right">
        <span className="ag-fig" data-soon={left ? '' : undefined}>{left ? left.replace(/^in /, '') : clock.main}</span>
        <span className="ag-figsub">{bid != null ? <>bid <b>{fmtFace(bid)}</b></> : left ? 'left' : null}</span>
      </div>
      <div className="ag-acts">
        <MyMax lot={lot} />
        {/* a phone prints "Bid ↗" (the line above names the house): My max and the bid page share one row */}
        {bidUrl && <a className="lx-pill lx-pill--sm ag-bid" href={bidUrl} target="_blank" rel="noopener noreferrer" aria-label={`Bid at ${lot.auctionHouse} (opens the house’s page)`}><span className="ag-bid-full">Bid at {lot.auctionHouse}</span><span className="ag-bid-short" aria-hidden>Bid</span> <span aria-hidden>↗</span></a>}
      </div>
    </article>
  );
}

/** a pick: why it is here, its price, Watch and Not for me in place */
function PickRow({ rec, watching, onWatch, onLess }: { rec: Rec<AuctionLot>; watching: boolean; onWatch: () => void; onLess: () => void }) {
  const { lot } = rec;
  const price = priceFigureOf(lot);
  const title = craftTitle(lot.title, lot.auctionHouse);
  const why = rec.short || rec.reason;
  const chip = flagWords(lot, !!rec.flagged);
  return (
    <article className="ag-row" data-pick={lot.id}>
      <span className="ag-photo" aria-hidden><Plate src={imageOf(lot)} label={lot.title} px={200} /></span>
      <div className="ag-main">
        <Link href={lotHref(lot)} className="ag-t" title={title} aria-label={[chip, title, why, `${price.sub ?? ''} ${price.fig}`.trim()].filter(Boolean).join('. ')}>{title}</Link>
        <span className="ag-meta" title={rec.reason}>{[whoOf(lot), why].filter(Boolean).join(' · ')}</span>
      </div>
      <div className="ag-right">
        <span className="ag-fig" data-quiet={price.quiet || undefined}>{price.fig}</span>
        <span className="ag-figsub">{price.sub}</span>
      </div>
      <div className="ag-acts">
        {chip && <span className="lx-signal is-good">{chip}</span>}
        <button type="button" className={watching ? 'lx-pill lx-pill--sm ag-watch' : 'lx-pill lx-pill--sm lx-pill--ink ag-watch'} aria-pressed={watching} onClick={onWatch}
          aria-label={watching ? `Stop watching ${title}` : `Watch ${title}`}>{watching ? 'Watching' : 'Watch'}</button>
        {!watching && <button type="button" className="ag-quiet" onClick={onLess} aria-label={`Not for me: ${title}`}>Not for me</button>}
      </div>
    </article>
  );
}

/** a result: the hammer, against My max and against the call; "I won it" books the piece */
function ResultRow({ lot, edge, onOwn }: { lot: AuctionLot; edge: EdgeReport | null; onOwn: () => void }) {
  const i = useDeskInternals();
  const max = useMyMax(lot.id);
  const title = craftTitle(lot.title, lot.auctionHouse);
  const price = lot.priceUsd && lot.priceUsd > 0 ? lot.priceUsd : null;
  const savedId = i.savedIdOf(lot.id);
  const call = edge?.graded.find(c => c.id === lot.id || c.id === savedId) ?? null;
  const day = closeDayOf(lot);
  const within = price != null && max != null ? price <= max : null;
  return (
    <article className="ag-row">
      <span className="ag-photo" aria-hidden><Plate src={imageOf(lot)} label={lot.title} px={200} /></span>
      <div className="ag-main">
        <Link href={lotHref(lot)} className="ag-t" title={title}
          aria-label={[title, lot.auctionHouse, price != null ? `sold ${fmtFace(price)}` : 'closed, awaiting the result', price != null ? vsMaxText(price, max) : null].filter(Boolean).join('. ')}>{title}</Link>
        <span className="ag-meta">{[lot.auctionHouse, day ? `${price != null ? 'sold' : 'closed'} ${dayText(day)}` : null].filter(Boolean).join(' · ')}</span>
      </div>
      <div className="ag-right">
        <span className="ag-fig" data-quiet={price == null || undefined}>{price != null ? fmtFace(price) : 'Awaiting'}</span>
        <span className="ag-figsub">{price != null ? 'sold' : 'the result'}</span>
      </div>
      <div className="ag-acts">
        {/* against My max: under it is good for the reader (it was in reach), over it is not */}
        {within != null && price != null && (
          <span className={within ? 'lx-signal is-good' : 'lx-signal is-bad'} title={`My max ${fmtFace(max!)}`}>
            {within ? `Within my max ${fmtFace(max!)}` : vsMaxText(price, max)?.replace('your max', 'my max')}
          </span>
        )}
        {/* against the call: a hit is green; a miss is said in ink (the lamp is for a measured gain or loss) */}
        {call && (
          <span className={call.hit ? 'lx-signal is-good' : 'ag-chip'} title={`The call when you started watching put it at ${fmtFace(call.called)}; a hit is within ±${EDGE_HIT_PCT}%`}>
            {call.hit ? 'Call hit' : 'Call missed'} · {fmtSignedPct(Math.round(call.missPct))}
          </span>
        )}
        {/* a win is booked against its hammer: the button waits for the result */}
        {price != null && <button type="button" className="lx-pill lx-pill--sm ag-own" onClick={onOwn}>I won it</button>}
      </div>
    </article>
  );
}

export default function Agenda({ edge, needs, facts }: {
  /** Your calls, graded (the cockpit's own read of edge.gradeDesk) */
  edge: EdgeReport | null;
  /** the Needs-you count and its facts (derive.needsYouOf — the cockpit's) */
  needs: number;
  facts: { text: string; long?: string; bad: boolean }[];
}) {
  const i = useDeskInternals();
  const { desk } = useDesk();
  const a = useAgenda();
  const [allClosing, setAllClosing] = useState(false);
  const [allResults, setAllResults] = useState(false);
  // the picks keep their seats for the visit: a pick you Watch stays where it
  // was and says "Watching" (the deal drops a watched lot at once — it would
  // vanish under the finger), and a "Not for me" leaves only when you say so
  const [seats, setSeats] = useState<Rec<AuctionLot>[] | null>(null);
  const [gone, setGone] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => { if (!seats && a.picks.length) setSeats(a.picks.slice(0, OPEN)); }, [seats, a.picks]);
  // a seat is kept for the visit, but never past its lot's close
  const picks = (seats ?? a.picks.slice(0, OPEN)).filter(r => !gone.has(r.lot.id) && openAt(r.lot, desk.now));

  const watch = (r: Rec<AuctionLot>) => {
    const was = i.isSaved(r.lot.id);
    i.toggle(r.lot.id, r.lot);
    const t = craftTitle(r.lot.title, r.lot.auctionHouse);
    if (was) say(`Stopped watching · ${t}`);
    else sayUndo(`Watching · ${t}`, () => i.toggle(r.lot.id, r.lot));
  };
  // taps in quick succession share ONE Undo: the toast shows one message at a
  // time, so a second "Not for me" used to strand the first with no way back
  const burst = useRef<{ at: number; items: { id: string; prev: ReturnType<typeof markLot> }[] }>({ at: 0, items: [] });
  const less = (r: Rec<AuctionLot>) => {
    // the same mark and un-mark the picks room's Undo seat makes (lib/recs-signals)
    const prev = markLot('less', r.lot);
    track('pick_less');
    setGone(p => new Set(p).add(r.lot.id));
    const now = Date.now();
    if (now - burst.current.at > BURST_MS) burst.current.items = [];
    burst.current.at = now;
    burst.current.items.push({ id: r.lot.id, prev });
    const n = burst.current.items.length;
    sayUndo(n > 1 ? `${n} picks hidden · fewer like them` : 'Not for me · fewer like it', () => {
      const items = burst.current.items;
      burst.current = { at: 0, items: [] };
      for (const it of items) unmarkLot(it.id, it.prev);
      setGone(p => { const next = new Set(p); for (const it of items) next.delete(it.id); return next; });
    });
  };

  const closing = allClosing ? a.closing : a.closing.slice(0, OPEN);
  const results = allResults ? a.results : a.results.slice(0, OPEN);
  const empty = a.closing.length === 0 && picks.length === 0 && a.results.length === 0;
  const hits = edge ? edge.graded.filter(c => c.hit).length : 0;
  const tally = edge && edge.n > 0
    ? `${hits} of ${edge.n} calls within ±${EDGE_HIT_PCT}%${edge.streak.current >= 2 ? ` · ${edge.streak.current} hits in a row` : ''}`
    : null;

  const n = (k: number, one: string, many: string) => `${k.toLocaleString()} ${k === 1 ? one : many}`;
  // one fact is the statement itself ("3 of your lots close today"); several are counted, their chips beside
  const lone = facts.length === 1 ? facts[0] : null;
  const due: React.ReactNode = lone
    ? <span className={lone.bad ? 'ag-top-bad' : undefined}>{lone.long ?? lone.text}</span>
    : needs > 0
    ? <><b>{needs.toLocaleString()}</b> {needs === 1 ? 'thing needs' : 'things need'} you</>
    : a.closingSoonN > 0
      ? <>{n(a.closingSoonN, 'of your lots closes', 'of your lots close')} within 24 hours</>
      : a.picksClosingToday > 0
        ? <>Nothing of yours closes today · <a href="#today" className="ag-top-link">{n(a.picksClosingToday, 'pick closes', 'picks close')} today</a></>
        : <>Nothing of yours is due today</>;
  const picksLive = picksLiveOf(desk);

  return (
    <div className="ag" aria-label="Today on your desk">
      <div className="ag-top">
        <span className="ag-top-k">Today</span>
        {/* ONE statement of what is due: what needs you; else what closes within a day (yours, then picks); "nothing due" only when nothing does */}
        <span className="ag-top-n">{due}</span>
        {facts.length > 1 && <span className="ag-facts">{facts.map(f => <span key={f.text} className={f.bad ? 'lx-signal is-bad' : 'ag-chip'}>{f.text}</span>)}</span>}
      </div>

      {a.closing.length > 0 && (
        <Group label={a.closingLabel} n={a.closing.length} trail={`Your desk · ${a.closingLabel.toLowerCase()}`}
          right={<a href="#watching" className="ag-more">All watching <span aria-hidden>→</span></a>}>
          {closing.map(r => <ClosingRow key={r.lot.id} row={r} />)}
          {a.closing.length > OPEN && (
            <button type="button" className="ag-fold" aria-expanded={allClosing} onClick={() => setAllClosing(v => !v)}>
              {allClosing ? 'Show fewer' : `Show all ${a.closing.length} closing`}
            </button>
          )}
        </Group>
      )}

      {picks.length > 0 && (
        <Group label={a.picksLabel} n={a.picksFresh ? a.picks.length : undefined} trail="Your desk · picks"
          right={<a href="#for-you" className="ag-more">{picksLive > picks.length ? `See all ${picksLive.toLocaleString()}` : 'All picks'} <span aria-hidden>→</span></a>}>
          {picks.map(r => <PickRow key={r.lot.id} rec={r} watching={i.isSaved(r.lot.id)} onWatch={() => watch(r)} onLess={() => less(r)} />)}
        </Group>
      )}

      {a.results.length > 0 && (
        <Group id="results" label="Results in" n={a.results.length} trail="Your desk · results"
          right={i.unclaimedWins > 0 && (
            <button type="button" className="ag-more" onClick={() => {
                // one tap clears every result here: say so, and where they went
                const n = i.unclaimedWins;
                i.onDismissResults();
                say(`${n} ${n === 1 ? 'result' : 'results'} cleared · kept under History`, '/profile#settled', 'View');
              }}
              title="Every result waiting here leaves this list; they stay under History and in your record">
              None were me{i.unclaimedWins > 1 ? ` · clear ${i.unclaimedWins}` : ''}
            </button>
          )}>
          {results.map(l => <ResultRow key={l.id} lot={l} edge={edge} onOwn={() => { i.onSettledOwn(i.savedIdOf(l.id)); say('Added to your collection', '/profile#collection', 'View'); }} />)}
          {a.results.length > OPEN && (
            <button type="button" className="ag-fold" aria-expanded={allResults} onClick={() => setAllResults(v => !v)}>
              {allResults ? 'Show fewer' : `Show all ${a.results.length} results`}
            </button>
          )}
          {/* the loop closes: every result here is already graded into the record */}
{i.unclaimedWins > 0 && (
                    <a href="#edge" className="ag-record">
            <span>Added to your record{tally ? ` · ${tally}` : ''}</span><span aria-hidden>→</span>
          </a>
          )}
        </Group>
      )}

      {empty && (
        <div className="ag-empty">
          <p>Nothing of yours closes in the next 24 hours and no result is waiting.</p>
          <Link href="/value" className="lx-pill lx-pill--sm">Find something on the value desk</Link>
        </div>
      )}
    </div>
  );
}
