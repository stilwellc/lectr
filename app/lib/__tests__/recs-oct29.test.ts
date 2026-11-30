/**
 * "Lots you may like" — the Oct 29 round (the owner: "a horrible job finding
 * interesting lots"): the DISCOVER lane deals a quarter of the seats to lots
 * no real tie reaches but the reader's cut does (same category · sub, their
 * price, a photo, closing inside two weeks), interleaved and honestly worded;
 * ROTATION moves near-equal rows by the day and holds them within it; a lot
 * this device saw the reader OPEN lately is not dealt back unless the engine
 * reads it below market.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTaste, recommend, discoverLots, scoreLots, featOf, formOf, leagueOf, thingOf, rotationOf, topOf, ENGINE_NOTE, DISCOVER_DAYS, type RecLot } from '../recs';
import { readSignals, recordSignal, signalsToTaste, VIEWED_DAYS, type KV } from '../recs-signals';
import { reasonKindOf } from '../pick-log';
import { kindFits } from '../object-kind';
import { catFollow, makerFollow, entityFollow } from '../follows';
import { playerErasOf } from '../player-era';

// local noon: a day's rotation reads the reader's calendar
const NOW = new Date(2026, 9, 12, 12, 0, 0).getTime();
const DAY = 864e5;
const at = (days: number) => new Date(NOW + days * DAY).toISOString();
const PHOTO = 'https://img.example/lot.jpg';
let seq = 0;

/** a Hollywood autograph (entertainment · autographs): about WHO — only a
 *  name or a franchise ties two of them (no facet or price tie) */
function auto(title: string, est = 1000, o: Partial<RecLot> = {}): RecLot {
  return {
    id: `a-${++seq}`, artist: 'entertainment-memorabilia', title, subCat: 'autographs', drill: 'hollywood', auctionHouse: 'RR Auction',
    saleName: 'Hollywood', saleDate: at(4).slice(0, 10), saleDateTime: at(4), estimateLow: est * 0.8, estimateHigh: est * 1.2, currency: 'USD',
    status: 'upcoming', imageUrl: PHOTO, ...o,
  };
}
function card(title: string, sport: string, bid: number, o: Partial<RecLot> = {}): RecLot {
  return {
    id: `c-${++seq}`, artist: 'sports-cards', title, subCat: 'cards', drill: sport, auctionHouse: 'Goldin', saleName: 'Weekly',
    saleDate: at(5).slice(0, 10), saleDateTime: at(5), currentBid: bid, bidCount: 6, currency: 'USD', status: 'upcoming', imageUrl: PHOTO, ...o,
  };
}
const ids = (rs: { lot: RecLot }[]) => rs.map(r => r.lot.id);
/** scoreLots / discoverLots rows carry the lot as `l` */
const rids = (rs: { l: RecLot }[]) => rs.map(r => r.l.id);

/** three film signers on the desk (no one franchise), nine real ties live */
function filmDesk() {
  const desk = [
    auto('Mark Hamill Signed Luke Skywalker Photograph from Star Wars'),
    auto('Tom Hanks Signed Forrest Gump Photograph'),
    auto('Harrison Ford Signed Indiana Jones Photograph'),
  ];
  const ties = [
    auto('Carrie Fisher Signed Princess Leia Photograph from Star Wars'),
    auto('Anthony Daniels Signed C-3PO Photograph from Star Wars'),
    auto('Peter Mayhew Signed Chewbacca Photograph from Star Wars'),
    auto('Billy Dee Williams Signed Lando Photograph from Star Wars'),
    auto('Tom Hanks Signed Cast Away Photograph'),
    auto('Tom Hanks Signed Big Photograph'),
    auto('Tom Hanks Signed Apollo 13 Photograph'),
    auto('Harrison Ford Signed Blade Runner Photograph'),
    auto('Harrison Ford Signed Witness Photograph'),
  ];
  return { desk, ties, taste: buildTaste({ saved: desk.map(l => ({ id: l.id, lot: l, savedAt: at(-3) })), follows: [], nowMs: NOW }) };
}

test('discover: a sibling in the cut at your price, with a photo, closing soon — no name shared — is dealt, says "New to you", and claims no tie', () => {
  const { desk, ties, taste } = filmDesk();
  const houdini = auto('Harry Houdini Signed Photograph');
  const ball = auto('Lucille Ball Signed Photograph');
  const bogart = auto('Humphrey Bogart Signed Photograph');
  const noPhoto = auto('Bette Davis Signed Photograph', 1000, { imageUrl: null });
  const farOff = auto('Cary Grant Signed Photograph', 1000, { saleDate: at(DISCOVER_DAYS + 6).slice(0, 10), saleDateTime: at(DISCOVER_DAYS + 6) });
  const dear = auto('Marilyn Monroe Signed Photograph', 40000);
  const elvis = auto('Elvis Presley Signed Photograph', 1000, { drill: 'music' });
  const pool = [...desk, ...ties, houdini, ball, bogart, noPhoto, farOff, dear, elvis];
  const disc = discoverLots(pool, taste, { nowMs: NOW });
  assert.deepEqual(rids(disc).sort(), [houdini.id, ball.id, bogart.id].sort(), 'only the priced, pictured, soon-closing film siblings');
  const rs = recommend(pool, taste, { nowMs: NOW, n: 12 });
  const lanes = rs.map(r => r.lane ?? 'tie');
  assert.deepEqual([lanes[2], lanes[6], lanes[10]], ['discover', 'discover', 'discover'], `every fourth seat from the third: ${lanes.join(' ')}`);
  assert.equal(lanes.filter(x => x === 'discover').length, 3, 'a quarter of 12');
  for (const r of rs.filter(r => r.lane === 'discover')) {
    assert.match(r.reason, /^New to you · film & TV pieces (?:near your watched lots’ prices|in your \$[\d.]+K?–\$?[\d.]+K? range)$/, r.reason);
    assert.doesNotMatch(r.reason, /Because you|Like your|You follow/, 'never a tie that is not there');
    assert.equal(r.why[0], 'new to you');
    assert.equal(reasonKindOf(r), 'discover');
  }
  for (const r of rs.filter(r => r.lane !== 'discover')) assert.doesNotMatch(r.reason, /^New to you/);
  assert.ok(!ids(rs).some(id => [noPhoto.id, farOff.id, dear.id, elvis.id].includes(id)), 'no photo, three weeks out, forty times the price, or another domain: not dealt');
  // the engine's read rides on the lane's reason, as on every pick
  const flaggedPool = [...desk, ...ties, { ...houdini, signal: { label: 'Below Market' } }];
  const f = recommend(flaggedPool, taste, { nowMs: NOW, n: 12 }).find(r => r.lot.id === houdini.id)!;
  assert.ok(f && f.lane === 'discover' && f.flagged && f.reason.endsWith(ENGINE_NOTE), f?.reason);
  // the lane is a quarter, never more: at n = 24 with the ties run dry it closes the list
  const r24 = recommend(pool, taste, { nowMs: NOW, n: 24 });
  assert.equal(r24.filter(r => r.lane === 'discover').length, 3);
  // shut by the eval's knob
  assert.ok(recommend(pool, taste, { nowMs: NOW, n: 12, tune: { discover: 0 } }).every(r => r.lane !== 'discover'));
});

