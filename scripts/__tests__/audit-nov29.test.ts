// Nov 29 2026 audit: the pure pieces of the crawler and paper fixes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newYorkOffset } from '../lib/sale-day';
import { soldTodo, WALL_RUN } from '../lib/bidsquare';
import { editionDayOf, editionOf, MAX_BOOK_AGE_H, SEND_HOUR } from '../lib/daily-desk';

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
  // 6:59 AM: today's paper, and an automated run HOLDS (the winter-early cron line must not mail anyone)
  assert.deepEqual(editionOf(Date.parse('2026-11-29T11:59:00Z'), tz), { day: '2026-11-29', send: false });
  assert.deepEqual(editionOf(Date.parse('2026-12-01T11:02:00Z'), tz), { day: '2026-12-01', send: false });   // the Worker's 11:02 UTC line, 6:02 AM EST
  assert.deepEqual(editionOf(Date.parse('2026-12-01T12:02:00Z'), tz), { day: '2026-12-01', send: true });    // its 12:02 line, 7:02 AM EST
  assert.deepEqual(editionOf(Date.parse('2026-07-01T11:02:00Z'), tz), { day: '2026-07-01', send: true });    // summer: 11:02 UTC is 7:02 AM EDT
  // 3:59 AM is still last night's late run; 4:00 AM is this morning's early one
  assert.deepEqual(editionOf(Date.parse('2026-11-29T08:59:00Z'), tz), { day: '2026-11-28', send: true });
  assert.deepEqual(editionOf(Date.parse('2026-11-29T09:00:00Z'), tz), { day: '2026-11-29', send: false });
  // the day the clocks go forward (Mar 14 2027): 7:02 AM EDT is 11:02 UTC and is that day's paper
  assert.deepEqual(editionOf(Date.parse('2027-03-14T11:02:00Z'), tz), { day: '2027-03-14', send: true });
  // GitHub fires the 11:17 UTC cron 18 h late: 12:30 AM New York on the 30th is still the 29th's paper
  assert.equal(editionDayOf(Date.parse('2026-11-30T05:30:00Z'), tz), '2026-11-29');
  // summer: 7 AM EDT = 11:00 UTC
  assert.equal(editionDayOf(Date.parse('2026-07-04T11:00:00Z'), tz), '2026-07-04');
  assert.equal(editionDayOf(Date.parse('2026-07-04T10:59:00Z'), tz), '2026-07-04');
  assert.ok(MAX_BOOK_AGE_H >= 30);
});

import { formatPrice } from '../../app/utils';
import { fmtUsd } from '../../app/lib/fmt-usd';
test('prices: one decimal under $10K, and a thousand thousands is a million', () => {
  // the public record printed a $2,416 call against a $1,623 hammer as "$2K" and "$2K"
  assert.equal(formatPrice(2416), '$2.4K'); assert.equal(formatPrice(1623), '$1.6K');
  assert.equal(formatPrice(1499), '$1.5K'); assert.equal(formatPrice(3000), '$3K');
  assert.equal(formatPrice(18_400), '$18K'); assert.equal(formatPrice(850), '$850');
  assert.equal(formatPrice(999_700), '$1M'); assert.equal(fmtUsd(999_700), '$1M');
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
  // real awards the first version of the rule evicted
  for (const t of ["1930 British Empire Games Gold Winner's Medal", 'The 1926 Ascot Gold Cup: a silver-gilt trophy, mark of Garrard',
    'A George III silver-gilt racing trophy, the Doncaster Gold Cup', 'Victorian silver yachting trophy cup, mark of Hunt & Roskell',
    'Wimbledon Championships: a silver presentation salver, mark of Mappin & Webb', 'Emmy Award statuette, mark of R.S. Owens', 'Regency Racing Club silver challenge cup'])
    assert.equal(T(t), null, t);
  // and the boxes still go
  assert.equal(T('A Swiss gold and enamel étui, Geneva, circa 1800'), DROP);
  assert.equal(T('A George III gold-mounted tortoiseshell snuff box'), DROP);
});

