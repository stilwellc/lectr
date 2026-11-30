'use client';
/**
 * The rooms that already live in their own files (../today, ../YourMarket,
 * ../signals), mounted through the registry: each adapter maps the desk's
 * internals to the props the room was written against — the wiring
 * page.tsx did inline, kept exactly.
 */
import React from 'react';
import TodayBand from '../../today';
import YourMarket from '../../YourMarket';
import YourSignals from '../../signals';
import { useDesk, useDeskInternals, type DeskInternals } from '../provider';
import { subjectKey } from '../title';
import { RoomHead } from '../../head';
import type { SectionProps, SectionMeta, DeskData } from '../types';
import { useAgenda, agendaIdsOf } from '../agenda';

/* RESULTS TO CONFIRM (Oct 20 audit) moved to the top of the desk (Nov 30):
   the agenda's "Results in" group (../agenda) is the #results landing now —
   the same rows, "I won it" and "None were me", with each result read
   against My max and the call. */

/* ── TODAY ── */
export function todayMeta(_desk: DeskData, i: DeskInternals): SectionMeta | null {
  return i.todayShows ? { id: 'today', label: 'Reads' } : null;
}
export function Today(_p: SectionProps) {
  const i = useDeskInternals();
  const { deal, deskView, signedOutView, closingWatches, reads, awayLine, unseenAlerts, todayTop, watchFirst, recsReady } = i;
  const agenda = useAgenda();
  const skip = React.useMemo(() => agendaIdsOf(agenda), [agenda]);
  const { desk } = useDesk();
  // the subjects already on the desk: every watched lot, and the picks the agenda prints above this band
  const watchedSubjects = React.useMemo(() => desk.saved.concat(agenda.picks.slice(0, 3).map(r => r.lot)).map(l => subjectKey(l.title, l.auctionHouse, l.artist)), [desk.saved, agenda.picks]);
  if (deskView) {
    // the agenda at the top of the desk lists the closing watches and the day's picks: the band leaves them to it
    return <TodayBand skip={skip} loop={deal.loop} closingWatches={closingWatches} reads={reads} away={awayLine} top={todayTop} watchedSubjects={watchedSubjects} topLoading={watchFirst && !recsReady} phoneRows={watchFirst ? 2 : 3} picksN={deal.recs.length} />;
  }
  // signed out: no away facts; a signed-in empty desk keeps its inbox count
  return <TodayBand loop={deal.loop} closingWatches={[]} reads={[]} away={signedOutView ? null : (unseenAlerts > 0 ? awayLine : null)} picksN={deal.recs.length} />;
}

/* ── YOUR MARKET ── */
export function marketMeta(_desk: DeskData, i: DeskInternals): SectionMeta | null {
  return i.hasMarket ? { id: 'market', label: 'Market' } : null;
}
export function Market(_p: SectionProps) {
  const { allLots, marketOwned } = useDeskInternals();
  return <YourMarket book={allLots} owned={marketOwned} />;
}

/* ── YOUR SIGNALS ── */
export function signalsMeta(desk: DeskData, i: DeskInternals): SectionMeta {
  return { id: 'signals', label: 'Signals', count: desk.follows.length || undefined, dot: i.unseenAlerts > 0 };
}
export function Signals(_p: SectionProps) {
  const { allLots, auth, signedOutView } = useDeskInternals();
  return <YourSignals book={allLots} signedOut={signedOutView ? true : auth.authEnabled && !auth.user} />;
}

/* ── the slim sign-in line (signed out only) — after value, never before it ── */
export function signinWhen(_desk: DeskData, i: DeskInternals): boolean { return i.signedOutView; }
export function SignIn(_p: SectionProps) {
  const { auth } = useDeskInternals();
  return (
    <section id="signin" className="rail ray-enter ck-signin-section">
      <RoomHead level={3} title="Sign in" style={{ marginBottom: 2 }} />
      <div className="ck-signin">
        {/* a cold visit's one primary action is the quick start — sign-in
            rides as a text link under it, never a second black button */}
        {/* the page's one primary sign-in is the masthead's (page.tsx); this
            one, after the picks, is the same action as a plain pill */}
        <button type="button" className="lx-pill" onClick={() => auth.signInWithGoogle()}>Sign in with Google</button>
        <span>to keep your desk everywhere and get the Daily Desk — your follows and watches carry over. Free · one tap · nothing on lectr is gated.</span>
      </div>
    </section>
  );
}
