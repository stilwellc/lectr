'use client';
/**
 * THE TODAY BAND (Oct 11 2026, /profile redesign) — "what's new for me",
 * in the desk's one row grammar (desk/row DeskRow: photo · title · the
 * reason · the clock as the figure) and one claim set:
 *
 *   Closing tonight   your watches that hammer today, then picks that close
 *                     before tonight ends (recs.pickStrips)
 *   New since …       picks first seen after your previous visit
 *   Today's reads     the desk's evidence reads (velocity, quiet, landing,
 *                     direct comps, below market) — rows unchanged
 *   Top 3 for you     (Oct 11 follow-up) on a desk whose own watches lead
 *                     the page, the three strongest picks ride here so a
 *                     heavy desk still sees personal picks in its first
 *                     screen; the picks room further down starts after them
 *                     (never the same pick twice on the page)
 *
 * A lot claimed by one group never prints in another. Desktop: two columns
 * (closing + new | reads), three rows each; phone: one list, three rows.
 * "+N more today" opens the rest in place — nothing is dropped, only folded.
 * The while-you-were-away facts ride the band's header line.
 *
 * A row whose engine abstained prints no decision part for it (the band's
 * (?) says what a missing line means) — never "no engine read" on every row.
 *
 * (THE DESK v4, Oct 29 2026) every row is a DeskRow: the figure is the
 * CLOCK — the hour it hammers tonight (the countdown under it), else the day
 * further out; a closing row's tag used to be that hour and is the figure
 * now; the group's tag (Below market · For you · New · a read) leads the
 * meta line; a set My max rides under the clock as the pill.
 */
import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import type { AuctionLot } from '../types';
import type { Rec } from '../lib/recs';
import { nextCloseText, type ReturnLoop } from '../components/PickStrips';
import { closeMsOf } from '../lib/priority';
import { closeIsTimed } from '../lib/house-tz';
import { displayMakerOf } from '../lib/maker-subjects';
import { localToday } from '../utils';
import { craftTitle, onePerSubject, subjectKey } from './desk/title';
import { formatEstimate, lotSignal } from '../components/LotCard';
import { imageOf } from '../lib/house-images';
import { AwayMark } from '../components/marks';
import DecisionLine from '../components/DecisionLine';
import { RoomHead } from './head';
import { Thumb, SigPill, Plate } from './desk/thumb';
import { StoryViewer } from './desk/story';
import { useMyMax, MyMax } from './desk/mymax';
import { DeskRow, CloseFigure, CloseFigureSub, closeFigureOf, useRowNow } from './desk/row';
import { flagWords } from './desk/call';

export interface TodayRead { key: string; tag: string; lot: AuctionLot; fact: React.ReactNode; tone?: 'up' | 'hot' }

type Row = { key: string; group: 'closing' | 'top' | 'new' | 'reads'; tag: React.ReactNode; tone?: 'up' | 'hot'; lot: AuctionLot; fact: React.ReactNode;
  /** the engine's call in words ("2.6× under comps") when the lot is flagged — the one grammar (desk/call) */
  call?: string | null;
  /** a watch of the reader's (else: a pick) */
  mine?: boolean;
  /** the fact in words, for the row's accessible name (a node fact passes its words) */
  factText?: string;
  /** (N2) the pick's decision line — projected close · worth up to · gap */
  decision?: React.ReactNode };

const PER_COL = 3;
/** your own watches closing tonight never fold behind picks — up to this
 *  many show (Oct 20; THE DESK v4: three, so results + closing + Top 3 fit
 *  one desktop screen — the rest ride "+N more today") */
const CLOSING_OPEN = 3;
/** the picks strip's size */
export const TOP_N = 3;

const dayWord = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

function closeTag(l: AuctionLot): string {
  const c = closeMsOf(l);
  if (c == null) return 'Tonight';
  return closeIsTimed(l) ? new Date(c).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : 'Time TBC';   // (Oct 20 audit) every row here closes today — the tag says WHEN, or that the house gave no hour
}

/** every row's sub-line starts with WHO · HOUSE (the desk's one order:
 *  maker · house · the rest): the maker or the lot's subject — a
 *  pseudo-maker bucket is left out, never printed as a name
 *  (maker-subjects.displayMakerOf) — then the house, then the reason */