test('discover: never a lot a real tie already reaches, never one "Not for me" quieted, never across sports', () => {
  const zion = card('2019 Panini Prizm #248 Zion Williamson Rookie - PSA 10', 'basketball', 300);
  const ja = card('2019 Panini Prizm #249 Ja Morant Rookie - PSA 10', 'basketball', 280);
  const rawNoYear = card('Panini Prizm Silver Luka Doncic', 'basketball', 300);
  const football = card('Panini Prizm Silver Joe Burrow', 'football', 300);
  const t = buildTaste({ saved: [{ id: zion.id, lot: zion }], follows: [], nowMs: NOW });
  const disc = discoverLots([zion, ja, rawNoYear, football], t, { nowMs: NOW });
  assert.ok(!rids(disc).includes(ja.id), 'a same-era PSA rookie is a real tie (the cut tie), not a discovery');
  // (pass 3) a raw, undated single of the same sport at the price is the SPORT CUT's — a weak real tie;
  // (pass 5) and so the lane's too — whichever deals it first, it is dealt once
  assert.deepEqual(rids(disc), [rawNoYear.id], 'a lot only a weak tie reaches is the lane’s as well');
  const raw = recommend([zion, ja, rawNoYear, football], t, { nowMs: NOW }).find(r => r.lot.id === rawNoYear.id)!;
  assert.match(raw.reason, /^More basketball cards near your watched lot’s price/);
  assert.ok(!ids(recommend([zion, ja, rawNoYear, football], t, { nowMs: NOW })).includes(football.id), 'sports never cross');
  const quiet = buildTaste({ saved: [{ id: zion.id, lot: zion }], follows: [], negative: { lots: [rawNoYear], ids: [] }, nowMs: NOW });
  const key = Array.from(quiet.down!.keys()).find(k => k.startsWith('cut:'));
  assert.ok(key, 'a nameless pass quiets its cut');
  // a pass on the discovered lot's own name shuts the lane for that name
  const named = buildTaste({ saved: [{ id: zion.id, lot: zion }], follows: [], negative: { keys: ['pl:luka-doncic'], ids: [] }, nowMs: NOW });
  assert.ok(discoverLots([zion, ja, rawNoYear], named, { nowMs: NOW }).every(r => r.l.id !== rawNoYear.id || !r.f.ek || r.f.ek !== 'pl:luka-doncic'));
});

test('rotation: near-equal rows move from one day to the next and hold within a day; off, the list never moves', () => {
  const seed = card('1952 Topps #311 Mickey Mantle - PSA 3', 'baseball', 5000);
  const houses = ['Goldin', 'Heritage', 'PWCC', 'REA'];
  // two dozen near-equal cut ties (vintage PSA baseball at the save's price)
  const pool: RecLot[] = [];
  for (let i = 0; i < 24; i++) pool.push(card(`19${55 + i} Topps #${i + 1} Ty Player${i} - PSA 5`, 'baseball', 3000 + i, { auctionHouse: houses[i % 4], saleName: `S${i % 6}` }));
  const t = buildTaste({ saved: [{ id: seed.id, lot: seed, savedAt: at(-1) }], follows: [], nowMs: NOW });
  // the whole pool is dealt, so the days differ only in their seats (a
  // shorter deal rightly also swaps near-equal lots at its edge)
  const dealt = (nowMs: number, rotate?: number) => ids(recommend(pool, t, { nowMs, n: 24, tune: rotate == null ? undefined : { rotate } }));
  const today = dealt(NOW), later = dealt(NOW + 3 * 3600e3), tomorrow = dealt(NOW + DAY);
  assert.deepEqual(later, today, 'the same local day deals the same list');
  assert.notDeepEqual(tomorrow, today, 'the next day deals it differently');
  assert.deepEqual(new Set(tomorrow), new Set(today), 'the same lots — only their seats move');
  assert.deepEqual(dealt(NOW + DAY, 0), dealt(NOW, 0), 'with rotation off the two days agree');
  // the shuffle is seeded by the date and the taste, not the clock or the object
  const spin = rotationOf(NOW, t), again = rotationOf(NOW + 3600e3, buildTaste({ saved: [{ id: seed.id, lot: seed, savedAt: at(-1) }], follows: [], nowMs: NOW }));
  assert.equal(spin('x'), again('x'));
  assert.notEqual(rotationOf(NOW + DAY, t)('x'), spin('x'));
  const u = pool.map(l => spin(l.id));
  assert.ok(u.every(x => x >= 0 && x < 1));
  // a clear winner (the save's own card in another grade) keeps its seat whatever the day
  const big = card('1952 Topps #311 Mickey Mantle - PSA 5', 'baseball', 9000, { auctionHouse: 'Heritage' });
  for (const d of [0, 1, 2, 3]) assert.equal(recommend([...pool, big], t, { nowMs: NOW + d * DAY, n: 24 })[0].lot.id, big.id);
});

test('viewed: a lot this device saw the reader open in the last 7 days stays out — unless the engine now reads it below market', () => {
  const seed = card('1952 Topps #311 Mickey Mantle - PSA 3', 'baseball', 5000);
  const seen = card('1956 Topps #135 Mickey Mantle - PSA 5', 'baseball', 3000);
  const stale = card('1957 Topps #95 Mickey Mantle - PSA 5', 'baseball', 3000);
  const other = card('1958 Topps #150 Mickey Mantle - PSA 5', 'baseball', 3000);
  const m = new Map<string, string>();
  const kv: KV = { getItem: k => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: k => { m.delete(k); } };
  recordSignal('lot', seen.id, { lot: seen }, kv, NOW - 2 * DAY);
  recordSignal('comps', stale.id, { lot: stale }, kv, NOW - (VIEWED_DAYS + 1) * DAY);
  const { extra, negative } = signalsToTaste(readSignals(kv, NOW), NOW);
  assert.deepEqual(Array.from(negative.viewed ?? []), [seen.id], 'only the recent open is handed over as seen');
  const saved = [{ id: seed.id, lot: seed, savedAt: at(-1) }];
  const t = buildTaste({ saved, follows: [], extra, negative, nowMs: NOW });
  assert.ok(t.viewed?.has(seen.id));
  const got = ids(recommend([seen, stale, other], t, { nowMs: NOW }));
  assert.ok(!got.includes(seen.id), 'opened two days ago: not dealt back');
  assert.ok(got.includes(stale.id) && got.includes(other.id), 'an eight-day-old open comes back');
  // below market now: it earns its seat back, and says so
  const flagged = { ...seen, signal: { label: 'Below Market' } };
  const back = recommend([flagged, stale, other], t, { nowMs: NOW }).find(r => r.lot.id === seen.id);
  assert.ok(back && back.reason.endsWith(ENGINE_NOTE), back?.reason);
  // the plain input works without the store
  const direct = buildTaste({ saved, follows: [], negative: { viewed: [other.id] }, nowMs: NOW });
  assert.ok(!ids(recommend([seen, stale, other], direct, { nowMs: NOW })).includes(other.id));
});

/* ── pass 2: the ladder's anchor law ──────────────────────────────────── */

