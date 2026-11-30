/**
 * scripts/reconcile-lots-db.ts — the pure decision behind settling the rows of
 * the Supabase `lots` table that still say 'upcoming' after the lot left the
 * live book — and scripts/sync-lots-db.ts settleStale, the nightly use of it.
 * No network: every function here is pure.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  planReconcile, applyChange, refusalFor, countByReason, settledStatusOf, lookupsFromCorpus, writeChanges,
  type DbRow, type Lookups, type Outcome, type Change,
} from '../reconcile-lots-db';
import { settleStale, ORPHAN_CAP } from '../sync-lots-db';
import { isServedUpcoming } from '../corpus-io';

const NOW = new Date('2026-11-29T12:00:00Z');
const OLD = '2026-11-01T06:00:00Z', FRESH = '2026-11-29T06:00:00Z';
const row = (id: string, sale_date: string | null, over: Partial<DbRow> = {}): DbRow => ({ id, status: 'upcoming', sale_date, results_pending: false, updated_at: OLD, ...over });

const fixture = (): { rows: DbRow[]; lk: Lookups } => {
  const rows: DbRow[] = [
    row('live-1', '2026-12-05', { updated_at: FRESH }),
    row('sold-1', '2026-11-10'),
    row('bi-1', '2026-11-10'),
    row('wd-1', '2026-11-10'),
    row('unk-1', '2026-11-10'),
    row('await-1', '2026-11-28'),                        // closed yesterday, corpus still upcoming
    row('await-2', '2026-11-28', { results_pending: true }),
    row('late-1', '2026-11-12'),                         // corpus still upcoming, grace long gone
    row('christies-auc-700001', '2026-11-10'),           // alias of a sold canonical
    row('christies-auc-700002', '2026-12-05'),           // alias of a live canonical
    row('christies-auc-700003', '2026-11-10'),           // alias whose canonical nobody knows
    row('relist-1', '2026-11-10'),                       // sold under the re-keyed '~' id
    row('relist-2~', '2026-12-05'),                      // live under the un-tilded id
    row('orphan-past', '2026-11-10'),
    row('orphan-grace', '2026-11-27', { updated_at: FRESH }),
    row('orphan-future-old', '2026-12-20'),
    row('orphan-future-new', '2026-12-20', { updated_at: FRESH }),
    row('orphan-undated-old', null),
    row('orphan-undated-new', null, { updated_at: FRESH }),
    row('already-sold', '2026-11-10', { status: 'sold' }), // not upcoming: never considered
  ];
  const outcomes = new Map<string, Outcome>([
    ['sold-1', { status: 'sold', priceUsd: 1220, saleDate: '2026-11-11' }],
    ['bi-1', { status: 'bought_in', saleDate: '2026-11-10' }],
    ['wd-1', { status: 'withdrawn' }],
    ['unk-1', { status: 'unknown-result' }],
    ['await-1', { status: 'upcoming', saleDate: '2026-11-28' }],
    ['await-2', { status: 'upcoming', saleDate: '2026-11-28' }],
    ['late-1', { status: 'upcoming', saleDate: '2026-11-12' }],
    ['christies-700001', { status: 'sold', priceUsd: 5000, saleDate: '2026-11-10' }],
    ['relist-1~', { status: 'sold', priceUsd: 900, saleDate: '2026-11-10' }],
  ]);
  const lk: Lookups = {
    bookIds: new Set(['live-1', 'christies-700002', 'relist-2']),
    outcomes,
    aliases: { 'christies-auc-700001': 'christies-700001', 'christies-auc-700002': 'christies-700002', 'christies-auc-700003': 'christies-700003' },
  };
  return { rows, lk };
};

/** the table after a plan is written (what writeChanges does, in memory) */
const applied = (rows: DbRow[], changes: Change[]): DbRow[] => {
  const by = new Map(changes.map(c => [c.id, c]));
  return rows.filter(r => by.get(r.id)?.action !== 'delete').map(r => {
    const c = by.get(r.id);
    return c ? applyChange({ ...r, data: { id: r.id, status: r.status } }, c, NOW.toISOString()) as DbRow : r;
  });
};

