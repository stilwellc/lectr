'use client';

import React, { useEffect, useRef, useState } from 'react';
import { retryFullLoad } from '../hooks/useRayData';
import ArtistNav from '../components/ArtistNav';
import { Colophon } from '../components/Terminal';
import CountUp from '../components/CountUp';
import RayEntrance from '../components/RayEntrance';
import ComparableModal from '../components/ComparableModal';
import { formatDate } from '../utils';
import { fmtFace } from '../lib/lot-face';
import { useHashLanding, jump, JUMP_EVENT, OPEN_TAB_EVENT, MISSING_EVENT } from './rail';
import { Clamp, Closed } from './desk/fold';
import { SectionBar, type BarItem } from './desk/sectionbar';
import { DailyNudge } from './desk/nudge';
import { noteScroll, snapFor } from './desk/restore';
import { KeysChip } from './desk/keyshelp';
import { readText } from './desk/words';
import { useStalled } from './stall';
import { DeskProvider, useDeskState, useDeskInternals, useDesk, type DeskState } from './desk/provider';
import Link from 'next/link';
import { SUB_ANCHORS, TAB_ORDER, mountedSections, missingSection, unfilledSections, tabItemsOf, tabOf, EVERY_TAB, type DeskSection, type DeskTab } from './desk/sections';

import { LedgerGate } from './desk/rooms/history';
import Cockpit from './desk/cockpit';
import { useDeskKeys } from './desk/keys';
import { useDeskTrail } from './desk/trail';
import TasteFlow, { openTasteFlow } from './desk/taste';

/* ============================================================
   MY PROFILE — THE DESK v3 (Oct 11 2026). The page is a shell:
   (the standing law of this page, in one sitting: docs/DESK.md)

     1. useDeskState() resolves everything ONCE, in the one order
        (saves → corpus → settled cache → taste → stall deadlines →
        the deal) and hands it down as the contract (desk/types.ts:
        DeskData + DeskActions + narrow) plus the page's own reads.
     2. desk/sections.ts is the desk, top to bottom — the page maps
        over it to mount each section and build the rail from each
        section's meta(desk). Adding a section = adding one entry.
     3. The masthead stays (title + CountUp sub-line) and gains the
        cockpit: four registration cells (Watching · Next hammer · Needs
        you · Your calls) and the 14-day hammer strip.

   ONE PAGE, LAYERED (THE DESK v4, Oct 29 2026 — "6 pages is way too much;
   think Robinhood: all right there, tons of data, simple"): the eight tabs
   are gone. The desk is one column — the cockpit, then Today, then every
   room folded to its first screen (desk/fold Clamp: one "Show all" opens it
   in place), the secondary rooms (Budget, Signals, Market, History) closed
   to one row each (Closed: the tap mounts them), Account at the foot. The
   tab model (sections.ts TABS) survives as the GROUPING — Record = your
   calls + the record, Collection = portfolio + collection — and as what
   every #anchor, g-chord, push link and email link (#tab-watching) resolves
   through. Nothing is removed; everything is one scroll and one tap away.
   Past the cockpit a slim sticky SECTION BAR (desk/sectionbar.tsx) carries
   the groups and their figures — Today · Watching 8 · For you 24 · … · More —
   the current one underlined, each a jump to its room.

   The collector's three questions still order the desk: what needs
   me now (Today, Watching), what lectr sees for me (the picks, my
   market, my signals), how am I doing (Record, Collection, History).

   THE DAILY PAGE (Nov 30 2026, the one-shot pass): the first screen answers
   "what needs me today" — the cockpit opens on its LEAD cell (Needs you on a
   desk with watches, the next hammer on a desk of picks; desk/cockpit.tsx),
   headlines are ink only, and a signed-out desk says at the top what signing
   in adds, with the one primary pill. The pass's own styles sit at the foot
   of styles/rooms.css (dkx-*), built from the shared layer's tokens.

   Honesty rules hold everywhere: green/red only on measured
   deltas; reference bands are labeled ranges that never enter a
   total; a market read on holdings is the MARKET's move, labeled
   as such; abstention prints its reason (a failed fetch is never
   dressed as a fact about a lot).

   SIGNAL SIGN LAW (see account.tsx SIGNED_SIGNAL_SINCE): the
   at-save signal is interpreted through signalCallOf() — legacy
   saves lost their direction and render unsigned + neutral,
   never green/red. Live signals print the app-wide convention:
   Below Market = +pct mint (comps sit above the ask), Above
   Market = −pct coral.
   ============================================================ */

