/**
 * Settled appraisals carried between builds (scripts/lib/settled-appraisal.ts).
 *
 * Run: RAY_SKIP_MAIN=1 node --import tsx --test scripts/__tests__/night-settled-carry.test.ts
 *
 * WHY (Nov 29 2026 audit): each build cleared every settled stamp and re-read
 * the scope newest sale first under a wall-clock budget. On a night the
 * budget hit (or the pass threw) the rows it did not reach shipped with NO
 * appraisal — last night's read of the same row, already in the corpus, was
 * thrown away — and the same oldest rows were the ones dropped every night.
 * Now: a row the pass does not reach keeps its last read (it names its own
 * day, `valueAsOf`, and the reader's page prints that day), and the pass
 * reads never-read rows first, then the stalest reads.
 */
import { test } from 'node:test';
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { snapshotSettled, settledOrder, carrySettled, loadSettledReads, saveSettledReads, mergeSettledReads, SETTLED_CARRY_DAYS } from '../lib/settled-appraisal';

const TODAY = '2026-11-29';
type R = Record<string, unknown> & { id: string };
const V = (usd: number) => ({ compValueUsd: usd, n: 4, poolIds: ['a', 'b'], signal: null, vsBid: null });
const sold = (id: string, o: Record<string, unknown> = {}): R => ({ id, status: 'sold', saleDate: '2025-06-01', realizedUsd: 1000, titleTokens: ['x'], ...o });

test('snapshotSettled: last night\'s settled reads, valued and abstained; a live lot\'s value is not a settled read', () => {
  const rows = [
    sold('valued', { value: V(1200), valueAsOf: '2026-11-28', settledReadOn: '2026-11-28' }),
    sold('legacy', { value: V(900), valueAsOf: '2026-11-27' }),               // stamped before the read day was kept
    sold('abstained', { value: null, abstain: 'pool<3', settledReadOn: '2026-11-28' }),
    sold('never'),
    { id: 'live', status: 'upcoming', value: V(5000) },
    sold('soldTonight', { value: { ...V(700), signal: 'below' } }),          // a live stamp on a lot that has since sold: no valueAsOf
  ];
  const snap = snapshotSettled(rows as never);
  assert.deepEqual(Array.from(snap.keys()).sort(), ['abstained', 'legacy', 'valued']);
  assert.equal(snap.get('valued')!.readOn, '2026-11-28');
  assert.equal(snap.get('legacy')!.readOn, '2026-11-27');
  assert.equal(snap.get('abstained')!.value, null);
  assert.equal(snap.get('abstained')!.abstain, 'pool<3');
});

test('settledOrder: never-read rows first (newest sale first), then the stalest read first', () => {
  const targets = [
    sold('new-sale', { saleDate: '2026-11-27' }),
    sold('read-yesterday', { saleDate: '2026-11-01' }),
    sold('read-last-week-newer-sale', { saleDate: '2025-09-01' }),
    sold('read-last-week', { saleDate: '2025-03-01' }),
    sold('never-old', { saleDate: '2025-01-01' }),
  ]; // as settledTargets hands them over: newest sale first
  const prior = new Map([
    ['read-yesterday', { value: V(1), valueAsOf: '2026-11-28', readOn: '2026-11-28' }],
    ['read-last-week', { value: V(1), valueAsOf: '2026-11-22', readOn: '2026-11-22' }],
    ['read-last-week-newer-sale', { value: null, abstain: 'pool<3', readOn: '2026-11-22' }],
  ]);
  assert.deepEqual(settledOrder(targets as never, prior as never).map(r => r.id),
    ['new-sale', 'never-old', 'read-last-week-newer-sale', 'read-last-week', 'read-yesterday']);
  // with nothing to go on the order is the input order (settledTargets' newest sale first)
  assert.deepEqual(settledOrder(targets as never, new Map()).map(r => r.id), targets.map(r => r.id));
});

test('a nightly budget that reads half the scope reaches every row within two nights', () => {
  const rows = Array.from({ length: 10 }, (_, i) => sold(`r${i}`, { saleDate: `2026-10-${String(28 - i).padStart(2, '0')}` }));
  const night = (day: string) => {
    const prior = snapshotSettled(rows as never);
    for (const r of rows) { r.value = undefined; r.valueAsOf = undefined; r.abstain = undefined; r.settledReadOn = undefined; }
    const order = settledOrder(rows as never, prior);
    for (const r of order.slice(0, 5) as R[]) { r.value = V(1); r.valueAsOf = day; r.settledReadOn = day; }
    for (const r of order.slice(5) as R[]) carrySettled(r as never, prior.get(r.id), day);
  };
  night('2026-11-28'); night('2026-11-29');
  assert.equal(rows.filter(r => r.value).length, 10);
  assert.deepEqual(Array.from(new Set(rows.map(r => r.valueAsOf))).sort(), ['2026-11-28', '2026-11-29']);
  night('2026-11-30');
  assert.equal(rows.filter(r => r.value).length, 10);
  assert.equal(rows.filter(r => r.valueAsOf === '2026-11-28').length, 0); // the stalest reads were the ones refreshed
});