test('ladder: a Karloff desk never gets a politician — another person needs a shared anchor, and the rung says which', () => {
  // no photos: only the ladder speaks here (the discover lane needs a picture)
  const cut = (title: string, o: Partial<RecLot> = {}) => auto(title, 1000, { imageUrl: null, ...o });
  const desk = [
    cut('Boris Karloff Signed Cut - JSA LOA'),
    cut('Basil Rathbone, Nigel Bruce Dual-Signed Cut - JSA LOA'),
    cut('Audrey Hepburn Signed Film Document for Charade'),
  ];
  const newsom = cut('Gavin Newsom Signed Cut - PSA/DNA Authentic', { drill: null });
  const burney = cut('Charles Burney Autograph Letter Signed to Samuel Wesley, 1789', { drill: null });
  const lugosi = cut('Bela Lugosi Signed Dracula Program (Belfast, 1951)');
  const chaney = cut('Lon Chaney Jr. Signed Wolf Man Photograph');
  const holiday = cut('Billie Holiday Signed Cut - JSA LOA', { drill: 'music' });
  const pool = [...desk, newsom, burney, lugosi, chaney, holiday];
  const t = buildTaste({ saved: desk.map(l => ({ id: l.id, lot: l, savedAt: at(-3) })), follows: [], nowMs: NOW });
  const rows = scoreLots(pool, t, { nowMs: NOW });
  assert.ok(rows.every(r => r.best.ladder), 'nothing ties by name or franchise: every row is the ladder’s');
  const rs = recommend(pool, t, { nowMs: NOW, n: 12 });
  const got = ids(rs);
  assert.ok(!got.includes(newsom.id) && !got.includes(burney.id), `a politician’s cut and an 18th-century letter share nothing but the sub: ${rs.map(r => r.reason).join(' | ')}`);
  assert.ok(!got.includes(holiday.id), 'a music signer’s cut is another domain — the shared paper does not count');
  assert.ok(got.includes(lugosi.id) && got.includes(chaney.id), 'the Universal-monsters pieces come');
  for (const id of [lugosi.id, chaney.id]) {
    const r = rs.find(x => x.lot.id === id)!;
    assert.equal(r.tier, 2);
    assert.match(r.reason, /^Another film & TV figure · you watch /, r.reason);
    assert.ok(r.why.includes('same domain · film & TV'), r.why.join());
  }
});

test('ladder: with no domain to read, an era within 25 years or the same form of object anchors a person; nothing shared deals nothing', () => {
  const doc = (title: string) => auto(title, 1000, { imageUrl: null, drill: null });
  const desk = [doc('Orson Welles Signed Letter to Irving Lazar, 1946'), doc('Orson Welles Typed Letter Signed, 1949')];
  const hemingway = doc('Ernest Hemingway Typed Letter Signed, 1952');
  const dickens = doc('Charles Dickens Autograph Letter Signed, 1855');
  const photo = doc('Ernest Hemingway Signed Photograph');
  const newsom = doc('Gavin Newsom Signed Cut - PSA/DNA Authentic');
  const pool = [...desk, hemingway, dickens, photo, newsom];
  const t = buildTaste({ saved: desk.map(l => ({ id: l.id, lot: l, savedAt: at(-3) })), follows: [], nowMs: NOW });
  const rs = recommend(pool, t, { nowMs: NOW, n: 12 });
  const by = new Map(rs.map(r => [r.lot.id, r]));
  assert.match(by.get(hemingway.id)!.reason, /^Another figure of the 1950s · you watch Orson Welles/, 'dated within 25 years of the desk’s letters');
  assert.match(by.get(dickens.id)!.reason, /^Another signed letter · you watch Orson Welles/, 'a century apart, but a letter like theirs');
  assert.ok(!by.has(photo.id), 'an undated photograph shares neither era nor form');
  assert.ok(!by.has(newsom.id), 'an undated cut from no domain shares nothing');
});

test('ladder: the price-only rung in cards needs an era too — a 2021 raw card is not "more baseball cards at your prices" for a 1952 desk', () => {
  const seed = card('1952 Topps #311 Mickey Mantle - PSA 3', 'baseball', 5000, { imageUrl: null });
  const modern = card('2021 Topps Chrome #44 Joe Nobody', 'baseball', 4000, { imageUrl: null });
  const vintage = card('1958 Topps #47 Hank Aaron', 'baseball', 4500, { imageUrl: null });
  const t = buildTaste({ saved: [{ id: seed.id, lot: seed, savedAt: at(-3) }], follows: [], nowMs: NOW });
  const rows = scoreLots([seed, modern, vintage], t, { nowMs: NOW });
  assert.ok(!rows.some(r => r.l.id === modern.id && r.best.ladder), 'no rung reaches it');
  // (pass 3) the SPORT CUT reaches it as a weak real tie — last, and saying only the cut
  const rs = recommend([seed, modern, vintage], t, { nowMs: NOW, n: 12 });
  assert.deepEqual(ids(rs), [vintage.id, modern.id]);
  assert.match(rs[0].reason, /^More vintage baseball cards like yours/);
  assert.equal(rs[1].reason, 'More baseball cards near your watched lot’s price');
  assert.ok(!/at your watched lot/.test(rs[1].reason), 'never the ladder’s price-level claim');
});

test('discover: a cut with a sport asks for that sport — a card the taxonomy cannot place is not "baseball cards"', () => {
  const seed = card('1960 Topps #350 Mickey Mantle - PSA 4', 'baseball', 300);
  const nowhere = card('Jeremiah Smith Signed Custom Trading Card - Beckett', 'racing', 280, { drill: null, subCat: 'cards' });
  const t = buildTaste({ saved: [{ id: seed.id, lot: seed, savedAt: at(-3) }], follows: [], nowMs: NOW });
  const f = featOf(nowhere, NOW);
  if (f.sport == null) assert.ok(!rids(discoverLots([seed, nowhere], t, { nowMs: NOW })).includes(nowhere.id), 'no sport read: not the baseball cut’s');
  else assert.ok(f.sport !== 'baseball');
});

/* ── pass 3: the kind gate, the sport cut ─────────────────────────────── */

test('object kind: a Type I photo, a replica jersey or a painted shikishi under a card sub is not a card; the parallels named after them are', () => {
  const c = (title: string, drill = 'baseball', artist = 'sports-cards', subCat = 'cards') => ({ artist, title, subCat, drill });
  assert.equal(kindFits(c('Roy Campanella Original Type I News Service Photo by I.N.P. - As Seen on His 1952 Topps Card')), false);
  assert.equal(kindFits(c('1957 Jim Brown Rookie Card-Used Type I Original Photo by Noted Photographer Henry Barr', 'football')), false);
  assert.equal(kindFits(c('96 Michael Jordan Signed Type I Original Photo - Stunning Silver Signature', 'basketball')), false);
  assert.equal(kindFits(c('2024 Caitlin Clark Signed & Inscribed Iowa Hawkeyes Final Four Replica Jersey (#17/122) - Panini', 'basketball')), false);
  assert.equal(kindFits(c('Mitsuhiro Arita Painted, Signed Charizard Shikishi - Ink, Marker on Washi Paper Art Board', 'modern', 'pokemon', 'pokemon-cards')), false);
  assert.equal(kindFits(c('1989 Topps Secondary Offering Poster')), false);
  // cards named after the things they are not
  assert.equal(kindFits(c('1948 Topps Magic Photo #6K Babe Ruth (HOF) - PSA VG-EX 4')), true);
  assert.equal(kindFits(c('2020 Panini Contenders Rookie Ticket Autographs Gold #RRT-TTA Tua Tagovailoa - PSA 10', 'football')), true);
  assert.equal(kindFits(c('2018 Panini Flawless #1 Tom Brady (#12/15) Jersey Number Card - BGS GEM MINT 9.5', 'football')), true);
  assert.equal(kindFits(c('00 Upper Deck Game Jersey #GJ37 Grant Hill Game-Used Patch Card - PSA NM-MT 8', 'basketball')), true);
  assert.equal(kindFits(c('1968 Topps #492 Jeff Torborg (No Ink at Upper Left of Photo) - PSA MINT 9')), true);
  // and the lane / the cut never sell a photo as "baseball cards"
  const seed = card('1960 Topps #350 Mickey Mantle - PSA 4', 'baseball', 300);
  const photo = card('Roy Campanella Original Type I News Service Photo by I.N.P. - As Seen on His 1952 Topps Card', 'baseball', 320);
  const t = buildTaste({ saved: [{ id: seed.id, lot: seed, savedAt: at(-3) }], follows: [], nowMs: NOW });
  assert.deepEqual(ids(recommend([seed, photo], t, { nowMs: NOW })), []);
});