/* (pass 6) the keys legend moved to desk/keyshelp.tsx — it rides the Account head */

/** a deep link to a room this desk doesn't have yet (#record on a cold desk)
 *  used to land silently — one line under the rail says what the room is,
 *  how it fills, and the tap that starts it (R3#5) */
function MissingLanding({ sections }: { sections: readonly DeskSection[] }) {
  const [id, setId] = useState<string | null>(null);
  React.useEffect(() => {
    const read = () => { try { setId(decodeURIComponent(window.location.hash.slice(1)) || null); } catch { setId(null); } };
    const onMissing = (e: Event) => setId((e as CustomEvent<{ id: string }>).detail?.id ?? null);
    const clear = () => setId(null);
    read();
    window.addEventListener('hashchange', read);
    window.addEventListener(MISSING_EVENT, onMissing);
    window.addEventListener(JUMP_EVENT, clear);
    window.addEventListener(OPEN_TAB_EVENT, clear);
    return () => {
      window.removeEventListener('hashchange', read); window.removeEventListener(MISSING_EVENT, onMissing);
      window.removeEventListener(JUMP_EVENT, clear); window.removeEventListener(OPEN_TAB_EVENT, clear);
    };
  }, []);
  // only an id the desk knows (a room, an anchor inside one)
  if (id && !tabOf(id)) return null;
  // an anchor inside a room (#settled, #inbox, #week-…) is explained by its room
  const owner = id ? (SUB_ANCHORS[id] ?? (id.startsWith('week-') ? 'week' : id)) : null;
  const s = owner ? missingSection(owner, sections) : null;
  if (!s || !s.fill) return null;
  const { fill } = s;
  const hash = fill.tap.href.startsWith('#');
  return (
    <section className="rail ck-landnote" role="status">
      <p>
        <b>{s.label}</b> — not on this desk yet; {fill.how}. It holds {fill.text}.{' '}
        {hash
          ? <a href={fill.tap.href} className="ck-away-link" onClick={e => { e.preventDefault(); jump(fill.tap.href.slice(1)); }}>{fill.tap.label} →</a>
          : <a href={fill.tap.href} className="ck-away-link">{fill.tap.label} →</a>}
      </p>
    </section>
  );
}


/** the masthead — the statement, the sub-line, the desk details, the
 *  archive warnings, then the cockpit */
