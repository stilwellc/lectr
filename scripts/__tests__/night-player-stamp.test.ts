/**
 * Item 7 (Nov 29 2026) — junk player names.
 *
 * stampPlayer (scripts/lib/player-stamp) wrote the build's `read.playerSlug`
 * straight onto the row: the one path of the three (read / kept / reread)
 * that never passed notAPlayerSlug. And the athlete test itself
 * (app/lib/player-name athleteName) let catalogue lead-ins, venues, acts and
 * comic characters through. Every name below is a player id measured on the
 * served book + corpus (replaying the build's stamp over 316,718 sports rows).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stampPlayer, confidentPlayer, keepRoster, notAPlayerSlug } from '../lib/player-stamp';
import { playerSlugOf } from '../../app/lib/cards';
import { athleteName } from '../../app/lib/player-name';

const NONE = { player: null, playerSlug: null };

/** [the name run a reader handed back, a real title it came from] */
const JUNK: [string, string][] = [
  ['Opening Day', '1939 National Baseball Hall of Fame Opening Day Ticket Stub PSA VG 3 (MK)'],
  ['High Grade', 'High Grade 1966 Topps Baseball High Number PSA Graded Collection (4)'],
  ['Higher Grade', 'Higher Grade 1957 Topps Baseball Complete Set'],
  ['Thanksgiving Day', '1910 Arkansas vs. LSU Thanksgiving Day Game Advertising Pocket Mirror'],
  ['Newly Discovered', 'Newly Discovered 1909-13 M101-2 Sporting News Supplements Near-Complete Set - Joe Jackson'],
  ['Extremely Scarce', 'Extremely Scarce 1903 World Series Game Three ticket stub'],
  ['Printing Plate', '2016 Topps Tribute Mark Teixeira Rightful Recognition Certified Autograph Rainbow Set (6) Printing Plate'],
  ['Printing Plates', '2020 Topps Printing Plates Lot'],
  ['Black Printing Plate', '2019 Bowman Chrome Black Printing Plate 1/1'],
  ['Hobby Case', '2019 Panini Prizm Basketball Hobby Case'],
  ['Hobby Boxes', '2018 Panini Hobby Boxes (2)'],
  ['Cent Wrapper', 'Rare 1950 Bowman "Wild Man" 1 Cent Wrapper Variation'],
  ['Assorted Early', 'Assorted Early 1900s Tobacco & Caramel Card Collection w/Tolstoi Back (10)'],
  ['Most Likely', 'Rod Carew Flip-Up Sunglasses - Most Likely Game Used'],
  ['Actual Double', 'Shohei Ohtani Joins 50/50 Club - Actual Double Game-Used OML Manfred Jr. Baseball'],
  ['Holding Valuable', '16 Ty Cobb Type I Original Photo - Holding Valuable Game-Used Bat'],
  ['Draft Pick', '04 Topps First Edition Complete Set (249 Cards) - Featuring the LeBron James #1 Draft Pick'],
  ['Very Clean', 'Very Clean 1933 Goudey Lot'],
  ['Very Nice', 'Very Nice 1956 Topps Lot'],
  ['Power Plus', 'Signed 1963 Topps #242  Power Plus with Hank Aaron and Ernie Banks PSA VG-EX+ 4.5'],
  ['Madison Square Garden', '1968 Madison Square Garden Opening Night Program'],
  ['Comerica Park', 'Comerica Park Game-Used Base'],
  ['Forbes Field', 'Forbes Field Stadium Seat'],
  ['Rutgers Scarlet Knights', 'Rutgers Scarlet Knights Game-Used Helmet'],
  ['Toledo Mud Hens', 'Toledo Mud Hens Game-Worn Jersey'],
  ['Indiana Fever', 'Indiana Fever Team-Signed Basketball'],
  ['Led Zeppelin', 'Led Zeppelin Signed Album'],
  ['Pearl Jam', 'Pearl Jam Signed Poster'],
  ['Chevy Chase', 'Chevy Chase Signed "Fletch" Themed Basketball Jersey - Beckett'],
  ['Michael B. Jordan', 'Michael B. Jordan Signed Reyes Boxing Glove - Beckett'],
  ['Willie Nelson', 'Willie Nelson Signed Baseball'],
  ['Nelson Mandela', 'Nelson Mandela Signed Rugby Ball'],
  ['Stan Lee', 'Stan Lee Signed Item Lot of (2)—Both PSA/DNA Certified'],
  ["Larry O'brien", "miniature larry o'brien 2010 nba championship trophy"],
  ['Iron Man', '1964-1968 Marvel Tales of Suspense Iron Man/Captain America Double Feature Near-Complete Run'],
  ['Doctor Strange', '1964-1968 Marvel Strange Tales Doctor Strange/Nick Fury Double Feature Near-Complete Run'],
  ['Black Panther', '1966 Fantastic Four #52 Black Panther CGC 4.0'],
  ['Teenage Mutant Ninja', '1984 Teenage Mutant Ninja Turtles #1'],
];