const whoOf = (l: AuctionLot): string | null => displayMakerOf(l)?.name ?? null;
const lead = (l: AuctionLot, rest: React.ReactNode): React.ReactNode => {
  const who = whoOf(l);
  const house = l.auctionHouse || null;
  // a reason that already names the maker ("Same maker · you own Patek
  // Philippe") is not prefixed with it a second time
  // a price band never breaks at its dash ("$25K–" / "50K" at 1440)
  if (typeof rest === 'string') rest = rest.replace(/(\$[\d.,]+[KMB]?)–(\$?[\d.,]+[KMB]?)/g, '$1\u2060–\u2060$2');
  if (who && typeof rest === 'string') {
    // "Like your Andy Warhol prints" over an untitled-looking lot ("Van
    // Heusen (Ronald Reagan)…") hid that the lot IS a Warhol: WHO leads,
    // the reason keeps what is shared ("Andy Warhol · Like your prints")
    const esc = who.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const yours = new RegExp(`\\byour ${esc}\\b\\s*`, 'i');
    // (only when something follows the name — "Like your Charizard" stays whole)
    const m = rest.match(yours);
    if (m && /^\s*[a-z]/i.test(rest.slice(m.index! + m[0].length))) return <>{[who, house].filter(Boolean).join(' · ')} · {rest.replace(yours, 'your ')}</>;
    if (rest.toLowerCase().includes(who.toLowerCase())) return house ? <>{house} · {rest}</> : rest;
  }
  const pre = [who, house].filter(Boolean).join(' · ');
  return pre ? <>{pre} · {rest}</> : rest;
};

function pickFact(r: Rec<AuctionLot>): React.ReactNode {
  return lead(r.lot, r.short || r.reason);
}
/** the same fact in words */
const pickFactText = (r: Rec<AuctionLot>): string => [whoOf(r.lot), r.lot.auctionHouse, r.short || r.reason].filter(Boolean).join(' · ');

function useNarrow(): boolean {
  const [n, setN] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 899.98px)');
    const on = () => setN(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return n;
}

/* (W19) every row's fact wraps — the reason / the read is the row's
   honesty payload and was cut mid-word at 1440 ("Patek Philippe · Same
   maker · you…", "Michael Jordan · 8 sales,…"); the title keeps its one line */
function ReadRow({ r, wrap = true }: { r: Row; wrap?: boolean }) {
  const max = useMyMax(r.lot.id);
  const closing = r.group === 'closing';
  const clock = closeFigureOf(r.lot, useRowNow());
  return (
    <DeskRow lot={r.lot} wrap={wrap} sub={r.fact} decision={r.decision}
      subText={r.factText ?? (typeof r.fact === 'string' ? r.fact : [whoOf(r.lot), r.lot.auctionHouse].filter(Boolean).join(' · '))}
      figureText={clock.main} figureSubText={clock.sub}
      // a pick in the strip is a pick (the retention tracker's pick_open)
      pick={r.group === 'top' ? r.lot.id : undefined}
      tone={r.tone === 'up' ? 'up' : undefined}
      // a closing row's tag IS its clock — the figure prints it; the engine's
      // read (the same one the story ring wears) is the only tag it carries
      // ONE CHIP: a "Below market" read's fact already opens on the call in words — the tag would say it twice
      tag={closing ? (r.tone === 'up' && r.call ? { text: r.call, tone: 'up' } : null) : r.tag === 'Below market' ? null : { text: r.tag, tone: r.tone }}
      figure={<CloseFigure lot={r.lot} />} figureKind="clock" figureSub={<CloseFigureSub lot={r.lot} />}
      // the reader's ceiling, set or passed (MyMax says "bid passed it"), under the clock
      pill={max != null ? <MyMax lot={r.lot} compact /> : undefined}
      attrs={{ 'data-decision': r.decision ? '' : undefined }} />
  );
}

/** a top pick: a photo card on a desk, a compact row on a phone (the photo
 *  beside the words — three fit one screen with no sideways scroll). The
 *  engine's call is a chip in words, then the title, one line of why, and
 *  when it closes (the row's clock) */
