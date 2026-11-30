'use client';
/**
 * ACCOUNT — the desk's quiet settings foot (pass 7, Oct 29 2026). One head,
 * one identity line, then a ledger of rows (NORTHSTAR §2.5: label over
 * value, dotted hairlines): the Daily Desk (its switch, Today's edition, one
 * line on what the paper holds), this device (where the on-device signals
 * live, and the secondary action that clears them), notifications (only
 * where push is configured), and the session (sign in / sign out). Nothing
 * about migrations or tables lives here: a preference the account can't
 * hold yet simply doesn't show its row.
 */
import React from 'react';
import PushOptIn from '../../../components/retention/PushOptIn';
import { TrackOnMount } from '../../../components/retention/trackers';
import { useDeskInternals } from '../provider';
import { useDailyPreview } from '../nudge';
import { EditionButton } from '../edition';
import { RoomHead } from '../../head';
import { say } from '../undo';
import type { SectionProps, SectionMeta } from '../types';

/** the strip has no rail pill (it never had one) — `g a` still lands on it */
export function meta(): SectionMeta | null { return null; }

/** one ledger row: a gray label, the row's line and its note */
function Row({ id, label, children, note }: { id?: string; label: string; children: React.ReactNode; note?: React.ReactNode }) {
  return (
    <div className="ck-acct-row" id={id}>
      <div className="dh-set-words">
        <span className="ck-acct-k">{label}</span>
        {note && <p className="ck-acct-note">{note}</p>}
      </div>
      <div className="ck-acct-line">{children}</div>
    </div>
  );
}

/** the switch: a track and a knob, ink when on; 44px of tap around it */
function Switch({ on, disabled, busy, label, onChange }: { on: boolean; disabled?: boolean; busy?: boolean; label: string; onChange: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} aria-busy={busy || undefined} disabled={disabled}
      className="ck-switch" onClick={() => onChange(!on)}>
      <i aria-hidden />
    </button>
  );
}

export default function AccountStrip(_p: SectionProps) {
  const { auth, signedOutView } = useDeskInternals();
  const { authEnabled, user, signInWithGoogle, signOut } = auth;
  const signedIn = authEnabled && !!user;
  // (Nov 30, the upgrade) a settings list: one short line of who, then a row
  // per setting — its name, ONE line of what it does, its control on the right
  const identity = signedIn
    ? <>Signed in as <b>{user!.email || 'you'}</b>. Your desk syncs to your account.</>
    : authEnabled
      ? <>Kept on this device. Sign in to keep your desk everywhere.</>
      : <>Kept on this device.</>;
  return (
    <section id="account" className="rail ck-account dh-account" aria-label="Account" data-out={signedOutView || undefined}>
      <RoomHead level={3} title="Account" sub={identity} />
      <div className="ck-acct dh-set">
        <DailyDeskRow />
        <Row label="This device" note="Follows, interests and hidden picks stay in this browser. Never uploaded.">
          <a href="#on-device" className="ck-acct-quiet">Clear on-device signals</a>
        </Row>
        {/* notifications for this device — renders nothing until push is configured */}
        <PushOptIn />
        <Row label={signedIn ? 'Session' : 'Sign in'} note={signedIn ? undefined : authEnabled ? 'Free, one tap. Your follows and watches carry over.' : undefined}>
          {signedIn
            ? <button type="button" className="lx-pill lx-pill--sm" onClick={() => signOut()}>Sign out</button>
            : authEnabled
              ? <button type="button" className="lx-pill lx-pill--sm" onClick={() => signInWithGoogle()}>Sign in with Google</button>
              : <span className="ck-acct-muted">Accounts aren&rsquo;t on in this build.</span>}
        </Row>
      </div>
      <TrackOnMount event="profile_view" onceKey="profile" />
    </section>
  );
}

/** THE DAILY DESK — the morning paper's switch, Today's edition beside it, and
 *  one line on what the paper holds. Signed in: the switch is live; signed
 *  out: the row's control is the sign-in pill, never a dead switch. The row hides only
 *  while the preference is still loading or the account can't hold it yet.
 *  `?preview=daily` (never in production) shows it without an account. */
function DailyDeskRow() {
  // the provider's one read of the preference (desk/nudge shares it)
  const { auth, daily: { state, busy, set } } = useDeskInternals();
  const user = auth.authEnabled ? auth.user : null;
  const preview = useDailyPreview();
  const hidden = !preview && !!user && (state === 'unavailable' || state === 'loading');
  const on = state === 'on';
  const live = preview || !!user;
  // the switch answers like every other action on the desk: the toast says what
  // it did once the account has taken it — and says so when it did not (the
  // hook puts the switch back; without a word that looked like a dead control)
  const want = React.useRef<boolean | null>(null);
  React.useEffect(() => {
    if (busy || want.current == null) return;
    const asked = want.current;
    want.current = null;
    if ((state === 'on') === asked) say(asked ? 'Daily Desk email on · arrives each morning' : 'Daily Desk email off');
    else say('Couldn’t save that — try the switch again');
  }, [busy, state]);
  if (hidden) return null;
  return (
    <Row id="daily-desk" label="Daily Desk email"
      note={<>Your desk as a morning email, 7 AM ET.{!live && auth.authEnabled ? <> Needs you signed in.</> : null}</>}>
      {live ? (
        <>
          <Switch on={on} busy={busy} disabled={busy} label="Email me the Daily Desk" onChange={v => { want.current = v; set(v); }} />
          <span className="ck-acct-word">{on ? <>On{user?.email ? <> · to {user.email}</> : null}</> : 'Off'}</span>
        </>
      ) : auth.authEnabled ? (
        // signed out: a dead switch reading "Sign in to turn it on" looked
        // broken — the row's control is the sign-in itself
        <button type="button" className="lx-pill lx-pill--sm" onClick={() => auth.signInWithGoogle()}>Sign in to get it</button>
      ) : (
        <span className="ck-acct-muted">Accounts aren&rsquo;t on in this build.</span>
      )}
      <EditionButton />
    </Row>
  );
}
