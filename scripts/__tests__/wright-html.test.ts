// The Wright group's rebuilt site (Nov 29 2026): item cards → the old feed's item objects → the existing row builders.
// The fixture is cut from a real /artists/george-nakashima/items page (svg and lazy-image attributes stripped).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseWrightItemsHtml, isWrightItemsHtml, lastItemsPage, saleDayOfHeading, knownIdsByUrl, keepKnownIds } from '../lib/houses/wright-html';
import { parseWrightAdvancedItem } from '../lib/houses/wright';
import { parseLamaItem } from '../lib/houses/lama';
import { assertInvariants } from '../../app/lib/validate';

const html = fs.readFileSync(path.join(__dirname, 'fixtures', 'wright-items.html'), 'utf8');

test('saleDayOfHeading: a day, a span of days, a span across months', () => {
  assert.equal(saleDayOfHeading('8 December 2026'), '2026-12-08');
  assert.equal(saleDayOfHeading('Design 8–9 December 2026'), '2026-12-08');
  assert.equal(saleDayOfHeading('30 November – 2 December 2026'), '2026-11-30');
  assert.equal(saleDayOfHeading('coming soon'), null);
});

test('items page: every card is read with its sale, its house and its price', (t) => {
  // The fixture was cut on Nov 29 2026 and holds a lot from the 8 Dec 2026 sale. Read it on the day it was cut,
  // or that lot stops being upcoming once the sale has passed and the test fails on the calendar alone.
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-29T12:00:00Z') });
  assert.equal(isWrightItemsHtml(html), true);
  assert.equal(isWrightItemsHtml('<div id="app" data-page="{}"></div>'), false);
  assert.equal(lastItemsPage(html), 10);
  const items = parseWrightItemsHtml(html, 'www.wright20.com');
  assert.equal(items.length, 5);
  for (const it of items) {
    assert.ok(it.id > 0 && it.name && it.lot_number, JSON.stringify(it));
    assert.match(it.alias, /^\/\/www\.(wright20|ragoarts|lamodern)\.com\/auctions\/\d{4}\/\d{2}\//);
    assert.match(String(it.session.start_date), /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(it.session.title.length > 2 && !/\d{4}/.test(it.session.title), `sale name "${it.session.title}"`);
    assert.ok(it.estimate_low! > 0 && it.estimate_high! >= it.estimate_low!);
  }
  const rows = items.map(it => parseWrightAdvancedItem(it, 'george-nakashima', { idKey: 'id' }));
  const lama = items.map(it => parseLamaItem(it, 'george-nakashima'));
  // the Wright crawler keeps Wright + Rago; LAMA's lot is the LAMA crawler's, and nobody's twice
  const kept = rows.filter(Boolean) as NonNullable<typeof rows[number]>[];
  const lamaKept = lama.filter(Boolean) as NonNullable<typeof lama[number]>[];
  assert.equal(kept.length + lamaKept.length, items.length);
  assert.equal(lamaKept.length, 1);
  assert.equal(lamaKept[0].auctionHouse, 'LAMA'); assert.match(lamaKept[0].id, /^lama-\d+$/); assert.match(String(lamaKept[0].url), /^https:\/\/www\.lamodern\.com\/auctions\//);
  const houses = kept.map(l => l.auctionHouse).sort();
  assert.ok(houses.includes('Wright') && houses.includes('Rago'), houses.join());
  const rago = kept.find(l => l.auctionHouse === 'Rago')!;
  assert.match(rago.id, /^rago-\d+$/); assert.match(String(rago.url), /^https:\/\/www\.ragoarts\.com\//); assert.equal(rago.status, 'sold'); assert.ok(rago.realizedUsd! > 0);
  const up = kept.find(l => l.status === 'upcoming')!;
  assert.equal(up.auctionHouse, 'Wright'); assert.equal(up.realizedUsd ?? null, null); assert.match(String(up.url), /^https:\/\/www\.wright20\.com\/auctions\/2026\/12\//);
  // a past lot with no printed result did not sell
  assert.ok([...kept, ...lamaKept].some(l => l.status === 'bought_in'));
});

test('identity: a lot whose URL the segment already holds keeps that id; a new lot takes its item id', () => {
  const items = parseWrightItemsHtml(html, 'www.wright20.com');
  const rows = items.map(it => parseWrightAdvancedItem(it, 'george-nakashima', { idKey: 'id' })).filter(Boolean) as NonNullable<ReturnType<typeof parseWrightAdvancedItem>>[];
  const [a, b] = rows;
  const before = b.id;
  const known = knownIdsByUrl([{ id: 'wright-295567~', url: String(a.url).replace('https://', 'http://') + '/' }, { id: 7, url: b.url }]);
  assert.equal(keepKnownIds(rows, known), 1);
  assert.equal(a.id, 'wright-295567~');
  assert.equal(b.id, before);
});

test('identity: a LAMA lot first minted under the Wright crawler keeps that id and still passes the id-prefix invariant', () => {
  const items = parseWrightItemsHtml(html, 'www.wright20.com');
  const lama = items.map(it => parseLamaItem(it, 'george-nakashima')).filter(Boolean) as NonNullable<ReturnType<typeof parseLamaItem>>[];
  assert.equal(lama.length, 1);
  keepKnownIds(lama, knownIdsByUrl([{ id: 'wright-420406', url: lama[0].url }]));
  assert.equal(lama[0].id, 'wright-420406');
  assert.equal(lama[0].auctionHouse, 'LAMA');
  const report = assertInvariants(lama);
  assert.deepEqual(report.fatal.filter(f => f.startsWith('[6]')), []);
});

test('a heading that is not a sale does not lend the previous sale to the cards under it', () => {
  const card = (html.match(/<div\s+class="___item"[\s\S]*?(?=<div\s+class="___item"|<h3[\s>]|$)/) || [''])[0];
  const page = `<h3><a href="/auctions/2026/12/design"><span class="date">8 December 2026</span>Design</a></h3>${card}<h3><a href="/private-sales">Private sales</a></h3>${card.replace(/artist-item-(\d+)/, 'artist-item-999999')}`;
  const got = parseWrightItemsHtml(page, 'www.wright20.com');
  assert.equal(got.length, 2);
  assert.equal(got[0].session.start_date, '2026-12-08');
  assert.equal(got[1].session.start_date, null);
});