function TopCard({ r }: { r: Row }) {
  const clock = closeFigureOf(r.lot, useRowNow());
  const name = craftTitle(r.lot.title, r.lot.auctionHouse);
  const href = `/lot?id=${encodeURIComponent(r.lot.id)}`;
  const chip = r.tone === 'up' ? r.call ?? null : null;
  return (
    <article className="dh-pick" role="listitem" data-nav-row data-pick={r.lot.id}>
      <Link href={href} className="dh-pick-photo" tabIndex={-1} aria-hidden>
        <Plate src={imageOf(r.lot)} label={r.lot.title} ratio="4 / 3" />
      </Link>
      {chip && <span className="lx-signal is-good dh-pick-chip">{chip}</span>}
      <Link href={href} className="dh-pick-t" data-nav-focus="" aria-label={[chip, name, r.factText, `closes ${clock.main}`].filter(Boolean).join('. ')}>{name}</Link>
      <span className="dh-pick-why">{r.factText}</span>
      <span className="dh-pick-price"><b>{clock.main}</b>{clock.sub ? <i>{clock.sub}</i> : null}</span>
      {r.decision && <span className="dh-pick-decision">{r.decision}</span>}
    </article>
  );
}

/** a story's caption: the lot's short title without the maker's name it
 *  opens on ("KAWS (b. 1974) Lost Time, Alone Again…" → "Lost Time, Alone
 *  Again…"), so three lots by one maker read as three lots */
function storyCaption(l: AuctionLot, maker: string | null): string {
  const t = craftTitle(l.title, l.auctionHouse);
  if (!maker) return t;
  const esc = maker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const cut = t.replace(new RegExp(`^${esc}\\s*(\\([^)]*\\))?[\\s,:·—–-]*`, 'i'), '');
  return cut.length >= 3 ? cut : t;
}

/** TONIGHT — the story strip: every lot of yours that hammers tonight as a
 *  round photo with its SHORT TITLE under it; a green ring is a lot the
 *  ENGINE reads under the market (lotSignal / a flagged pick — the same read
 *  the row's "Below market" tag wears), ink otherwise. One glance before the
 *  rows (Oct 20 photo pass).
 *  (Nov 30) the strip's head says once what the lots share — one maker, a
 *  house that published no hour ("time TBC") — instead of printing it under
 *  every circle; and a strip with no photo at all is not drawn (a row of the
 *  same initial read as broken — the rows under it carry the same lots). */
function Tonight({ rows }: { rows: Row[] }) {
  const [open, setOpen] = useState<number | null>(null);
  if (rows.length < 2) return null;
  if (!rows.some(r => !!imageOf(r.lot))) return null;
  const stories = rows.map(r => ({ lot: r.lot, when: r.tag, pill: r.tone === 'up' && r.call ? <SigPill dir="up">{r.call}</SigPill> : undefined }));
  const makers = rows.map(r => displayMakerOf(r.lot)?.name ?? null);
  const oneMaker = makers[0] && makers.every(m => m === makers[0]) ? makers[0] : null;
  const allTbc = rows.every(r => r.tag === 'Time TBC');
  // WHOSE: the agenda's head says what of YOURS is due — this strip may be picks only, and says so
  const mine = rows.filter(r => r.mine).length;
  const lots = (k: number) => (k === 1 ? 'lot' : 'lots');
  const whose = mine === rows.length ? `${mine} of your ${lots(mine)} close today`
    : mine === 0 ? `${rows.length} picks close today`
    : `${rows.length} lots close today · ${mine} yours, ${rows.length - mine} ${rows.length - mine === 1 ? 'pick' : 'picks'}`;
  return (
    <>
    {open != null && <StoryViewer stories={stories} start={open} onClose={() => setOpen(null)} />}
    <p className="lx-kicker dkx-tonight-k">
      {whose}{oneMaker ? ` · ${oneMaker}` : ''}{allTbc ? ' · the house has not set a time' : ''}
    </p>
    <div className="ck-tonight" role="group" aria-label="Closing today">
      {rows.map((r, n) => {
        const maker = makers[n];
        const caption = storyCaption(r.lot, maker);
        return (
          <Link key={r.key} href={`/lot?id=${encodeURIComponent(r.lot.id)}`} className="ck-story"
            // a plain tap opens the story; ⌘/ctrl-click keeps the link
            onClick={e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); setOpen(n); }}
            aria-label={`${craftTitle(r.lot.title, r.lot.auctionHouse)}${maker ? `, ${maker}` : ''}`}>
            {/* a missing photo falls back to the TITLE's initial — three lots by one maker never read "K K K" */}
            <Thumb src={imageOf(r.lot)} label={caption} size={68} round tone={r.tone === 'up' ? 'up' : 'ink'} />
            <span className="ck-story-t dkx-story-cap">{caption}</span>
            {!allTbc && <span className="ck-story-m">{r.tag === 'Time TBC' ? 'time TBC' : r.tag}</span>}
            {!oneMaker && maker && <span className="ck-story-m">{maker}</span>}
          </Link>
        );
      })}
    </div>
    </>
  );
}

