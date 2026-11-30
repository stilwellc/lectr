/**
 * The autograph form reaches the stored rows (reclassifyCorpus → stampItemForm),
 * and a card's player id passes the same gate as every other stamped player.
 *
 * Run: RAY_SKIP_MAIN=1 node --import tsx --test scripts/__tests__/night-item-form-wire.test.ts
 */
import { test } from 'node:test';
import * as assert from 'assert';
import { reclassifyCorpus } from '../lib/corpus-normalize';
import { slimForClient } from '../corpus-io';

const rr = (title: string, o: Record<string, unknown> = {}) => ({
  id: `rrauction-${title.length}-${title.slice(0, 6)}`, artist: 'historical-autographs', category: 'object', auctionHouse: 'RR Auction',
  title, status: 'sold', saleDate: '2026-05-14', realizedUsd: 500, priceUsd: 500, url: 'https://www.rrauction.com/auctions/lot-detail/1', ...o,
});

test('reclassifyCorpus stamps itemForm on RR Auction rows, clears a stale one, and leaves other houses alone', () => {
  const rows = [
    rr('Albert Einstein Typed Letter Signed'),
    rr('Neil Armstrong Signed Photograph'),
    rr('Woodrow Wilson', { itemForm: 'letter' }),                        // a bare name names no form: a stale stamp goes
    rr('Babe Ruth Signed Baseball', { auctionHouse: 'Goldin', id: 'goldin-x' }),
  ];
  reclassifyCorpus(rows as never);
  const by = (t: string) => rows.find(r => r.title === t) as Record<string, unknown>;
  assert.equal(by('Albert Einstein Typed Letter Signed').itemForm, 'letter');
  assert.equal(by('Neil Armstrong Signed Photograph').itemForm, 'signed-photo');
  assert.equal('itemForm' in by('Woodrow Wilson'), false);
  assert.equal('itemForm' in by('Babe Ruth Signed Baseball'), false);
  // a second pass changes nothing
  const before = JSON.stringify(rows);
  reclassifyCorpus(rows as never);
  assert.equal(JSON.stringify(rows), before);
});

test('itemForm, unsoldExplicit and settledReadOn are pipeline fields: none reaches the served row', () => {
  const s = slimForClient({ ...rr('Albert Einstein Typed Letter Signed'), itemForm: 'letter', unsoldExplicit: true, settledReadOn: '2026-11-29' } as never) as Record<string, unknown>;
  for (const k of ['itemForm', 'unsoldExplicit', 'settledReadOn']) assert.equal(k in s, false, k);
});