test('the sport cut: a one-card desk in any sport gets its sport’s singles near its price, honestly worded — hockey, football, a Pokémon single', () => {
  const hockey = card('1980 O-Pee-Chee #18 Wayne Gretzky Rookie Card - PSA VG 3', 'hockey', 560);
  const celebrini = card('2024 Upper Deck #451 Macklin Celebrini - PSA MINT 9', 'hockey', 813);
  const mcdavid = card('2021 Upper Deck Allure Red Rainbow Autographs #50 Connor McDavid - PSA 10', 'hockey', 347);
  const howe = card('1955 Topps #8 Gordie Howe - PSA VG-EX 4', 'hockey', 126);
  const bird = card('1981 Topps Scoring Leader Bird/Erving/Johnson - PSA 8', 'basketball', 600);
  const th = buildTaste({ saved: [{ id: hockey.id, lot: hockey, savedAt: at(-3) }], follows: [], nowMs: NOW });
  const rh = recommend([hockey, celebrini, mcdavid, howe, bird], th, { nowMs: NOW });
  assert.deepEqual(ids(rh).sort(), [celebrini.id, mcdavid.id].sort(), `the two hockey singles near $560; a $126 Howe is not near, basketball never: ${rh.map(r => r.reason).join(' | ')}`);
  for (const r of rh) { assert.equal(r.reason, 'More hockey cards near your watched lot’s price'); assert.equal(r.tier, 1); }
  const brady = card('2000 Playoff Contenders #144 Tom Brady Rookie Ticket - PSA 6', 'football', 9000);
  // another era, no shared facet (the save is PSA, this is raw): only the sport cut reaches it
  const mahomes = card('1998 Playoff Contenders #87 Peyton Manning Rookie Ticket - raw', 'football', 7000);
  const tf = buildTaste({ saved: [{ id: brady.id, lot: brady, savedAt: at(-3) }], follows: [], nowMs: NOW });
  const rf = recommend([brady, mahomes, bird], tf, { nowMs: NOW });
  assert.deepEqual(ids(rf), [mahomes.id]);
  assert.match(rf[0].reason, /^More football cards near your watched lot’s price/);
  const zard = { id: 'pz1', artist: 'pokemon', title: '1999 Pokemon Base Set Holo #4 Charizard - PSA 8', subCat: 'pokemon-cards', drill: 'vintage', auctionHouse: 'Goldin', saleDate: at(2).slice(0, 10), saleDateTime: at(2), currentBid: 3000, bidCount: 12, currency: 'USD', status: 'upcoming', imageUrl: PHOTO } as RecLot;
  const pika = { ...zard, id: 'pz2', title: '1999 Pokemon Base Set Holo #58 Pikachu', currentBid: 2200 } as RecLot;
  const modern = { ...zard, id: 'pz3', title: '2023 Pokemon Obsidian Flames #223 Charizard ex - PSA 10', drill: 'modern', currentBid: 2500 } as RecLot;
  const tp = buildTaste({ saved: [{ id: zard.id, lot: zard, savedAt: at(-3) }], follows: [], nowMs: NOW });
  const rp = recommend([zard, pika, modern], tp, { nowMs: NOW });
  const pk = rp.find(r => r.lot.id === pika.id)!;
  assert.ok(pk, 'a raw Base Set single of the same sub at the price ties');
  assert.match(pk.reason, /^More Pokémon cards near your watched lot’s price/);
  assert.ok(rp.find(r => r.lot.id === modern.id)?.why.includes('same Pokémon'), 'the modern Charizard ties by name, not by the cut');
});

test('price holds without a band: a grail far above two saves sinks below their peers; an unpriced lot does not lead; a bare category follow leans to the category’s level', () => {
  const tcg = (title: string, bid: number | null, o: Partial<RecLot> = {}): RecLot => ({
    id: `pk-${++seq}`, artist: 'pokemon', title, subCat: 'pokemon-cards', drill: 'vintage', auctionHouse: 'Goldin', saleName: 'Weekly', saleDate: at(3).slice(0, 10),
    saleDateTime: at(3), currentBid: bid, bidCount: bid ? 8 : 0, currency: 'USD', status: 'upcoming', imageUrl: PHOTO, ek: 'sj:tcg|k:venusaur', ...o,
  });
  // two saves: too few for a learned band — the span still holds price
  const desk = [tcg('1999 Pokemon Base Set Shadowless Holo #15 Venusaur - PSA 8', 2800), tcg('1999 Pokemon Base Set Holo #15 Venusaur - PSA 7', 2800)];
  const peer = tcg('2000 Pokemon Gym Challenge 1st Edition Holo #4 Erika\'s Venusaur - PSA 8', 2600);
  const grail = tcg('2000 Pokemon Black Star Promo Holo #13 Venusaur - PSA 10', 178000);
  const unpriced = tcg('1999 Pokemon Jungle Holo #15 Venusaur - PSA 8', null);
  const t = buildTaste({ saved: desk.map(l => ({ id: l.id, lot: l, savedAt: at(-3) })), follows: [], nowMs: NOW });
  assert.equal(t.bands.size, 0, 'no learned band');
  const rs = recommend([...desk, peer, grail, unpriced], t, { nowMs: NOW });
  assert.equal(rs[0].lot.id, peer.id, `the peer at the desk’s price leads: ${rs.map(r => `${r.lot.title.slice(0, 30)} ${r.score}`).join(' | ')}`);
  assert.ok(rs.findIndex(r => r.lot.id === grail.id) > 0, 'a 60× grail of the same name is still dealt, below');
  assert.ok(rs.findIndex(r => r.lot.id === unpriced.id) > 0, 'no price yet: not first');
  // a bare Prints follow: the category's live level, not its grails
  const pr = (title: string, lo: number) => ({ id: `pr-${++seq}`, artist: 'misc-artist', title, subCat: 'prints', auctionHouse: 'Phillips', saleName: 'Editions', saleDate: at(5).slice(0, 10), estimateLow: lo, estimateHigh: lo * 1.4, currency: 'USD', status: 'upcoming', imageUrl: PHOTO } as RecLot);
  const prints = [150000, 69000, ...Array.from({ length: 14 }, (_, i) => 2000 + i * 500)].map((p, i) => pr(`Print ${i}`, p));
  const tf = buildTaste({ saved: [], follows: [catFollow('fine-art', 'prints')], nowMs: NOW });
  const rf = recommend(prints, tf, { nowMs: NOW, n: 6 });
  assert.ok(rf.every(r => Number(r.lot.estimateLow) < 50000), `the first six are at the category’s level: ${rf.map(r => r.lot.estimateLow).join(',')}`);
});

/* ── pass 4: this week first; the top of the deal ─────────────────────── */

