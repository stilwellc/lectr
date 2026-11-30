/**
 * Sotheby's: one lot, one id; titles are the house's words.
 *
 * Rows and titles below are taken from the Nov 29 2026 live book and the sothebys segment:
 *   · 12 of 223 live Sotheby's lots sat under the artist-page id `sothebys-<lot-slug>`; that slug is unique only inside
 *     a sale ("femme-debout" is a lot in four 2026 sales), so the id named whichever sale the page listed last;
 *   · titles: "Ads F Amp S Ii 350 359" (the slug read back), ", signée." and ", enceinte." (cut at the LAST mention of
 *     the artist's name, which was inside the title);
 *   · a lot the sale crawler also holds (`sothebys-<uuid>`) lost its slug id without a trace when the two met.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sothebysCardTitle, sothebysSeedId, sothebysSlugTitle, sothebysTitleNeedsRepair } from '../lib/houses/sothebys';
import { aliasMapOf, dedupeSothebysIdSchemes, sothebysLotPath, sothebysPathId } from '../lib/id-aliases';
import { adjudicateSothebysHit, matchHit, repairedSothebysTitle } from '../resolve-sothebys';

const BASE = 'https://www.sothebys.com/en/buy/auction';

// ── ids ──
test('artist-page id is the whole lot path, so the same lot slug in two sales is two ids', () => {
  const a = sothebysSeedId('/en/buy/auction/2026/modern-day-auction-l26007/femme-debout', 'femme-debout');
  const b = sothebysSeedId(`${BASE}/2026/modern-discoveries-pf2602/femme-debout?locale=en`, 'femme-debout');
  assert.equal(a, 'sothebys-2026-modern-day-auction-l26007-femme-debout');
  assert.equal(b, 'sothebys-2026-modern-discoveries-pf2602-femme-debout');
  assert.notEqual(a, b);
  // not a lot page → the slug form stands
  assert.equal(sothebysSeedId('/en/buy/auction/2026/some-sale', 'some-sale'), 'sothebys-some-sale');
  assert.equal(sothebysPathId('https://www.sothebys.com/en/artists/george-condo'), null);
  assert.deepEqual(sothebysLotPath(`${BASE}/2026/Prints-Part-II/La-Pique/`)!.key, '2026/prints-part-ii/la-pique');
  // never mistaken for the sale crawler's uuid scheme (normalize's isCrawledId read)
  assert.equal(/^sothebys-(?:alg-|[0-9a-f]{8}-[0-9a-f]{4}-)/i.test(a), false);
});

const row = (id: string, url: string, over: Record<string, unknown> = {}) =>
  ({ id, auctionHouse: "Sotheby's", status: 'upcoming', title: 'Broken Clock', url, saleDate: '2026-12-08', ...over });

test('a path held by the sale crawler and the artist page is ONE row under the uuid id, the other ids aliased', () => {
  const url = `${BASE}/2026/contemporary-discoveries/broken-clock`;
  const lots: Record<string, unknown>[] = [
    row('sothebys-2e7cc09f-1509-4fde-88f8-53d9e34088a1', url, { status: 'bought_in', firstSeen: '2026-07-10', imageUrl: null }),
    row('sothebys-broken-clock', url, { status: 'bought_in', firstSeen: '2026-07-02', imageUrl: 'https://img/x.jpg', lotNumber: 14 }),
    row('sothebys-2026-contemporary-discoveries-broken-clock', url, { firstSeen: '2026-11-29' }),
    row('sothebys-alg-16d0eba3-1266-4f85-a7ef-84980bf5dd7d', `${BASE}/2026/prints-part-ii/la-pique`, { status: 'sold' }),
    { id: 'christies-1234567', auctionHouse: "Christie's", status: 'sold', url },
  ];
  const r = dedupeSothebysIdSchemes(lots as never);
  assert.equal(r.pairs, 1);
  assert.equal(lots.length, 3);
  const keep = lots.find(l => l.id === 'sothebys-2e7cc09f-1509-4fde-88f8-53d9e34088a1')!;
  assert.equal(keep.status, 'bought_in', "the crawled row's facts stand");
  assert.equal(keep.firstSeen, '2026-07-02', 'earliest sighting kept');
  assert.equal(keep.imageUrl, 'https://img/x.jpg', 'a descriptive fact it lacked is filled from the twin');
  assert.equal(keep.lotNumber, 14);
  assert.deepEqual(keep.idAliases, ['sothebys-2026-contemporary-discoveries-broken-clock', 'sothebys-broken-clock']);
  assert.equal(r.aliases['sothebys-broken-clock'], keep.id);
  // the served map (build-market aliasMapOf → id-aliases.json) resolves the saved link
  assert.equal(aliasMapOf(lots as never)['sothebys-broken-clock'], keep.id);
  const again = dedupeSothebysIdSchemes(lots as never);
  assert.deepEqual([again.pairs, again.renamed, lots.length], [0, 0, 3], 'idempotent');
  assert.deepEqual(keep.idAliases, ['sothebys-2026-contemporary-discoveries-broken-clock', 'sothebys-broken-clock']);
});

test('no crawled row: the slug id is renamed to the path id and keeps resolving; a sold twin carries the content', () => {
  const u1 = `${BASE}/2026/breaking-ground-fine-art/andy-warhol-ads-f-amp-s-ii-350-359`;
  const u2 = `${BASE}/2026/prints-part-ii/grace-kelly-feldman-schellmann-ii-305`;
  const lots: Record<string, unknown>[] = [
    row('sothebys-andy-warhol-ads-f-amp-s-ii-350-359', u1, { title: 'Ads F Amp S Ii 350 359' }),
    row('sothebys-grace-kelly-feldman-schellmann-ii-305', u2, { status: 'sold', priceUsd: 190500, title: 'Grace Kelly (Feldman & Schellmann II.305)' }),
    row('sothebys-2026-prints-part-ii-grace-kelly-feldman-schellmann-ii-305', u2, { status: 'bought_in', title: 'Grace Kelly' }),
    { id: 'sothebys-nov21-lion-man', auctionHouse: "Sotheby's", status: 'sold', title: 'Lion Man', url: 'https://www.sothebys.com/en/artists/george-condo' },
  ];
  const r = dedupeSothebysIdSchemes(lots as never);
  assert.deepEqual([r.pairs, r.renamed], [1, 1]);
  assert.deepEqual(lots.map(l => l.id).sort(), [
    'sothebys-2026-breaking-ground-fine-art-andy-warhol-ads-f-amp-s-ii-350-359',
    'sothebys-2026-prints-part-ii-grace-kelly-feldman-schellmann-ii-305',
    'sothebys-nov21-lion-man', // a hand seed on an artist page is not a lot path — untouched
  ]);
  const grace = lots.find(l => String(l.id).endsWith('grace-kelly-feldman-schellmann-ii-305'))!;
  assert.equal(grace.status, 'sold');
  assert.equal(grace.priceUsd, 190500);
  assert.equal(r.aliases['sothebys-grace-kelly-feldman-schellmann-ii-305'], grace.id);
  assert.equal(r.aliases['sothebys-andy-warhol-ads-f-amp-s-ii-350-359'], 'sothebys-2026-breaking-ground-fine-art-andy-warhol-ads-f-amp-s-ii-350-359');
});

test('the old slug id is re-derived when the nightly merge has dropped idAliases — and goes to ONE lot only', () => {
  const lots: Record<string, unknown>[] = [
    row('sothebys-2026-modern-day-auction-l26007-femme-debout', `${BASE}/2026/modern-day-auction-l26007/femme-debout`, { status: 'sold', saleDate: '2026-03-05' }),
    row('sothebys-2026-modern-discoveries-pf2602-femme-debout', `${BASE}/2026/modern-discoveries-pf2602/femme-debout`, { saleDate: '2026-12-09' }),
    row('sothebys-2026-artist-books-pf2623-nature-morte', `${BASE}/2026/artist-books-pf2623/nature-morte`),
    row('sothebys-3d506011-1d80-4ef3-895e-41df3ea7fbf5', `${BASE}/2026/important-design-4/floor-lamp`),
  ];
  const r = dedupeSothebysIdSchemes(lots as never);
  assert.deepEqual([r.pairs, r.renamed, lots.length], [0, 0, 4]);
  assert.equal(r.aliases['sothebys-femme-debout'], 'sothebys-2026-modern-discoveries-pf2602-femme-debout', 'the live lot owns the ambiguous old id');
  assert.equal(r.aliases['sothebys-nature-morte'], 'sothebys-2026-artist-books-pf2623-nature-morte');
  assert.equal('sothebys-floor-lamp' in r.aliases, false, 'a crawled row is given no invented alias');
  assert.equal(lots[0].idAliases, undefined);
  // a row that already records the old id keeps it, whatever is live later
  const owned: Record<string, unknown>[] = [
    row('sothebys-2026-a-sale-femme-debout', `${BASE}/2026/a-sale/femme-debout`, { status: 'sold', idAliases: ['sothebys-femme-debout'] }),
    row('sothebys-2026-b-sale-femme-debout', `${BASE}/2026/b-sale/femme-debout`),
  ];
  dedupeSothebysIdSchemes(owned as never);
  assert.equal(aliasMapOf(owned as never)['sothebys-femme-debout'], 'sothebys-2026-a-sale-femme-debout');
  assert.equal(owned[1].idAliases, undefined);
});

// ── titles ──
const P = 'Pablo Picasso';
test('card title: everything after the artist header — a title that names the artist is not cut at the name', () => {
  assert.equal(
    sothebysCardTitle(`Type: lot Category: Lot ${P} ${P} Les Ménines et la vie. 1958. Un des 120 exemplaires avec la lithographie de Picasso, signée. Estimate: 3,000 – 5,000 EUR`, P),
    'Les Ménines et la vie. 1958. Un des 120 exemplaires avec la lithographie de Picasso, signée.');
  assert.equal(
    sothebysCardTitle(`Type: lot Category: Lot ${P} ${P} Lettre autographe signée à Jane et Reginald Harris. Portrait de Jacqueline Picasso, enceinte. Estimate: 8,000 – 12,000 EUR`, P),
    'Lettre autographe signée à Jane et Reginald Harris. Portrait de Jacqueline Picasso, enceinte.');
  // the ordinary shapes are unchanged
  assert.equal(sothebysCardTitle('Type: lot Category: Lot George Condo George Condo The Boy With White Hat Estimate: 800,000 – 1,200,000 USD', 'George Condo'), 'The Boy With White Hat');
  assert.equal(sothebysCardTitle('Type: lot Category: Lot Andy Warhol 安迪·沃荷 Andy Warhol Flowers Estimate: 1 – 2 HKD', 'Andy Warhol'), 'Flowers');
  assert.equal(sothebysCardTitle('Type: lot Category: Lot KAWS KAWS COMPANION Estimate: 1 – 2 USD', 'KAWS'), 'COMPANION');
  assert.equal(sothebysCardTitle('Type: lot Category: Lot Picasso Tête de femme', P), 'Tête de femme', 'last name alone still anchors');
  // nothing usable → '' (the caller falls back to the slug)
  assert.equal(sothebysCardTitle('Type: lot Category: Lot', P), '');
  assert.equal(sothebysCardTitle(`Type: lot ${P} ${P} Estimate: 1 – 2 EUR`, P), '');
});

test('slug title (last resort): artist + transliterated name stripped, "amp" is "&", roman numerals upper-cased', () => {
  assert.equal(sothebysSlugTitle('andy-warhol-ads-f-amp-s-ii-350-359', 'andy-warhol'), 'Ads F & S II 350 359');
  assert.equal(sothebysSlugTitle('andy-warhol-an-di-wo-he-clockwork-panda-drummer-fa', 'andy-warhol'), 'Clockwork Panda Drummer Fa');
  assert.equal(sothebysSlugTitle('george-condo-qiao-zhi-kang-duo-the-boy-with-white', 'george-condo'), 'The Boy With White');
  assert.equal(sothebysSlugTitle('minguren-ii-dining-table', 'george-nakashima'), 'Minguren II Dining Table');
  assert.equal(sothebysSlugTitle('man-in-a-hat', 'pablo-picasso'), 'Man In A Hat', 'no artist prefix → nothing is read as a transliteration');
  assert.equal(sothebysSlugTitle('andy-warhol', 'andy-warhol'), '');
});

test('a slug-read or cut title is recognised, and the resolver replaces it with the index title of the SAME lot', () => {
  const url = `${BASE}/2026/breaking-ground-fine-art/andy-warhol-ads-f-amp-s-ii-350-359`;
  assert.equal(sothebysTitleNeedsRepair('Ads F Amp S Ii 350 359', url), true);
  assert.equal(sothebysTitleNeedsRepair('Ads F & S II 350 359', url), true);
  assert.equal(sothebysTitleNeedsRepair(', signée.', `${BASE}/2026/artist-books-pf2623/les-menines-et-la-vie-1958-un-des-120-exemplaires`), true);
  assert.equal(sothebysTitleNeedsRepair('Ads (F. & S. II.350-359)', url), false);
  assert.equal(sothebysTitleNeedsRepair('"Minguren II" Dining Table', `${BASE}/2026/delorenzo/minguren-ii-dining-table`), false);
  const lot = { title: 'Ads F Amp S Ii 350 359', url };
  const hits = [
    { url: `${BASE}/2024/prints-multiples-3/andy-warhol-ads-f-amp-s-ii-350-359`, conciseHeading: 'Andy Warhol, Wrong Sale' },
    { url: `${url}?locale=en`, conciseHeading: 'Andy Warhol, Ads (F. & S. II.350-359)', artistName: 'Andy Warhol', title: 'andy warhol | ads' },
  ];
  const hit = matchHit(lot, hits)!;
  assert.equal(hit, hits[1], 'exact year/sale/lot path only');
  assert.equal(repairedSothebysTitle(lot, hit), 'Ads (F. & S. II.350-359)');
  assert.equal(repairedSothebysTitle({ title: 'Ads (F. & S. II.350-359)', url }, hit), null, 'a real title is left alone');
});

// ── resolver verdicts ──
test('resolver: sold needs a price and a currency we convert; UNSOLD is explicit; anything else is not guessed', () => {
  assert.deepEqual(adjudicateSothebysHit({}, { salePrice: 1605500, details: 'Lot 12 | Sale price: 1,605,500 USD', soldStatus: 'SOLD' }), { kind: 'sold', cur: 'USD', price: 1605500 });
  assert.deepEqual(adjudicateSothebysHit({ nativeCurrency: 'GBP' }, { salePrice: 9000, details: '' }), { kind: 'sold', cur: 'GBP', price: 9000 });
  assert.deepEqual(adjudicateSothebysHit({ nativeCurrency: 'USD' }, { salePrice: 9000, details: 'Sale price: 9,000 INR' }), { kind: 'none' });
  assert.deepEqual(adjudicateSothebysHit({}, { salePrice: 9000, details: '' }), { kind: 'none' });
  assert.deepEqual(adjudicateSothebysHit({}, { salePrice: 0, soldStatus: 'UNSOLD' }), { kind: 'unsold' });
  assert.deepEqual(adjudicateSothebysHit({}, { salePrice: 500, soldStatus: 'UNSOLD' }), { kind: 'unsold' });
  assert.deepEqual(adjudicateSothebysHit({}, { salePrice: null, soldStatus: null }), { kind: 'none' });
});
