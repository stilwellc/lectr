'use client';

import React, { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { User } from '@supabase/supabase-js';
import { supabase, authEnabled } from './supabase';
import type { AuctionLot } from '../types';
import { craftTitle } from '../utils';
import { track } from './analytics';

/** the push half is built in (app/lib/push reads the same key) */
const VAPID_IN_BUILD = !!(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || '').trim();
import { STORAGE_FAILED_EVENT, storageSet } from './safe-storage';
import { readInterests, writeInterests, INTERESTS_KEY, type Interests } from './interests';
import { mergeOnSignIn, rowToInterests, interestsToRow, sameInterests, NO_TABLE, type InterestsRow } from './interests-sync';

/**
 * The account layer. ONE responsibility beyond auth: saved lots are scoped to a
 * user. Everything else in the app stays public. Degrades gracefully: with no
 * Supabase keys the app behaves exactly as before (saved lots in
 * localStorage), so nothing breaks until auth is provisioned.
 *
 * (Oct 11 2026) SIGNED OUT, SAVE STILL WORKS: like follows, a save made
 * without an account is kept on this device (the same localStorage list the
 * no-auth mode uses) and carried into the account the moment the reader
 * signs in — the one-time upload below always did that; it just had nothing
 * to lift, because the signed-out star opened the sign-in sheet instead.
 */

const STORAGE_KEY = 'ray-saved-lots';

/** SIGNED SIGNAL CONVENTION (Aug 24 2026): signalPct saved on/after this date
 *  carries the signal's DIRECTION in its sign — positive = Below Market (comps
 *  sit pct% above the ask; the app-wide signalMagnitude convention), negative =
 *  Above Market. Entries saved BEFORE this date stored the raw label-less
 *  magnitude (always positive, direction lost) — readers MUST treat those as
 *  direction-unknown. Use signalCallOf() to interpret; never read the sign of
 *  a legacy value as a direction. */
// The cutover carries a THREE-DAY BUFFER past the deploy: a tab still running
// the pre-rebuild bundle writes the old unsigned magnitude, and a date-only
// gate would misread its Above-Market saves as 'below'. Values written in the
// buffer window are treated as direction-unknown (bounded data loss, zero
// misreads). The durable fix is a sig_v column on saved_lots — until then the
// date is the only marker we can ship without DDL.
export const SIGNED_SIGNAL_SINCE = '2026-08-27';

export type SignalCall =
  | { dir: 'below' | 'above'; pct: number }   // pct = positive magnitude
  | { dir: 'unknown'; pct: number };          // legacy save — direction lost

/** Interpret a SavedMeta's signal-at-save under the signed convention. */
export function signalCallOf(meta: { savedAt: string; signalPct: number | null } | undefined): SignalCall | null {
  if (!meta || meta.signalPct == null) return null;
  const legacy = (meta.savedAt || '').slice(0, 10) < SIGNED_SIGNAL_SINCE;
  if (legacy) return { dir: 'unknown', pct: Math.abs(meta.signalPct) };
  // exactly 0 is "at market" — a magnitude with no direction. Mapping it to
  // 'below' painted a green "+0%" call that measures nothing; no call at all
  // is the honest read.
  if (meta.signalPct === 0) return null;
  return meta.signalPct > 0
    ? { dir: 'below', pct: meta.signalPct }
    : { dir: 'above', pct: -meta.signalPct };
}

export interface SavedMeta {
  savedAt: string;
  estMid: number | null;
  /** signed under SIGNED_SIGNAL_SINCE — see signalCallOf() */
  signalPct: number | null;
  bidCount: number | null;
  /** the user marked this past lot as one they OWN — it joins their collection */
  owned?: boolean;
  /** snapshot of the lot at save time, so an orphaned save (the crawl dropped
   *  the lot) still says WHAT it was — additive; older saves simply lack it */
  title?: string | null;
  artist?: string | null;
  /** user-entered cost basis — overrides the realized price in the
   *  collection ("what YOU paid", private-sale/premium reality) */
  paidUsd?: number | null;
  /** user's private note on the piece */
  note?: string | null;
  /** MY MAX — the collector's own ceiling on the lot (USD hammer) */
  maxUsd?: number | null;
  /** a settled result the reader said was not theirs — out of the Did-you-win
   *  inbox and the Needs-you count; still a settled watch (migration 0012) */
  dismissed?: boolean;
}
interface SavedEntry extends SavedMeta { id: string; }

function entryFromLot(id: string, lot?: AuctionLot): SavedEntry {
  const lo = lot?.estimateLow || lot?.estimateHigh || 0;
  const hi = lot?.estimateHigh || lot?.estimateLow || 0;
  return {
    id,
    savedAt: new Date().toISOString(),
    estMid: lo || hi ? (lo + hi) / 2 : null,
    // signed convention: Below Market keeps its positive magnitude, Above
    // Market is stored negative — direction survives the save
    signalPct: lot?.signal
      ? (lot.signal.label === 'Above Market' ? -Math.abs(lot.signal.pct) : Math.abs(lot.signal.pct))
      : null,
    bidCount: lot?.bidCount ?? null,
    owned: false,
    title: lot?.title ? craftTitle(lot.title) : null,
    artist: lot?.artist ?? null,
    paidUsd: null,
    note: null,
  };
}

// localStorage read + legacy migration (bare string[] → entries), preserved for
// the no-auth fallback path and for the one-time upload to the cloud on login.
function readStored(): SavedEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const now = new Date().toISOString();
    const entries: SavedEntry[] = [];
    for (const e of parsed) {
      if (typeof e === 'string') entries.push({ id: e, savedAt: now, estMid: null, signalPct: null, bidCount: null });
      else if (e && typeof e === 'object' && typeof e.id === 'string') entries.push({
        id: e.id,
        savedAt: typeof e.savedAt === 'string' ? e.savedAt : now,
        estMid: typeof e.estMid === 'number' ? e.estMid : null,
        signalPct: typeof e.signalPct === 'number' ? e.signalPct : null,
        bidCount: typeof e.bidCount === 'number' ? e.bidCount : null,
        owned: e.owned === true,
        title: typeof e.title === 'string' ? e.title : null,
        artist: typeof e.artist === 'string' ? e.artist : null,
        paidUsd: typeof e.paidUsd === 'number' ? e.paidUsd : null,
        note: typeof e.note === 'string' ? e.note : null,
        maxUsd: typeof e.maxUsd === 'number' ? e.maxUsd : null,
        dismissed: e.dismissed === true,
      });
    }
    return entries;
  } catch { return []; }
}
function writeStored(entries: SavedEntry[]) {
  storageSet(STORAGE_KEY, JSON.stringify(entries), { announce: true }); // blocked / full → the toast says so
}