import { dedupeChristiesIdSchemes } from '../lib/id-aliases';
import { houseAllInFactor } from '../../app/lib/premiums';
test("Christie's: an online-only lot crawled as <sale>.<lot> is the same row as its object id", () => {
  const url = 'https://onlineonly.christies.com/sso?ObjectID=24248.11&LotNumber=11';
  const lots = [
    { id: 'christies-24248.11', auctionHouse: "Christie's", status: 'sold', title: 'Grand vase aux danseurs', url, priceUsd: 44800 },
    { id: 'christies-auc-6615202', auctionHouse: "Christie's", status: 'sold', title: 'PABLO PICASSO (1881-1973)', url, priceUsd: 44800 },
    { id: 'christies-24248.12', auctionHouse: "Christie's", status: 'sold', title: 'Another', url: url.replace('24248.11', '24248.12') },
  ] as Record<string, unknown>[];
  const r = dedupeChristiesIdSchemes(lots);
  assert.equal(r.pairs, 1);
  assert.equal(lots.length, 2);
  assert.ok(lots.some(l => l.id === 'christies-6615202'));
  assert.ok(lots.some(l => l.id === 'christies-24248.12'), 'a dot-scheme lot with no twin is left alone');
  assert.equal(r.aliases['christies-24248.11'], 'christies-6615202');
  assert.equal(dedupeChristiesIdSchemes(lots).pairs, 0, 'idempotent');
});

test('premiums and venues', () => {
  assert.equal(houseAllInFactor('NFL Auction', 1000), 1);
  assert.equal(houseAllInFactor("Hake's", 1000), 1.2);
  assert.equal(houseAllInFactor('Huggins & Scott', 1000), 1.2);
  assert.notEqual(routeRRLot("Marvin Gaye 'Apollo Theatre' concert poster"), 'space-exploration');
  assert.equal(routeRRLot('Apollo 11 flown mission patch'), 'space-exploration');
});

import { ENGINE_FLAGS_CURRENT, ENGINE_FLAGS_CANDIDATE, ENGINE_FLAGS_W24, ENGINE_FLAGS_W33, ENGINE_VERSION, setEngineFlags } from '../../app/lib/value';
import { watchVariantConflict } from '../../app/lib/comp-purity';
import { lotShapeOf } from '../../app/lib/comps';
test('W33 (promoted after its holdout comparison) tells unlike objects apart; W24 still replays as it was', () => {
  assert.equal(ENGINE_VERSION, ENGINE_FLAGS_CURRENT.version);
  // (W35) the served engine is now 2026.11.30-w35, which carries W34 (and so W33) whole
  assert.equal(ENGINE_VERSION, '2026.11.30-w35');
  assert.equal(ENGINE_FLAGS_W33.version, '2026.11.29-w33');
  for (const k of ['variants2', 'shapeQty2'] as const) assert.equal(ENGINE_FLAGS_CURRENT[k], true, k);
  assert.notEqual(ENGINE_FLAGS_CANDIDATE.version, ENGINE_FLAGS_CURRENT.version);
  const ultraman = "Omega Speedmaster 'Ultraman' Ref. 145.012", plain = 'Omega Speedmaster Professional Ref. 145.012';
  const chairs = 'Four "Captain" chairs', gahr = 'David Gahr (9) Original Photographs';
  try {
    setEngineFlags(ENGINE_FLAGS_W24);
    assert.equal(watchVariantConflict(ultraman, plain), false, 'W24: as it was');
    assert.equal(lotShapeOf(chairs).count, 1);
    setEngineFlags(ENGINE_FLAGS_CURRENT);
    assert.equal(watchVariantConflict(ultraman, plain), true);
    assert.equal(watchVariantConflict(plain, plain), false);
    assert.equal(lotShapeOf(chairs).count, 4);
    assert.equal(lotShapeOf(gahr).count, 9);
    assert.equal(lotShapeOf('Three Musketeers first edition').count, 1, 'a title is not a count');
    assert.equal(lotShapeOf('Conoid bench').count, 1);
  } finally { setEngineFlags(null); }
  assert.equal(lotShapeOf(chairs).count, 4, 'back on the served rules');
});

import { classifySports } from '../lib/sports-crawl';
test('sports routing: a ring in a title is not an award, a base is not always a base', () => {
  const kind = (t: string) => String(classifySports(t, ''));
  assert.notEqual(kind('1923 W515 "Monarchs Of The Ring" Jack Dempsey PSA 6'), 'trophy-award');
  assert.equal(kind('1998 New York Yankees World Series Championship Ring'), 'trophy-award');
  assert.equal(kind('1986 NBA MVP Award Trophy'), 'trophy-award');
  assert.notEqual(kind('1893 Base Ball Pocket Schedule'), 'equipment');
  assert.equal(kind('Yankee Stadium Seat'), 'equipment');
});