function DeskMasthead() {
  const i = useDeskInternals();
  const { desk } = useDesk();
  const { deskView, signedOutView, summary, collection, upcoming, orphanIds, savedIds, fromCache, lastCrawl, tunedLine, hasDeskDetails, changes, tasteLabels, tenure, auth, partialLoadFailed, fullSlow } = i;
  const [deskDetails, setDeskDetails] = useState(false);
  const savedLotsN = i.savedLots.length;
  // settled = a result posted (derive.settledShelfOf — the one definition); the pending rows are said beside it
  const settledN = i.settledN;
  // (Oct 29) the fold opens only when something CHANGED since the saves — a
  // signal moved, a bid landed; the basis, taste and tenure lines ride inside
  // it then (the cockpit prints the basis on its own cell either way)
  const changed = hasDeskDetails && (changes.moved > 0 || changes.newBids > 0);
  // THE HELLO (Nov 30, the upgrade): the date, a greeting by the reader's own
  // clock, then the desk's statement as ONE line (the same words the big
  // headline printed) — the page opens like a daily tool, not a title page
  const nowD = new Date(desk.now);
  const dateLine = nowD.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  const hour = nowD.getHours();
  const hello = `Good ${hour < 5 ? 'evening' : hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'}${i.givenName ? `, ${i.givenName}` : ''}.`;
  const signedIn = auth.authEnabled && !!auth.user;
  const initial = (i.givenName || auth.user?.email || 'A').trim().charAt(0).toUpperCase();
  const top = (
    <div className="dh-hello-top">
      <span className="dh-date">{dateLine}{lastCrawl ? <span className="dh-date-read" title={`The live book was last read ${new Date(lastCrawl).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`}> · book read {readText(lastCrawl, desk.now)}</span> : null}</span>
      {signedIn && (
        <a href="#account" className="dh-avatar" aria-label="Account and settings" title="Account and settings"
          onClick={e => { e.preventDefault(); jump('account'); }}>{initial}</a>
      )}
    </div>
  );
  return (
    <section id="desk" className="rail ray-enter ck-desk dh-desk">
      {signedOutView ? (
        <header className="dh-hello" data-out="">
          {top}
          <h1 className="dh-h1">Your desk at the auction.</h1>
          {/* one sentence on what the desk does; the two ways in */}
          <p className="dh-statement">{tunedLine ?? 'The lots you watch, picks for what you collect and how your calls did — one page, every morning.'}</p>
          <div className="dh-actions">
            <button type="button" className="lx-pill lx-pill--ink" onClick={() => auth.signInWithGoogle()}>Sign in with Google</button>
            {/* the three-step flow (desk/taste): it ends on a desk with picks on it */}
            <button type="button" className="lx-pill" onClick={openTasteFlow}>Tell lectr what you collect</button>
          </div>
        </header>
      ) : !deskView ? (
        <header className="dh-hello">
          {top}
          <h1 className="dh-h1">{hello}</h1>
          <p className="dh-statement">Watch a lot anywhere on lectr and it tracks here to the hammer.</p>
          {/* an empty desk names the taps that fill it */}
          <div className="dh-actions">
            <Link href="/value" className="lx-pill lx-pill--ink">Find something on the value desk</Link>
            <Link href="/makers" className="lx-pill">Follow a maker</Link>
          </div>
        </header>
      ) : (
        <>
          <header className="dh-hello">
            {top}
            <h1 className="dh-h1">{hello}</h1>
            <p className="dh-statement">
              {(summary.totalEst > 0
              ? <>
                  Watching{' '}
                    <b style={{ fontVariantNumeric: 'tabular-nums' }}>
                      <CountUp to={summary.totalEst} format={fmtFace} duration={1100} animate={!fromCache} />
                    </b>
                  {' '}
                  to the hammer{summary.priced < upcoming.length ? <> across {summary.priced} of {upcoming.length} lots</> : null}.
                </>
              : upcoming.length > 0
                ? <>
                    Watching {upcoming.length} {upcoming.length === 1 ? 'lot' : 'lots'} to the hammer{summary.closesToday > 0 ? <>, {summary.closesToday} {summary.closesToday === 1 ? 'closes' : 'close'} today</> : null}.
                  </>
                : collection.rows.length > 0
                ? <>{collection.rows.length} owned, {settledN} settled{i.pendingResultsN > 0 ? <> · {i.pendingResultsN} awaiting results</> : null}.</>
                : upcoming.length === 0 && savedLotsN === 0 && orphanIds.length > 0
                ? <>{orphanIds.length} settled {orphanIds.length === 1 ? 'watch' : 'watches'}, resolving results.</>
                // nothing live: the desk is a record, not a watch
                : <>{settledN} settled {settledN === 1 ? 'watch' : 'watches'}{i.pendingResultsN > 0 ? <>, {i.pendingResultsN} awaiting results</> : null}, judged under Record.</>)}
              {changed && (
                <button type="button" className="ck-deskdetails-btn dh-changed" aria-expanded={deskDetails} aria-controls="desk-details"
                  onClick={() => setDeskDetails(v => !v)}>What changed</button>
              )}
            </p>
          </header>
          {/* what changed since the saves, one line each — counts in ink (a count
              has no sign: the lamp is for measured deltas only); then the basis,
              taste and tenure lines the old sub-line carried */}
          {changed && deskDetails && (
            <div className="ck-deskdetails" id="desk-details">
              <ul className="ck-deskdetails-list">
                {changes.moved > 0 && <li><b>{changes.moved}</b> {changes.moved === 1 ? 'signal' : 'signals'} moved since you saved — the rows say which way</li>}
                {changes.newBids > 0 && <li><b>{changes.newBids}</b> new {changes.newBids === 1 ? 'bid' : 'bids'} on your watches since you saved</li>}
                {summary.totalEst > 0 && <li>{fmtFace(summary.totalEst)} at estimate midpoint · {summary.priced} of {upcoming.length} lots priced{summary.oneSided > 0 && <> · {summary.oneSided} from one bound, not summed</>}</li>}
                {tasteLabels.length > 0 && <li>you watch {tasteLabels.join(' · ')}</li>}
                {tenure && <li>on the desk since {tenure}</li>}
                {auth.authEnabled && auth.user && <li>signed in as {auth.user.email || 'you'} · <a href="#account" className="ck-away-link">Account</a></li>}
              </ul>
            </div>
          )}

          {/* partial phase-2 failure — say so where the data would be */}
          {partialLoadFailed && (
            <div className="ck-warn ray-enter" role="status">
              Couldn&apos;t load the archive that resolves your concluded lots —{' '}
              {savedIds.length - savedLotsN > 0
                ? <>{savedIds.length - savedLotsN} of your {savedIds.length} saved {savedIds.length === 1 ? 'watch is' : 'watches are'} not shown, and </>
                : null}
              settled results and appraisals are incomplete.{' '}
              <button className="ck-warn-btn" onClick={() => retryFullLoad()}>Try again</button>
            </div>
          )}
          {/* (deadline) the archive is still out, not failed — say so, once */}
          {fullSlow && !partialLoadFailed && (
            <div className="ck-warn ray-enter" role="status">
              The archive that resolves your concluded lots is slow to arrive — settled results and appraisals fill in
              when it lands{savedIds.length - savedLotsN > 0 ? <>; {savedIds.length - savedLotsN} of your {savedIds.length} saved {savedIds.length === 1 ? 'watch is' : 'watches are'} not shown yet</> : null}.
            </div>
          )}
        </>
      )}
      {/* ══ 0b · THE COCKPIT — the registration cells (every tab, every width) + the 14-day strip (Today) ══ */}
      <Cockpit />
    </section>
  );
}