/** The device list after one star press: unsave when present, else append a
 *  fresh entry. Pure — the signed-out and no-auth paths share it. */
export function toggleEntries<E extends { id: string }>(list: readonly E[], lotId: string, make: () => E): E[] {
  return list.some(e => e.id === lotId) ? list.filter(e => e.id !== lotId) : [...list, make()];
}

/** UNDO of "Stop watching": the watch comes back exactly as it was — its
 *  original date, My max, the call it was saved against, owned / paid / note.
 *  A fresh `toggle` would stamp today and a blank entry, and the desk would
 *  then count the lot as watched from now. Put back at its old place in the
 *  list when `at` is given; a lot that is already back is left alone. Pure. */
export function restoreEntries<E extends { id: string }>(list: readonly E[], entry: E, at?: number): E[] {
  if (list.some(e => e.id === entry.id)) return list.slice();
  const next = list.slice();
  const i = at == null || at < 0 || at > next.length ? next.length : at;
  next.splice(i, 0, entry);
  return next;
}

/** The carry-over's second pass: device saves that carry a SIGNED call whose
 *  cloud copy is legacy (no call, or saved before the signed convention) —
 *  ignoreDuplicates would keep the legacy row and downgrade the watch to
 *  direction-unknown forever, so these overwrite. Pure; tested. */
export function signedUpgrades<E extends { id: string; savedAt: string; signalPct: number | null }>(
  local: readonly E[],
  cloud: readonly { lot_id: string; saved_at: string | null; signal_pct: number | null }[],
): E[] {
  const legacyCloud = new Set(cloud
    .filter(r => r.signal_pct == null || (r.saved_at || '').slice(0, 10) < SIGNED_SIGNAL_SINCE)
    .map(r => r.lot_id));
  return local.filter(e => e.signalPct != null && (e.savedAt || '').slice(0, 10) >= SIGNED_SIGNAL_SINCE && legacyCloud.has(e.id));
}
function rowToEntry(r: Record<string, unknown>): SavedEntry {
  return {
    id: String(r.lot_id),
    savedAt: (r.saved_at as string) || new Date().toISOString(),
    estMid: (r.est_mid as number) ?? null,
    signalPct: (r.signal_pct as number) ?? null,
    bidCount: (r.bid_count as number) ?? null,
    owned: r.owned === true,
    // defensive reads — `select('*')` simply won't carry these keys until the
    // saved_title/saved_artist migration runs; older rows carry null
    title: typeof r.saved_title === 'string' ? r.saved_title : null,
    artist: typeof r.saved_artist === 'string' ? r.saved_artist : null,
    paidUsd: typeof r.paid_usd === 'number' ? r.paid_usd : null,
    note: typeof r.note === 'string' ? r.note : null,
    // max_usd arrives with migration 0010; absent before it
    maxUsd: typeof r.max_usd === 'number' ? r.max_usd : null,
    // result_dismissed arrives with migration 0012
    dismissed: r.result_dismissed === true,
  };
}
function entryToRow(userId: string, e: SavedEntry) {
  return { user_id: userId, lot_id: e.id, saved_at: e.savedAt, est_mid: e.estMid, signal_pct: e.signalPct, bid_count: e.bidCount, owned: e.owned ?? false, saved_title: e.title ?? null, saved_artist: e.artist ?? null, paid_usd: e.paidUsd ?? null, note: e.note ?? null };
}
// The saved_title/saved_artist columns are ADDITIVE — until the migration runs,
// PostgREST rejects a write that names them. Detect that one failure mode and
// retry the write without the new columns so saving never breaks pre-migration.
const NEW_COLS = /saved_title|saved_artist|paid_usd|note|max_usd|result_dismissed/i;
function stripNewCols(row: ReturnType<typeof entryToRow>) {
  const { saved_title: _t, saved_artist: _a, paid_usd: _p, note: _n, ...rest } = row;
  return rest;
}
async function upsertSaved(userId: string, list: SavedEntry[], opts: { onConflict: string; ignoreDuplicates?: boolean }) {
  const rows = list.map(e => entryToRow(userId, e));
  let { error } = await supabase!.from('saved_lots').upsert(rows, opts);
  if (error && NEW_COLS.test(error.message)) {
    ({ error } = await supabase!.from('saved_lots').upsert(rows.map(stripNewCols), opts));
  }
  return { error };
}