test('planReconcile: every stuck row gets one change with a reason; live and in-grace rows are kept', () => {
  const { rows, lk } = fixture();
  const plan = planReconcile(rows, lk, NOW);
  const by = Object.fromEntries(plan.changes.map(c => [c.id, c]));
  assert.equal(plan.considered, 19, 'the non-upcoming row is not considered');

  assert.deepEqual(by['sold-1'], { id: 'sold-1', action: 'update', reason: 'sold', set: { status: 'sold', results_pending: false, price_usd: 1220, sale_date: '2026-11-11' }, lot: undefined });
  assert.equal(by['bi-1'].reason, 'bought-in');
  assert.deepEqual(by['bi-1'].set, { status: 'bought_in', results_pending: false });
  assert.equal(by['wd-1'].set!.status, 'withdrawn');
  assert.equal(by['unk-1'].set!.status, 'unknown-result');

  assert.equal(by['await-1'].reason, 'closed-awaiting-result');
  assert.deepEqual(by['await-1'].set, { status: 'upcoming', results_pending: true });
  assert.equal(by['await-2'], undefined, 'already marked results-pending: nothing to do');
  assert.equal(by['late-1'].reason, 'closed-no-result');
  assert.equal(by['late-1'].set!.status, 'unknown-result');

  assert.deepEqual(by['christies-auc-700001'], { id: 'christies-auc-700001', action: 'delete', reason: 'alias-twin', via: 'christies-700001' });
  assert.equal(by['christies-auc-700002'].action, 'delete', 'the stale live twin of a live canonical row');
  assert.equal(by['christies-auc-700003'].reason, 'left-book-no-result', 'an alias whose canonical nobody knows is just an orphan — never deleted');
  assert.equal(by['christies-auc-700003'].action, 'update');

  assert.equal(by['relist-1'].reason, 'sold');
  assert.equal(by['relist-1'].via, 'relist-1~');
  assert.equal(by['relist-1'].set!.price_usd, 900);
  assert.equal(by['relist-2~'], undefined, 'live under its other id');

  assert.equal(by['orphan-past'].reason, 'left-book-no-result');
  assert.equal(by['orphan-grace'], undefined);
  assert.equal(by['orphan-future-old'].reason, 'vanished-before-sale');
  assert.equal(by['orphan-future-new'], undefined, 'one missed crawl is not a result');
  assert.equal(by['orphan-undated-old'].reason, 'undated-stale');
  assert.equal(by['orphan-undated-new'], undefined);
  assert.equal(by['live-1'], undefined);
  assert.equal(by['already-sold'], undefined);

  assert.deepEqual(plan.kept, { 'in-book': 1, 'awaiting-result': 1, 'in-book-rekeyed': 1, 'within-grace': 1, 'future-sale-recently-seen': 1, 'undated-recently-seen': 1 });
  assert.equal(plan.changes.length + Object.values(plan.kept).reduce((a, b) => a + b, 0), plan.considered, 'every considered row is either changed or kept');
  assert.deepEqual(countByReason(plan.changes), {
    sold: 2, 'bought-in': 1, withdrawn: 1, 'unknown-result': 1, 'closed-awaiting-result': 1, 'closed-no-result': 1,
    'alias-twin': 2, 'left-book-no-result': 2, 'vanished-before-sale': 1, 'undated-stale': 1,
  });
  for (const c of plan.changes) if (c.set && c.reason !== 'closed-awaiting-result') assert.notEqual(c.set.status, 'upcoming', `${c.id} must not stay upcoming`);
});

test('planReconcile is idempotent: applying the plan and planning again changes nothing', () => {
  const { rows, lk } = fixture();
  const first = planReconcile(rows, lk, NOW);
  assert.ok(first.changes.length > 0);
  const after = applied(rows, first.changes);
  const second = planReconcile(after, lk, NOW);
  assert.deepEqual(second.changes, []);
  // and a third pass a day later only moves what a day legitimately moves
  const third = planReconcile(applied(after, second.changes), lk, NOW);
  assert.deepEqual(third.changes, []);
  // the same input twice gives the same plan (no hidden state)
  assert.deepEqual(planReconcile(rows, lk, NOW), first);
});

