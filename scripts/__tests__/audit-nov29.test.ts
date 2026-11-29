// Nov 29 2026 audit: the pure pieces of the crawler and paper fixes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newYorkOffset } from '../lib/sale-day';
import { soldTodo, WALL_RUN } from '../lib/bidsquare';
import { editionDayOf, MAX_BOOK_AGE_H, SEND_HOUR } from '../lib/daily-desk';

test('newYorkOffset: standard time in December, daylight time in July, and the right side of both changeovers', () => {
  assert.equal(newYorkOffset('2026-12-12', 21), '-05:00'); // the Love of the Game close that was stamped -04:00
  assert.equal(newYorkOffset('2026-07-04', 21), '-04:00');
  assert.equal(newYorkOffset('2026-03-07', 20), '-05:00'); // the day before clocks go forward (Mar 8 2026)
  assert.equal(newYorkOffset('2026-03-09', 20), '-04:00');
  assert.equal(newYorkOffset('2026-10-31', 20), '-04:00'); // the day before clocks go back (Nov 1 2026)
  assert.equal(newYorkOffset('2026-11-02', 20), '-05:00');
});

test('soldTodo: lots the segment already holds as sold are not asked for again; the cap applies to what is left', () => {
  const url = (n: number) => `https://x.example/auctions/house/lot-title-${n}`;
  const urls = [1, 2, 3, 4, 5].map(url);
  const ids = urls.map(u => u.match(/(\d+)$/)![1]);
  const all = soldTodo(urls, 'scp', new Set(), 10);
  assert.equal(all.todo.length, 5); assert.equal(all.known, 0); assert.equal(all.capped, false);
  const some = soldTodo(urls, 'scp', new Set([`scp-${ids[0]}`, `scp-${ids[1]}`]), 2);
  assert.deepEqual(some.todo, [url(3), url(4)]); assert.equal(some.known, 2); assert.equal(some.capped, true);
  assert.ok(WALL_RUN >= 5 && WALL_RUN <= 30);
});

test('editionDayOf: a run past midnight New York still belongs to the edition it was meant to send', () => {
  const tz = 'America/New_York';
  assert.equal(SEND_HOUR, 7);
  // 7:00 AM EST on Nov 29 = 12:00 UTC: today's edition opens
  assert.equal(editionDayOf(Date.parse('2026-11-29T12:00:00Z'), tz), '2026-11-29');
  // 6:59 AM: still yesterday's edition (sent already, so nothing goes early)
  assert.equal(editionDayOf(Date.parse('2026-11-29T11:59:00Z'), tz), '2026-11-28');
  // GitHub fires the 11:17 UTC cron 18 h late: 12:30 AM New York on the 30th is still the 29th's paper
  assert.equal(editionDayOf(Date.parse('2026-11-30T05:30:00Z'), tz), '2026-11-29');
  // summer: 7 AM EDT = 11:00 UTC
  assert.equal(editionDayOf(Date.parse('2026-07-04T11:00:00Z'), tz), '2026-07-04');
  assert.equal(editionDayOf(Date.parse('2026-07-04T10:59:00Z'), tz), '2026-07-03');
  assert.ok(MAX_BOOK_AGE_H >= 30);
});

import { formatPrice } from '../../app/utils';
import { fmtUsd } from '../../app/lib/fmt-usd';
test('prices: one decimal under $10K, and a thousand thousands is a million', () => {
  // the public record printed a $2,416 call against a $1,623 hammer as "$2K" and "$2K"
  assert.equal(formatPrice(2416), '$2.4K'); assert.equal(formatPrice(1623), '$1.6K');
  assert.equal(formatPrice(1499), '$1.5K'); assert.equal(formatPrice(3000), '$3K');
  assert.equal(formatPrice(18_400), '$18K'); assert.equal(formatPrice(850), '$850');
  assert.equal(formatPrice(999_700), '$1.00M'); assert.equal(fmtUsd(999_700), '$1.00M');
  assert.equal(formatPrice(6548), fmtUsd(6548));
});

import { routeRRLot } from '../rr-auction';
import { generalistNotATrophy, DROP } from '../lib/classify';
test('filing: a saxophonist named Alto is not a Xerox Alto; a gold snuff-box is not a sporting trophy', () => {
  assert.notEqual(routeRRLot("Bob Seger: Alto Reed's Stage-Used Takamine Electric-Acoustic Guitar"), 'science-tech');
  assert.equal(routeRRLot('Xerox Alto II Workstation'), 'science-tech');
  const T = (title: string, saleName = '', house = "Christie's") => generalistNotATrophy({ artist: 'trophies-awards', auctionHouse: house, title, saleName } as never);
  assert.equal(T('A LOUIS XV THREE-COLOUR GOLD AND ENAMEL SNUFF-BOX MARK OF JEAN-MARIE TIRON (TIRON DE NANTEUIL), PARIS, 1766', 'The Blaquier Arrieta Collection Part I Masterpieces'), DROP);
  // real awards at a generalist house stay
  assert.equal(T('A 1966 World Cup winner\'s medal', 'Sporting Memorabilia'), null);
  assert.equal(T('The Wimbledon Championships silver-gilt trophy cup, 1936'), null);
});