interface AccountValue {
  authEnabled: boolean;
  user: User | null;
  authReady: boolean;
  /** the initial saved-lots load has resolved (cloud fetch done; immediate in
   *  localStorage mode and when signed out) — gates the /saved empty state */
  savedReady: boolean;
  signInWithEmail: (email: string) => Promise<{ ok: boolean; message: string }>;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  // saved lots — same shape the app already consumes
  savedIds: string[];
  savedMeta: Record<string, SavedMeta>;
  isSaved: (id: string) => boolean;
  toggle: (id: string, lot?: AuctionLot) => void;
  /** undo of "Stop watching": the entry returns intact (date, My max, call snapshot) */
  restore: (id: string, meta: SavedMeta) => void;
  /** ids of saved lots the user marked as OWNED (their collection) */
  ownedIds: string[];
  setSavedFields: (lotId: string, patch: { paidUsd?: number | null; note?: string | null; maxUsd?: number | null }) => void;
  toggleOwned: (id: string) => void;
  /** "none of these were me": the settled results leave the Did-you-win inbox for good */
  dismissResults: (ids: string[]) => void;
  // login UI
  loginOpen: boolean;
  /** (r9) 'follow' = the sheet opened from a maker / player Follow (the sheet
   *  says so); any other argument (a click event) = the save sheet */
  openLogin: (purpose?: unknown) => void;
  closeLogin: () => void;
  loginPurpose: 'save' | 'follow';
}

const Ctx = createContext<AccountValue | null>(null);