test('this week first: the first 12 seats keep at most a third for lots closing past 14 days while nearer lots weigh within 80%; the far lots still come after', () => {
  const owned = card('1952 Topps #311 Mickey Mantle - PSA 3', 'baseball', 5000);
  // sixteen Mantle cards (the name you own) closing in 16 days…
  const far: RecLot[] = [];
  for (let i = 0; i < 16; i++) far.push(card(`19${53 + i} Topps #${i + 1} Mickey Mantle - PSA 5`, 'baseball', 5000, { saleDateTime: at(16), saleDate: at(16).slice(0, 10), auctionHouse: ['Goldin', 'REA', 'Heritage'][i % 3], saleName: `F${i % 3}` }));
  // …and sixteen vintage PSA 5 singles of other players (a cut tie) closing in 10
  const near: RecLot[] = [];
  const houses = ['Goldin', 'REA', 'Heritage', 'PWCC', 'Love of the Game', 'Mile High'];
  for (let i = 0; i < 16; i++) near.push(card(`19${53 + i} Topps #${i + 40} Ty Player${i} - PSA 5`, 'baseball', 5000, { saleDateTime: at(10), saleDate: at(10).slice(0, 10), auctionHouse: houses[i % 6], saleName: `N${i % 6}` }));
  const t = buildTaste({ saved: [{ id: owned.id, lot: owned, owned: true, savedAt: at(-3) }], follows: [], nowMs: NOW });
  const isFar = (r: { lot: RecLot }) => far.some(l => l.id === r.lot.id);
  const off = recommend([...far, ...near], t, { nowMs: NOW, n: 24, tune: { farShare: 1 } });
  assert.ok(off.slice(0, 12).filter(isFar).length > 4, `without the rule the name's far-off lots take the first screen: ${off.slice(0, 12).filter(isFar).length} of 12`);
  const on = recommend([...far, ...near], t, { nowMs: NOW, n: 24 });
  assert.ok(on.slice(0, 12).filter(isFar).length <= 4, `with it, at most a third: ${on.slice(0, 12).filter(isFar).length} of 12`);
  // (pass 5) and the second screen too
  assert.ok(on.slice(12, 24).filter(isFar).length <= 4, `the second screen keeps the rule: ${on.slice(12, 24).filter(isFar).length} of 12`);
  assert.equal(on.length, 24, 'nothing is dropped');
  assert.ok(on.filter(isFar).length >= 8, 'the far lots keep coming, a third of each screen');
  // past the near lots, the far ones fill (never a short list)
  const tail = recommend([...far, ...near.slice(0, 6)], t, { nowMs: NOW, n: 22 });
  assert.equal(tail.length, 22);
  // when nothing nearer weighs within 80%, the far lots keep their seats
  const weak: RecLot[] = near.map(l => ({ ...l, id: `${l.id}w`, currentBid: 1500 })); // under the owned price: the kernel and the span sink them
  const keep = recommend([...far, ...weak], t, { nowMs: NOW, n: 24 });
  assert.ok(keep.slice(0, 12).filter(isFar).length > 4, 'a nearer lot far below the far one does not displace it');
});

test('topOf: the deal’s first n, any lane, never all from one house while another house weighs within 80%, skipping what the band already shows', () => {
  const rec = (id: string, house: string, score: number, lane?: 'discover') => ({ lot: { id, auctionHouse: house }, score, lane });
  const a = rec('a', 'Goldin', 1), b = rec('b', 'Goldin', 0.95), c = rec('c', 'Goldin', 0.9), d = rec('d', 'Heritage', 0.85, 'discover'), e = rec('e', 'Goldin', 0.5);
  assert.deepEqual(topOf([a, b, c, d, e], 3).map(r => r.lot.id), ['a', 'b', 'd'], 'the other house within 80% takes the third seat');
  assert.deepEqual(topOf([a, b, c, rec('d', 'Heritage', 0.6)], 3).map(r => r.lot.id), ['a', 'b', 'c'], 'not when it weighs under 80%');
  assert.deepEqual(topOf([a, b, c, d], 3, { claimed: new Set(['a']) }).map(r => r.lot.id), ['b', 'c', 'd'], 'a claimed lot is skipped');
  assert.deepEqual(topOf([d, a, b], 3).map(r => r.lot.id), ['d', 'a', 'b'], 'a discover pick that ranks is in');
  assert.deepEqual(topOf([a, b], 3).map(r => r.lot.id), ['a', 'b'], 'fewer than n: all of them');
  assert.deepEqual(topOf([a, b, c], 3).map(r => r.lot.id), ['a', 'b', 'c'], 'one house only: the deal stands');
});

/* ── pass 5: the lane on a wide desk; evidence ────────────────────────── */

test('discover: a desk whose learned band is too wide to print still gets its seats — other makers’ prints inside the saves’ interquartile span, never the $100K one', () => {
  const pr = (artist: string, title: string, lo: number, o: Partial<RecLot> = {}): RecLot => ({ id: `wp-${++seq}`, artist, title, subCat: 'prints', auctionHouse: 'Phillips', saleName: 'Editions', saleDate: at(5).slice(0, 10), estimateLow: lo, estimateHigh: lo * 1.4, currency: 'USD', status: 'upcoming', imageUrl: PHOTO, ...o });
  const desk = [pr('andy-warhol', 'Flowers (F. & S. 67)', 40000), pr('andy-warhol', 'Plate 4, from Flash', 7000), pr('andy-warhol', 'Mao, 1972', 17250)];
  const warhols = Array.from({ length: 6 }, (_, i) => pr('andy-warhol', `Warhol Print ${i}`, 12000 + i * 2000, { auctionHouse: ['Phillips', 'Bonhams', 'Christie’s'][i % 3] }));
  const others = Array.from({ length: 6 }, (_, i) => pr(['ed-ruscha', 'keith-haring', 'roy-lichtenstein', 'david-hockney', 'damien-hirst', 'banksy'][i], `Other Print ${i}`, 9000 + i * 3000, { auctionHouse: ['Christie’s', 'Bonhams', 'Phillips'][i % 3] }));
  const grail = pr('pablo-picasso', 'La Nouvelle Chute de l’Amérique', 100000);
  const t = buildTaste({ saved: desk.map(l => ({ id: l.id, lot: l, savedAt: at(-3) })), follows: [], nowMs: NOW });
  const b = t.bands.get('fine-art')!;
  assert.ok(b && Math.pow(10, b.hi - b.lo) > 20, 'the band exists and is too wide to print');
  const disc = discoverLots([...desk, ...warhols, ...others, grail], t, { nowMs: NOW });
  assert.ok(disc.length >= 3 && disc.every(r => others.some(o => o.id === r.l.id)), `the other makers’ prints in the span are the lane’s: ${rids(disc).join(',')}`);
  assert.ok(!rids(disc).includes(grail.id), 'the $100K print sits outside the saves’ interquartile span');
  const rs = recommend([...desk, ...warhols, ...others, grail], t, { nowMs: NOW, n: 12 });
  const lanes = rs.map(r => r.lane ?? 'tie');
  assert.deepEqual([lanes[2], lanes[6], lanes[10]], ['discover', 'discover', 'discover'], lanes.join(' '));
  for (const r of rs.filter(r => r.lane === 'discover')) assert.equal(r.reason, 'New to you · prints near your watched lots’ prices');
  assert.ok(!ids(rs).includes(grail.id) || rs.findIndex(r => r.lot.id === grail.id) > 8, 'the grail, if dealt, is dealt late');
});