/** the More rooms: closed to one card each, mounted on the tap */
const MORE: ReadonlySet<string> = new Set(['budget', 'signals', 'market', 'history']);
/** one line on what each room holds (the card says it before it opens) */
const MORE_HINT: Record<string, string> = {
  budget: 'Your watches by close night, against your band',
  signals: 'What tunes your picks',
  market: 'The 12-month pulse of your names',
  history: 'The receipt of every settled watch',
};
/** the groups that read as bands down the page, in order: what needs me, what I watch, what lectr sees for me, when it all closes */
const GROUP_ORDER: readonly DeskTab[] = ['today', 'watching', 'for-you', 'week'];
/** THE ROOMS (Nov 30, the upgrade): the groups a reader visits, not reads
 *  daily — each a card in the Rooms grid with its live figure, mounted on
 *  the tap (the More rooms' own fold, desk/fold Closed) */
const ROOM_GROUPS: readonly DeskTab[] = ['record', 'owned', 'names'];
const GROUP_HINT: Partial<Record<DeskTab, string>> = {
  record: 'Your calls and every settled watch, judged',
  owned: 'What you own, marked to the market',
  names: 'Upcoming sales of the names you follow',
  week: 'Every close of yours, day by day',
};
/** the signed-out sign-in line under the picks is the hello's primary pill now (and Account's row) */
const HIDDEN: ReadonlySet<string> = new Set(['signin', 'becomes']);
/** an unfilled room that another unfilled card already stands for */
const FILLS_WITH: Record<string, string> = { edge: 'record', portfolio: 'collection' };
/** a tab hash (#tab-watching, from an email or an old link) lands on the group's first room */
function firstRoomOf(group: DeskTab, sections: readonly DeskSection[]): string | null {
  const order = TAB_ORDER[group];
  const rooms = sections.filter(s => s.tab === group && !EVERY_TAB.has(s.id) && !MORE.has(s.id) && !HIDDEN.has(s.id))
    .sort((a, b) => (order ? order.indexOf(a.id) - order.indexOf(b.id) : 0));
  return rooms[0]?.id ?? sections.find(s => s.tab === group && !EVERY_TAB.has(s.id))?.id ?? null;
}

/** the Rooms band's own anchor — the section bar's last stop (not a room: no tab resolves it) */
const MORE_ID = 'more';
const sentence = (t: string) => `${t.charAt(0).toUpperCase()}${t.slice(1)}.`;

/** the desk: the hello + the dashboard → Today → Watching, For you and the
 *  week, each folded to its first screen on its own band → THE ROOMS, one
 *  grid of compact cards (a card's tap mounts its room in place; a room this
 *  desk doesn't have yet is a card with its one line and its one tap) →
 *  Account; the section bar reads the bands back, in band order */