test('applyChange: status, price and date reach both the columns and the data the lot page renders; the live flag goes', () => {
  const full = {
    id: 'sold-1', artist: 'a', title: 't', house: 'h', status: 'upcoming', sale_date: '2026-11-10', price_usd: null, results_pending: true,
    signal_label: 'Under', signal_pct: 70, value: { x: 1 }, updated_at: OLD,
    data: { id: 'sold-1', status: 'upcoming', title: 't', resultsPending: true, estimateLow: 100 },
  };
  const out = applyChange(full, { id: 'sold-1', action: 'update', reason: 'sold', set: { status: 'sold', results_pending: false, price_usd: 1220, sale_date: '2026-11-11' } }, NOW.toISOString());
  assert.equal(out.status, 'sold');
  assert.equal(out.price_usd, 1220);
  assert.equal(out.sale_date, '2026-11-11');
  assert.equal(out.results_pending, false);
  assert.equal(out.value, null);
  assert.equal(out.signal_label, null);
  assert.equal(out.artist, 'a', 'identity columns ride along (NOT NULL checks on the proposed row)');
  assert.deepEqual(out.data, { id: 'sold-1', status: 'sold', title: 't', estimateLow: 100, priceUsd: 1220, saleDate: '2026-11-11' });
  assert.equal(full.data.status, 'upcoming', 'the input row is not mutated');

  // a status-only change keeps the row's own price and date
  const unk = applyChange(full, { id: 'sold-1', action: 'update', reason: 'left-book-no-result', set: { status: 'unknown-result', results_pending: false } }, NOW.toISOString());
  assert.equal(unk.sale_date, '2026-11-10');
  assert.equal((unk.data as { status: string }).status, 'unknown-result');
  // a corpus row, when the caller has one, rebuilds the data column
  const rebuilt = applyChange(full, { id: 'sold-1', action: 'update', reason: 'sold', set: { status: 'sold', results_pending: false }, lot: { id: 'sold-1', status: 'sold', title: 'T2', secret: 1 } }, NOW.toISOString(), l => ({ id: l.id, title: l.title, status: l.status }));
  assert.deepEqual(rebuilt.data, { id: 'sold-1', title: 'T2', status: 'sold' });
});

test('refusalFor: a change set over the sanity fraction, an empty book, or a book the table does not hold is refused', () => {
  const { rows, lk } = fixture();
  const plan = planReconcile(rows, lk, NOW);
  assert.equal(refusalFor(plan, 1), null, 'a small plan is under the floor');
  assert.match(refusalFor(plan, 0)!, /book is empty/);
  assert.match(refusalFor(plan, 10)!, /disagree/, '1 of 10 book ids in the table');
  const many: DbRow[] = Array.from({ length: 100 }, (_, i) => row(`live-${i}`, '2026-12-05', { updated_at: FRESH }));
  const book = new Set(many.map(r => r.id));
  const stuck = (n: number) => Array.from({ length: n }, (_, i) => row(`gone-${i}`, '2026-10-01'));
  const lk2: Lookups = { bookIds: book, outcomes: new Map(), aliases: {} };
  assert.equal(refusalFor(planReconcile([...many, ...stuck(60)], lk2, NOW), book.size), null, '60 of 160 = 37.5%');
  assert.match(refusalFor(planReconcile([...many, ...stuck(150)], lk2, NOW), book.size)!, /60\.0% of the 250 upcoming rows/);
  assert.equal(refusalFor(planReconcile([...many, ...stuck(150)], lk2, NOW), book.size, { maxFraction: 0.7 }), null);
});