test('evidence: a priced, dated lot with a bid on it edges an equal tie that has none — and nothing more', () => {
  const owned = card('1952 Topps #311 Mickey Mantle - PSA 3', 'baseball', 5000);
  const bidOn = card('1956 Topps #135 Mickey Mantle - PSA 5', 'baseball', 3000, { bidCount: 3 });
  const noBid = card('1957 Topps #95 Mickey Mantle - PSA 5', 'baseball', 3000, { bidCount: 0 });
  const t = buildTaste({ saved: [{ id: owned.id, lot: owned, owned: true, savedAt: at(-3) }], follows: [], nowMs: NOW });
  const rs = recommend([noBid, bidOn], t, { nowMs: NOW, tune: { rotate: 0 } });
  assert.deepEqual(ids(rs), [bidOn.id, noBid.id]);
  assert.ok(rs[0].score / rs[1].score < 1.08, 'a tie-breaker, under the rotation band');
  // a clearly better tie is never overturned by a bid
  const cut = card('1956 Topps #79 Sandy Koufax - PSA 5', 'baseball', 3000, { bidCount: 9 });
  assert.equal(recommend([noBid, cut], t, { nowMs: NOW, tune: { rotate: 0 } })[0].lot.id, noBid.id, 'the name you own, unbid, still leads a cut tie with nine bids');
});

test('reason truth (eval §4): a perpetual calendar is a watch; a strategy guide or a trailer reel is not a Pokémon card; a group noun never claims a kind the lot is not', () => {
  assert.equal(kindFits({ artist: 'patek-philippe', title: 'Patek Philippe, Perpetual Calendar, ca 2004.', subCat: 'wristwatches' }), true);
  assert.equal(kindFits({ artist: 'rolex', title: 'Rolex, Oyster Perpetual Datejust, ca 1990.', subCat: 'wristwatches' }), true);
  assert.equal(kindFits({ artist: 'pokemon', title: '1998 Pokemon: Official Strategy Guide Charizard Cover', subCat: 'pokemon-cards', drill: 'vintage' }), false);
  assert.equal(kindFits({ artist: 'pokemon', title: 'Pokemon 3: The Movie (2000) Film, Trailer Reel Pair', subCat: 'pokemon-cards', drill: 'vintage' }), false);
  assert.equal(kindFits({ artist: 'pokemon', title: '1997 Pokemon Japanese CoroCoro Unpeeled Promo Insert #001 Bulbasaur', subCat: 'pokemon-cards', drill: 'vintage' }), true);
  // "Like your Michael Jordan cards" over a Type I photograph said a kind it is not
  const mj = (title: string, bid: number) => card(title, 'basketball', bid, { playerSlug: 'michael-jordan' });
  const desk = [mj('1986 Fleer #57 Michael Jordan Rookie - PSA 8', 5000), mj('1987 Fleer #59 Michael Jordan - PSA 9', 4000)];
  // the build stamps the photo's entity (the pure reader files it as a collection bucket)
  const photo = { ...mj('96 Michael Jordan Signed Type I Original Photo - Silver Signature', 4500), ek: 'pl:michael-jordan' };
  const cardLot = mj('1988 Fleer #17 Michael Jordan - PSA 9', 4500);
  const t = buildTaste({ saved: desk.map(l => ({ id: l.id, lot: l, savedAt: at(-3) })), follows: [], nowMs: NOW });
  const rs = recommend([photo, cardLot], t, { nowMs: NOW });
  const by = new Map(rs.map(r => [r.lot.id, r.reason]));
  assert.match(by.get(cardLot.id)!, /^Like your Michael Jordan cards/);
  assert.match(by.get(photo.id)!, /^Like your Michael Jordan pieces/, by.get(photo.id));
});

/* ── pass 6: three seats the sweep read as wrong ───────────────────────── */

test('pass 6: a print of a photograph is a print (no "signed photograph" rung for it); a memorabilia player rung keeps the sub; a weak tie says "near your watched lots’ prices" outside the printed band', () => {
  assert.equal(formOf('Elon Musk Original Photographic SpaceX Print by Susan Smith'), 'print');
  assert.equal(formOf('Joe Kittinger Signed Photograph'), 'photograph');
  // a ticket desk is not handed a bobblehead; a jersey desk still gets jerseys
  const mem = (title: string, subCat: string, est: number, o: Partial<RecLot> = {}): RecLot => ({ id: `sm-${++seq}`, artist: 'sports-memorabilia', title, subCat, drill: 'baseball', auctionHouse: 'Goldin', saleName: 'Weekly', saleDate: at(4).slice(0, 10), saleDateTime: at(4), currentBid: est, bidCount: 4, currency: 'USD', status: 'upcoming', imageUrl: PHOTO, ...o });
  const ticket = mem('Shohei Ohtani 1st Career MLB Home Run Full Ticket', 'tickets', 170, { playerSlug: 'shohei-ohtani' });
  const bobble = mem('Andruw Jones Signed Bobblehead - Beckett', 'equipment', 127, { playerSlug: 'andruw-jones' });
  // the build stamps the player (the pure reader files a name it does not know as a collection bucket)
  const otherTicket = mem('Aaron Judge 62nd Home Run Full Ticket', 'tickets', 190, { playerSlug: 'aaron-judge', ek: 'pl:aaron-judge' });
  const t = buildTaste({ saved: [{ id: ticket.id, lot: ticket, savedAt: at(-3) }], follows: [], nowMs: NOW });
  const got = ids(recommend([bobble, otherTicket], t, { nowMs: NOW }));
  assert.ok(!got.includes(bobble.id), 'another player, another kind of object: not the rung’s');
  assert.ok(got.includes(otherTicket.id), 'another player’s ticket is');
  // the weak-tie wording: inside or near the band it prints the band; outside it is near one save, not "in your range"
  const pr = (artist: string, title: string, lo: number) => ({ id: `pw-${++seq}`, artist, title, subCat: 'prints', auctionHouse: 'Phillips', saleName: 'Editions', saleDate: at(5).slice(0, 10), estimateLow: lo, estimateHigh: lo * 1.4, currency: 'USD', status: 'upcoming', imageUrl: PHOTO } as RecLot);
  const desk = [pr('andy-warhol', 'Flowers', 40000), pr('andy-warhol', 'Flash', 7000), pr('andy-warhol', 'Mao', 17250)];
  const low = pr('vivienne-westwood', 'Witches Collection', 4000);
  const mid = pr('ed-ruscha', 'Motor', 12500);
  const tw = buildTaste({ saved: desk.map(l => ({ id: l.id, lot: l, savedAt: at(-3) })), follows: [], nowMs: NOW });
  const rw = recommend([low, mid], tw, { nowMs: NOW, tune: { discover: 0 } });
  const by = new Map(rw.map(r => [r.lot.id, r.reason]));
  assert.match(by.get(mid.id)!, /^More prints in your range · \$[\d.]+K–[\d.]+K/, by.get(mid.id));
  assert.match(by.get(low.id)!, /^More prints near your watched lots’ prices/, by.get(low.id));
});

/* ── pass 7: era, league, one object, the grail prior ─────────────────── */

