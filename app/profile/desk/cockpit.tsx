'use client';
/**
 * THE COCKPIT MASTHEAD (THE DESK v3 §0, Oct 11 2026; four cells on every
 * tab and every width since Oct 28) — under the Masthead's statement, the
 * registration cells and, on Today, the 14-day hammer strip:
 *
 *   Watching      the lots on the block · $ at estimate midpoint · below market
 *   Next hammer   the soonest closing watch: live CloseClock inside 24h,
 *                 else the day word; the lot; its decision line
 *   Needs you     bids past your max + your closes today + results to
 *                 confirm, counted once, linking the first one's home
 *   Your edge     YOUR CALLS graded against the hammer (edge/edge.ts
 *                 gradeDesk — imported, never re-derived) once any call has
 *                 graded; until then the cell is what it is: "Record", the
 *                 settled watches' median vs estimate (R4#2, R1#1)
 *
 * THE LEAD (Nov 30 2026): the row opens on the cell that answers "what needs
 * me today" — Needs you on a desk with watches (then Next hammer, Watching,
 * Your calls), Next hammer on a desk of picks. An empty cell says so in words
 * ("None settled yet"), never a bare dash.
 *
 * Every number is the provider's or the week's (summary / record /
 * planWeek / gradeDesk — the same figures the sub-line, Watching, Your week
 * and Your edge print; nothing is re-derived here).
 *
 * THREE DESKS (Oct 11 review, R3#1/#2):
 *   live        watches on the block — the cells above
 *   picks-only  nothing watched, but picks / follows (a quick start, a
 *               follows-only desk): the tile is "Picks 24 · for you" (never
 *               "Watching" — nothing is watched), the lead card is NEXT TO
 *               CLOSE: the soonest pick (labelled) or the soonest sale of one
 *               of your names, whole and compact — photo, title, when it
 *               closes, bid and estimate, the call, Watch — and the strip counts the
 *               SAME rows Your week counts (planWeek — watches bold, picks and
 *               names light), so Today, the cockpit and the week never
 *               contradict each other on one screen
 *   cold        nothing at all — the three cells are the three taps that
 *               fill them (watch a lot, tonight's closers, the engine's
 *               record); no "What fills these" fold
 *
 * THE DASHBOARD (Nov 30 2026, the upgrade): the four cells are CARDS now —
 * Needs you (the lead: its count and its facts as chips), Next hammer (the
 * lot's photo on a plate, the clock, My max against the live bid, the
 * decision line), then Watching and Your calls as two compact tiles. The
 * 14-day strip is THE WEEK RIBBON: a chip per day with its count, today
 * marked; a tap selects the day and its closes print as lot cells under the
 * ribbon (the week's own rows — planWeek), with the door to the day in Your
 * week. A cold desk (nothing watched, picked or followed) shows what the
 * desk reads instead of empty cells: lots the engine flags on the block now,
 * as photo cards, and the three taps that start a desk. Every figure is the
 * same one the cells printed; nothing is derived here.
 *
 * The strip (now the ribbon): one chip per day for the next 14, the reader's rows closing
 * that day (the week's day — the reader's day for a timed close); today
 * marked; tap → #week. Phone: cells stack, strip stays, weekday letters stay.
 */
import { Plate } from './thumb';
import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { formatEstimate } from '../../components/LotCard';
import { displayMakerOf } from '../../lib/maker-subjects';
import { fmtFace, liveBidUsd, liveSignalOf, lotFace } from '../../lib/lot-face';
import { callOf, openAt } from './call';
import { closeFigureOf, useRowNow } from './row';
import { imageOf } from '../../lib/house-images';
import { closeMsOf } from '../../lib/priority';
import { fmtSignedPct, localToday } from '../../utils';
import { craftTitle } from './title';
import { onBlockOf } from '../../lib/live-pool';
import { closeDays, needsYouOf } from './derive';
import { useDesk, useDeskInternals } from './provider';
import { jump } from '../rail';
import { mountedSections, overMaxN } from './sections';
import { dayLabel, hammerStrip, picksLiveOf, streakOf, stripCaption } from './cockpit-logic';
import { closingNowOf, planWeek, localDayOf, type WeekRow } from '../week/week';
import { gradeDesk, EDGE_HIT_PCT } from '../edge/edge';
import type { AuctionLot } from '../../types';
import DecisionLine from '../../components/DecisionLine';
import Agenda from './agenda';
import { say, sayUndo } from './undo';
import { icsCalendar, eventOfRow, icsFileName } from '../week/ics';