function DeskBody() {
  const { desk, act, narrow } = useDesk();
  const i = useDeskInternals();
  // (perf) the registry runs every room's meta()/when(): once per desk change, not per render
  const sections = React.useMemo(() => mountedSections(desk, i), [desk, i]);
  const groups = React.useMemo(() => tabItemsOf(desk, i), [desk, i]);
  const unfilled = React.useMemo(() => unfilledSections(desk, i), [desk, i]);
  // a tab hash — the email's "#tab-watching", an old link, the hash the old
  // tab bar left in a reader's address bar — lands on the group's first room
  // (a room hash is useHashLanding's); the browser's back/forward (hashchange)
  // lands too. Once: never a second lander fighting the first (the live desk
  // "spazzed" with two).
  const landed = React.useRef(false);
  React.useEffect(() => {
    if (!i.landReady) return;
    const land = (fromChange: boolean) => {
      let id = '';
      try { id = decodeURIComponent(window.location.hash.slice(1)); } catch { return; }
      if (!id) return;
      const g = tabOf(id);
      if (id.startsWith('tab-')) {
        if (!g) return;
        // Today is the top of the page: nothing to land on
        if (g === 'today') { try { window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}`); } catch { /* ignore */ } return; }
        const room = firstRoomOf(g, sections); if (room) jump(room); return;
      }
      if (fromChange && g) jump(id);
    };
    if (!landed.current) { landed.current = true; land(false); }
    const onChange = () => land(true);
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, [i.landReady, sections]);
  // the ids a jump may name inside a room (the room, its anchors)
  const idsOf = (ids: string[]) => ids.concat(Object.entries(SUB_ANCHORS).filter(([, room]) => ids.includes(room)).map(([a]) => a));
  const always = sections.filter(s => EVERY_TAB.has(s.id) && !HIDDEN.has(s.id));
  // THE COLD DESK (nothing watched, no picks, no names): the rooms that mount
  // are the invitation — the quick start — and read whole, never folded to a
  // first screen (a clamped quick start looked broken)
  const cold = !i.deskView && desk.recs.length === 0 && desk.closingPicks.length === 0 && desk.follows.length === 0;
  const roomsOf = (g: DeskTab) => {
    const order = TAB_ORDER[g];
    return sections.filter(s => s.tab === g && !EVERY_TAB.has(s.id) && !MORE.has(s.id) && !HIDDEN.has(s.id))
      .sort((a, b) => (order ? order.indexOf(a.id) - order.indexOf(b.id) : 0));
  };
  // the bands: Today whole, then each daily group folded to its first screen.
  // (pass 5) Today and the FIRST folded room mount at once; every fold after
  // them is a seat until the reader is a screen away (desk/fold Clamp `lazy`)
  const barItems: BarItem[] = [];
  const bands: React.ReactNode[] = [];
  let folds = 0, band = 0;
  // A PHONE'S BAR IS FOUR SEGMENTS (Nov 30, the flows): Today · Watching · For
  // you · Rooms, full width, no sideways scroll. The week's own room rides in
  // Rooms there (its 14-day ribbon stays on the first screen, in the cockpit;
  // "Your week" and every #week-… link open the card in place).
  const daily = narrow ? GROUP_ORDER.filter(g => g !== 'week') : GROUP_ORDER;
  const visited = narrow ? (['week', ...ROOM_GROUPS] as readonly DeskTab[]) : ROOM_GROUPS;
  for (const g of daily) {
    // Today with nothing to say mounts nothing: no band, no bar item
    if (g === 'today' && !i.todayShows) continue;
    const rooms = roomsOf(g);
    if (!rooms.length) continue;
    const item = groups.find(t => t.id === g);
    const ids = idsOf(rooms.map(r => r.id));
    const inner = rooms.map(s => { const C = s.Component!; return <C key={s.id} desk={desk} act={act} narrow={narrow} />; });
    barItems.push({ id: g, label: item?.label ?? rooms[0].label, count: item?.count, tone: item?.tone, target: rooms[0].id });
    // Today's foot carries the Daily Desk nudge (a signed-in reader without the paper)
    const node = g === 'today' ? <>{inner}<DailyNudge /></> : <Clamp ids={ids} label={item?.label ?? rooms[0].label} count={item?.count} whole={cold} lazy={folds++ > 0}>{inner}</Clamp>;
    bands.push(<div key={g} className="dt-band" data-tone={band++ % 2 ? 'b' : 'a'} data-room={rooms[0].id} data-group={g}>{node}</div>);
  }
  // THE ROOMS: the visited groups, then the More rooms — each a card that mounts its room on the tap
  const cards: React.ReactNode[] = [];
  for (const g of visited) {
    const rooms = roomsOf(g);
    if (!rooms.length) continue;
    const item = groups.find(t => t.id === g);
    const Mark = rooms[0].mark;
    cards.push(
      <Closed key={g} ids={idsOf(rooms.map(r => r.id))} label={item?.label ?? rooms[0].label} count={item?.count} tone={item?.tone} hint={GROUP_HINT[g]}
        mark={Mark ? <Mark size={16} /> : undefined}>
        {rooms.map(s => { const C = s.Component!; return <C key={s.id} desk={desk} act={act} narrow={narrow} />; })}
      </Closed>,
    );
  }
  for (const s of sections.filter(x => MORE.has(x.id))) {
    const C = s.Component!;
    const m = s.meta(desk, i);
    const Mark = s.mark;
    cards.push(
      <Closed key={s.id} ids={idsOf([s.id])} label={m?.label ?? s.label} count={m?.count ?? undefined} tone={m?.tone} hint={MORE_HINT[s.id]}
        mark={Mark ? <Mark size={16} /> : undefined}>
        <C desk={desk} act={act} narrow={narrow} />
      </Closed>,
    );
  }
  // a room this desk doesn't have yet (the old "What else your desk becomes"
  // list): its card says how it fills in one line and carries the one tap
  const unfilledIds = new Set(unfilled.map(s => s.id));
  for (const s of unfilled) {
    if (FILLS_WITH[s.id] && unfilledIds.has(FILLS_WITH[s.id])) continue;
    // its group already has a card in this grid (Record with your calls on it): one card a group, never two
    if (visited.includes(s.tab) && roomsOf(s.tab).length > 0) continue;
    const Mark = s.mark;
    // a desk with results waiting already holds what fills the collection: the
    // card's tap is the result to mark, not "go watch a lot closing tonight"
    const tap = (s.id === 'collection' || s.id === 'portfolio') && i.unclaimedWins > 0
      ? { label: i.unclaimedWins === 1 ? 'Mark your result' : `Mark one of ${i.unclaimedWins} results`, href: '#settled' }
      : s.fill!.tap;
    cards.push(
      <div key={`fill-${s.id}`} className="dh-room" data-unfilled="" id={`becomes-${s.id}`} title={sentence(s.fill!.text)}>
        <div className="dh-room-btn">
          <span className="dh-room-top">{Mark && <span className="dh-room-mark" aria-hidden><Mark size={16} /></span>}</span>
          <span className="dh-room-name">{s.label}</span>
          <span className="dh-room-line">{sentence(s.fill!.how.replace(/^it fills /, 'fills '))}</span>
          {tap.href.startsWith('#')
            ? <a href={tap.href} className="dh-room-tap" onClick={e => { e.preventDefault(); jump(tap.href.slice(1)); }}>{tap.label} <span aria-hidden>→</span></a>
            : <Link href={tap.href} className="dh-room-tap">{tap.label} <span aria-hidden>→</span></Link>}
        </div>
      </div>,
    );
  }
  if (cards.length > 0) barItems.push({ id: MORE_ID, label: 'Rooms', target: MORE_ID });
  return (
    <>
      <div className="dt-head"><DeskMasthead /></div>
      <SectionBar items={barItems} />
      {/* not before the desk can land: the archive that resolves #settled & co. lands late */}
      {i.landReady && <MissingLanding sections={sections} />}
      <div id="dt-panel" className="dt-panel">
        {bands}
        {cards.length > 0 && (
          <div id={MORE_ID} className="dt-band dh-rooms-band" data-tone={band % 2 ? 'b' : 'a'} data-group={MORE_ID} aria-label="Rooms">
            <div className="rail dh-row-head dh-rooms-head"><h2 className="dh-sec-h">Rooms</h2><span className="dh-row-note">Tap a card to open it here</span></div>
            <div className="rail dh-rooms">{cards}</div>
          </div>
        )}
      </div>
      <div className="dt-band dt-band-foot" data-tone="foot">
        {always.map(s => {
          const C = s.Component!;
          return <C key={s.id} desk={desk} act={act} narrow={narrow} />;
        })}
        {/* the keys legend's (?) — it mounts onto the Account head's row (desk/keyshelp) */}
        <KeysChip />
      </div>
      {/* on-demand: only fetch the ledger when there are orphans to resolve */}
      {i.orphanIds.length > 0 && <LedgerGate onState={i.setLedgerState} />}
      {/* the page-level comps modal — DeskActions.openLot */}
      {i.modalLot && <ComparableModal lot={i.modalLot} allLots={i.allLots} onClose={i.closeModal} />}
      {/* "Tell lectr what you collect" — opened from the hello and the picks room */}
      <TasteFlow book={i.allLots} />
    </>
  );
}

/** THE RETURN (desk/restore): the page reports its scroll and the element
 *  under the chrome; a desk mounting from a fresh snapshot lands back on
 *  that element at the same offset — after the desk can land, re-anchored for
 *  a moment while the restored rooms settle, and never against a reader who
 *  has already taken the wheel. The anchor, not y: the rooms above re-render
 *  at other heights on the way back (a settled cache now warm, a "since your
 *  last visit" line), and y alone landed a screen off. */
/** the chrome's height: the nav and the section bar's own height (its element,
 *  not --dt-h: that is 0 for a frame after a remount, before the bar's observer
 *  fires, and the snapshot and the landing must measure against one line) */
const chromeHeight = () => {
  // the nav's share is where it ends on screen: 0 while a phone has it slid away (html[data-lx-nav=hidden])
  const nav = document.querySelector<HTMLElement>('.ray-artist-nav');
  const navH = !nav ? 64 : document.documentElement.dataset.lxNav === 'hidden' ? 0 : nav.offsetHeight;
  return navH + (document.querySelector<HTMLElement>('.dk-sbar')?.offsetHeight ?? 0);
};
/** the element with an id under the chrome's bottom edge, and how far its top sits under it */
function anchorUnderChrome(): { id: string; dy: number } | null {
  const line = chromeHeight() + 8;
  const hit = document.elementFromPoint(Math.round(window.innerWidth / 2), line)?.closest<HTMLElement>('[id]');
  if (!hit || hit === document.documentElement || hit === document.body || !hit.id) return null;
  return { id: hit.id, dy: Math.round(hit.getBoundingClientRect().top - line) };
}
function useReturn(ready: boolean): void {
  useEffect(() => {
    let raf = 0;
    const on = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; noteScroll(window.scrollY, anchorUnderChrome()); }); };
    window.addEventListener('scroll', on, { passive: true });
    // the browser's own restoration would fight the desk's (the rooms mount late)
    const prev = window.history.scrollRestoration;
    try { window.history.scrollRestoration = 'manual'; } catch { /* ignore */ }
    return () => { window.removeEventListener('scroll', on); if (raf) cancelAnimationFrame(raf); try { window.history.scrollRestoration = prev; } catch { /* ignore */ } };
  }, []);
  const done = useRef(false);
  useEffect(() => {
    if (!ready || done.current) return;
    done.current = true;
    const snap = snapFor(window.location.pathname);
    if (!snap || snap.y <= 0) return;
    const { y, anchor } = snap;
    let stop = false;
    const intents: (keyof WindowEventMap)[] = ['wheel', 'touchstart', 'keydown', 'pointerdown'];
    const end = () => { stop = true; for (const ev of intents) window.removeEventListener(ev, end); };
    for (const ev of intents) window.addEventListener(ev, end, { passive: true });
    const until = Date.now() + 2500;
    const tick = () => {
      if (stop) return;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      // the anchor's own place (its top `dy` under the chrome), else the y
      const el = anchor ? document.getElementById(anchor.id) : null;
      const want = el ? window.scrollY + el.getBoundingClientRect().top - chromeHeight() - 8 - anchor!.dy : y;
      const target = Math.min(Math.round(want), Math.max(0, max));
      // instant: 'auto' defers to the page's smooth scroll-behavior and glided for a second
      if (Math.abs(window.scrollY - target) > 2) window.scrollTo({ top: target, behavior: 'instant' as ScrollBehavior });
      if (Date.now() < until) window.setTimeout(tick, 120); else end();
    };
    tick();
  }, [ready]);
}

/** THE DESK'S OWN LOADER: the page's real containers (the hello, the agenda
 *  card, the two figures, the 14-day ribbon) with quiet bars where the words
 *  will be — so the desk lands in the seats it loaded in, at every width (the
 *  site's generic loader drew a banner and four columns that the desk then
 *  replaced with a different page). */
function DeskSkeleton() {
  const bar = (w: number | string, h: number, mt = 0) => <i className="ray-sk dkp-sk" style={{ width: w, height: h, marginTop: mt }} />;
  return (
    <div className="dt-head" role="status" aria-busy="true" aria-label="Loading your desk">
      <section className="rail ck-desk dh-desk" aria-hidden>
        <header className="dh-hello">
          <div className="dh-hello-top">{bar(190, 12)}</div>
          {bar('min(240px, 62%)', 30)}
          {bar('min(330px, 88%)', 14, 6)}
        </header>
        <div className="ck-cockpit dh">
          <div className="dh-today" data-lead="agenda" data-n="4">
            <div className="ag">
              <div className="ag-top">{bar(64, 15)}{bar(120, 12)}</div>
              <div className="ag-group">
                <div className="ag-head">{bar(110, 13)}</div>
                <div className="ag-list">
                  {[0, 1, 2].map(k => (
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
            <div className="dh-tiles">
              {[0, 1].map(k => <div key={k} className="dh-card dh-tile">{bar(70, 12)}{bar(56, 26, 6)}{bar('80%', 12, 8)}</div>)}
            </div>
          </div>
          <div className="dh-week">
            <div className="dh-row-head">{bar(110, 15)}{bar(76, 12)}</div>
            <div className="dh-days">{Array.from({ length: 14 }, (_, k) => <i key={k} className="ray-sk dkp-sk dkp-sk-day" />)}</div>
            <div className="dh-daylist">{[0, 1].map(k => <div key={k} className="dh-cell"><i className="ray-sk dkp-sk" style={{ width: 48, height: 48, borderRadius: 10 }} /><span className="dh-cell-main">{bar('70%', 14)}{bar('46%', 12, 4)}</span>{bar(48, 12)}</div>)}</div>
          </div>
        </div>
      </section>
    </div>
  );
}

function Shell({ state }: { state: DeskState }) {
  const { i } = state;
  const { auth, loading, fullLoaded, fullError, fromCache, savedIds, orphanIds, signedOutView, landReady, pageLoading, lastCrawl, upcomingCounts, badgeCount } = i;
  const savedLotsN = i.savedLots.length;
  useDeskKeys();
  // every lot link on the desk records the list it sits in, for the lot page's Back / Previous / Next
  useDeskTrail();
  // a return (desk/restore) lands where the reader left; the hash landing
  // stands down for it (a deep link / reload has no fresh snapshot and lands by hash)
  const [returning] = useState(() => typeof window !== 'undefined' && !!snapFor(window.location.pathname)?.y);
  useHashLanding(landReady && !returning);
  useReturn(landReady);
  // the whole-page loader's own deadline: past it the loader says the book is
  // slow and offers a reload — never a skeleton forever
  const pageSlow = useStalled(pageLoading, 15_000);
  const slowNote = pageSlow ? (
    <section className="rail" role="status" style={{ paddingBlock: 64, textAlign: 'center', minHeight: '60vh' }}>
      <p style={{ color: 'var(--color-text-muted)', margin: '0 0 14px' }}>
        {loading || !auth.authReady || !auth.savedReady
          ? <>The book is slow to arrive — your desk opens the moment it lands.</>
          : <>The archive that resolves your saved lots is slow to arrive — your desk opens the moment it lands.</>}
      </p>
      <button className="lx-pill" onClick={() => window.location.reload()}>Reload</button>
    </section>
  ) : null;

  return (
    <div className="terminal-shell ck-page" style={{ minHeight: '100vh', fontFamily: 'var(--font-sans), sans-serif' }}>
      <ArtistNav activeSlug="saved" savedCount={badgeCount} upcomingCounts={upcomingCounts} lastCrawl={lastCrawl ? formatDate(lastCrawl) : undefined} />

      {signedOutView ? (
        <RayEntrance animate><DeskBody /></RayEntrance>
      ) : loading || !auth.authReady || !auth.savedReady ? (
        (slowNote ?? <DeskSkeleton />)
      ) : savedLotsN === 0 && !fullLoaded && fullError ? (
        <RayEntrance animate={false}>
          <section className="rail" style={{ paddingBlock: 48, textAlign: 'center' }}>
            <p style={{ color: 'var(--color-text-muted)', marginBottom: 14 }}>
              Couldn&apos;t load the full book to resolve your saved lots.
            </p>
            <button className="lx-pill lx-pill--ink" onClick={() => retryFullLoad()}>Try again</button>
          </section>
        </RayEntrance>
      ) : savedLotsN === 0 && !fullLoaded ? (
        savedIds.length === 0 ? (
          <RayEntrance animate={!fromCache}><DeskBody /></RayEntrance>
        ) : (
          (slowNote ?? <DeskSkeleton />)
        )
      ) : savedLotsN === 0 && orphanIds.length === 0 ? (
        <RayEntrance animate={!fromCache}><DeskBody /></RayEntrance>
      ) : (
        <RayEntrance animate={!fromCache}><DeskBody /></RayEntrance>
      )}
      <Colophon record={null} />
    </div>
  );
}

export default function SavedPage() {
  const state = useDeskState();
  return (
    <DeskProvider value={state}>
      <Shell state={state} />
    </DeskProvider>
  );
}