function Head({ label }: { label: string }) {
  return (
    <div className="ck-reads-head">
      <span className="lx-kicker">{label}</span>
      <i className="ck-reads-rule" />
    </div>
  );
}

/** the picks strip's seat while the deal is pending: its head and three
 *  rows in the shape of what lands (tag · title · reason, decision line
 *  under), so nothing below jumps when the picks arrive */
function TopSeat() {
  return (
    <div className="ck-reads" aria-hidden data-loading="">
      <Head label={`Top ${TOP_N} for you`} />
      <div className="dk-list">
        {Array.from({ length: TOP_N }, (_, i) => (
          <div key={i} className="dk-item">
            <div className="dk-row">
              <i className="ray-sk" style={{ width: 'var(--dk-th)', height: 'var(--dk-th)', borderRadius: 12 }} />
              <div className="dk-main" style={{ gap: 8 }}>
                <i className="ray-sk" style={{ width: '48%', height: 13 }} />
                <i className="ray-sk" style={{ width: '70%', height: 11 }} />
              </div>
              <div className="dk-right"><i className="ray-sk" style={{ width: 44, height: 13 }} /></div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function TodayBand({ loop, closingWatches, reads, away, top = [], topLoading = false, phoneRows = PER_COL, picksN = 0, results, skip, watchedSubjects }: {
  /** the subjects of every watched lot (desk/title subjectKey): a top pick is never a clone of one */
  watchedSubjects?: readonly string[];
  /** lots the agenda at the top of the desk already lists (desk/agenda): they
   *  keep their place in the Tonight strip and leave the rows to it */
  skip?: ReadonlySet<string>;
  loop: ReturnLoop | null;
  /** live watches that hammer today, soonest first */
  closingWatches: AuctionLot[];
  reads: TodayRead[];
  /** the while-you-were-away facts (null = nothing happened) */
  away: React.ReactNode | null;
  /** the picks strip (topPicksOf) — empty: no strip */
  top?: readonly Rec<AuctionLot>[];
  /** the picks strip is coming (the deal is pending): hold its seat */
  topLoading?: boolean;
  /** rows a phone opens on (a desk with live watches opens on 2, so its
   *  own Watching room starts in the first screen) */
  phoneRows?: number;
  /** results to confirm (Did you win?) — rides under the Tonight strip */
  results?: React.ReactNode;
  /** the picks dealt right now — a first visit (no "since") with none
   *  closing tonight says what landed, not "nothing new" (R3#9) */
  picksN?: number;
}) {
  const narrow = useNarrow();
  const [all, setAll] = useState(false);
  const raw = useMemo(() => {
    const used = new Set<string>();
    const take = (id: string) => (used.has(id) ? false : (used.add(id), true));
    const closing: Row[] = [];
    for (const l of closingWatches) {
      if (!take(l.id)) continue;
      const est = formatEstimate(l);
      // (pass 4) the ring and the tag read the engine: green only under the market
      const below = lotSignal(l)?.label === 'Below Market';
      closing.push({
        key: `cw-${l.id}`, group: 'closing', tone: below ? 'up' : 'hot', lot: l, tag: closeTag(l), mine: true, call: below ? flagWords(l, true) : null,
        // the fact prints the estimate; the figure prints the close (the hour, the countdown): the line adds the rest
        decision: <DecisionLine lot={l} estimate={false} when={false} abstain="quiet" style={{ marginTop: 0 }} />,
        fact: lead(l, <>your watch{est ? <> · {est}</> : null}</>),
        factText: [whoOf(l), l.auctionHouse, 'your watch', est].filter(Boolean).join(' · '),
      });
    }
    for (const r of loop?.closing ?? []) {
      if (!take(r.lot.id)) continue;
      closing.push({ key: `cp-${r.lot.id}`, group: 'closing', tone: r.flagged ? 'up' : 'hot', lot: r.lot, tag: closeTag(r.lot), fact: pickFact(r), factText: pickFactText(r), call: flagWords(r.lot, !!r.flagged),
        decision: <DecisionLine lot={r.lot} when={false} abstain="quiet" style={{ marginTop: 0 }} /> });
    }
    const picks: Row[] = [];
    // ONE PER SUBJECT (desk/title): no pick that is a watched lot at another denomination, no two clones side by side
    const subj = (l: AuctionLot) => subjectKey(l.title, l.auctionHouse, l.artist);
    for (const r of onePerSubject(top, x => subj(x.lot), closingWatches.map(subj).concat(watchedSubjects ?? []))) {
      if (!take(r.lot.id)) continue;
      picks.push({ key: `t-${r.lot.id}`, group: 'top', lot: r.lot, tone: r.flagged ? 'up' : undefined, call: flagWords(r.lot, !!r.flagged),
        tag: r.flagged ? (flagWords(r.lot, true) ?? 'For you') : 'For you', fact: pickFact(r), factText: pickFactText(r),
        decision: <DecisionLine lot={r.lot} abstain="quiet" style={{ marginTop: 0 }} /> });
    }
    const fresh: Row[] = [];
    for (const r of loop?.fresh ?? []) {
      if (!take(r.lot.id)) continue;
      fresh.push({ key: `n-${r.lot.id}`, group: 'new', lot: r.lot, tag: 'New', fact: pickFact(r), factText: pickFactText(r),
        decision: <DecisionLine lot={r.lot} abstain="quiet" style={{ marginTop: 0 }} /> });
    }
    const rest: Row[] = [];
    for (const x of reads) {
      if (!take(x.lot.id)) continue;
      rest.push({ key: x.key, group: 'reads', tone: x.tone, lot: x.lot, tag: x.tag, fact: lead(x.lot, x.fact),
        factText: [whoOf(x.lot), x.lot.auctionHouse, typeof x.fact === 'string' ? x.fact : null].filter(Boolean).join(' · ') });
    }
    return { closing, picks, fresh, rest };
  }, [loop, closingWatches, reads, top, watchedSubjects]);
  // the Tonight strip keeps every lot that hammers tonight; the rows leave the agenda's lots to it
  const stories = raw.closing;
  const { closing, picks, fresh, rest } = useMemo(() => {
    const out = (xs: Row[]) => (skip?.size ? xs.filter(r => !skip.has(r.lot.id)) : xs);
    return { closing: out(raw.closing), picks: out(raw.picks), fresh: out(raw.fresh), rest: out(raw.rest) };
  }, [raw, skip]);

  // the picks strip is never folded (it is why the band carries it) and
  // never counted in "+N more today"
  const total = closing.length + fresh.length + rest.length;
  if (!total && !picks.length && !away && !loop && !topLoading && stories.length < 2) return null;

  const since = loop?.since && loop.since < localToday() ? loop.since : null;
  const newLabel = since ? `New since your last visit · ${dayWord(since)}` : 'New today in your picks';
  // the honest empty line for the picks side (never padded)
  const quietPicks = loop && !closing.length && !fresh.length
    ? <p className="ck-today-empty">
        {!since && picksN > 0
          ? <>{picksN} {picksN === 1 ? 'pick' : 'picks'} landed in <a href="#for-you" className="ck-away-link">For you</a> · none close today{nextCloseText(loop).replace(' — the next closes', ' · the next closes')}.</>
          : <>Nothing new in your picks {since ? `since ${dayWord(since)}` : 'today'}, and none close today{nextCloseText(loop)}.</>}
      </p>
    : null;

  // the fold: desktop 3 per column, phone 3 in one list
  let shown: { closing: Row[]; fresh: Row[]; rest: Row[] };
  if (all) shown = { closing, fresh, rest };
  else if (narrow) {
    // your own closes lead whole; the phone budget folds what comes after them
    const c = closing.slice(0, CLOSING_OPEN);
    let left = Math.max(0, phoneRows - c.length);
    const cut = (xs: Row[]) => { const s = xs.slice(0, Math.max(0, left)); left -= s.length; return s; };
    shown = { closing: c, fresh: cut(fresh), rest: cut(rest) };
  } else {
    const c = closing.slice(0, CLOSING_OPEN);
    // (pass 3) beside the picks strip the left column opens on PER_COL rows in
    // all — closing first, then new, then reads — so Closing tonight and Top 3
    // sit side by side as three rows each and the rest ride "+N more today";
    // with no picks strip the reads keep their own column
    const f = fresh.slice(0, Math.max(0, PER_COL - c.length));
    shown = { closing: c, fresh: f, rest: rest.slice(0, picks.length ? Math.max(0, PER_COL - c.length - f.length) : PER_COL) };
  }
  const hidden = total - (shown.closing.length + shown.fresh.length + shown.rest.length);
  const picksLabel = `Top ${picks.length} for you`;
  const picksList = picks.length > 0 ? (
    <div className="ck-reads" role="group" aria-label={picksLabel}>
      <Head label={picksLabel} />
      {/* the strongest picks: compact rows on a phone (all three in view, no sideways scroll), photo cards three across on a desk */}
      <div className="dh-picks dh-picks-today" role="list">{picks.map(r => <TopCard key={r.key} r={r} />)}</div>
    </div>
  ) : topLoading ? <TopSeat /> : null;
  const closingList = shown.closing.length > 0 ? (
    <div className="ck-reads" role="group" aria-label="Closing today">
      <Head label="Closing today" />
      <div className="dk-list">{shown.closing.map(r => <ReadRow key={r.key} r={r} />)}</div>
    </div>
  ) : null;
  const freshList = shown.fresh.length > 0 ? (
    <div className="ck-reads" role="group" aria-label={newLabel}>
      <Head label={newLabel} />
      <div className="dk-list">{shown.fresh.map(r => <ReadRow key={r.key} r={r} />)}</div>
    </div>
  ) : null;
  const readsList = shown.rest.length > 0 ? (
    <div className="ck-reads" role="group" aria-label="On your watches">
      <Head label="On your watches" />
      <div className="dk-list">{shown.rest.map(r => <ReadRow key={r.key} r={r} />)}</div>
    </div>
  ) : null;
  // the columns: a phone reads one list (closing → top picks → new →
  // reads); a desk with the picks strip gives it the right column and
  // stacks the band's own groups on the left; otherwise closing + new left,
  // reads right
  const left: React.ReactNode[] = [];
  const right: React.ReactNode[] = [];
  if (narrow) left.push(closingList, picksList, freshList, quietPicks, readsList);
  // (pass 3) nothing closing: the picks take the full width as three rows, the rest under them
  else if (picksList && !closingList) left.push(picksList, freshList, quietPicks, readsList);
  else if (picksList) { left.push(closingList, freshList, quietPicks, readsList); right.push(picksList); }
  // (Nov 30) one sentence is not a column: with nothing closing and nothing new, the reads take the full width
  // under it (they floated in a right-hand column beside an empty left one)
  else if (!closingList && !freshList) left.push(quietPicks, readsList);
  else { left.push(closingList, freshList, quietPicks); right.push(readsList); }
  const leftCol = left.some(Boolean);
  const rightCol = right.some(Boolean);
  // (W19) two columns: "+N more" closes the column it unfolds (the left one
  // is the shorter), not a line under both — the band ends with its tallest column
  const twoCol = !narrow && leftCol && rightCol;
  const more = (hidden > 0 || all) && total > (narrow ? phoneRows : PER_COL) ? (
    <button type="button" className="ck-today-more" aria-expanded={all} onClick={() => setAll(v => !v)}>
      {all ? 'Show less' : `+${hidden} more today`}
    </button>
  ) : null;

  return (
    <section id="today" className="ck-today ray-saved-section rail ray-enter" aria-label="Reads">
      <div className="ns-plate" style={{ paddingTop: 18 }}>
      {/* (R5#8) the same head every room opens with — mark, title, (?), the
          while-you-were-away facts as the figure line */}
      <RoomHead className="ck-today-head" mark={<AwayMark size={17} />} title="Reads"
        help={{ name: 'Reads', body: <>
          What is new for you today, in one list. <b>Closing today</b>: your watches that close today, then picks
          that close before the day ends. {picks.length > 0 && <><b>Top {picks.length} for you</b>: the strongest of your
          picks — the full list follows under Lots you may like, starting after these. </>}<b>New since your last
          visit</b>: picks first seen after you were last here. <b>On your watches</b>: what the desk&rsquo;s evidence
          says about your lots today. Under a row, <b>worth up to</b> is the engine&rsquo;s walk-away and the gap to the
          projected close beside it; a row with no such line is one the engine abstained on (too little like it has
          sold) or could not price — no value is implied, high or low. A lot prints in one group only.
        </> }}
        sub={away ? <span className="ck-away-line">{away}</span> : null} />
      <Tonight rows={stories} />
      {results}
      {(leftCol || rightCol) && (
        <div className="ck-today-cols" data-split={leftCol && rightCol ? 'two' : 'one'}>
          {leftCol && <div>{left.map((x, i) => <React.Fragment key={i}>{x}</React.Fragment>)}{twoCol && more}</div>}
          {rightCol && <div>{right.map((x, i) => <React.Fragment key={i}>{x}</React.Fragment>)}</div>}
        </div>
      )}
      {!twoCol && more}
      </div>
    </section>
  );
}