test('settledStatusOf: a closed lot waits 3 days for its result, then is unknown — never a bare upcoming', () => {
  assert.deepEqual(settledStatusOf({ status: 'sold' }, NOW), { status: 'sold', resultsPending: false, reason: 'sold' });
  assert.deepEqual(settledStatusOf({ status: 'upcoming', saleDate: '2026-11-27' }, NOW), { status: 'upcoming', resultsPending: true, reason: 'closed-awaiting-result' });
  assert.equal(settledStatusOf({ status: 'upcoming', saleDate: '2026-11-25' }, NOW).status, 'unknown-result');
  assert.equal(settledStatusOf({ status: 'upcoming', saleDate: '2026-11-20', saleDateTime: '2026-11-28T20:00:00Z' }, NOW).status, 'upcoming', 'the later of the two close stamps, as normalize reads it');
  assert.equal(settledStatusOf({ status: 'upcoming' }, NOW).status, 'unknown-result', 'no close day: normalize never demotes it, so the table must');
  assert.equal(settledStatusOf({ status: 'upcoming', saleDate: 'TBD' }, NOW).status, 'unknown-result');
});

test('sync settleStale: no stale row is written back as a bare upcoming, and rows the corpus lost are settled (the stuck-row cause)', () => {
  const lot = (id: string, status: string, saleDate: string | null, over: Record<string, unknown> = {}) =>
    ({ id, status, saleDate, artist: 'andy-warhol', title: `T ${id}`, auctionHouse: 'Bonhams', url: `u/${id}`, ...over });
  const lots = [
    lot('live-1', 'upcoming', '2026-12-05'),
    lot('sold-1', 'sold', '2026-11-11', { priceUsd: 1220, value: { signal: { label: 'Under', beatRatePct: 70 } } }),
    lot('await-1', 'upcoming', '2026-11-28'),
    lot('nodate-1', 'upcoming', null),                 // normalize's demotion skips it: was 'upcoming' forever
    lot('late-1', 'upcoming', '2026-11-12'),
    lot('christies-700001', 'sold', '2026-11-10', { priceUsd: 5000, auctionHouse: "Christie's", idAliases: ['christies-auc-700001'] }),
    lot('relist-1~', 'sold', '2026-11-10', { priceUsd: 900 }),
  ];
  const stale: DbRow[] = [
    row('sold-1', '2026-11-10'), row('await-1', '2026-11-28', { results_pending: true }), row('nodate-1', '2026-11-05'), row('late-1', '2026-11-12'),
    row('christies-auc-700001', '2026-11-10'), row('relist-1', '2026-11-10'),
    row('gone-1', '2026-11-10'), row('gone-2', '2026-12-20', { updated_at: FRESH }),
  ];
  assert.equal(isServedUpcoming(lots[0], NOW), true);
  const out = settleStale(stale, lots, NOW);
  const by = Object.fromEntries(out.settled.map(r => [String(r.id), r]));

  assert.equal(by['sold-1'].status, 'sold');
  assert.equal(by['sold-1'].price_usd, 1220);
  assert.equal(by['sold-1'].sale_date, '2026-11-11');
  assert.equal(by['sold-1'].value, null);
  assert.equal(by['sold-1'].signal_label, null);
  assert.equal(by['sold-1'].artist, 'andy-warhol', 'identity columns present (23502)');
  assert.equal((by['sold-1'].data as { status: string }).status, 'sold');

  assert.equal(by['await-1'].status, 'upcoming', 'inside the grace: still refreshed every night');
  assert.equal(by['await-1'].results_pending, true);
  assert.equal((by['await-1'].data as { resultsPending?: boolean }).resultsPending, true);

  for (const id of ['nodate-1', 'late-1']) {
    assert.equal(by[id].status, 'unknown-result', id);
    assert.equal(by[id].results_pending, false);
    assert.equal((by[id].data as { status: string }).status, 'unknown-result');
  }
  assert.equal(by['relist-1'].status, 'sold', 'settled under the row id from the re-keyed lot');
  assert.equal(by['relist-1'].id, 'relist-1');

  assert.deepEqual(out.twins, ['christies-auc-700001']);
  assert.deepEqual(out.orphans.map(c => [c.id, c.reason, c.set!.status]), [['gone-1', 'left-book-no-result', 'unknown-result']]);
  assert.deepEqual(out.kept, { 'future-sale-recently-seen': 1 });

  // the only rows that may still say upcoming afterwards are inside a grace window
  const still = out.settled.filter(r => r.status === 'upcoming').map(r => r.id);
  assert.deepEqual(still, ['await-1']);

  // second night, same corpus: the settled rows are no longer 'upcoming', so the stale query returns only await-1 and gone-2
  const night2 = settleStale([row('await-1', '2026-11-28', { results_pending: true }), row('gone-2', '2026-12-20', { updated_at: FRESH })], lots, NOW);
  assert.deepEqual(night2.settled.map(r => [r.id, r.status]), [['await-1', 'upcoming']]);
  assert.deepEqual(night2.orphans, []);
  assert.deepEqual(night2.twins, []);

  assert.equal(ORPHAN_CAP(12_858), 1286);
  assert.equal(ORPHAN_CAP(300), 200);
});