test('players have an era: a 1973 Namath jersey desk is not filled with this season’s game-worn; a 1972 jersey comes; a follow lifts the gate', () => {
  const mem = (title: string, est: number, o: Partial<RecLot> = {}): RecLot => ({ id: `gu-${++seq}`, artist: 'sports-memorabilia', title, subCat: 'game-used', drill: 'football', auctionHouse: 'NFL Auctions', saleName: 'Crucial Catch', saleDate: at(4).slice(0, 10), saleDateTime: at(4), currentBid: est, bidCount: 4, currency: 'USD', status: 'upcoming', imageUrl: PHOTO, ...o });
  const namath = mem('JOE NAMATH NEW YORK JETS TEAM ISSUED PROFESSIONAL QUALITY HOME JERSEY CIRCA 1973-75', 3000, { playerSlug: 'joe-namath', ek: 'pl:joe-namath' });
  const kraft = mem('Crucial Catch - Packers Tucker Kraft Signed Game Worn Jersey (10/19/2025)', 4500, { playerSlug: 'tucker-kraft', ek: 'pl:tucker-kraft' });
  const johnson = mem('STS - Eagles Lane Johnson Game Worn Jersey (11/16/2025)', 2850, { playerSlug: 'lane-johnson', ek: 'pl:lane-johnson' });
  const csonka = mem('1972 Larry Csonka Miami Dolphins Game Worn Home Jersey', 3200, { playerSlug: 'larry-csonka', ek: 'pl:larry-csonka' });
  const t = buildTaste({ saved: [{ id: namath.id, lot: namath, savedAt: at(-3) }], follows: [], nowMs: NOW });
  assert.deepEqual(t.playerEras?.get('pl:joe-namath'), { lo: 1973, hi: 1973 }, 'the era is read off the save’s title');
  const got = ids(recommend([kraft, johnson, csonka], t, { nowMs: NOW }));
  assert.ok(!got.includes(kraft.id) && !got.includes(johnson.id), `2025 game-worn is another era: ${got.join(',')}`);
  assert.ok(got.includes(csonka.id), 'a 1972 jersey is the same era');
  // a follow of the name lifts the gate (the reader asked for the name's world)
  const tf = buildTaste({ saved: [{ id: namath.id, lot: namath, savedAt: at(-3) }], follows: [makerFollow('joe-namath', 'Joe Namath')], nowMs: NOW });
  assert.ok(ids(recommend([kraft, johnson, csonka], tf, { nowMs: NOW })).includes(kraft.id));
  // an era handed in stands in when the save carries no year
  // (a vintage jersey at a consignment house: the league's own houses date their undated game-worn by the sale)
  const undated = { ...namath, id: 'gu-u', title: 'JOE NAMATH NEW YORK JETS TEAM ISSUED HOME JERSEY', auctionHouse: 'Goldin' };
  const te = buildTaste({ saved: [{ id: undated.id, lot: undated, savedAt: at(-3) }], follows: [], playerEras: new Map([['pl:joe-namath', { lo: 1965, hi: 1977 }]]), nowMs: NOW });
  assert.ok(!ids(recommend([kraft, csonka], te, { nowMs: NOW })).includes(kraft.id));
});

test('a named player tie outside the era is softened (×0.6), not hidden: a 1969 Ryan desk puts the 1973 Ryan before the 2018 autograph', () => {
  const seed = card('1969 Topps #533 Nolan Ryan Rookie - PSA 5', 'baseball', 500, { playerSlug: 'nolan-ryan' });
  const vintage = card('1973 Topps #220 Nolan Ryan - PSA 6', 'baseball', 500, { playerSlug: 'nolan-ryan' });
  const modern = card('2018 Panini Flawless Legendary Signatures #LS-NR Nolan Ryan Auto - BGS 9', 'baseball', 500, { playerSlug: 'nolan-ryan' });
  const t = buildTaste({ saved: [{ id: seed.id, lot: seed, savedAt: at(-3) }], follows: [], nowMs: NOW });
  const rs = recommend([modern, vintage], t, { nowMs: NOW, tune: { rotate: 0 } });
  assert.deepEqual(ids(rs), [vintage.id, modern.id]);
  const ratio = rs[1].taste / rs[0].taste;
  // ×0.6 for the era, and lotSim's own ×0.75 era clash on top — softened, never hidden
  assert.ok(ratio > 0.3 && ratio < 0.75, `softened, not hidden: ${ratio.toFixed(2)}`);
  const tf = buildTaste({ saved: [{ id: seed.id, lot: seed, savedAt: at(-3) }], follows: [makerFollow('nolan-ryan', 'Nolan Ryan')], nowMs: NOW });
  const rf = recommend([modern, vintage], tf, { nowMs: NOW, tune: { rotate: 0 } });
  const ratioF = rf.find(r => r.lot.id === modern.id)!.taste / rf.find(r => r.lot.id === vintage.id)!.taste;
  assert.ok(ratioF > ratio && ratioF > 0.6, `a followed name is wanted in every era — only lotSim's own era clash remains: ${ratioF.toFixed(2)} vs ${ratio.toFixed(2)}`);
});

test('a league is a gate like the sport for cuts and the lane: a WNBA rookie is not "more basketball cards like yours" for an NBA desk', () => {
  assert.equal(leagueOf('2025 Prizm WNBA Pandora #147 Paige Bueckers Rookie Card - PSA GEM MT 10'), 'wnba');
  assert.equal(leagueOf('Jan. 30, 2012 Weekly Baseball Shohei Ohtani 1st Cover (Japan)'), 'npb');
  assert.equal(leagueOf('2024 Panini Prizm #2 LeBron James - PSA 10'), null);
  const lebron = card('2024 Panini Prizm Kaleidoscopic #2 LeBron James - PSA 10', 'basketball', 330, { playerSlug: 'lebron-james' });
  const wnba = card('2025 Prizm WNBA Pandora #147 Paige Bueckers Rookie Card - PSA GEM MT 10', 'basketball', 300, { playerSlug: 'paige-bueckers' });
  const nba = card('2024 Panini Prizm #248 Jayson Tatum - PSA 10', 'basketball', 310, { playerSlug: 'jayson-tatum' });
  const t = buildTaste({ saved: [{ id: lebron.id, lot: lebron, savedAt: at(-3) }], follows: [], nowMs: NOW });
  const got = ids(recommend([wnba, nba], t, { nowMs: NOW }));
  assert.ok(got.includes(nba.id) && !got.includes(wnba.id), got.join(','));
  assert.deepEqual(rids(discoverLots([wnba, nba], t, { nowMs: NOW })), [], 'the lane keeps the league too');
  // a WNBA desk gets WNBA
  const tw = buildTaste({ saved: [{ id: wnba.id, lot: wnba, savedAt: at(-3) }], follows: [], nowMs: NOW });
  const clark = card('2025 Panini WNBA Prizm Signatures Green #SG-CC Caitlin Clark Signed Card - PSA 10', 'basketball', 320, { playerSlug: 'caitlin-clark' });
  assert.deepEqual(ids(recommend([clark, nba], tw, { nowMs: NOW })), [clark.id]);
});

