/**
 * Item 8 (Nov 29 2026) — coins and comics filed under sports.
 *
 * The sports houses' catch-all slugs (Huggins & Scott "memorabilia", Goldin
 * "sports-memorabilia") held numismatic coins and paper money, and comic
 * books; the only comic gate there (expansionSportsKind) let a comic through
 * on any SPORT_WORD_RE word — "Justice LEAGUE of America", "Super-Hero TEAM".
 * Coins and comics have no home (the culture doctrine: cultureMassFix drops
 * them from every culture slug); under a sports slug nothing did.
 * Every title below is a real served row.
 *
 * The COMIC rule is on the ladder (comicBookNotSports). The COIN rule
 * (coinNotSports) is tested here as a verdict only: classify-wave2.test.ts
 * asserts an H&S graded coin lot stays 'memorabilia', so it is not wired.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reclassifyLot, coinNotSports, comicBookNotSports, isNumismaticTitle, isComicBookTitle, RECLASS_RULES, DROP } from '../lib/classify';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type R = Record<string, any>;
/** the ladder's verdict for one lot: DROP, or the slug it ends on */
function C(title: string, auctionHouse = 'Huggins & Scott', artist = 'memorabilia', extra: R = {}): string {
  const l: R = { artist, title, auctionHouse, category: 'object', ...extra };
  const r = reclassifyLot(l as never);
  return r.drop ? DROP : l.artist;
}
/** the coin rule's own verdict (it is not on the ladder) */
const K = (title: string, auctionHouse = 'Huggins & Scott', artist = 'memorabilia') => coinNotSports({ artist, title, auctionHouse });

test('coinNotSports: coins and paper money under a sports slug have no home', () => {
  const HS = [
    '1800 Draped Bust Silver Dollar - PCGS VF30',
    '1895-S Morgan Silver Dollar ANACS Graded F-12',
    '1915-S Saint-Gaudens $20 Gold Double Eagle Coin--PCGS MS65',
    '1900 $10 Liberty Head Gold Eagle Coin - NGC MS62',
    'Rare 1867 Half Dime Proof - PCGS PR66',
    '1865 Three Cent Nickel Coin--NGC MS63',
    '(60) 1922-1923 Peace Type Silver Dollars',
    '1881-1935 Morgan & Peace Silver Dollar Lot of (50)',
    '1934 U.S. Paper Currency $500 Federal Reserve Note',
    '1913 Finland 10 Markkaa Gold Coin',
    'Silver Eagle 20th Anniversary (3) Coin Set-Perfect NGC 70 Grades',
    '1918-1947 Walking Liberty Silver Half Dollars (108)',
    '1860s-2000 U.S./Foreign Coin Collection (290+) with (30+) Silver Coins',
    '2006 American Eagle 20th Anniversary Proof Set',
  ];
  for (const t of HS) assert.equal(K(t), DROP, t);
  assert.equal(K('1909-S VDB Penny - NGC MS 65', 'REA'), DROP);
  assert.equal(K('1918 $1 Federal Reserve Bank Note Kansas City - PCGS 65PPQ', 'REA'), DROP);
  assert.equal(K('Caracalla AR Denarius Ancient Coin - NGC Choice XF', 'Goldin', 'sports-memorabilia'), DROP);
  assert.equal(K('Roman Empire Bronze AE NGC-Graded Ancient Coins Pair (2 Different) Including Nero and Claudius', 'Goldin', 'sports-memorabilia'), DROP);
  assert.equal(K('1934 U.S. Federal Reserve $500 Note (New York) – PCGS Extremely Fine 40', 'Goldin', 'sports-memorabilia'), DROP);
  // filed on a card slug or a photo slug by a grade / "Type 1" word
  assert.equal(K('1921 Peace Type 1 High Relief Silver Dollar - PCGS MS63', 'Huggins & Scott', 'type-1-photos'), DROP);
  assert.equal(K('1948-1963 Franklin Silver Half Dollar Near Complete Set (33/35)', 'Huggins & Scott', 'graded-cards'), DROP);
  assert.equal(K('U.S. Morgan $1 Silver Near-Complete Date and Mint Set (96) - Featuring 1893-S G4 PCGS', 'Goldin', 'sports-cards'), DROP);
});

