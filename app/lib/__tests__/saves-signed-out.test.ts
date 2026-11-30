import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { toggleEntries, restoreEntries, signedUpgrades, SIGNED_SIGNAL_SINCE } from '../account';
import { localSearchPlan, toggleLocalSearch, parseLocalSearches } from '../local-searches';

type E = { id: string; savedAt: string; signalPct: number | null };
const e = (id: string, savedAt = '2026-10-01T00:00:00Z', signalPct: number | null = 12): E => ({ id, savedAt, signalPct });

test('toggleEntries: append when absent, remove when present, never duplicates', () => {
  let list: E[] = [];
  list = toggleEntries(list, 'a', () => e('a'));
  list = toggleEntries(list, 'b', () => e('b'));
  assert.deepEqual(list.map(x => x.id), ['a', 'b']);
  list = toggleEntries(list, 'a', () => e('a'));
  assert.deepEqual(list.map(x => x.id), ['b']);
  const before = [e('x')];
  toggleEntries(before, 'y', () => e('y'));
  assert.equal(before.length, 1, 'pure: the input list is untouched');
});

test('restoreEntries: undo of Stop watching returns the SAME entry, in its old place', () => {
  type W = E & { maxUsd?: number | null; estMid?: number | null };
  const a: W = { id: 'a', savedAt: '2026-09-02T10:00:00Z', signalPct: 31, maxUsd: 4200, estMid: 5000 };
  const list: W[] = [e('x'), a, e('y')];
  const without = toggleEntries(list, 'a', () => e('a', '2026-11-30T00:00:00Z', null));
  assert.deepEqual(without.map(x => x.id), ['x', 'y']);
  const back = restoreEntries(without, a, 1);
  assert.deepEqual(back.map(x => x.id), ['x', 'a', 'y'], 'back where it sat');
  assert.equal(back[1], a, 'the original entry, not a fresh one');
  assert.equal(back[1].savedAt, '2026-09-02T10:00:00Z', 'the watch keeps its date');
  assert.equal(back[1].maxUsd, 4200, 'My max comes back');
  assert.equal(back[1].signalPct, 31, 'and the call it was saved against');
  // no remembered place, or one past the end: appended; already back: untouched
  assert.deepEqual(restoreEntries(without, a).map(x => x.id), ['x', 'y', 'a']);
  assert.deepEqual(restoreEntries(without, a, 9).map(x => x.id), ['x', 'y', 'a']);
  assert.deepEqual(restoreEntries(back, { ...a, savedAt: 'later' }, 0), back, 'a lot already watched is left alone');
  assert.equal(without.length, 2, 'pure: the input list is untouched');
});

test('the desk undoes Stop watching with restore, not a fresh toggle', () => {
  const src = fs.readFileSync(new URL('../account.tsx', import.meta.url), 'utf8');
  const restore = src.slice(src.indexOf('const restore = useCallback'), src.indexOf('// Mark/unmark a saved past lot as OWNED'));
  assert.match(restore, /restoreEntries\(entriesRef\.current, entry, lastRemoved\.current\.get\(lotId\)\)/);
  assert.doesNotMatch(restore, /entryFromLot|new Date\(/, 'no new save date on the way back');
  const room = fs.readFileSync(new URL('../../profile/desk/rooms/watching.tsx', import.meta.url), 'utf8');
  assert.match(room, /if \(m\) restore\(id, m\);/);
});

test('signedUpgrades: only signed device saves whose cloud copy is legacy overwrite', () => {
  const local = [e('new-signed'), e('legacy-local', '2026-08-01T00:00:00Z', 9), e('no-call', '2026-10-01T00:00:00Z', null), e('cloud-signed')];
  const cloud = [
    { lot_id: 'new-signed', saved_at: '2026-08-10T00:00:00Z', signal_pct: 5 },   // cloud predates the convention
    { lot_id: 'legacy-local', saved_at: '2026-08-01T00:00:00Z', signal_pct: null },
    { lot_id: 'no-call', saved_at: '2026-08-01T00:00:00Z', signal_pct: null },
    { lot_id: 'cloud-signed', saved_at: '2026-09-15T00:00:00Z', signal_pct: -7 }, // cloud already signed: keep it
  ];
  assert.ok('2026-08-10' < SIGNED_SIGNAL_SINCE);
  assert.deepEqual(signedUpgrades(local, cloud).map(x => x.id), ['new-signed']);
  assert.deepEqual(signedUpgrades(local, []), [], 'nothing in the cloud: the first insert pass carries them');
});

test('the signed-out save path is a device save, never a sign-in wall', () => {
  const src = fs.readFileSync(new URL('../account.tsx', import.meta.url), 'utf8');
  const toggle = src.slice(src.indexOf('const toggle = useCallback'), src.indexOf('const savedIds = useMemo'));
  assert.match(toggle, /if \(!supabase \|\| !user\) \{/, 'no auth OR signed out → the device list');
  assert.doesNotMatch(toggle, /setLoginOpen\(true\)/, 'the star never opens the sign-in sheet');
  // signed out, the effect reads the device list instead of blanking it
  assert.match(src, /if \(!user\) \{ setEntries\(readStored\(\)\); setSavedReady\(true\); return; \}/);
  // …and the one-time carry-over still lifts it into the account on sign-in,
  // clearing the device copy only after a clean upsert
  assert.match(src, /const local = readStored\(\);[\s\S]*?upsertSaved\(user\.id, local, \{ onConflict: 'user_id,lot_id', ignoreDuplicates: true \}\)[\s\S]*?if \(!error && !upgradeError && !extrasError\) writeStored\(\[\]\);/);
  // (Nov 29) a max and a cleared result set while signed out ride into the account before the device list is wiped
  assert.match(src, /update\(\{ max_usd: e\.maxUsd \}\)[\s\S]*?\.is\('max_usd', null\)/);
  assert.match(src, /update\(\{ result_dismissed: true \}\)\.eq\('user_id', user\.id\)\.eq\('lot_id', e\.id\)/);
});

test('local saved searches: toggle by query identity, carry only what the account lacks', () => {
  const q1 = { cat: 'tcg', sub: 'vintage' };
  const q2 = { text: 'jordan', minUsd: 1000 };
  let list = toggleLocalSearch([], 'Pokémon · Vintage', q1, '2026-10-11T00:00:00Z');
  list = toggleLocalSearch(list, 'Jordan', q2, '2026-10-11T00:00:00Z');
  assert.equal(list.length, 2);
  // same query, keys in another order → the same search (removed)
  list = toggleLocalSearch(list, 'again', { sub: 'vintage', cat: 'tcg' }, '2026-10-11T00:00:00Z');
  assert.deepEqual(list.map(s => s.name), ['Jordan']);
  const plan = localSearchPlan(
    [{ name: 'A', query: q1, savedAt: 'x' }, { name: 'B', query: q2, savedAt: 'x' }, { name: 'B2', query: { minUsd: 1000, text: 'jordan' }, savedAt: 'x' }],
    [{ cat: 'tcg', sub: 'vintage' }],
  );
  assert.deepEqual(plan.map(s => s.name), ['B'], 'already in the account → skipped; a duplicate on the device → once');
});

test('parseLocalSearches tolerates junk', () => {
  assert.deepEqual(parseLocalSearches(null), []);
  assert.deepEqual(parseLocalSearches('{"not":"a list"}'), []);
  assert.deepEqual(parseLocalSearches('[1, null, {"name":"x"}, {"name":"ok","query":{"cat":"tcg"},"savedAt":"t"}]'), [{ name: 'ok', query: { cat: 'tcg' }, savedAt: 't' }]);
});