test('carrySettled: an unreached row keeps its last read and the day it was made', () => {
  const v = V(1200);
  const row = sold('a', { value: undefined });
  assert.equal(carrySettled(row as never, { value: v, valueAsOf: '2026-11-28', readOn: '2026-11-28' } as never, TODAY), true);
  assert.equal(row.value, v);
  assert.equal(row.valueAsOf, '2026-11-28');
  assert.equal(row.settledReadOn, '2026-11-28');
  const ab = sold('b', { value: undefined });
  assert.equal(carrySettled(ab as never, { value: null, abstain: 'pool<3', readOn: '2026-11-28' } as never, TODAY), true);
  assert.equal(ab.value, null);
  assert.equal(ab.abstain, 'pool<3');
  assert.equal(ab.valueAsOf, undefined);
});

test('carrySettled never overrides tonight\'s read, never revives a row that is no longer a sale, and lets an old read lapse', () => {
  const prior = { value: V(1200), valueAsOf: '2026-11-28', readOn: '2026-11-28' };
  const readTonight = sold('a', { value: V(1500), valueAsOf: TODAY });
  assert.equal(carrySettled(readTonight as never, prior as never, TODAY), false);
  assert.equal((readTonight.value as { compValueUsd: number }).compValueUsd, 1500);
  const abstainedTonight = sold('b', { value: null, abstain: 'flag:purity' });
  assert.equal(carrySettled(abstainedTonight as never, prior as never, TODAY), false);
  assert.equal(abstainedTonight.value, null);
  const unsold = sold('c', { status: 'bought_in', realizedUsd: null, value: undefined });
  assert.equal(carrySettled(unsold as never, prior as never, TODAY), false);
  assert.equal(unsold.value, undefined);
  const lapsed = sold('d', { value: undefined });
  const old = new Date(Date.parse(TODAY) - (SETTLED_CARRY_DAYS + 1) * 864e5).toISOString().slice(0, 10);
  assert.equal(carrySettled(lapsed as never, { value: V(1), valueAsOf: old, readOn: old } as never, TODAY), false);
  const edge = new Date(Date.parse(TODAY) - SETTLED_CARRY_DAYS * 864e5).toISOString().slice(0, 10);
  assert.equal(carrySettled(sold('e', { value: undefined }) as never, { value: V(1), valueAsOf: edge, readOn: edge } as never, TODAY), true);
  assert.equal(carrySettled(sold('f', { value: undefined }) as never, undefined, TODAY), false);
});

test('the reads survive a corpus rebuilt from segments: a quarter-scope budget covers every row in four nights', () => {
  // (Dec 29 2026) the segments never carry a stamp, so every night kept 0 reads
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'settled-reads-'));
  const file = path.join(dir, 'settled-reads.json.gz');
  const covered: number[] = [];
  let rows: R[] = [];
  for (const day of ['2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29']) {
    rows = Array.from({ length: 12 }, (_, i) => sold(`r${i}`));   // rebuilt: no stamps at all
    const prior = mergeSettledReads(snapshotSettled(rows as never), loadSettledReads(file));
    const order = settledOrder(rows as never, prior) as unknown as R[];
    order.slice(0, 3).forEach((r, i) => { r.settledReadOn = day; if (i) { r.value = V(100 + i); r.valueAsOf = day; } else { r.value = null; r.abstain = 'pool<3'; } });
    for (const r of order.slice(3)) carrySettled(r as never, prior.get(r.id), day);
    covered.push(saveSettledReads(rows as never, file));
  }
  assert.deepEqual(covered, [3, 6, 9, 12]);
  assert.equal(rows.filter(r => r.value).length, 8);
  assert.equal(rows.filter(r => r.value === null && r.abstain === 'pool<3').length, 4);
  assert.deepEqual(rows.find(r => r.valueAsOf === '2026-11-26')!.value, V(101)); // the value and its own day, unchanged
  fs.rmSync(dir, { recursive: true, force: true });
});

test('loadSettledReads: no file is a first night, a corrupt one throws; mergeSettledReads keeps the later read', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'settled-reads-'));
  const file = path.join(dir, 'x.json.gz');
  assert.equal(loadSettledReads(file).size, 0);
  fs.writeFileSync(file, 'not gzip');
  assert.throws(() => loadSettledReads(file));
  fs.rmSync(dir, { recursive: true, force: true });
  const m = mergeSettledReads(
    new Map([['a', { value: null, readOn: '2026-11-28' }], ['b', { value: null, readOn: '2026-11-20' }]]),
    new Map([['a', { value: null, readOn: '2026-11-27' }], ['b', { value: null, readOn: '2026-11-21' }], ['c', { value: null, readOn: '2026-11-01' }]]));
  assert.deepEqual(Array.from(m, ([k, r]) => [k, r.readOn]), [['a', '2026-11-28'], ['b', '2026-11-21'], ['c', '2026-11-01']]);
});