test('a sports coin, a medal, a signed note and a "coin" card stay sports', () => {
  const stay: [string, string, string][] = [
    // sports commemoratives and athlete coins
    ['P Baseball Hall of Fame $1 John Smoltz - PCGS PR70DCAM', 'Goldin', 'sports-memorabilia'],
    ['2014-P $1 Baseball Hall of Fame Dave Winfield Silver Dollar NGC PF 69', 'REA', 'memorabilia'],
    ['1984-W Olympics $10 Commemorative Gold Coin - NGC PF65 Ultra Cameo', 'Huggins & Scott', 'memorabilia'],
    ['1997 Jackie Robinson Commemorative Gold Coin Set', 'Huggins & Scott', 'memorabilia'],
    ['Michael Jordan Highland Mint Limited Edition 1 Troy Oz. Pure Gold Coin', 'Huggins & Scott', 'memorabilia'],
    ['2023 Cook Islands .999 Fine Silver Mike Tyson - NGC x Prooflike 10', 'Goldin', 'sports-memorabilia'],
    ["1927 $2.50 Indian Gold Quarter Eagle NGC Encapsulated - From Ted Williams' Personal Collection", 'REA', 'memorabilia'],
    // a coin-shaped sports medal, slabbed by a coin grader
    ['1936 GARMISCH-PARTENKIRCHEN WINTER OLYMPIC GAMES PARTICIPATION MEDAL (NGC MS 64)', 'SCP', 'trophies-awards'],
    ['Squaw Valley 1960 Winter Olympics Participation Medal - PCGS MS68', 'RR Auction', 'trophies-awards'],
    ["1960 Rome Olympic Games Participant's Bronze Medal – NGC MS 62 BN", 'Goldin', 'trophies-awards'],
    ['1933 Wimbledon Mixed Doubles Tennis Champions Gold Medal Presented to Hilde Krahwinkel – PCGS SP63', 'Goldin', 'trophies-awards'],
    // an athlete's autograph on a note
    ['Babe Ruth Signed Silver Certificate (One Dollar)', 'Huggins & Scott', 'autographs'],
    ['1935 Mickey Mantle Signed Silver Certificate - Full JSA', 'Huggins & Scott', 'autographs'],
    ['1927 Harry Heilmann Signed Bank Note', 'Lelands', 'autographs'],
    ['2021 $1 Silver Eagle Type 1 Signed by Stephen Curry - PSA/PCGS MS70', 'Goldin', 'autographs'],
    // the hobby's "coins" are card issues
    ['1887 N284 Buchner Gold Coin Sam Thompson Hand at Belt SGC VG/EX+ 4.5', 'REA', 'graded-cards'],
    ['1959 Armour Baseball Coin Lot of (20) with Hank Aaron', 'Huggins & Scott', 'memorabilia'],
    ['1963 Salada Football Coin Collection (24)', 'Lelands', 'memorabilia'],
    ['1962 Salada-Junket Coins Collection (79) Including Aaron, Snider, Koufax, and Yastrzemski', 'REA', 'memorabilia'],
    // a game-used coin
    ['Lot of (2)  2014 US Open Match Used Opening Flip Silver Coins- Serena Williams vs. Flavia Panetta', 'Goldin', 'game-used'],
    ['Super Bowl LVIII Coin Toss Coin', 'NFL Auction', 'game-used'],
    // sports-themed by a word SPORT_WORD_RE does not carry
    ['"Alert" Base Ball Club "Love Token Style" Engraved Mid-19th Century Silver Coin', 'Huggins & Scott', 'equipment-artifacts'],
    ['1990s U.S. Commemorative Sports Themed Proof Coin Lot of (8) with (6) Silver $1 Coins', 'Huggins & Scott', 'memorabilia'],
  ];
  for (const [t, house, slug] of stay) {
    assert.equal(coinNotSports({ artist: slug, title: t, auctionHouse: house }), null, t);
    assert.notEqual(C(t, house, slug), DROP, t);
  }
  // a card with a coin / grade word in it is no coin
  assert.equal(isNumismaticTitle('1997 SkyBox Metal Universe Precious Metal Gems (PMG) Green #36 Rod Woodson (#008/150) - CGC NM+ 7.5 - Pop 1'), false);
  assert.equal(isNumismaticTitle('1981 Topps Scratch-Offs Complete National League Proof Set (26 Panels)'), false);
  assert.equal(isNumismaticTitle('1964 Topps Coins #131 Mickey Mantle PSA 8'), false);
});