test('one object, one seat: an unidentified card by set · number · grade; an edition print by its title without the numbers; two different sheets stay two', () => {
  const f = { cat: 'tcg' as const, card: null };
  const sheetA = { id: 'a', title: '1997 Pokemon Japanese CoroCoro Unpeeled Promo Insert Sheet - Featuring Flying Pikachu', auctionHouse: 'Goldin', artist: 'pokemon' } as RecLot;
  const sheetB = { id: 'b', title: '1997 Pokemon Japanese CoroCoro Unpeeled Promo Insert Sheet - Featuring Pikachu, Imakuni?', auctionHouse: 'Goldin', artist: 'pokemon' } as RecLot;
  assert.notEqual(thingOf(sheetA, f), thingOf(sheetB, f), 'two sheets, two objects');
  const e17 = { id: 'c', title: 'Keith Haring, Pop Shop I (#17/122) - Signed', auctionHouse: 'Bonhams', artist: 'keith-haring' } as RecLot;
  const e18 = { id: 'd', title: 'Keith Haring, Pop Shop I (#18/122) - Signed', auctionHouse: 'Bonhams', artist: 'keith-haring' } as RecLot;
  assert.equal(thingOf(e17, { cat: 'fine-art', card: null }), thingOf(e18, { cat: 'fine-art', card: null }), 'two numbers of one edition are one object');
  const pr = (title: string) => ({ id: `kh-${++seq}`, artist: 'keith-haring', title, subCat: 'prints', auctionHouse: 'Bonhams', saleName: 'Prints', saleDate: at(5).slice(0, 10), estimateLow: 15000, estimateHigh: 20000, currency: 'USD', status: 'upcoming', imageUrl: PHOTO } as RecLot);
  const seed = pr('Pop Shop II');
  const t = buildTaste({ saved: [{ id: seed.id, lot: seed, savedAt: at(-3) }], follows: [], nowMs: NOW });
  const p17 = pr('Pop Shop I (#17/122)'), p18 = pr('Pop Shop I (#18/122)');
  assert.equal(recommend([p17, p18], t, { nowMs: NOW }).length, 1, 'one seat for the edition');
});

test('a followed name whose live median is a grail leans its prior to the lower quartile: a Charizard follower sees the $300–2K Charizards first', () => {
  const zard = (title: string, bid: number): RecLot => ({ id: `gz-${++seq}`, artist: 'pokemon', title, subCat: 'pokemon-cards', drill: 'vintage', auctionHouse: 'Goldin', saleName: `S${seq % 5}`, saleDate: at(3).slice(0, 10), saleDateTime: at(3), currentBid: bid, bidCount: 5, currency: 'USD', status: 'upcoming', imageUrl: PHOTO, ek: 'sj:tcg|k:charizard' });
  // the name's live median is a grail ($19.6K, 25× its lower quartile): the prior leans to the quartile
  const cheap = [300, 600, 1200, 2000].map((p, i) => zard(`199${i} Pokemon Set ${i} Holo #4 Charizard - PSA 7`, p));
  const grails = [15000, 19600, 22000, 25000, 30000].map((p, i) => zard(`2003 Pokemon Skyridge Holo #${100 + i} Charizard - PSA 10`, p));
  const t = buildTaste({ saved: [], follows: [entityFollow('sj:tcg|k:charizard', 'Charizard')], nowMs: NOW });
  const rs = recommend([...grails, ...cheap], t, { nowMs: NOW, n: 4, tune: { rotate: 0, discover: 0 } });
  const top = rs.map(r => Number(r.lot.currentBid));
  assert.ok(top.filter(p => p <= 2000).length >= 3, `the prior leans to the quartile: ${top.join(',')}`);
  // a wide market is not a grail: a $300–1,500 name keeps its median (nothing sinks to the stickers)
  const wide = [60, 150, 300, 800, 1200, 1500, 3000].map((p, i) => card(`199${i} Upper Deck #${i} Michael Jordan - PSA 8`, 'basketball', p, { playerSlug: 'michael-jordan' }));
  const tj = buildTaste({ saved: [], follows: [makerFollow('michael-jordan', 'Michael Jordan')], nowMs: NOW });
  const rj = recommend(wide, tj, { nowMs: NOW, n: 3, tune: { rotate: 0, discover: 0 } });
  assert.ok(rj.every(r => Number(r.lot.currentBid) >= 300), `the median leads, not the $60 sticker: ${rj.map(r => r.lot.currentBid).join(',')}`);
});

test('pass 8: a Namath desk whose save carries NO year still gates on the 1965–1977 era read from players.json', () => {
  const mem = (title: string, est: number, o: Partial<RecLot> = {}): RecLot => ({ id: `ge-${++seq}`, artist: 'sports-memorabilia', title, subCat: 'game-used', drill: 'football', auctionHouse: 'Goldin', saleName: 'Weekly', saleDate: at(4).slice(0, 10), saleDateTime: at(4), currentBid: est, bidCount: 4, currency: 'USD', status: 'upcoming', imageUrl: PHOTO, ...o });
  const namath = mem('JOE NAMATH NEW YORK JETS TEAM ISSUED HOME JERSEY', 3000, { playerSlug: 'joe-namath', ek: 'pl:joe-namath' });
  const kraft = mem('Crucial Catch - Packers Tucker Kraft Signed Game Worn Jersey (10/19/2025)', 4500, { playerSlug: 'tucker-kraft', ek: 'pl:tucker-kraft', auctionHouse: 'NFL Auctions' });
  const csonka = mem('1972 Larry Csonka Miami Dolphins Game Worn Home Jersey', 3200, { playerSlug: 'larry-csonka', ek: 'pl:larry-csonka' });
  // what players.json carries for the name (the build's 10th–90th percentile of his sold cards' years)
  const eras = playerErasOf([{ slug: 'joe-namath', era: { from: 1965, to: 1977, n: 217 } }]);
  const without = buildTaste({ saved: [{ id: namath.id, lot: namath, savedAt: at(-3) }], follows: [], nowMs: NOW });
  assert.ok(ids(recommend([kraft, csonka], without, { nowMs: NOW })).includes(kraft.id), 'with no year anywhere, nothing gates');
  const t = buildTaste({ saved: [{ id: namath.id, lot: namath, savedAt: at(-3) }], follows: [], playerEras: eras, nowMs: NOW });
  assert.deepEqual(t.playerEras?.get('pl:joe-namath'), { lo: 1965, hi: 1977 });
  const got = ids(recommend([kraft, csonka], t, { nowMs: NOW }));
  assert.ok(!got.includes(kraft.id) && got.includes(csonka.id), `the corpus era gates: ${got.join(',')}`);
});

test('pass 15: a player tie whose save carries no year says the era was not read — a lot\'s sale year is not the player\'s era, so nothing stands in', () => {
  const mem = (title: string, est: number, o: Partial<RecLot> = {}): RecLot => ({ id: `ge-${++seq}`, artist: 'sports-memorabilia', title, subCat: 'game-used', drill: 'football', auctionHouse: 'Goldin', saleName: 'Weekly', saleDate: at(4).slice(0, 10), saleDateTime: at(4), currentBid: est, bidCount: 4, currency: 'USD', status: 'upcoming', imageUrl: PHOTO, ...o });
  const namath = mem('JOE NAMATH NEW YORK JETS TEAM ISSUED HOME JERSEY', 3000, { playerSlug: 'joe-namath', ek: 'pl:joe-namath' });
  const namath25 = mem('2025 Joe Namath Signed Jets Jersey', 2800, { playerSlug: 'joe-namath', ek: 'pl:joe-namath' });
  const t = buildTaste({ saved: [{ id: namath.id, lot: namath, savedAt: at(-3) }], follows: [], nowMs: NOW });
  const [r] = recommend([namath25], t, { nowMs: NOW });
  assert.ok(r, 'the named tie deals (nothing gates with no year anywhere)');
  assert.ok(r.why.includes('era not read · your watched lot carries no year'), r.why.join(' | '));
  // a dated save reads its era and says nothing of the kind
  const dated = mem('1973 Joe Namath Jets Game Worn Jersey', 3000, { playerSlug: 'joe-namath', ek: 'pl:joe-namath' });
  const td = buildTaste({ saved: [{ id: dated.id, lot: dated, savedAt: at(-3) }], follows: [], nowMs: NOW });
  const [rd] = recommend([namath25], td, { nowMs: NOW });
  assert.ok(rd && !rd.why.some(w => w.startsWith('era not read')), rd?.why.join(' | '));
});