export function AccountProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(!authEnabled); // ready immediately when auth is off
  const [entries, setEntries] = useState<SavedEntry[]>([]);
  /** after a keep-existing save: read the account's row for this lot back into the tab, so a row that already existed
      (saved on another device, with its owned / paid / note) shows as it is, not as the blank one this tab assumed */
  const adoptCloudRow = useCallback((userId: string, lotId: string) => {
    if (!supabase) return;
    supabase.from('saved_lots').select('*').eq('user_id', userId).eq('lot_id', lotId).maybeSingle()
      .then(({ data }) => {
        if (!data) return;
        const cloud = rowToEntry(data as Record<string, unknown>);
        // only an entry still as the star left it (blank) takes the account's row: one the reader has since marked
        // owned, priced or given a max is newer than this read and stays
        setEntries(prev => prev.map(p => (p.id === lotId && !p.owned && p.paidUsd == null && !p.note && p.maxUsd == null && !p.dismissed ? cloud : p)));
      });
  }, []);
  const [savedReady, setSavedReady] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [loginPurpose, setLoginPurpose] = useState<'save' | 'follow'>('save');
  const migratedRef = useRef(false);
  // ── auth-race guard: while the sign-in select() is in flight, every toggle
  // is recorded here; the snapshot merge replays them so a save (or unsave)
  // made in that window is never clobbered by the pre-write snapshot.
  const fetchInFlight = useRef(false);
  const mutationLog = useRef<Map<string, SavedEntry | 'DELETED'>>(new Map());
  // mirror of entries for reads inside stable callbacks (toggle) without making
  // the callback depend on entries (which would rebind every save button constantly)
  const entriesRef = useRef<SavedEntry[]>([]);
  entriesRef.current = entries;

  // Non-blocking toast — so a failed save/unsave says WHY instead of the star
  // silently snapping back. setState identity is stable, so callbacks can call
  // flash() without depending on it.
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flash = useCallback((msg: string) => {
    setNotice(msg);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 3400);
  }, []);
  // a follow / mark / interest the reader pressed that the browser refused
  // to keep (site data blocked, or storage full) — say so, once per burst,
  // rather than a control that silently does nothing (app/lib/safe-storage)
  useEffect(() => {
    const onFail = () => flash('Couldn’t keep that on this device — this browser is blocking or out of site storage. It lasts until you leave this page.');
    window.addEventListener(STORAGE_FAILED_EVENT, onFail);
    return () => window.removeEventListener(STORAGE_FAILED_EVENT, onFail);
  }, [flash]);

  // ── auth session ──
  useEffect(() => {
    if (!supabase) { setEntries(readStored()); setSavedReady(true); return; } // localStorage-only mode
    // PKCE callback: init exchanges ?code= and strips it on success. On failure
    // (magic link opened in a different browser than the one that asked for
    // it — no stored verifier, so supabase-js ignores the code entirely — an
    // expired/reused code, or ?error= from the provider) the params would
    // linger and the sign-in would fail silently: clear them and say why.
    const sb = supabase;
    sb.auth.initialize().then(async () => {
      const u = new URL(window.location.href);
      const keys = ['code', 'error', 'error_code', 'error_description'];
      const hashErr = u.hash.includes('error=');
      if (!hashErr && !keys.some(k => u.searchParams.has(k))) return;
      keys.forEach(k => u.searchParams.delete(k));
      if (hashErr) u.hash = '';
      window.history.replaceState(window.history.state, '', u.toString());
      const { data } = await sb.auth.getSession();
      if (!data.session) flash('That sign-in link didn’t work — open it in the browser you requested it from, or request a new one.');
    });
    supabase.auth.getSession().then(({ data }) => { setUser(data.session?.user ?? null); setAuthReady(true); });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      setUser(session?.user ?? null);
      setAuthReady(true);
      if (session?.user) setLoginOpen(false);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  // ── saved lots follow the user ──
  useEffect(() => {
    if (!supabase) return; // localStorage mode already loaded above
    // signed out: the saves kept on THIS device (carried into the account
    // below the moment the reader signs in)
    if (!user) { setEntries(readStored()); setSavedReady(true); return; }
    setSavedReady(false); // a fresh session's saves are in flight
    let cancelled = false;
    fetchInFlight.current = true;
    mutationLog.current.clear();
    (async () => {
      // one-time: lift any localStorage saves into the account, then clear them.
      // Only clear localStorage AFTER a clean upsert — a failed upload followed by
      // an unconditional clear would wipe the saves from both places (data loss).
      if (!migratedRef.current) {
        migratedRef.current = true;
        const local = readStored();
        if (local.length) {
          // ignoreDuplicates keeps cloud rows authoritative for lots saved on
          // both sides — EXCEPT when the cloud copy predates the signed-signal
          // convention and the local copy carries a signed call: silently
          // keeping the legacy row would downgrade that watch to
          // direction-unknown forever. Those rows get a second, targeted
          // upsert that overwrites.
          const { error } = await upsertSaved(user.id, local, { onConflict: 'user_id,lot_id', ignoreDuplicates: true });
          let upgradeError = null as { message: string } | null;
          if (!error) {
            const signedLocal = local.filter(e => e.signalPct != null && (e.savedAt || '').slice(0, 10) >= SIGNED_SIGNAL_SINCE);
            if (signedLocal.length) {
              const { data: cloudRows } = await supabase!.from('saved_lots')
                .select('lot_id,saved_at,signal_pct')
                .eq('user_id', user.id)
                .in('lot_id', signedLocal.map(e => e.id));
              const upgrades = signedUpgrades(signedLocal, (cloudRows || []) as { lot_id: string; saved_at: string | null; signal_pct: number | null }[]);
              if (upgrades.length) ({ error: upgradeError } = await upsertSaved(user.id, upgrades, { onConflict: 'user_id,lot_id' }));
            }
          }
          // (Nov 29) the carry-over row has no max_usd / result_dismissed (entryToRow), so a walk-away price or a
          // cleared result set while signed out was dropped here and the device copy then wiped. They follow in
          // their own writes: a max only where the account has none (the cloud row stays authoritative), a
          // dismissal as-is (it only ever turns on). A database without the column (0010 / 0012 not applied)
          // answers with a missing-column error, which is not a reason to keep the device list.
          let extrasError = null as { message: string } | null;
          if (!error && !upgradeError) {
            const colMissing = (m: string) => NEW_COLS.test(m);
            for (const e of local) {
              if (e.maxUsd != null) {
                const { error: e1 } = await supabase!.from('saved_lots').update({ max_usd: e.maxUsd }).eq('user_id', user.id).eq('lot_id', e.id).is('max_usd', null);
                if (e1 && !colMissing(e1.message)) extrasError = e1;
              }
              if (e.dismissed) {
                const { error: e2 } = await supabase!.from('saved_lots').update({ result_dismissed: true }).eq('user_id', user.id).eq('lot_id', e.id);
                if (e2 && !colMissing(e2.message)) extrasError = e2;
              }
            }
          }
          if (!error && !upgradeError && !extrasError) writeStored([]);
          else { console.error('[account] migration upsert failed, keeping local:', (error || upgradeError || extrasError)!.message); migratedRef.current = false; }
        }
      }
      const { data, error } = await supabase!.from('saved_lots').select('*').eq('user_id', user.id);
      // On a query error `data` is null — do NOT blank the user's saves; keep
      // whatever is already in state and let the next run retry.
      // the fetch RESOLVED either way — even on error the gate must open, or
      // a failed query would hold /saved on the loading state forever
      if (error) {
        console.error('[account] load saved lots failed:', error.message);
        // only the effect that OWNS the fetch may close the race window — a
        // stale effect's late error must not strip the successor's protection
        if (!cancelled) { fetchInFlight.current = false; setSavedReady(true); }
        return;
      }
      if (cancelled) return;
      let loaded = (data || []).map(rowToEntry);
      // replay toggles that raced the select: the snapshot predates their
      // writes, so apply them over it instead of letting it clobber them
      if (mutationLog.current.size) {
        const log = new Map(mutationLog.current);
        loaded = loaded.filter(e => log.get(e.id) !== 'DELETED');
        log.forEach((v, id) => {
          if (v === 'DELETED') return;
          const i = loaded.findIndex(e => e.id === id);
          if (i >= 0) loaded[i] = v; else loaded.push(v);
        });
      }
      fetchInFlight.current = false;
      mutationLog.current.clear();
      setEntries(loaded);
      setSavedReady(true);
      // Replay a save the user queued before signing in (they clicked the star
      // while logged out; we sent them through auth and back here). Completes
      // the intent instead of dropping it.
      try {
        const raw = localStorage.getItem('lectr-pending-save');
        if (raw) {
          localStorage.removeItem('lectr-pending-save');
          const pend = JSON.parse(raw) as SavedEntry;
          // device data is untrusted: only a well-formed entry is replayed
          if (pend && typeof pend === 'object' && typeof pend.id === 'string' && pend.id
            && (pend.title == null || typeof pend.title === 'string') && (pend.artist == null || typeof pend.artist === 'string')
            && !loaded.some(e => e.id === pend.id)) {
            setEntries(prev => (prev.some(p => p.id === pend.id) ? prev : [...prev, pend]));
            // ignoreDuplicates: a row that already exists keeps its owned / paid / note (see adoptCloudRow)
            upsertSaved(user.id, [pend], { onConflict: 'user_id,lot_id', ignoreDuplicates: true })
              .then(({ error: e2 }) => { if (e2) console.error('[account] pending-save replay failed:', e2.message); else adoptCloudRow(user.id, pend.id); });
          }
        }
      } catch { /* private mode / bad json */ }
    })();
    return () => { cancelled = true; };
    // depend on the stable user id, not the User object — token refresh emits a
    // fresh User instance each time and would otherwise re-fetch on a timer.
  }, [user?.id]);

  // ── the quick-start interests follow the user (migration 0013) ──
  // On sign-in: the account's row wins when it has anything, else the device's
  // interests go up once (app/lib/interests-sync.mergeOnSignIn); then the
  // account is the source, the device mirrors it, and every writeInterests on
  // this device writes through. Pre-migration the table is missing: the
  // interests stay on the device for the session, said once with a toast.
  const interestsSynced = useRef<Interests | null>(null);
  const toldInterests = useRef(false);
  useEffect(() => {
    if (!supabase || !user) { interestsSynced.current = null; return; }
    const sb = supabase, uid = user.id;
    let cancelled = false;
    const noTable = (msg: string) => {
      if (!NO_TABLE.test(msg)) return false;
      if (!toldInterests.current) { toldInterests.current = true; flash('Your markets and price range are kept on this device — syncing them needs a database update.'); }
      return true;
    };
    const upsert = async (i: Interests) => {
      const { error } = await sb.from('user_interests').upsert({ user_id: uid, ...interestsToRow(i) }, { onConflict: 'user_id' });
      if (error && !noTable(error.message)) console.error('[account] interests sync failed:', error.message);
      if (!error) interestsSynced.current = i;
    };
    (async () => {
      const { data, error } = await sb.from('user_interests').select('markets,min_usd,max_usd,updated_at').eq('user_id', uid).maybeSingle();
      if (cancelled) return;
      if (error) { if (!noTable(error.message)) console.error('[account] load interests failed:', error.message); return; }
      const { use, upload } = mergeOnSignIn(readInterests(), data ? rowToInterests(data as InterestsRow) : null);
      interestsSynced.current = use;
      // the device mirrors the account (a write that changes nothing still refreshes the stamp)
      if (!sameInterests(use, readInterests())) writeInterests(use);
      if (upload) await upsert(use);
    })();
    // write-through: a change on this device (the quick start, Tune) goes up
    const onChange = () => {
      const now = readInterests();
      if (interestsSynced.current && sameInterests(now, interestsSynced.current)) return; // our own mirror write
      interestsSynced.current = now;
      void upsert(now);
    };
    window.addEventListener(INTERESTS_KEY, onChange);
    return () => { cancelled = true; window.removeEventListener(INTERESTS_KEY, onChange); };
    // the stable user id, as the saves effect does
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // where a watch sat when it was removed, so Undo puts it back in its place
  const lastRemoved = useRef<Map<string, number>>(new Map());
  // the one-time "kept on this device" note (per page-session)
  const toldDevice = useRef(false);
  const toggle = useCallback((lotId: string, lot?: AuctionLot) => {
    const at = entriesRef.current.findIndex(e => e.id === lotId);
    const exists = at >= 0;
    if (exists) lastRemoved.current.set(lotId, at);
    track(exists ? 'unsave_lot' : 'save_lot');
    // no auth configured, or signed out → this device's list. Signed out,
    // the save is real (it tracks on My profile) and rides into the account
    // on sign-in — no sign-in wall in front of the site's highest-intent tap.
    if (!supabase || !user) {
      const next = toggleEntries(entriesRef.current, lotId, () => entryFromLot(lotId, lot));
      entriesRef.current = next;
      setEntries(next);
      writeStored(next);
      if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(8);
      if (supabase && !exists && !toldDevice.current) {
        toldDevice.current = true;
        // (Nov 30) one voice: the control that was tapped already confirms "Watching" in the site toast. The
        // once-per-session device note follows it there, after that toast has gone, in the same words the rest
        // of the site uses (Watch, your desk) — not a second banner on top of the first.
        if (typeof window !== 'undefined') {
          // (E5) one at a time, and never over a step the reader is in: it waits out the 3s "Watching" toast, and
          // while the lot page's My max step is open (the bar is taller and the reader is typing) it waits again
          let tries = 0;
          const tell = () => {
            try {
              if (document.querySelector('[data-lp-maxing]') && ++tries < 12) { window.setTimeout(tell, 1500); return; }
              window.dispatchEvent(new CustomEvent('lectr:toast', { detail: { text: 'On this device only · Sign in to sync', href: '/profile', hrefLabel: 'Your desk' } }));
            } catch { /* no toast host: nothing to say */ }
          };
          window.setTimeout(tell, 3600);
        }
      }
      return;
    }
    // Supabase query builders are LAZY — they only run when awaited or .then()'d.
    // (`void builder` builds the request but never sends it — the original bug
    // where saves never persisted.) Fire the write with .then() so it executes,
    // and log any error instead of failing silently. Optimistic UI regardless.
    // Optimistic UI, but roll the state change back if the write fails so the
    // star never lies about what's actually persisted.
    if (exists) {
      const removed = entriesRef.current.find(e => e.id === lotId);
      if (fetchInFlight.current) mutationLog.current.set(lotId, 'DELETED');
      setEntries(prev => prev.filter(e => e.id !== lotId));
      supabase.from('saved_lots').delete().eq('user_id', user.id).eq('lot_id', lotId)
        .then(({ error }) => {
          if (error) {
            console.error('[account] unsave failed:', error.message);
            if (mutationLog.current.get(lotId) === 'DELETED') mutationLog.current.delete(lotId);
            if (removed) setEntries(prev => (prev.some(p => p.id === lotId) ? prev : [...prev, removed]));
            flash("Couldn't update your desk — try again.");
          }
        });
    } else {
      const e = entryFromLot(lotId, lot);
      if (fetchInFlight.current) mutationLog.current.set(lotId, e);
      setEntries(prev => (prev.some(p => p.id === lotId) ? prev : [...prev, e]));
      // ignoreDuplicates (Nov 29): this tab's list can be stale (another tab or device saved the lot, marked it
      // owned, gave it a price paid and a note). A plain upsert then overwrote that row with a blank one. The
      // star only ever CREATES a row; an existing one is kept and read back into this tab.
      upsertSaved(user.id, [e], { onConflict: 'user_id,lot_id', ignoreDuplicates: true })
        .then(({ error }) => {
          if (!error) { adoptCloudRow(user.id, lotId); return; }
          if (error) {
            console.error('[account] save failed:', error.message);
            if (mutationLog.current.get(lotId) === e) mutationLog.current.delete(lotId);
            setEntries(prev => prev.filter(p => p.id !== lotId));
            flash("Couldn't watch the lot — try again.");
          }
        });
      if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(8);
    }
  }, [user, flash]);

  const savedIds = useMemo(() => entries.map(e => e.id), [entries]);
  const savedMeta = useMemo<Record<string, SavedMeta>>(() => {
    const out: Record<string, SavedMeta> = {};
    for (const e of entries) out[e.id] = { savedAt: e.savedAt, estMid: e.estMid, signalPct: e.signalPct, bidCount: e.bidCount, owned: e.owned, title: e.title, artist: e.artist, paidUsd: e.paidUsd, note: e.note, maxUsd: e.maxUsd, dismissed: e.dismissed };
    return out;
  }, [entries]);
  const isSaved = useCallback((id: string) => entries.some(e => e.id === id), [entries]);
  const ownedIds = useMemo(() => entries.filter(e => e.owned).map(e => e.id), [entries]);

  // UNDO of "Stop watching" (Nov 30): the entry that left comes back as it
  // was. `toggle(id, lot)` re-created it with today's date and no max.
  const restore = useCallback((lotId: string, meta: SavedMeta) => {
    if (entriesRef.current.some(e => e.id === lotId)) return;
    const entry: SavedEntry = { ...meta, id: lotId };
    const next = restoreEntries(entriesRef.current, entry, lastRemoved.current.get(lotId));
    lastRemoved.current.delete(lotId);
    entriesRef.current = next;
    track('save_lot');
    if (!supabase || !user) { setEntries(next); writeStored(next); return; }
    if (fetchInFlight.current) mutationLog.current.set(lotId, entry);
    setEntries(next);
    const uid = user.id, sb = supabase;
    upsertSaved(uid, [entry], { onConflict: 'user_id,lot_id', ignoreDuplicates: true })
      .then(({ error }) => {
        if (error) {
          console.error('[account] restore failed:', error.message);
          if (mutationLog.current.get(lotId) === entry) mutationLog.current.delete(lotId);
          setEntries(prev => prev.filter(p => p.id !== lotId));
          flash("Couldn't bring the lot back. Try again.");
          return;
        }
        // the base row carries date, call snapshot, owned, paid and note; the max and a cleared result are
        // columns of later migrations and go up on their own (a missing column is not an error worth showing)
        const extra: Record<string, unknown> = {};
        if (entry.maxUsd != null) extra.max_usd = entry.maxUsd;
        if (entry.dismissed) extra.result_dismissed = true;
        if (Object.keys(extra).length) {
          sb.from('saved_lots').update(extra).eq('user_id', uid).eq('lot_id', lotId)
            .then(({ error: e2 }) => { if (e2 && !NEW_COLS.test(e2.message)) console.error('[account] restore extras failed:', e2.message); });
        }
      });
  }, [user, flash]);

  // Mark/unmark a saved past lot as OWNED — optimistic, rolled back on a
  // failed write, mirrored to localStorage in no-auth mode.
  const toggleOwned = useCallback((lotId: string) => {
    const cur = entriesRef.current.find(e => e.id === lotId);
    if (!cur) return;
    const next = !cur.owned;
    const updated = { ...cur, owned: next };
    if (fetchInFlight.current) mutationLog.current.set(lotId, updated);
    setEntries(prev => prev.map(e => (e.id === lotId ? { ...e, owned: next } : e)));
    if (!supabase || !user) {
      // no auth, or signed out: the device list (carried over on sign-in)
      const updated = entriesRef.current.map(e => (e.id === lotId ? { ...e, owned: next } : e));
      writeStored(updated);
      return;
    }
    supabase.from('saved_lots').update({ owned: next }).eq('user_id', user.id).eq('lot_id', lotId)
      .then(({ error }) => {
        if (error) {
          console.error('[account] toggleOwned failed:', error.message);
          if (mutationLog.current.get(lotId) === updated) mutationLog.current.delete(lotId);
          setEntries(prev => prev.map(e => (e.id === lotId ? { ...e, owned: !next } : e)));
          flash("Couldn't update your collection — try again.");
        }
      });
  }, [user, flash]);

  /** RESULTS TO CONFIRM → "none of these were me" (Oct 28): one write for every
   *  result still waiting; optimistic, rolled back on error. Pre-migration
   *  (0012) the write degrades to session-local state with a toast. */
  const dismissResults = useCallback((ids: string[]) => {
    const set = new Set(ids);
    if (!set.size) return;
    const before = new Map(entriesRef.current.map(e => [e.id, e.dismissed === true]));
    setEntries(prev => prev.map(e => (set.has(e.id) ? { ...e, dismissed: true } : e)));
    if (!supabase || !user) {
      writeStored(entriesRef.current.map(e => (set.has(e.id) ? { ...e, dismissed: true } : e)));
      return;
    }
    supabase.from('saved_lots').update({ result_dismissed: true }).eq('user_id', user.id).in('lot_id', ids)
      .then(({ error }) => {
        if (!error) return;
        if (NEW_COLS.test(error.message)) {
          flash('Cleared for this session — keeping it needs a database update.');
          return;
        }
        console.error('[account] dismissResults failed:', error.message);
        setEntries(prev => prev.map(e => (set.has(e.id) ? { ...e, dismissed: before.get(e.id) ?? false } : e)));
        flash("Couldn't clear those results — try again.");
      });
  }, [user, flash]);

  /** user-editable overrides (cost basis, note) — optimistic, id-keyed,
      rolled back on error. Pre-migration (columns missing) the write
      degrades to session-local state with a toast, never a hard failure. */
  const setSavedFields = useCallback((lotId: string, patch: { paidUsd?: number | null; note?: string | null; maxUsd?: number | null }) => {
    const cur = entriesRef.current.find(e => e.id === lotId);
    if (!cur) return;
    const prevVals = { paidUsd: cur.paidUsd ?? null, note: cur.note ?? null, maxUsd: cur.maxUsd ?? null };
    const updated = { ...cur, ...patch };
    if (fetchInFlight.current) mutationLog.current.set(lotId, updated);
    setEntries(prev => prev.map(e => (e.id === lotId ? { ...e, ...patch } : e)));
    if (!supabase || !user) {
      writeStored(entriesRef.current.map(e => (e.id === lotId ? { ...e, ...patch } : e)));
      return;
    }
    const row: Record<string, unknown> = {};
    if ('paidUsd' in patch) row.paid_usd = patch.paidUsd ?? null;
    if ('note' in patch) row.note = patch.note ?? null;
    if ('maxUsd' in patch) row.max_usd = patch.maxUsd ?? null;
    supabase.from('saved_lots').update(row).eq('user_id', user.id).eq('lot_id', lotId)
      .then(({ error }) => {
        if (error) {
          if (NEW_COLS.test(error.message)) {
            // columns not migrated yet — keep the optimistic value for the
            // session but say it won't survive a reload
            flash('Saved for this session — cost basis sync needs a database update.');
            return;
          }
          console.error('[account] setSavedFields failed:', error.message);
          if (mutationLog.current.get(lotId) === updated) mutationLog.current.delete(lotId);
          setEntries(prev => prev.map(e => (e.id === lotId ? { ...e, ...prevVals } : e)));
          flash("Couldn't save — try again.");
        }
      });
  }, [user, flash]);

  // Return the user to the page they were ON (not always /saved) so a save
  // started from the home feed or an artist page lands them back in context.
  const returnTo = () => (typeof window !== 'undefined' ? window.location.href : '/');
  const signInWithEmail = useCallback(async (email: string) => {
    if (!supabase) return { ok: false, message: 'Sign-in is not configured yet.' };
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: returnTo() } });
    return error ? { ok: false, message: error.message } : { ok: true, message: 'Check your email for the sign-in link.' };
  }, []);
  const signInWithGoogle = useCallback(async () => {
    if (!supabase) return;
    track('signin_click');
    await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: returnTo() } });
  }, []);
  // Only meaningful in auth mode — never blow away the localStorage-mode list.
  // (Nov 29) a push subscription belongs to the BROWSER; its server row belongs to the account that turned it on. Left
  // in place across a sign-out, the next person to sign in on this browser saw "On for this device" while the pushes
  // still went out for the first account's watchlist. So signing out turns this device's notifications off first.
  const signOut = useCallback(async () => {
    if (!supabase) return;
    try { await (await import('./push')).disablePush(); } catch { /* no push API, or already off */ }
    await supabase.auth.signOut(); setEntries([]); migratedRef.current = false;
  }, []);

  const openLogin = useCallback((purpose?: unknown) => { setLoginPurpose(purpose === 'follow' ? 'follow' : 'save'); setLoginOpen(true); }, []);
  const closeLogin = useCallback(() => setLoginOpen(false), []);
  // memoized: a toast flash or unrelated provider render must not re-render
  // every save button and page consuming the account context
  const value = useMemo<AccountValue>(() => ({
    authEnabled, user, authReady, savedReady,
    signInWithEmail, signInWithGoogle, signOut,
    savedIds, savedMeta, isSaved, toggle, restore, ownedIds, toggleOwned, setSavedFields, dismissResults,
    loginOpen, openLogin, closeLogin, loginPurpose,
  }), [user, authReady, savedReady, signInWithEmail, signInWithGoogle, signOut,
    savedIds, savedMeta, isSaved, toggle, restore, ownedIds, toggleOwned, setSavedFields, dismissResults, loginOpen, openLogin, closeLogin, loginPurpose]);

  return (
    <Ctx.Provider value={value}>
      {children}
      {loginOpen && <LoginModal />}
      {notice && (
        <div
          role="status"
          aria-live="polite"
          style={{
            // (r4) the site toast's own look (ink on the ground, never the old tan-black card), sat above the
            // phone's tab bar; it wraps, because these notes are sentences the one-line toast would cut
            position: 'fixed', left: '50%', bottom: 'calc(var(--lx-tabbar-h, 0px) + 16px)',
            transform: 'translateX(-50%)', zIndex: 300, width: 'max-content', maxWidth: 'min(calc(100vw - 32px), 420px)',
            background: 'var(--color-fg)', color: 'var(--color-bg)',
            borderRadius: 16, padding: '12px 18px', fontSize: 14, lineHeight: 1.4, textAlign: 'center',
            boxShadow: '0 10px 30px rgba(0, 0, 0, 0.18)',
          }}
        >
          {notice}
        </div>
      )}
    </Ctx.Provider>
  );
}