test('comic books under a sports slug have no home — a "league" or "team" in the comic’s own name is no sport', () => {
  const HS = [
    '1970s-2020s DC Justice League of America/Related Comic Book Collection (800+)',
    '1960-1987 Justice League of America Comic Book Series Near Run (257/261) Plus (13) Bonus Issues',
    '1965-1966 Justice League of America Comic Lot of (5)--All CGC Graded',
    '1967-1970 DC Justice League Team Member Comic Lot of (20)',
    '1986-1994 Marvel Super-Hero Team Comic Lot of (7) with Vison & Scarlet Witch - All CGC Graded',
    '1960s-2000s DC Super-Hero Team Comics (167) with Teen Titans, Suicide Squad & Doom Patrol',
    '1966-1972 The Avengers CGC Graded (Each 7-8.5) Lot of (4) with #\'s 31, 66, 78 & 106',
  ];
  for (const t of HS) assert.equal(C(t), DROP, t);
  const HS_CARDS = [
    '1941 Lev Gleason Publications Daredevil #2 - CGC 3.5',
    '1953 DC Wonder Woman #62 - CGC 5.0',
    '1960 DC Green Lantern #1 First Guardians of the Universe - CGC 6.0',
    '1963 Strange Tales #110 First Appearance of Doctor Strange - CGC 3.0',
    'Incredible Hulk #180 First Wolverine Cameo Appearance - CGC 8.0 Qualified/3.5 Universal',
    '1975 Marvel Giant-Size X-Men #1 First New X-Men Team - CGC 9.8',
    '1973 Amazing Spider-Man #121 "Death" of Gwen Stacy - CGC 9.2',
    '1951 Avon Intimate Confessions #1 - CGC 4.0',
    '1974-1975 CGC Graded Marvel Giant-Size Comics (2) with Super-Stars #1 8.5 & Super-Villain Team-Up #1 8.5',
    '1975-1976 CGC Graded Marvel Super-Hero Team Comics (3) with Inhumans #1 9.4, Eternals #1 9.6 & Champions #1 8.5/C-1',
  ];
  for (const t of HS_CARDS) assert.equal(C(t, 'Huggins & Scott', 'graded-cards'), DROP, t);
  const GOLDIN: [string, string][] = [
    ['Vault of Horror #29 (1953 EC) - CGC .5 - Ray Bradbury Adaptation', 'sports-memorabilia'],
    ['Phantom Lady #20 (1948 Fox Features) - CGC Restored 4.0 - Willy Vogel Backup Story, Electrocution and Hanging Panel', 'sports-memorabilia'],
    ['Stargate SG-1 POW #1 (2004 Avatar Press) - CGC Qualified 9.8 - Golden Armor Edition', 'sports-memorabilia'],
    ['1957 DC Superman CGC-Graded Pair (2) – Featuring Stories by Bill Finger, Otto Binder, Art by Wayne Boring, Al Plastino', 'sports-memorabilia'],
    ['1943 Fawcett Publications "Spy Smasher" #10 Did Spy Smasher Kill Hitler - CGC Restored 4.5 (Off-White to White Pages)', 'programs-publications'],
    ['1942 Lev Gleason Publications "Daredevil" #13 - CGC Restored Grade 5.5 (Cream to Off-White Pages)', 'programs-publications'],
    // a creator-signed slabbed comic is still the comic
    ['Raphael #1 (1985 Mirage) - CGC Signature Series 9.6 - 1st Appearance of Casey Jones, Signed & Sketched by Kevin Eastman', 'autographs'],
    ['Teenage Mutant Ninja Turtles #8 (1986 Mirage) - CGC Signature Series 8.0 - Signed by Kevin Eastman', 'autographs'],
    ['Resident Evil #1 (1998 DC/Wildstorm) - CGC Signature Series 9.8 - Signed by Jim Lee - Pop 3', 'autographs'],
  ];
  for (const [t, slug] of GOLDIN) assert.equal(C(t, 'Goldin', slug), DROP, t);
});

