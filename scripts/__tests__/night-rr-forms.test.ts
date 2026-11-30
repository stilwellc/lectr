/**
 * Item 12 (Nov 29 2026) — RR Auction cross-form pools, the INPUT side.
 *
 * No stamp on an RR row says what the piece is: formKey is 'unknown' on
 * 226,887 of 249,980 served RR rows; itemClass exists on culture slugs only
 * (53,514 RR rows on the space / science / sports slugs have none), lumps a
 * signature, a signed book, a signed baseball and a first-day cover as
 * 'autograph-other' (29,718) and a letter with a document, and reads the
 * first noun ("Les Paul Signed Photographs" → instrument). autographFormOf
 * (scripts/lib/sub-cats) reads one closed set of forms off the title for
 * every slug; stampItemForm writes it as `itemForm`. Every title is a real
 * RR row; the comment is the itemClass it carries today.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autographFormOf, stampItemForm, AUTOGRAPH_FORMS, subCatOf } from '../lib/sub-cats';

const F = (t: string) => autographFormOf(t);

test('the audit pool: one signer, five forms — each reads its own', () => {
  assert.equal(F('Babe Ruth Signed Photograph'), 'signed-photo');
  assert.equal(F('Babe Ruth Typed Letter Signed'), 'letter');
  assert.equal(F('Babe Ruth Document Signed'), 'document');
  assert.equal(F('Babe Ruth Signature'), 'signature');
  assert.equal(F('Babe Ruth Signed Baseball'), 'ball');
  assert.equal(F('Babe Ruth Signed Check'), 'check');
  assert.equal(new Set(['Signed Photograph', 'Typed Letter Signed', 'Document Signed', 'Signature', 'Signed Baseball', 'Signed Check'].map(x => F(`Babe Ruth ${x}`))).size, 6);
});

test('rows with NO form stamp today (space / science / sports slugs: no itemClass)', () => {
  assert.equal(F('John Glenn Signed Photograph'), 'signed-photo');
  assert.equal(F('Thomas Edison Autograph Letter Signed on "Cement Chemists"'), 'letter');
  assert.equal(F('Robert Oppenheimer Typed Letter Signed to MIT Researcher - PSA NM-MT 8'), 'letter');
  assert.equal(F('Ingemar Johansson Document Signed'), 'document');
  assert.equal(F('Jackie Robinson Signature'), 'signature');
  assert.equal(F('Rod Carew Baseball'), 'ball');
  assert.equal(F('Michael Jordan Basketball'), 'ball');
  assert.equal(F('Mickey Mantle Book'), 'book');
  assert.equal(F('Gemini 5 Signed Launch Day Cover'), 'cover');
  assert.equal(F('Richard Nixon Signed Apollo 11 Lunar Landing Cover'), 'cover');
  assert.equal(F('Thomas Edison Original Vintage Photograph (ca. 1930)'), 'photo');
  assert.equal(F("Torino 2006 Winter Olympics Silver Winner's Medal"), 'medal');
  assert.equal(F('Sapporo 1972 Winter Olympics Torch'), 'torch');
  assert.equal(F("Stockholm 1912 Olympics Competitor's Badge"), 'badge');
  assert.equal(F('Mario Lemieux Hockey Jersey'), 'garment');
  assert.equal(F('Jim Brown Football Jersey'), 'garment');
  assert.equal(F('Roberto Duran Boxing Glove'), 'equipment');
  assert.equal(F('Charlie Duke Signed Apollo Lunar Module Model'), 'model');
  assert.equal(F('Wayne Gretzky Signed 1991-92 UD Hockey Card - BAS 10'), 'card');
  assert.equal(F('Linus Pauling Twice-Signed Oversized Sketch - Molecular Structure of Vitamin C'), 'artwork');
});

test("the 'autograph-other' catch-all and the 'document' lump split by form", () => {
  // itemClass autograph-other
  assert.equal(F('James K. Polk Signature as President - PSA NM-MT 8'), 'signature');
  assert.equal(F('Johannes Brahms Calling Card'), 'signature');
  assert.equal(F('Andrew Carnegie Book'), 'book');
  assert.equal(F('Five Presidents Signed Book - The Smithsonian Treasury: The Presidents'), 'book');
  assert.equal(F('Mother Teresa First Day Cover'), 'cover');
  assert.equal(F('Bill Clinton Baseball'), 'ball');
  assert.equal(F('Frederic-Auguste Bartholdi Signed Print'), 'print');
  assert.equal(F('Ronald Reagan Signed 1967 Dinner Invitation - PSA NM-MT 8'), 'program');
  assert.equal(F('Roy Lichtenstein Signed Postcard'), 'letter');
  // itemClass document
  assert.equal(F('Franklin D. Roosevelt Typed Letter Signed'), 'letter');
  assert.equal(F('Bram Stoker Handwritten Letter Signed'), 'letter');
  assert.equal(F('Franklin Pierce Document Signed as President'), 'document');
  assert.equal(F('Martin Van Buren Endorsement'), 'document');
  assert.equal(F('Richard Wagner Autograph Manuscript Signed, Announcing the Premiere of \'Der Ring des Nibelungen\''), 'manuscript');
  assert.equal(F('Harry Houdini Autograph Quotation Signed: "Secure Knots, Secures Not Houdini"'), 'manuscript');
  assert.equal(F('Grace Slick Handwritten Lyrics'), 'manuscript');
  assert.equal(F('Charles Schulz Signed Check - PSA NM-MT 8'), 'check');
});

test('a signed form outranks an object noun in the title (wrong itemClass today)', () => {
  assert.equal(F('Les Paul Signed Photographs'), 'signed-photo');                       // instrument
  assert.equal(F('Guitar Greats Signed Photograph'), 'signed-photo');                   // instrument
  assert.equal(F('Academy Award Winners (4) Signed Photographs - Walter Brennan, Fredric March'), 'signed-photo'); // award
  assert.equal(F('Academy Award–Winning Composers Signatures'), 'signature');           // award
  assert.equal(F('Academy Award Winners Signed Documents'), 'document');                // award
  assert.equal(F('Miles Davis Signature - PSA GEM MINT 10'), 'signature');              // card
  assert.equal(F('Charles Thomson Handwritten Check'), 'check');                        // document
  assert.equal(F("Marilyn Monroe Oversized Original 'White Dress' Photograph - PSA Type I"), 'photo'); // costume
});

test('what the form is OF or sold WITH is not the form', () => {
  assert.equal(F('Charles Dickens Signed Book - Sketches by Boz - Presented to a London Librarian'), 'book');
  assert.equal(F('Elton John Signed Album - Goodbye Yellow Brick Road'), 'record');
  assert.equal(F('Mowgli and Baloo production cel from The Jungle Book'), 'cel');
  assert.equal(F('Babe Ruth Signed Baseball with Letter of Provenance'), 'ball');
  assert.equal(F('Albert Einstein Signed Photograph with (5) Candids'), 'signed-photo');
  assert.equal(F("Walt Whitman Signed 'Leaves of Grass' Title Page"), 'signature');
  assert.equal(F('Harry S. Truman World War II-Dated Typed Letter Signed: "Some one has to stay home in order to keep the boys overseas supplied with checks"'), 'letter');
  assert.equal(F('John F. Kennedy Typed Letter Signed on Danger in Vietnam (1954): "We would have firmly urged the French then"'), 'letter');
  assert.equal(F('Johnny Cash Program Cover'), 'program'); // a programme's cover, never a postal cover
  assert.equal(F('Autograph Album Autograph Album'), 'signature');
});

test('names that hold a form word are not that form', () => {
  assert.equal(F('Lucille Ball and Desi Arnaz'), null);
  assert.equal(F('Bat Masterson'), null);
  assert.equal(F('Crosby, Stills, Nash, and Young Album'), 'record');
  assert.equal(F('Les Paul'), null);
  assert.equal(F('Baseball Hall of Famers Group Lot'), null);
  assert.equal(F('Baseball: Hall of Famers'), null);
  assert.equal(F('Apollo Program Kapton Foil'), null);
  assert.equal(F('Ariana Grande Signed Bowling Pin'), null);
  assert.equal(F('Colt Model 1849 Pocket Revolver Revolver'), null);
  assert.equal(F("Rusty Schweickart’s Apollo 9 Flown Four-leaf Clover"), null);
});

test('two forms sold together are one mixed lot; a bare name states no form', () => {
  assert.equal(F('Tom Seaver Signed Photograph and Ball'), 'mixed');
  assert.equal(F('Gerald Ford Book and Typed Letter Signed'), 'mixed');
  assert.equal(F('Alfred E. Smith Signed Photograph and Typed Letter Signed'), 'mixed');
  assert.equal(F('Red Cloud Signature and Photograph'), 'mixed');
  assert.equal(F('STS-31 Flown Flag and Patch'), 'mixed');
  for (const t of ['Woodrow Wilson', 'Joan Crawford', 'Mickey Mantle', 'Charles Darwin', 'Apollo Astronauts', 'Lillian Gish Group Lot', '']) assert.equal(F(t), null, t);
  // RR's older narrative headline: only a paper form is read off the prose, never an object noun
  assert.equal(F('Winfield Scott: Scott grants the famed painter of the American West a pass “to visit the U. S. camps on both sides”'), null);
  assert.equal(F('Audie Murphy: The Medal of Honor–winning actor visiting Fort Lewis for To Hell and Back'), null);
  assert.equal(F("Mel Ott: Gorgeous photo of Ott's terrific swing"), 'photo');
  assert.equal(F('Abraham Lincoln: Lincoln gives an 1860 check to the Illinois drugstore where he purchased his brandy'), 'check');
});

test('stampItemForm: RR rows only, idempotent, cleared when the title names no form; subCat is untouched', () => {
  const a: { auctionHouse: string; title: string; itemForm?: string | null } = { auctionHouse: 'RR Auction', title: 'John Glenn Signed Photograph' };
  assert.equal(stampItemForm(a), true);
  assert.equal(a.itemForm, 'signed-photo');
  assert.equal(stampItemForm(a), false);
  const b = { auctionHouse: 'RR Auction', title: 'Woodrow Wilson', itemForm: 'letter' as string | null };
  assert.equal(stampItemForm(b), true);
  assert.equal('itemForm' in b, false);
  const c: { auctionHouse: string; title: string; itemForm?: string | null } = { auctionHouse: 'Goldin', title: 'Babe Ruth Signed Baseball' };
  assert.equal(stampItemForm(c), false);
  assert.equal(c.itemForm, undefined);
  for (const t of ['John Glenn Signed Photograph', 'Rod Carew Baseball', 'Gerald Ford Book and Typed Letter Signed']) assert.ok((AUTOGRAPH_FORMS as readonly string[]).includes(F(t)!), t);
  // the sub-category stamp keeps its three fields (the form is a separate key)
  assert.deepEqual(Object.keys(subCatOf({ artist: 'autographs', title: 'Rod Carew Baseball', auctionHouse: 'RR Auction' })).sort(), ['drill', 'flown', 'subCat']);
});
