import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trailPosition } from '../lot-trail';

test('trailPosition: the place, the neighbours and the way back', () => {
  const t = { ids: ['a', 'b', 'c'], label: 'The value desk', href: '/value' };
  assert.deepEqual(trailPosition('b', t), { label: 'The value desk', href: '/value', index: 2, total: 3, prevId: 'a', nextId: 'c' });
  assert.equal(trailPosition('a', t)?.prevId, null);
  assert.equal(trailPosition('c', t)?.nextId, null);
});

test('trailPosition: no trail, or a lot not on it, shows nothing', () => {
  assert.equal(trailPosition('x', { ids: ['a', 'b'], label: 'l', href: '/' }), null);
  assert.equal(trailPosition('a', null), null);
});