/** athletes whose names share a word with the junk above — every one a real stamped player */
const REAL = [
  'Jason Day', 'Leon Day', 'Chan Ho Park', 'Early Wynn', 'Alex English', 'Germany Schaefer', 'Hulk Hogan',
  'Ten Million', 'Buck Weaver', 'Red Grange', 'Hope Solo', 'Derrick Rose', 'Floyd Patterson', 'Wally Post',
  'Ace Bailey', 'Chase Young', 'Dee Brown', 'Chief Bender', 'Branch Rickey', 'Pee Wee Reese', 'Cool Papa Bell',
  'Wilt Chamberlain', 'Peyton Manning', 'Buster Posey', 'Dusty Baker', 'Angel Pagan', 'Bo Nix', 'Tank Dell',
  'Justice Hill', 'Fat Lever', 'Ultimate Warrior', 'Pepper Martin', 'Eden Hazard', 'Cam Ward', 'Michael Jordan',
  'Lee Smith', 'Jordan Love', 'Isaiah Likely', 'John Lynch', 'Dick Tiger', 'Kaiser Wilhelm', 'John Kruk', 'Babe Ruth', 'Dummy Hoy', 'Fielder Jones', 'Mercury Morris',
];

test('the athlete test names no player for a catalogue lead-in, venue, club, act or character', () => {
  for (const [run, title] of JUNK) assert.equal(athleteName(run, title), null, run);
});

test('real athletes who share a word with the junk still read', () => {
  for (const n of REAL) assert.equal(athleteName(n, `${n} Signed Baseball`), n, n);
});

test('a given name that is also a lead word keeps it when a caption follows: "Early Wynn Cleveland" is Early Wynn', () => {
  // both ends used to be trimmed in one step and the result kept only if it still read as a name: tail + lead
  // left "Wynn", which does not, so NOTHING was trimmed and "Early Wynn Cleveland" was minted as a player
  assert.equal(athleteName('Early Wynn Cleveland', '1953 Topps #61 Early Wynn Cleveland Indians PSA 8'), 'Early Wynn');
  assert.equal(athleteName('Early Wynn Pitching', '1960 Topps Early Wynn Pitching'), 'Early Wynn');
  assert.equal(athleteName('Early Wynn', '1953 Topps #61 Early Wynn PSA 8'), 'Early Wynn');
  // the lead word is still a lead word in front of a full name, with or without a caption after it
  assert.equal(athleteName('Early Mickey Mantle', 'Early Mickey Mantle Signed Photo'), 'Mickey Mantle');
  assert.equal(athleteName('Early Babe Ruth Boston', 'Early Babe Ruth Boston Red Sox Photograph'), 'Babe Ruth');
});