test('a sports comic, a CGC-graded sports magazine or card, and a card of a comic character stay', () => {
  const stay: [string, string, string][] = [
    // comics ABOUT sport / an athlete
    ['1949-51 Harvey “Babe Ruth Sports Comics” Complete Run of (11)', 'Huggins & Scott', 'memorabilia'],
    ['1950-52 Fawcett “Jackie Robinson” Complete Run of (6) Comic Books', 'Huggins & Scott', 'memorabilia'],
    ['1949-1954 Baseball Comic Book Collection (41) with Mays, Yankees (5) & Gehrig (6)', 'Huggins & Scott', 'memorabilia'],
    ['Larry Doby, Baseball Hero (1950 Fawcett) - CGC 6.0, Off-White to White Pages', 'Goldin', 'sports-memorabilia'],
    ['Baseball Heroes (1952 Fawcett) - CGC 5.0', 'Goldin', 'sports-memorabilia'],
    ['Mickey Mantle Signed "Mickey Mantle" #1 Comic Book', 'REA', 'autographs'],
    ['136 Superman vs Muhammad Ali Comic Book - Autographed by Ali', 'Lelands', 'autographs'],
    ['WWE #14 (2018 Boom!) - CBCS/Beckett - Signed by Alexis Cabrera (Alexis Bliss)', 'Goldin', 'autographs'],
    ['1940s-50s Multi-Sport Comic Book Lot of (36) Different with Ruth, DiMaggio & Robinson', 'Huggins & Scott', 'memorabilia'],
    // CGC grades magazines, programs and cards too
    ['Nov. 28, 1983 Sports Illustrated Michael Jordan 1st Cover (Newsstand) - CGC 8.0 - Only 20 Higher-Graded Newsstands in CGC Census', 'Goldin', 'programs-publications'],
    ['10/24/77 Sports Illustrated Vol 47 #17 with Thurman Munson/World Series Cover--CGC Graded 8.5', 'Huggins & Scott', 'programs-publications'],
    ['1956 World Series Official Program - Brooklyn Dodgers vs. New York Yankees - Dodgers Edition - CGC 8.5', 'Goldin', 'programs-publications'],
    ['Oct. 16, 1954 The Goal Post Stanford Indians vs. UCLA Bruins - CGC 6.0', 'Goldin', 'sports-memorabilia'],
    ['1889 N172 Old Judge Cigarettes #76-4 Bob Clark - CGC FR 1.5', 'Love of the Game', 'graded-cards'],
    ['1968 Topps #302 Gerry Arrigo (Blackless) - CGC EX 5', 'Love of the Game', 'graded-cards'],
    ['1985 Topps Mini Blank Back #603 Rick Manning - CGC NM+ 7.5', 'Love of the Game', 'graded-cards'],
    ['1972 Topps Winners Fred A. Sinpoli - CGC NM+ 7.5', 'Love of the Game', 'graded-cards'],
    ['1982 Wrestling All Stars #1 Andre the Giant CGC 5.5', 'Lelands', 'graded-cards'],
    ['1910 Punch Cigarros Chicho Gonzalez CGC Authentic - Rare "Script-Style/Handwritten" Variation', 'REA', 'memorabilia'],
    // "Comics" card issues, comic trade cards and postcards
    ['1973 Topps Comics Johnny Bench (HOF) - PSA PR 1', 'Love of the Game', 'graded-cards'],
    ['(22) 1979 Topps Baseball Comics Wax Boxes with Set', 'Huggins & Scott', 'unopened-wax'],
    ['(22) 1880s H804-7 Baseball Comics Trade Cards', 'Huggins & Scott', 'memorabilia'],
    ['1900s to 1930s Golf Comic Postcards (105) Assorted', 'Huggins & Scott', 'memorabilia'],
    // an authenticated sketch is a unique piece, not a comic book (not this rule's to drop)
    ['Neal Adams Green Lantern Sketch – CBCS Authenticated', 'Goldin', 'sports-memorabilia'],
  ];
  for (const [t, house, slug] of stay) {
    assert.equal(comicBookNotSports({ artist: slug, title: t, auctionHouse: house }), null, t);
    assert.notEqual(C(t, house, slug), DROP, t);
  }
  // a CARD of a comic character is not a comic book: this rule leaves it to the card rules
  for (const t of [
    '2015 Fleer Retro Marvel Metal Blaster Precious Metal Gems (PMG) Blue #13 Doctor Strange (#05/50) – PSA GEM MT 10 – Pop 1',
    '1966 Topps Comic Book Foldees Babe Ruth/Wonder Woman (HOF)',
    '1990 Impel Marvel Universe #36 Spider-Man PSA 10',
  ]) {
    assert.equal(isComicBookTitle(t), false, t);
    assert.equal(comicBookNotSports({ artist: 'graded-cards', title: t, auctionHouse: 'Goldin' }), null, t);
  }
});

test('the rules read sports slugs only, the comic rule is on the ladder, and a second pass moves nothing', () => {
  assert.equal(coinNotSports({ artist: 'entertainment-memorabilia', title: '1921 Morgan Silver Dollar - PCGS MS63', auctionHouse: 'Goldin' }), null);
  assert.equal(comicBookNotSports({ artist: 'pablo-picasso', title: 'Justice League Comic Book Lot of (58)', auctionHouse: 'Phillips' }), null);
  assert.ok(RECLASS_RULES.some(r => r.cls === 'sports-slug-comic-book'));
  const l: R = { artist: 'memorabilia', title: '1997 Jackie Robinson Commemorative Gold Coin Set', auctionHouse: 'Huggins & Scott', category: 'object' };
  reclassifyLot(l as never);
  const once = l.artist;
  reclassifyLot(l as never);
  assert.equal(l.artist, once);
});