export function useAccount(): AccountValue {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAccount must be used within AccountProvider');
  return c;
}

/** Auth-only slice, for the nav + gates. */
export function useAuth() {
  const { authEnabled, user, authReady, savedReady, signInWithEmail, signInWithGoogle, signOut, loginOpen, openLogin, closeLogin } = useAccount();
  return { authEnabled, user, authReady, savedReady, signInWithEmail, signInWithGoogle, signOut, loginOpen, openLogin, closeLogin };
}

// ── The login sheet — Google-only ──
// (Oct 11 2026) Nothing on lectr is gated any more — saves, follows, the
// quick start and the picks all work on the device signed out — so the sheet
// says what an account TRULY adds, and nothing it doesn't.
function LoginModal() {
  const { signInWithGoogle, closeLogin } = useAccount();
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const prevFocus = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden'; // scroll-lock the page behind
    cardRef.current?.querySelector<HTMLElement>('button, a[href], input')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { closeLogin(); return; }
      if (e.key !== 'Tab' || !cardRef.current) return;
      const f = Array.from(cardRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input, [tabindex]:not([tabindex="-1"])'));
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1], active = document.activeElement;
      const inside = active instanceof Node && cardRef.current.contains(active);
      if (e.shiftKey ? (active === first || !inside) : (active === last || !inside)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prevOverflow; prevFocus?.focus(); };
  }, [closeLogin]);

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className="ray-auth-scrim" role="presentation" onClick={closeLogin}>
      <div ref={cardRef} className="ray-auth-card" role="dialog" aria-modal="true" aria-label="Sign in" onClick={e => e.stopPropagation()}>
        <div className="ray-auth-head">
          <span className="ray-auth-title">Sign in to lectr</span>
          <button className="ray-auth-x" aria-label="Close" onClick={closeLogin}>
            <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true" style={{ display: 'block' }}>
              <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <p className="ray-auth-lede" style={{ marginBottom: 8 }}>
          Nothing on lectr needs an account — watches, follows and your picks already work on this device. Signing in adds:
        </p>
        <ul className="ray-auth-list">
          {ACCOUNT_ADDS.map(x => <li key={x}>{x}</li>)}
        </ul>

        <button className="ray-auth-google" onClick={() => signInWithGoogle()}>
          <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#4285F4" d="M45.1 24.5c0-1.6-.1-3.1-.4-4.5H24v8.5h11.8c-.5 2.7-2 5-4.3 6.6v5.5h7C42.6 36.9 45.1 31.2 45.1 24.5z"/><path fill="#34A853" d="M24 46c5.8 0 10.6-1.9 14.2-5.2l-7-5.5c-1.9 1.3-4.4 2.1-7.2 2.1-5.5 0-10.2-3.7-11.9-8.7H4.9v5.7C8.5 41.6 15.7 46 24 46z"/><path fill="#FBBC05" d="M12.1 28.7c-.4-1.3-.7-2.7-.7-4.2s.3-2.9.7-4.2v-5.7H4.9C3.4 17.6 2.5 20.7 2.5 24s.9 6.4 2.4 9.1l7.2-4.4z"/><path fill="#EA4335" d="M24 11.1c3.1 0 5.9 1.1 8.1 3.2l6.1-6.1C34.6 4.8 29.8 2.9 24 2.9 15.7 2.9 8.5 7.3 4.9 14.9l7.2 5.7c1.7-5 6.4-8.7 11.9-8.7z"/></svg>
          Continue with Google
        </button>
        <p className="ray-auth-fine">Free · one tap · only you can see it.</p>
      </div>
      <style dangerouslySetInnerHTML={{ __html: AUTH_CSS }} />
    </div>,
    document.body
  );
}