test('lookupsFromCorpus: an id the corpus still carries as its own row is not treated as an alias', () => {
  const lk = lookupsFromCorpus([
    { id: 'a', status: 'upcoming', saleDate: '2026-12-01', idAliases: ['a-old'] },
    { id: 'b', status: 'sold', priceUsd: 5 },
    { id: 'c', status: 'sold' },
  ], l => l.status === 'upcoming', { 'b': 'c', 'z-old': 'z' });
  assert.deepEqual(Array.from(lk.bookIds), ['a']);
  assert.deepEqual(Array.from(lk.outcomes.keys()), ['b', 'c']);
  assert.deepEqual(lk.aliases, { 'a-old': 'a', 'z-old': 'z' });
});

test('writeChanges: batched, only rows that still say upcoming are written, alias twins are deleted', async () => {
  const table = new Map<string, Record<string, unknown>>();
  for (let i = 0; i < 7; i++) table.set(`r${i}`, { id: `r${i}`, status: i === 3 ? 'sold' : 'upcoming', title: 't', data: { status: 'upcoming' } });
  table.set('twin', { id: 'twin', status: 'upcoming' });
  const calls: string[] = [];
  const idsIn = (p: string) => decodeURIComponent(/id=in\.\(([^)]*)\)/.exec(p)![1]).split(',').map(s => s.replace(/"/g, ''));
  const rest = async (p: string, init: RequestInit = {}): Promise<Response> => {
    const m = init.method || 'GET';
    calls.push(`${m} ${p.split('?')[0]}`);
    if (m === 'GET') return new Response(JSON.stringify(idsIn(p).map(i => table.get(i)).filter(r => r && r.status === 'upcoming')));
    if (m === 'POST') { for (const r of JSON.parse(String(init.body))) table.set(r.id, r); return new Response(null, { status: 201 }); }
    let n = 0;
    for (const i of idsIn(p)) if (table.get(i)?.status === 'upcoming') { table.delete(i); n++; }
    return new Response(null, { status: 200, headers: { 'content-range': `*/${n}` } });
  };
  const changes: Change[] = [
    ...Array.from({ length: 7 }, (_, i) => ({ id: `r${i}`, action: 'update' as const, reason: 'left-book-no-result' as const, set: { status: 'unknown-result', results_pending: false } })),
    { id: 'twin', action: 'delete', reason: 'alias-twin' },
  ];
  const done = await writeChanges(changes, rest, NOW.toISOString(), { batch: 3 });
  assert.deepEqual(done, { updated: 6, deleted: 1, skipped: 1 });
  assert.equal(calls.filter(c => c.startsWith('POST')).length, 3, '7 rows in batches of 3');
  assert.equal(table.get('r3')!.status, 'sold', 'a row another writer settled is left alone');
  assert.equal(table.get('r0')!.status, 'unknown-result');
  assert.equal(table.get('r0')!.title, 't');
  assert.equal(table.has('twin'), false);
  // a second write of the same plan finds nothing left to do
  assert.deepEqual(await writeChanges(changes, rest, NOW.toISOString(), { batch: 3 }), { updated: 0, deleted: 0, skipped: 7 });
});