test('a praise word or a caption around a real name is trimmed, not minted as a second player', () => {
  assert.equal(athleteName('Amazing Babe Ruth', 'Amazing Babe Ruth Signed Baseball'), 'Babe Ruth');
  assert.equal(athleteName('Actual Vladimir Guerrero Jr.', 'The Actual Vladimir Guerrero Jr. Home Run Baseball'), 'Vladimir Guerrero Jr.');
  assert.equal(athleteName('Modern Brooks Robinson', 'Modern Brooks Robinson Signed Photo'), 'Brooks Robinson');
  assert.equal(athleteName('Unreleased Mickey Mantle', 'Unreleased Mickey Mantle Proof'), 'Mickey Mantle');
  assert.equal(athleteName('Lionel Messi Argentina', 'Lionel Messi Argentina Match-Worn Shirt'), 'Lionel Messi');
  assert.equal(athleteName('Marshawn Lynch Preseason', 'Marshawn Lynch Preseason Game-Used Football'), 'Marshawn Lynch');
  assert.equal(athleteName('LeBron James Certified', 'LeBron James Certified Autograph'), 'LeBron James');
});

test('notAPlayerSlug: the junk slugs, never a surname English or a given name Germany', () => {
  for (const [run] of JUNK) assert.equal(notAPlayerSlug(playerSlugOf(run)!), true, run);
  for (const s of ['united-states', 'pele-brazil', 'texas-tech', 'stuart-pearce-england', 'scotty-cameron']) assert.equal(notAPlayerSlug(s), true, s);
  for (const s of ['alex-english', 'woody-english', 'doug-english', 'germany-schaefer', 'germany-smith', 'john-kruk', 'jason-day', 'chan-ho-park', 'early-wynn']) {
    assert.equal(notAPlayerSlug(s), false, s);
  }
});

test('stampPlayer: the build read is gated like the kept and re-read ids', () => {
  const roster = keepRoster(new Set(['high-grade', 'opening-day', 'alex-english']), ['opening-day', 'thanksgiving-day', 'john-kruk']);
  assert.equal(roster.has('high-grade'), true, 'the card-known set is the caller’s — the stamp gates it');
  assert.equal(roster.has('thanksgiving-day'), false, 'a junk roster-free read never joins the keep roster');
  // read: a junk read is no player, and it clears nothing better than itself
  const a = { title: 'High Grade 1966 Topps Baseball High Number PSA Graded Collection (4)', playerSlug: null as string | null, playerName: null as string | null };
  assert.equal(stampPlayer(a, { player: 'High Grade', playerSlug: 'high-grade' }, roster), 'none');
  assert.equal(a.playerSlug, null);
  assert.equal(a.playerName, null);
  // kept: the stored junk id of an earlier build is cleared (236 served rows carry opening-day)
  const b = { title: '1939 National Baseball Hall of Fame Opening Day Ticket Stub PSA VG 3 (MK)', playerSlug: 'opening-day' as string | null, playerName: 'Opening Day' as string | null };
  assert.equal(confidentPlayer(b.playerSlug, b.playerName, b.title, roster), null);
  assert.equal(stampPlayer(b, NONE, roster), 'cleared');
  assert.equal(b.playerSlug, null);
  // reread: the wider-roster read cannot mint it either
  const c = { title: 'Opening Day Game-Used Baseball', playerSlug: null as string | null, playerName: null as string | null };
  assert.equal(stampPlayer(c, NONE, roster, () => ({ player: 'Opening Day', playerSlug: 'opening-day' })), 'none');
  // a junk read does not throw away the confident id the row already has
  const d = { title: 'High Grade John Kruk Game-Used Bat', playerSlug: 'john-kruk' as string | null, playerName: 'John Kruk' as string | null };
  assert.equal(stampPlayer(d, { player: 'High Grade', playerSlug: 'high-grade' }, roster), 'kept');
  assert.equal(d.playerSlug, 'john-kruk');
  // …and a real read is untouched
  const e = { title: 'Alex English Game-Worn Denver Nuggets Jersey', playerSlug: null as string | null, playerName: null as string | null };
  assert.equal(stampPlayer(e, { player: 'Alex English', playerSlug: 'alex-english' }, roster), 'read');
  assert.equal(e.playerSlug, 'alex-english');
});