/** what an account adds — each line true today (the push line only once
 *  the build carries the VAPID key — app/lib/push) */
const ACCOUNT_ADDS: string[] = [
  'Your watches, follows, record and collection on every device — kept in your account, not just this browser.',
  'Nightly matches: each night lectr checks new lots against what you follow and your saved searches, and flags them on your desk.',
  ...(VAPID_IN_BUILD ? ['Closing alerts on this device — before a watched lot closes and when it sells, plus a note when new lots match your follows (turn on in your desk).'] : []),
];

const AUTH_CSS = `
.ray-auth-scrim { position: fixed; inset: 0; z-index: 400; display: flex; align-items: center; justify-content: center; padding: 20px; background: rgba(15,14,10,0.66); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); animation: rayAuthIn 160ms var(--ease-signature) both; }
.ray-auth-card { width: 100%; max-width: 380px; background: var(--color-bg-elevated); border: 1px solid var(--color-border); border-radius: 16px; padding: 22px 22px 24px; animation: rayAuthUp 220ms var(--ease-signature) both; }
.ray-auth-head { display: flex; align-items: center; justify-content: space-between; }
.ray-auth-title { font-size: 16px; font-weight: 700; color: var(--color-fg); letter-spacing: -0.01em; }
.ray-auth-x { border: none; background: none; color: var(--color-text-muted); font-size: 15px; cursor: pointer; padding: 6px; margin: -6px; }
.ray-auth-lede { font-size: 13px; line-height: 1.5; color: var(--color-text-secondary); margin: 8px 0 18px; }
.ray-auth-list { margin: 0 0 18px; padding-left: 18px; list-style: disc; font-size: 13px; line-height: 1.5; color: var(--color-text-secondary); }
.ray-auth-list li + li { margin-top: 6px; }
.ray-auth-fine { font-size: 12px; color: var(--color-text-muted); margin: 12px 0 0; text-align: center; }
.ray-auth-google { width: 100%; display: flex; align-items: center; justify-content: center; gap: 10px; padding: 11px; border-radius: 10px; border: 1px solid var(--color-border); background: #fff; color: #1f1f1f; font-family: var(--font-sans), sans-serif; font-size: 14px; font-weight: 600; cursor: pointer; }
.ray-auth-google:hover { background: #f3f3f3; }
@keyframes rayAuthIn { from { opacity: 0; } to { opacity: 1; } }
@keyframes rayAuthUp { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: none; } }
`;