/** the selected day's closes as one .ics file (the week room's own download) */
function downloadDay(rows: readonly WeekRow[], now: number, day: string): void {
  if (typeof window === 'undefined' || !rows.length) return;
  const text = icsCalendar(rows.map(r => eventOfRow(r, now, window.location.origin)), now, `lectr · ${day}`);
  const url = URL.createObjectURL(new Blob([text], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = icsFileName(`day ${day}`); a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

const KIND_WORD: Record<WeekRow['kind'], string> = { watch: 'your watch', pick: 'a pick', name: 'your name' };
/** how many flagged lots the cold desk shows, and how many closes a ribbon day opens on */
const SHOWCASE_N = 8;
const DAY_OPEN = 4;

/** a card on the dashboard: a link when it has somewhere to go (an in-page
 *  room through jump(), a route through next/link), else a plain block */
function Card({ href, className, label, children }: { href?: string; className: string; label?: string; children: React.ReactNode }) {
  if (!href) return <div className={className} aria-label={label}>{children}</div>;
  return href.startsWith('#')
    ? <a className={className} href={href} aria-label={label} onClick={e => { e.preventDefault(); jump(href.slice(1)); }}>{children}</a>
    : <Link className={className} href={href} aria-label={label}>{children}</Link>;
}

/** who · title, without the name printed twice */
function lotWords(lot: AuctionLot): { title: string; meta: string } {
  const name = displayMakerOf(lot)?.name ?? null;
  const craft = craftTitle(lot.title, lot.auctionHouse);
  const who = name && !craft.toLowerCase().includes(name.toLowerCase()) ? name : null;
  return { title: `${who ? `${who} · ` : ''}${craft}`, meta: [formatEstimate(lot), lot.auctionHouse].filter(Boolean).join(' · ') };
}

/** NEXT TO CLOSE — a desk of picks (nothing watched) leads with the soonest of
 *  them, whole: the photo, what it is, when it closes, the bid against the
 *  estimate, the engine's call, and the ONE action (Watch). The title is the
 *  link (stretched over the card); the pill sits above it. */
function NextCard({ lot, kind, scope }: { lot: AuctionLot; kind: WeekRow['kind']; scope: string }) {
  const i = useDeskInternals();
  const now = useRowNow();
  const w = lotWords(lot);
  const bid = lot.priceUsd == null ? liveBidUsd(lot) : null;
  const est = formatEstimate(lot);
  const call = callOf(lot);
  const clock = closeFigureOf(lot, now);
  // "Closes 6:09 AM · in 4h 28m" / "Closes today · time TBC" / "Closes tomorrow · 9:00 AM" / "Closes Dec 9"
  const when = `Closes ${/^(Today|Tomorrow)$/.test(clock.main) ? clock.main.toLowerCase() : clock.main}${clock.sub ? ` · ${clock.sub}` : ''}`;
  const saved = i.isSaved(lot.id);
  const short = craftTitle(lot.title, lot.auctionHouse);
  return (
    <article className="dh-card dh-next" title={scope} data-trail="Your desk · next to close" data-trail-href="/profile">
      <Plate src={imageOf(lot)} label={lot.title} className="dh-next-photo" eager />
      <div className="dh-next-main">
        <span className="dh-k">Next to close · {KIND_WORD[kind]}</span>
        <Link className="dh-next-title" href={`/lot?id=${encodeURIComponent(lot.id)}`}
          aria-label={[w.title, when, bid != null ? `bid ${fmtFace(bid)}` : null, est, lot.auctionHouse, call?.words].filter(Boolean).join('. ')}>{w.title}</Link>
        <span className="dh-next-when">{when}</span>
        {call && <span className={call.good ? 'lx-signal is-good dh-next-call' : 'lx-signal is-bad dh-next-call'}>{call.words}</span>}
      </div>
      {/* the bid against the estimate, then the one action */}
      {/* the decision in the one grammar every surface prints (DecisionLine → decisionOf): the walk-away, no figure of this card's own */}
      <DecisionLine lot={lot} estimate={false} when={false} abstain="quiet" className="dh-decision" />
      <div className="dh-next-foot">
        <span className="dh-next-money">
          {bid != null && !est.includes('bid') && <span className="dh-pair"><i>Bid</i><b>{fmtFace(bid)}</b></span>}
          {est && <span className="dh-pair"><b data-quiet="">{est}</b></span>}
          {lot.auctionHouse && <span className="dh-pair"><i>{lot.auctionHouse}</i></span>}
        </span>
        <button type="button" className={saved ? 'lx-pill lx-pill--sm dh-next-watch' : 'lx-pill lx-pill--sm lx-pill--ink dh-next-watch'} aria-pressed={saved}
          aria-label={saved ? `Stop watching ${short}` : `Watch ${short}`}
          onClick={() => {
            i.toggle(lot.id, lot);
            if (saved) say(`Stopped watching · ${short}`);
            else sayUndo(`Watching · ${short}`, () => i.toggle(lot.id, lot));
          }}>{saved ? 'Watching' : 'Watch'}</button>
      </div>
    </article>
  );
}

/** a flagged lot (the cold desk's showcase): a photo card on a desk, a compact row on a phone */
function ShowCard({ lot }: { lot: AuctionLot }) {
  const call = callOf(lot);
  const w = lotWords(lot);
  return (
    <Link className="dh-show" href={`/lot?id=${encodeURIComponent(lot.id)}`}>
      <Plate src={imageOf(lot)} label={lot.title} ratio="4 / 3" />
      <span className="dh-show-words">
        {call && <span className={call.good ? 'lx-signal is-good dh-show-call' : 'lx-signal is-bad dh-show-call'}>{call.words}</span>}
        <span className="dh-show-t">{w.title}</span>
        {w.meta && <span className="dh-sub">{w.meta}</span>}
      </span>
    </Link>
  );
}

const dayParts = (day: string) => {
  const d = new Date(`${day}T12:00:00`);
  return { dow: d.toLocaleDateString('en-US', { weekday: 'short' }), num: d.getDate() };
};

/** THE COCKPIT, HOLDING ITS PLACE: the same containers (the agenda card, the
 *  two tiles, the 14-day ribbon and its first rows) with quiet bars where the
 *  words will be. The desk's whole-page loader draws it (profile/page
 *  DeskSkeleton), and so does the cockpit itself while the book is still
 *  being read: a signed-out desk used to open on the hello alone and then
 *  push everything under it down a screen when the picks landed. */
export function CockpitSkeleton({ rows = 3, cold = false }: { rows?: number; cold?: boolean }) {
  const bar = (w: number | string, h: number, mt = 0) => <i className="ray-sk dkp-sk" style={{ width: w, height: h, marginTop: mt }} />;
  // a desk with nothing on it yet opens on the flagged-lots row: hold THAT row's place (its head, its cards)
  if (cold) {
    return (
      <div className="ck-cockpit dh" data-cold aria-hidden="true">
        <div className="dh-showcase">
          <div className="dh-row-head">{bar(170, 15)}{bar(110, 12)}</div>
          <div className="dh-scroller">
            {[0, 1, 2, 3].map(k => (
              <span key={k} className="dh-show">
                <i className="ray-sk dkp-sk" style={{ width: '100%', height: 'auto', aspectRatio: '4 / 3', borderRadius: 12 }} />
                <span className="dh-show-words">
                  {bar(118, 26, 2)}
                  {bar('86%', 14, 4)}{bar('58%', 14, 1)}
                  {bar('44%', 12, 2)}
                </span>
              </span>
            ))}
          </div>
          <span className="dh-seeall">{bar(150, 14)}</span>
        </div>
      </div>
    );
  }
  // a desk of picks and no watches leads with the next hammer's card (its photo, three lines, the foot)
  const picks = rows <= 1;
  return (
    <div className="ck-cockpit dh" aria-hidden="true">
      <div className="dh-today" data-lead={picks ? 'next' : 'agenda'} data-n={picks ? '3' : '4'}>
        {picks ? (
          <div className="dh-card dh-next">
            <i className="ray-sk dkp-sk dh-next-photo" style={{ height: 'auto', aspectRatio: '1 / 1', borderRadius: 12 }} />
            <span className="dh-next-main">{bar(130, 13, 2)}{bar('88%', 18, 4)}{bar(150, 14, 5)}{bar('52%', 13, 4)}</span>
            <span className="dh-next-foot">{bar(132, 28)}{bar(96, 36)}</span>
          </div>
        ) : (
        <div className="ag">
          <div className="ag-top">{bar(64, 15)}{bar(120, 12)}</div>
          <div className="ag-group">
            <div className="ag-head">{bar(110, 13)}</div>
            <div className="ag-list">
              {Array.from({ length: rows }, (_, k) => (
                <div key={k} className="ag-row">
                  <span className="ag-photo"><i className="ray-sk dkp-sk" style={{ width: 52, height: 52, borderRadius: 10 }} /></span>
                  <div className="ag-main">{bar(k === 1 ? '64%' : '82%', 15)}{bar('48%', 12, 4)}</div>
                  <div className="ag-right">{bar(54, 14)}{bar(34, 12, 4)}</div>
                  <div className="ag-acts">{bar(104, 36)}{bar(88, 36)}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
        )}
        <div className="dh-tiles">
          {[0, 1].map(k => <div key={k} className="dh-card dh-tile" style={{ minHeight: 124 }}>{bar(70, 13)}{bar(56, 28, 6)}{bar('80%', 13, 8)}</div>)}
        </div>
      </div>
      <div className="dh-week">
        <div className="dh-row-head" style={{ minHeight: 32 }}>{bar(110, 15)}{bar(76, 12)}</div>
        <div className="dh-days">{Array.from({ length: 14 }, (_, k) => <i key={k} className="ray-sk dkp-sk dkp-sk-day" />)}</div>
        <div className="dh-daylist">{[0, 1, 2, 3].map(k => <div key={k} className="dh-cell"><i className="ray-sk dkp-sk" style={{ width: 48, height: 48, borderRadius: 10 }} /><span className="dh-cell-main">{bar('70%', 14)}{bar('46%', 12, 4)}</span>{bar(48, 12)}</div>)}<div style={{ gridColumn: '1 / -1', minHeight: 60, display: 'flex', alignItems: 'center' }}>{bar(190, 13)}</div></div>
      </div>
    </div>
  );
}

export default function Cockpit() {
  const { desk } = useDesk();
  const i = useDeskInternals();
  const { upcoming, summary, record, deskView } = i;
  const todayKey = localToday();
  // the ribbon's selected day (null: the first day with a close)
  const [picked, setPicked] = useState<string | null>(null);
  const [seeded, setSeeded] = useState(false);
  // THE WEEK's rows — the one source the strip, Your week and (via X2) the
  // Today band count; the return loop's closing picks join the picks
  const plan = useMemo(() => {
    const seen = new Set(desk.recs.map(r => r.lot.id));
    const recs = desk.closingPicks.length ? desk.recs.concat(desk.closingPicks.filter(r => !seen.has(r.lot.id))) : desk.recs;
    // (pass 6) the week walks the on-block index, not the whole book: planWeek
    // keeps only lots on the block (rowOf → isOnBlock at now), and the index
    // holds every lot on the block at its 10-minute floor — a superset — so
    // the rows are the same and 6k lots are read instead of 355k
    return planWeek({ now: desk.now, saved: desk.saved, savedIds: desk.savedIds, recs, book: onBlockOf(desk.book, localToday(), desk.now), follows: desk.follows, collection: desk.collection });
  }, [desk]);
  // ONE "picks live" count with the For-you tab and the picks room's head (cockpit-logic.picksLiveOf)
  const picksLive = picksLiveOf(desk);
  // the three desks
  const live = deskView;
  const cold = !live && plan.rows.length === 0 && picksLive === 0 && desk.closingPicks.length === 0;
  const picksOnly = !live && !cold;
  // THE COLD DESK'S SHOWCASE: lots the engine reads under their comps (the
  // build's own flag — liveSignalOf — at high confidence), with a photo,
  // closing soonest first. Real lots on the block; nothing is invented.
  const showcase = useMemo(() => {
    if (!cold) return [];
    const hits: { l: AuctionLot; ms: number }[] = [];
    for (const l of onBlockOf(desk.book, todayKey, desk.now)) {
      // on the block AND still open: a lot past its close is never shown as a live flag
      if (!openAt(l, desk.now)) continue;
      const sig = liveSignalOf(l);
      if (!sig || sig.label !== 'Below Market' || !imageOf(l)) continue;
      const conf = lotFace(l).call?.confidence;
      if (conf !== 'high' && conf !== 'very-high') continue;
      hits.push({ l, ms: closeMsOf(l) ?? Infinity });
    }
    // one lot a maker (a sale of forty prints by one name is one card, not the row)
    const seen = new Set<string>();
    const out: AuctionLot[] = [];
    for (const h of hits.sort((a, b) => a.ms - b.ms)) {
      const who = displayMakerOf(h.l)?.name ?? h.l.artist ?? h.l.id;
      if (seen.has(who)) continue;
      seen.add(who); out.push(h.l);
      if (out.length >= SHOWCASE_N) break;
    }
    return out;
  }, [cold, desk.book, desk.now, todayKey]);
  const strip = useMemo(
    () => hammerStrip(plan.rows.map(r => ({ day: r.day, est: r.estMid ?? 0, kind: r.kind })), todayKey),
    [plan, todayKey],
  );
  const total = strip.reduce((s, d) => s + d.n, 0);
  const streak = record ? streakOf(record.series) : null;
  // YOUR CALLS graded — Edge's own read (edge.ts), never a copy
  const edge = useMemo(() => (desk.saved.length ? gradeDesk({ now: desk.now, saved: desk.saved, metaFor: desk.metaFor, ledger: desk.ledger }) : null), [desk.saved, desk.now, desk.metaFor, desk.ledger]);
  // (Phase 2) the soonest WATCHED close by the house's published instant —
  // the same read Your week's Closing-now strip makes (closingNowOf), so the
  // cell and the strip never name different lots; the summary's day-ordered
  // next is the fallback for a lot with no close instant. With nothing
  // watched: the soonest pick, else the soonest sale of one of your names
  const cn = useMemo(() => closingNowOf(desk.saved, desk.now), [desk.saved, desk.now]);
  // a lot past its sale day (result pending) is never the NEXT hammer
  const nextWatch = cn.rows[0]?.lot ?? cn.next?.lot ?? (summary.next && closeDays(summary.next) >= 0 ? summary.next : null);
  const nextRow: WeekRow | null = useMemo(() => {
    if (nextWatch) return null;
    const yours = plan.rows.filter(r => r.kind === 'pick').sort((a, b) => a.closeMs - b.closeMs)[0];
    if (yours) return yours;
    return plan.rows.filter(r => r.kind === 'name').sort((a, b) => a.closeMs - b.closeMs)[0] ?? null;
  }, [nextWatch, plan]);
  const next = nextWatch ?? nextRow?.lot ?? null;
  const nextKind: WeekRow['kind'] | null = nextWatch ? 'watch' : nextRow?.kind ?? null;
  // SCOPE (R2 a): picks and your names' sales that close TODAY before your next
  // watched hammer — the Today band prints them as "Closing tonight", so the
  // cell says so too and the first screen can't contradict itself
  const tonight = useMemo(() => {
    if (!nextWatch) return null;
    const nextMs = cn.rows[0]?.closeMs ?? cn.next?.closeMs ?? Infinity;
    const today = localDayOf(desk.now);
    const rows = plan.rows.filter(r => r.kind !== 'watch' && r.day === today && r.closeMs < nextMs);
    const picks = rows.filter(r => r.kind === 'pick').length, names = rows.length - picks;
    return picks || names ? { picks, names } : null;
  }, [nextWatch, cn, plan, desk.now]);
  // the strip lands on Your week once it registers; on the room until then
  // decided from the desk, not the DOM: under tabs, Your week / Watching
  // aren't mounted unless their tab is open (jump() opens it)
  const stripTarget = () => {
    const ids = new Set(mountedSections(desk, i).map(s => s.id));
    const id = ids.has('week') ? 'week' : ids.has('watching') ? 'watching' : null;
    if (id) jump(id);
  };
  // (Oct 29) a bar lands on ITS day in Your week (#week-YYYY-MM-DD, the day
  // card's own anchor — the fold opens on the way); without the week, the room
  const dayTarget = (day: string) => {
    const ids = new Set(mountedSections(desk, i).map(s => s.id));
    if (ids.has('week')) jump(`week-${day}`); else stripTarget();
  };
  const hits = edge ? edge.graded.filter(c => c.hit).length : 0;
  const scopeLine = tonight
    ? ` · ${[tonight.picks ? `${tonight.picks} ${tonight.picks === 1 ? 'pick' : 'picks'}` : null, tonight.names ? `${tonight.names} of your names` : null].filter(Boolean).join(' and ')} ${tonight.picks + tonight.names === 1 ? 'closes' : 'close'} tonight`
    : '';

  // NEEDS YOU (Oct 28) — the one count of what waits on the reader: live bids
  // past their max (Watching's news), their watches closing today, and settled
  // results not yet confirmed (the Today inbox / History). Each is a figure
  // the tab bar or a room already prints; the cell adds them and links the
  // first one's home.
  const overMax = overMaxN(desk, i);
  // counted once: a watch past your max that also closes today is one thing (derive.needsYouOf)
  // a watch that closed earlier today waits on the house, not you: said apart, never counted
  const ny = needsYouOf(upcoming, id => desk.metaFor(id)?.maxUsd, i.unclaimedWins, desk.now);
  const needs = ny.n;
  const needsHref = overMax > 0 ? '#watching' : summary.closesToday > 0 ? '#today' : i.todayShows ? '#results' : '#settled';
  // a bid past your own ceiling is the one fact here that is bad for the
  // reader (red, the owner's rule); the rest are counts and stay ink
  const needsFacts = [
    overMax > 0 ? { text: `${overMax} ${overMax === 1 ? 'bid' : 'bids'} past your max`, long: `${overMax} ${overMax === 1 ? 'bid is' : 'bids are'} past your max`, bad: true } : null,
    summary.closesToday > 0 ? { text: `${summary.closesToday} ${summary.closesToday === 1 ? 'closes' : 'close'} today`, long: summary.closesToday < upcoming.length ? `${summary.closesToday} of your ${upcoming.length} lots ${summary.closesToday === 1 ? 'closes' : 'close'} today` : summary.closesToday === 1 ? 'Your lot closes today' : `All ${summary.closesToday} of your lots close today`, bad: false } : null,
    i.unclaimedWins > 0 ? { text: `${i.unclaimedWins} ${i.unclaimedWins === 1 ? 'result' : 'results'} to confirm`, long: `${i.unclaimedWins} ${i.unclaimedWins === 1 ? 'result is' : 'results are'} in: did you win?`, bad: false } : null,
    ny.closedEarlierToday > 0 ? { text: `${ny.closedEarlierToday} closed earlier today · results pending`, long: `${ny.closedEarlierToday} of your lots closed earlier today · results pending`, bad: false } : null,
  ].filter(Boolean) as { text: string; long: string; bad: boolean }[];
  const showNeeds = live || needs > 0 || ny.closedEarlierToday > 0;
  const nCells = cold ? 3 : showNeeds ? 4 : 3;
  // THE LEAD CELL (Nov 30): what needs the reader today leads the row — the
  // Needs-you count on a desk with watches, the next hammer on a desk of
  // picks. A cold desk has no figure to lead with: its three cells are taps.
  const leadIs: 'needs' | 'next' | null = cold ? null : showNeeds ? 'needs' : 'next';

  // ── the cards' words (every figure is the provider's, the week's or edge's) ──
  const watchingFig = upcoming.length > 0 ? upcoming.length.toLocaleString() : picksOnly ? picksLive.toLocaleString() : null;
  const watchingUnit = upcoming.length > 0 ? (upcoming.length === 1 ? 'live lot' : 'live lots') : picksOnly ? 'for you' : null;
  const watchingLine = upcoming.length > 0
    ? (summary.totalEst > 0
        ? `${fmtFace(summary.totalEst)} at ${summary.priced === 1 ? 'its estimate' : 'their estimates'}${summary.priced < upcoming.length ? ` · ${summary.priced} of ${upcoming.length} ${summary.priced === 1 ? 'has' : 'have'} one` : ''}`
        : (upcoming.length === 1 ? 'no estimate range published' : 'no estimate ranges to add up'))
    : picksOnly
      // a desk of picks: the tile counts PICKS and says what makes one a watch
      ? (picksLive === 0
          ? (plan.nameRows > 0 ? `${plan.nameRows} ${plan.nameRows === 1 ? 'sale' : 'sales'} of your names coming up` : 'New lots land with every read of the block.')
          : plan.nameRows > 0 ? `Watch one to track it · ${plan.nameRows} ${plan.nameRows === 1 ? 'sale' : 'sales'} of your names` : 'Watch one and it tracks here.')
      : 'Nothing live on the block.';
  const watchingTip = summary.totalEst > 0 && summary.oneSided > 0 ? `${summary.oneSided} from one bound, not summed` : undefined;

  const calls = edge && edge.n > 0
    ? {
        k: 'Your calls', href: '#edge', tone: undefined as string | undefined,
        fig: edge.all.medianMiss != null ? fmtSignedPct(Math.round(edge.all.medianMiss)) : edge.n.toLocaleString(),
        unit: edge.all.medianMiss != null ? 'typical miss' : (edge.n === 1 ? 'call graded' : 'calls graded'),
        line: `${hits} of ${edge.n} within ±${EDGE_HIT_PCT}%`,
        tip: edge.all.medianMiss != null
          ? (Math.round(edge.all.medianMiss) === 0 ? 'hammers landed on your calls' : `hammers ran ${edge.all.medianMiss > 0 ? 'above' : 'below'} your calls`)
          : undefined,
        run: edge.streak.current >= 2 ? `${edge.streak.current} hits in a row${edge.streak.provisional > 0 ? ` (${edge.streak.provisional} provisional)` : ''}` : null,
      }
    : record && record.med != null
      ? {
          k: 'Record', href: '#record', tone: Math.round(record.med) > 0 ? 'is-good' : Math.round(record.med) < 0 ? 'is-bad' : undefined,
          fig: fmtSignedPct(Math.round(record.med)), unit: 'vs estimate, median',
          line: `${record.n} ${record.n === 1 ? 'watch' : 'watches'} judged, all-in`,
          tip: 'no call of yours graded yet',
          run: streak ? `${streak.n} ${streak.dir === 'beat' ? 'beat' : 'missed'} in a row` : null,
        }
      : {
          k: 'Your calls', href: desk.saved.length > 0 ? '#edge' : undefined, tone: undefined as string | undefined,
          fig: null, unit: null,
          line: desk.saved.length > 0 ? 'Grades once a watch settles.' : 'Graded as your watches settle.',
          tip: 'A call grades once a watch settles with a published price against an estimate.', run: null,
        };

  // THE WEEK RIBBON: the day the reader picked, else the first day with a close, else today
  const firstBusy = strip.find(d => d.n > 0)?.day ?? todayKey;
  const sel = picked && strip.some(d => d.day === picked) ? picked : firstBusy;
  const selDay = strip.find(d => d.day === sel);
  const selAll = plan.rows.filter(r => r.day === sel).sort((a, b) => a.closeMs - b.closeMs);
  const selRows = selAll.slice(0, DAY_OPEN);
  const selLabel = selDay?.today ? 'Today' : dayLabel(sel);

  // (r4) nothing to show yet AND the book or the picks are still being read: hold the cockpit's place.
  // Which place: a desk with watches or signals becomes the cards; one with neither becomes the flagged row.
  // Once it has looked like the cards it stays the cards until the desk lands (the signals re-read as the
  // book arrives, and a loader that changed its mind mid-load moved the page twice).
  const seedNow = i.savedIds.length > 0 || i.recTaste.seeds.length > 0;
  if (seedNow && !seeded) setSeeded(true);
  // (the flagged row is not shown in that gap either: for a desk with signals it stood for a frame between the book and the picks)
  if (cold && (i.loading || !i.recsReady)) return <CockpitSkeleton rows={i.savedIds.length > 0 ? 3 : 1} cold={!seeded && !seedNow} />;
  return (
    <div className="ck-cockpit dh" data-cold={cold || undefined} data-live={picksOnly ? 'picks' : undefined} aria-label="Your desk at a glance">
      {cold ? (
        <>
          {/* THE COLD DESK: what the desk reads, shown — lots the engine flags
              on the block right now (the taps that start a desk are the hello's
              two pills and the Rooms grid's cards) */}
          {showcase.length > 0 && (
            <div className="dh-showcase" data-trail="Flagged on the block" data-trail-href="/profile">
              <div className="dh-row-head">
                <span className="dh-row-h">Flagged on the block now</span>
                <Link href="/value" className="dh-row-more">All flagged lots <span aria-hidden>→</span></Link>
              </div>
              <div className="dh-scroller" role="group" aria-label="Lots the engine reads under their comps, closing soonest first">
                {showcase.map(l => <ShowCard key={l.id} lot={l} />)}
              </div>
              {/* a phone lists the first three as rows; the rest are one tap away, already filtered */}
              <Link href="/value" className="dh-seeall">See all flagged lots <span aria-hidden>→</span></Link>
            </div>
          )}
        </>
      ) : (
        <div className="dh-today" data-lead={live ? 'agenda' : leadIs ?? undefined} data-n={nCells}>
          {/* 1 · THE AGENDA (a desk with watches): closing today, new for you,
              results in — the Needs-you count and its facts on its head, the
              next hammer as its first row (desk/agenda) */}
          {live && <Agenda edge={edge} needs={needs} facts={needsFacts} />}
          {/* a desk of picks keeps the two lead cells */}
          {!live && showNeeds && (
            <Card className="dh-card dh-needs" href={needs > 0 ? needsHref : undefined}>
              <span className="dh-k">Needs you</span>
              {needs > 0
                ? <span className="dh-fig dh-fig-lead">{needs.toLocaleString()}<small>waiting on you today</small></span>
                : <span className="dh-fig dh-fig-word">Nothing due</span>}
              {needsFacts.length > 0
                ? <span className="dh-chips">{needsFacts.map(f => <span key={f.text} className={f.bad ? 'lx-signal is-bad' : 'dh-chip'}>{f.text}</span>)}</span>
                : <span className="dh-sub">No bid past your max, nothing closing today, no result waiting.</span>}
            </Card>
          )}

          {/* 2 · NEXT HAMMER — the soonest pick (else the soonest sale of one of your names) */}
          {live ? null : next && nextKind
            ? <NextCard lot={next} kind={nextKind}
                scope={nextKind === 'watch' ? `your next watched hammer${scopeLine}` : `${nextKind === 'pick' ? 'nothing watched — your soonest pick' : 'nothing watched — the soonest sale of one of your names'}${scopeLine}`} />
            : (
              <div className="dh-card dh-next" data-empty="">
                <span className="dh-next-main">
                  <span className="dh-k">Next to close</span>
                  <span className="dh-fig dh-fig-word">Nothing scheduled</span>
                  <span className="dh-sub">None of your picks or names has a sale on the calendar yet.</span>
                </span>
              </div>
            )}

          {/* 3 · WATCHING and 4 · YOUR CALLS — two compact tiles */}
          <div className="dh-tiles">
            <Card className="dh-card dh-tile" href={upcoming.length > 0 ? '#watching' : picksOnly ? '#for-you' : undefined}>
              {/* a desk of picks and no watches: the figure is the picks', so the tile says whose it is */}
              <span className="dh-k">{upcoming.length === 0 && picksOnly ? 'Picks' : 'Watching'}</span>
              {watchingFig && !(picksOnly && picksLive === 0)
                ? <span className="dh-fig">{watchingFig}<small>{watchingUnit}</small></span>
                : <span className="dh-fig dh-fig-word">{picksOnly ? 'None yet' : 'None live'}</span>}
              <span className="dh-sub" title={watchingTip}>{watchingLine}</span>
              {summary.flagged > 0 && <span className="lx-signal is-good">{summary.flagged} under comps</span>}
            </Card>
            <Card className="dh-card dh-tile" href={calls.href}>
              <span className="dh-k">{calls.k}</span>
              {calls.fig
                ? <span className={calls.tone ? `dh-fig ${calls.tone}` : 'dh-fig'} title={calls.tip}>{calls.fig}<small>{calls.unit}</small></span>
                : <span className="dh-fig dh-fig-word">None settled yet</span>}
              <span className="dh-sub" title={calls.fig ? undefined : calls.tip}>{calls.line}</span>
              {calls.run && <span className="dh-chip">{calls.run}</span>}
            </Card>
          </div>
        </div>
      )}

      {/* THE WEEK RIBBON — the next 14 days, a chip per day (the week's rows:
          watches, picks, your names' sales); the selected day's closes under it */}
      {!cold && (
        <div className="dh-week" data-empty={total === 0 || undefined}>
          <div className="dh-row-head">
            <span className="dh-row-h">Next 14 days</span>
            <button type="button" className="dh-row-more" onClick={stripTarget} disabled={total === 0}
              title={total ? stripCaption(strip) : undefined}
              aria-label={`${stripCaption(strip)} — ${total ? 'open your week' : 'nothing to open yet'}`}>
              {total === 0 ? 'Nothing of yours closes' : <>Your week <span aria-hidden>→</span></>}
            </button>
          </div>
          <div className="dh-days" role="tablist" aria-label="The next 14 days, a chip per day"
            onKeyDown={e => {
              // the tab pattern: ← / → (and ↑ / ↓ a week, Home / End) walk the days; Tab leaves the ribbon
              const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowDown' ? 7 : e.key === 'ArrowUp' ? -7 : 0;
              const at = strip.findIndex(d => d.day === sel);
              const to = e.key === 'Home' ? 0 : e.key === 'End' ? strip.length - 1 : step ? at + step : -1;
              if (to < 0 || to >= strip.length || to === at) return;
              e.preventDefault();
              setPicked(strip[to].day);
              const days = e.currentTarget.querySelectorAll<HTMLElement>('.dh-day');
              days[to]?.focus();
            }}>
            {strip.map(d => {
              const dp = dayParts(d.day);
              const words = `${d.today ? 'Today' : dayLabel(d.day)} · ${d.n ? `${d.n} closing${d.watches !== d.n ? ` (${d.watches} ${d.watches === 1 ? 'watch' : 'watches'}, ${d.n - d.watches} ${d.picks && !d.names ? 'picks' : d.names && !d.picks ? 'of your names' : 'picks / your names'})` : ''}${d.est > 0 ? ` · ${fmtFace(d.est)} at estimate midpoint` : ''}` : 'nothing closing'}`;
              return (
                <button key={d.day} type="button" role="tab" className="dh-day" aria-selected={d.day === sel} tabIndex={d.day === sel ? 0 : -1} onClick={() => setPicked(d.day)}
                  data-today={d.today || undefined} data-n={d.n || undefined} data-w={d.watches || undefined} title={words} aria-label={words}>
                  <span className="dh-day-dow">{d.today ? 'Today' : dp.dow}</span>
                  <span className="dh-day-num">{dp.num}</span>
                  <span className="dh-day-n">{d.n > 0 ? d.n : ''}</span>
                </button>
              );
            })}
          </div>
          <div className="dh-daylist" role="tabpanel" aria-label={selLabel} data-trail={`Your desk · ${selDay?.today ? 'today' : selLabel}`} data-trail-href="/profile">
            {selRows.length === 0
              ? <p className="dh-daynone">Nothing of yours closes {selDay?.today ? 'today' : selLabel}.</p>
              : selRows.map(r => {
                  const w = lotWords(r.lot);
                  return (
                    <Link key={`${r.kind}-${r.lot.id}`} className="dh-cell" href={`/lot?id=${encodeURIComponent(r.lot.id)}`}>
                      <Plate src={imageOf(r.lot)} label={r.lot.title} px={200} className="dh-cell-photo" />
                      <span className="dh-cell-main">
                        <span className="dh-cell-t">{w.title}</span>
                        <span className="dh-sub">{KIND_WORD[r.kind]}{w.meta ? ` · ${w.meta}` : ''}</span>
                      </span>
                      <span className="dh-cell-when" data-kind={r.kind} data-tbc={r.timed ? undefined : ''} title={r.timed ? undefined : 'The house has not published a closing time'}>{r.timed ? new Date(r.closeMs).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : 'time TBC'}</span>
                    </Link>
                  );
                })}
            {selAll.length > 0 && (
              <div className="dh-dayfoot">
                <button type="button" className="dh-daymore" onClick={() => dayTarget(sel)}>
                  {selAll.length > selRows.length ? `+${selAll.length - selRows.length} more · ` : ''}Open {selLabel} in your week <span aria-hidden>→</span>
                </button>
                {/* the day's closes as calendar events (the week's own .ics, week/ics) */}
                <button type="button" className="lx-pill lx-pill--sm dh-daycal" onClick={() => { downloadDay(selAll, desk.now, sel); say(`${selAll.length} ${selAll.length === 1 ? 'close' : 'closes'} saved as a calendar file`); }}>
                  Add to calendar
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
