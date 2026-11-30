'use client';

import { useEffect, useState } from 'react';
import { useAccount } from '../../lib/account';
import { currentPushState, enablePush, disablePush, pushConfigured, type PushState } from '../../lib/push';
import { track } from '../../lib/analytics';

/**
 * Notifications opt-in — one row in the /profile Account ledger, in the
 * ledger's own row (rooms/account.tsx Row: a gray label, the control on the
 * line, the note under it — the same markup as Daily Desk and This device,
 * so the three read as one list). Per DEVICE: a push
 * subscription belongs to one browser, and to the signed-in account (the
 * server half, scripts/push-send.ts, reads that account's watched lots and
 * nightly matches).
 *
 * What it promises is exactly what push-send sends (scripts/lib/push-plan):
 * a heads-up about a day and about an hour before a watched lot closes, one
 * when it sells, and one note a night when new lots match the reader's
 * follows or saved searches. Nothing about picks — those are worked out on
 * the device, and the server never sees them.
 *
 * Renders nothing until the build carries the VAPID public key + Supabase
 * (`pushConfigured`), so it is invisible while the feature is inert.
 */
export default function PushOptIn() {
  const { user, authReady, savedIds, signInWithGoogle } = useAccount();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let dead = false;
    currentPushState().then(s => { if (!dead) setState(s); });
    return () => { dead = true; };
  }, []);

  if (!pushConfigured || !authReady || state == null || state === 'unconfigured') return null;

  const what = 'a day and an hour before a watched lot closes, when it sells, and when new lots match your follows';

  // signed out: the offer only where there is something to be notified
  // about (lots on the desk) — and the honest reason it needs an account
  if (!user) {
    if (!savedIds.length) return null;
    return (
      <LedgerRow note={<>A notification on this device {what}. Needs an account — lectr checks your watches on its side.</>}>
        <button type="button" className="lx-pill lx-pill--sm" onClick={() => signInWithGoogle()}>Sign in to turn on</button>
      </LedgerRow>
    );
  }

  const turnOn = async () => {
    setBusy(true); setErr(null);
    try {
      const s = await enablePush();
      setState(s);
      if (s === 'on') track('push_optin');
    } catch (e) {
      setErr((e as Error).message || 'Couldn’t turn notifications on — try again.');
    } finally { setBusy(false); }
  };
  const turnOff = async () => {
    setBusy(true); setErr(null);
    try { setState(await disablePush()); } catch { setErr('Couldn’t turn notifications off — try again.'); } finally { setBusy(false); }
  };

  // the row: the state and its one control on the line, what it sends under it
  let line: React.ReactNode;
  let note: React.ReactNode = <>A notification on this device {what}.</>;
  switch (state) {
    case 'on':
      line = <><span className="ck-acct-word">On for this device</span>
        <button type="button" className="lx-pill lx-pill--sm" disabled={busy} onClick={turnOff}>Turn off</button></>;
      break;
    case 'off':
      line = <><span className="ck-acct-word">Off for this device</span>
        <button type="button" className="lx-pill lx-pill--sm" disabled={busy} onClick={turnOn}>{busy ? 'Asking your browser…' : 'Turn on'}</button></>;
      break;
    case 'ios-install':
      line = <span className="ck-acct-word">Add lectr to your Home Screen first</span>;
      note = <>On iPhone and iPad, Safari only notifies a site on your Home Screen: tap Share, then Add to Home Screen, open lectr from that icon and turn notifications on here (iOS 16.4 or later).</>;
      break;
    case 'denied':
      line = <span className="ck-acct-word">Blocked in this browser</span>;
      note = <>Notifications are blocked for lectr in this browser — allow them in the site settings (left of the address bar), then reload.</>;
      break;
    default:
      line = <span className="ck-acct-word">Not available in this browser</span>;
      note = <>This browser can&rsquo;t receive web notifications — new matches still land in Your signals on your desk.</>;
  }

  return (
    <LedgerRow note={<>{note}{err && <> <span role="alert">{err}</span></>}</>}>{line}</LedgerRow>
  );
}

/** the Account ledger's row (rooms/account.tsx Row — the same classes, so the
 *  globals' label-over-value ledger rules seat it with its neighbours) */
function LedgerRow({ children, note }: { children: React.ReactNode; note?: React.ReactNode }) {
  return (
    <div className="ck-acct-row">
      <div className="dh-set-words">
        <span className="ck-acct-k">Notifications</span>
        {note && <p className="ck-acct-note">{note}</p>}
      </div>
      <div className="ck-acct-line">{children}</div>
    </div>
  );
}
