/**
 * sub-cats.ts — the sub-category taxonomy stamps (Collin-approved tree,
 * Jul 31 2026). Two levels below the vertical:
 *
 *   subCat — the KIND within a vertical (sports: cards/game-used/tickets…;
 *            watches: wristwatches/pocket-watches/clocks; art: prints/originals…)
 *   drill  — the performance split within a kind (sport for sports kinds,
 *            model family for wristwatches, subject domain for culture,
 *            program for space, material for design)
 *   flown  — space-only boolean (flown vs not-flown is its own A-vs-B)
 *
 * Everything here is ADDITIVE metadata: no engine (comps/value/backtest)
 * reads these fields. Stamped corpus-wide by corpus-normalize (idempotent,
 * deterministic — derived purely from existing fields, so re-runs converge).
 */
import { ARTIST_MARKET } from '../../app/constants';
import { SUBJECT_DOMAINS } from './subject-domains';
import { subjectNameOf } from './subject-name';
import { NON_SPORT_TCG_RE } from './classify';
import { isCardLotTitle } from '../../app/lib/cards';
import { leadYearOf } from '../../app/lib/lead-year';
import { sportOf } from '../../app/utils';
import { CRIME_EXTRA_RE, isCrimeTitle, HIST_MUSIC_RE, MERCURY_CAPSULE_RE, POKE_VINTAGE_SET_RE, isShowbizTitle, sportsMemSubOf } from '../../app/lib/taxonomy';

type Lot = Record<string, unknown>;

// ── sports ──────────────────────────────────────────────────────────────────
const SPORTS_KIND: Record<string, string> = {
  'sports-cards': 'cards',
  'game-used': 'game-used',
  'sports-memorabilia': 'memorabilia',
  'tickets-passes': 'tickets',
  'trophies-awards': 'trophies',
  // Aug-2026 expansion pseudo-artists (REA/H&S/SCP/Lelands/ML/LOTG) — absent
  // from this map, stampSubCats was WIPING their crawler-stamped subCats
  // (~280k rows, Aug 13 audit)
  'graded-cards': 'cards',
  'memorabilia': 'memorabilia',
  'autographs': 'autographs',
  'unopened-wax': 'wax',
  'type-1-photos': 'photos',
  'programs-publications': 'programs',
  'equipment-artifacts': 'equipment',
};
// Goldin's stamped sport values → our drill slugs
const SPORT_SLUG: Record<string, string> = {
  'Basketball': 'basketball', 'Baseball': 'baseball', 'Football': 'football',
  'Soccer': 'soccer', 'Hockey': 'hockey', 'Boxing / MMA': 'boxing-mma',
  'Golf': 'golf', 'Racing': 'racing', 'Tennis': 'tennis', 'Olympics': 'olympics',
  'Wrestling': 'wrestling',
};
export const sportSlugOf = (raw: unknown): string | null =>
  typeof raw === 'string' ? SPORT_SLUG[raw] ?? null : null;

/** (r9) THE `sport` STAMP: one rule for the crawl and every build.
 *  `sport` is a TITLE read (app/utils sportOf) on the five sports slugs the
 *  crawler tags, except where the HOUSE names the sport (NFL Auction, MLB
 *  Auctions stamp it from the source). It used to be written only by
 *  ray-crawl, for the house it crawled that night, so a rule fix reached a row
 *  only when its house next crawled cleanly: the r8 full-name fix never
 *  reached Goldin's Jordan Love / Walker / Lawlar cards (the Goldin leg failed
 *  its invariant gate and the segment rode last-good), and an archive segment
 *  is never crawled at all. The stale bare-"Jordan" stamp fed every reader
 *  downstream: the drill (subCatOf reads `sport` first), the learned player →
 *  sport map (an REA "Mosaic Football" Jordan Love card read basketball off
 *  it), the entity discipline and players.json. corpus-normalize re-reads
 *  every stamp on every build (restampTitleSports); ray-crawl stamps with the
 *  same rule (titleSportStamp). */
export const HOUSE_SPORT_HOUSES: ReadonlySet<string> = new Set(['NFL Auction', 'MLB Auctions']);
export const TITLE_SPORT_SLUGS: ReadonlySet<string> = new Set(['sports-cards', 'game-used', 'trophies-awards', 'tickets-passes', 'sports-memorabilia']);
/** the sport stamp a row should carry: a label, null (a title-read slug whose
 *  title names no sport), or undefined (no stamp) */
export function titleSportStamp(l: { artist?: unknown; auctionHouse?: unknown; title?: unknown; sport?: unknown }): string | null | undefined {
  if (HOUSE_SPORT_HOUSES.has(String(l.auctionHouse || ''))) return typeof l.sport === 'string' || l.sport === null ? l.sport as string | null : undefined;
  if (TITLE_SPORT_SLUGS.has(String(l.artist || ''))) return sportOf(String(l.title || ''));
  return undefined;
}
/** re-derive, in place, every stamp the crawler wrote (idempotent): a row that
 *  carries `sport` is re-read with today's rule — on the sports market from its
 *  title (it may since have moved slug: a Goldin game-used row the classifier
 *  re-filed as an autograph keeps a title read), off it cleared, as the crawl
 *  clears it. A row the crawler never stamped stays unstamped (its drill reads
 *  the learned maps, as before). Counts by old → new. */
export function restampTitleSports(lots: Lot[]): { changed: number; byChange: Record<string, number> } {
  let changed = 0;
  const byChange: Record<string, number> = {};
  for (const l of lots) {
    if (!('sport' in l) || HOUSE_SPORT_HOUSES.has(String(l.auctionHouse || ''))) continue;
    const want = ARTIST_MARKET[l.artist as keyof typeof ARTIST_MARKET] === 'sports' ? sportOf(String(l.title || '')) : undefined;
    const had = l.sport;
    if (want === undefined) { if (had === undefined) continue; delete l.sport; }
    else { if (had === want) continue; l.sport = want; }
    if ((had ?? null) === (want ?? null)) continue;
    changed++;
    const k = `${had ?? '∅'}→${want ?? '∅'}`;
    byChange[k] = (byChange[k] || 0) + 1;
  }
  return { changed, byChange };
}

// (wave 2) the sport a sports lot's OWN words name, when no house stamp or
// learned player says so — the expansion houses (REA / H&S / Lelands / LOTG /
// ML / SCP) stamp no sport, so ~385 audited vintage baseball cards, tickets
// and signed balls carried no drill. Ordered: explicit sport words, then
// leagues / events, then franchise names unique to one sport, then the
// pre-war set codes and vintage issues (all baseball once the non-sport
// issues are out of the vertical — classify.ts sportsHouseCardLotKind).
const SPORT_WORDS: [string, RegExp][] = [
  ['boxing-mma', /\b(?:boxing|boxers?|heavyweight|middleweight|welterweight|lightweight|ufc|mma|prize ?fight(?:ers?|s)?|fight[- ]worn|title fight|bout|abe attell|jack dempsey|gene tunney|joe louis|rocky marciano|jack johnson|john l\.? sullivan|jim corbett|bob fitzsimmons|jim jeffries|stanley ketchel|sam langford|joe gans|max schmeling|max baer|jersey joe walcott|ezzard charles|sugar ray robinson|muhammad ali|cassius clay|joe frazier|george foreman|sonny liston|floyd patterson|sugar ray leonard|marvin hagler|mike tyson|jack sharkey|primo carnera|battling nelson|terry mcgovern)\b/i],
  // (wave 3) the old club names a golf lot is titled by ("A JEAN GASSIAT PUTTER")
  ['golf', /\b(?:golf|golfer|pga|masters tournament|ryder cup|british open|putters?|niblicks?|mashies?|cleeks?|featherie|feathery|gutty|gutta[- ]percha ball|long-nosed (?:long )?(?:spoon|driver|putter|play ?club)|play ?clubs?|baffing spoon|driving iron|(?:rut|rake|track|smooth-faced|lofting) iron|bramble-pattern ball|caddie)\b/i],
  ['tennis', /\b(?:tennis|wimbledon|us open tennis)\b/i],
  ['racing', /\b(?:nascar|formula (?:1|one)|f1|indy ?500|racing|daytona 500)\b/i],
  ['wrestling', /\b(?:wrestling|wrestler|wrestlemania|wwe|wwf|wcw)\b/i],
  ['olympics', /\b(?:olympics?|olympic games)\b/i],
  ['hockey', /\b(?:hockey|nhl|stanley cup|puck|maple leafs|canadiens|red wings|blackhawks|bruins)\b/i],
  // (wave 3) WNBA and the Hoops card brand ("SkyBox Hoops", "NBA Hoops")
  ['basketball', /\b(?:basketballs?|nba|wnba|aba|final four|lakers|celtics|knicks|76ers|pistons|warriors|harlem globetrotters|hoops)\b/i],
  // (Oct 8 sports audit, E9) association football before American football: a
  // "1994 World Cup … Rose Bowl" / "FIFA … Football Federation" lot is soccer
  ['soccer', /\b(?:soccer|fifa|(?<!dubai |rugby |cricket |hockey |golf |ski )world cup(?! of hockey)|premier league|la liga|champions league|fc barcelona|real madrid|manchester united|boca juniors|international (?:[a-z-]+ )?(?:shirt|cap)|match programmes?|f\.?a\.? ?cup|west ham|tottenham|hotspur|arsenal|chelsea|everton|hibernian|aston villa|newcastle united|leeds united|sheffield (?:united|wednesday)|manchester city|celtic)\b/i],
  ['football', /\b(?:footballs?|nfl|afl|super bowl|heisman|rose bowl|packers|steelers|cowboys|49ers|redskins|buccaneers|seahawks|bengals)\b/i],
  ['baseball', /\b(?:baseballs?|base ball|b\.b\.c\.|mlb|world series|home runs?|perfect game|no-hitter|lineup cards?|line-up cards?|louisville slugger|national league|american league|federal league|negro leagues?|pcl|yankees|red sox|white sox|dodgers|cubs|mets|phillies|orioles|pirates|tigers|indians|athletics|brewers|astros|padres|mariners|expos|twins|royals|braves|reds|senators|browns|doves|red stockings|highlanders|superbas|beaneaters|naps)\b/i],
];
/** pre-war set codes and vintage issues that are baseball (T206, E90, N172, D304, M116, W551, R319, Goudey, Old Judge …) */
const BASEBALL_ISSUE_RE = /^\s*(?:\d{1,3}\s+)?(?:(?:19|18)\d\d(?:-\d{2,4})?\s+)?(?:[TEDMNRW]-?\d{1,3}(?:-\d)?|N-?Unc)\b|\b(?:goudey|play ball|cracker jack|zeenut|old judge|delong|diamond stars|turkey red|sporting life|bazooka|double play|red man|kahn'?s|exhibits?|leaf|callahan|perez-steele|american caramel|tango (?:brand )?eggs|mayo'?s cut plug|kalamazoo bats|max stein)\b/i;
/** (wave 3) the pre-war BASEBALL catalogue codes wherever the title names them
 *  ("1909-11 American Caramel E90-1 Joe Jackson", "All (3) 1909-1911 T206
 *  Christy Mathewson Poses") — the leading-code test above misses a code after
 *  a lot count or a maker name. Only the codes that are baseball-only issues. */
const BASEBALL_CODE_ANY_RE = /\b(?:T20[1-7]|T21[3-6]|T222|E9\d|E1[0-4]\d|M101|M116|N167|N172|N284|N300|D3\d\d)(?:-\d)?\b/;
/** (wave 4) pre-war issues that are BASEBALL-only (R331 National Chicle is
 *  football, T9 / T218 / N162 boxers and champions — the catalogue letter
 *  alone does not say baseball) */
const PREWAR_BASEBALL_ISSUE_RE = /\bR319\b|\bgoudey\b|\bplay ball\b|\bcracker jack\b|\bzeenut\b|\bold judge\b|\bdelong\b|\bdiamond stars\b|\bbatter-up\b|\bsporting (?:news|life)\b/i;
/** association football / cricket / rugby lots carry no drill of ours (and a
 *  London "Football Memorabilia" sale is soccer) */
const NO_SPORT_DRILL_RE = /\b(?:cricket|rugby|polo|croquet|rowing|regatta|curling)\b/i;
export function sportFromText(title: string): string | null {
  for (const [sport, re] of SPORT_WORDS) if (re.test(title)) return sport;
  return BASEBALL_ISSUE_RE.test(title) || BASEBALL_CODE_ANY_RE.test(title) ? 'baseball' : null;
}
/** (wave 3) the sport words only — no vintage-issue brand ("Leaf", "Exhibits"
 *  print every sport today): the evidence a learned player / set map may
 *  vote with */
export function sportWordOf(title: string): string | null {
  for (const [sport, re] of SPORT_WORDS) if (re.test(title)) return sport;
  return BASEBALL_CODE_ANY_RE.test(title) ? 'baseball' : null;
}
/** (wave 3) the vintage card houses (REA, H&S, Memory Lane, LOTG, SCP, Lelands) */
const VINTAGE_CARD_HOUSES = new Set(['REA', 'Huggins & Scott', 'Lelands', 'Love of the Game', 'SCP', 'Memory Lane']);
/** non-sport / non-baseball issue words the vintage-house prior must not read
 *  as baseball (Buffalo Bill cabinets, "Chiefs and Rulers" albums, Adventure gum) */
const NON_BASEBALL_ISSUE_RE = /\b(?:cabinets?|albums?|chiefs|rulers|actors?|actress(?:es)?|adventure|presidents?|indian|wild west|buffalo bill|circus|military|war|flags|birds|animals|cowboys?)\b/i;
/** (wave 3) the houses whose "Football" sales are association football */
const UK_FOOTBALL_HOUSES = new Set(["Christie's", 'Bonhams']);
const SALE_SPORT_WORDS: [string, RegExp][] = [
  ['basketball', /\bnba\b|\bwnba\b|\bbasketball\b/i],
  ['golf', /\bgolf/i],
  ['olympics', /\bolympic/i],
  ['tennis', /\btennis\b|\bwimbledon\b/i],
  ['boxing-mma', /\bboxing\b|\bufc\b/i],
  ['hockey', /\bhockey\b|\bnhl\b/i],
  ['baseball', /\bbaseball\b|\bmlb\b|\bworld series\b/i],
  ['soccer', /\bsoccer\b|\bworld cup\b/i],
  ['racing', /\bmotor ?sport|\bracing\b|\bformula (?:1|one)\b|\bnascar\b/i],
  ['wrestling', /\bwrestling\b/i],
];
/** (wave 3) The sport a SINGLE-SPORT sale names ("Golfing Memorabilia",
 *  "Nba Auctions Summer Series", "Football Memorabilia" in London) — null for
 *  a mixed or multi-sport sale ("Cricket Tennis Golf Memorabilia", "Sporting
 *  Books And Memorabilia"). Sotheby's NBA sales print no sport in 30% of their
 *  titles; 1,529 Christie's football lots carried none and 514 read 'football'
 *  (American) off the word. */
export function sportOfSale(sale: string | null | undefined, house: string | null | undefined): string | null {
  const s = String(sale || '');
  if (!s || NO_SPORT_DRILL_RE.test(s) || /\btraditional sports?\b|\bsporting\b|\bsports\b/i.test(s)) return null;
  const hits = new Set<string>();
  for (const [sport, re] of SALE_SPORT_WORDS) if (re.test(s)) hits.add(sport);
  if (/\bnfl\b/i.test(s)) hits.add('football');
  if (/\bfootball\b/i.test(s)) hits.add(UK_FOOTBALL_HOUSES.has(String(house || '')) ? 'soccer' : 'football');
  return hits.size === 1 ? Array.from(hits)[0] : null;
}

// ── watches ─────────────────────────────────────────────────────────────────
// model families per maker, matched over `${reference} ${title}` lowercase.
// ORDER MATTERS: specific families before generic complications (a Daytona is
// a chronograph — daytona must win).
const WATCH_FAMILIES: Record<string, [string, RegExp][]> = {
  'rolex': [
    ['daytona', /daytona/], ['submariner', /submariner/], ['gmt-master', /gmt/],
    ['day-date', /day-?date/], ['datejust', /datejust/], ['explorer', /explorer/],
    ['sea-dweller', /sea-?dweller/], ['yacht-master', /yacht-?master/],
    ['milgauss', /milgauss/], ['air-king', /air-?king/], ['cellini', /cellini/],
    ['oyster-perpetual', /oyster ?perpetual|oysterperpetual/],
  ],
  'patek-philippe': [
    ['nautilus', /nautilus/], ['aquanaut', /aquanaut/], ['calatrava', /calatrava/],
    ['world-time', /world ?time|heures universelles/], ['ellipse', /ellipse/],
    ['gondolo', /gondolo/], ['twenty-4', /twenty.?4/],
    ['perpetual-calendar', /perpetual calendar|quantieme perpetuel|quantième perpétuel/],
    ['chronograph', /chronograph|chronographe/],
  ],
  'audemars-piguet': [
    ['royal-oak', /royal ?oak/], ['millenary', /millenary/],
    ['jules-audemars', /jules audemars/], ['perpetual-calendar', /perpetual calendar/],
    ['chronograph', /chronograph/],
  ],
  'cartier': [
    ['tank', /\btank\b/], ['santos', /santos/], ['panthere', /panth[eè]re/],
    ['crash', /crash/], ['ballon-bleu', /ballon bleu/], ['pasha', /pasha/],
    ['tortue', /tortue/], ['baignoire', /baignoire/],
  ],
  'omega': [
    ['speedmaster', /speedmaster/], ['seamaster', /seamaster/],
    ['constellation', /constellation/], ['de-ville', /de ?ville/],
  ],
};

// ── culture ─────────────────────────────────────────────────────────────────
// itemClass (stamped by stampCultureAxes) → kind rollup
const CULT_KIND: Record<string, string> = {
  'signed-photo': 'photos', 'photo': 'photos',
  'document': 'documents', 'signed-cut': 'documents', 'check': 'documents', 'script': 'documents',
  'autograph-other': 'autographs',
  'costume': 'worn-personal',
  'instrument': 'instruments', 'award': 'awards', 'prop': 'props',
  'poster': 'posters', 'record': 'records', 'ticket': 'tickets',
  // (Oct 8) animation cels / production drawings were stamped itemClass
  // 'cel-art' but rolled up to 'other'
  'cel-art': 'cel-art',
};
// (wave 3) the domain a culture lot's OWN words name, when no curated subject
// does — 97k culture lots carried no drill (RR's "<Name> Signed Photograph /
// Letter" titles, Goldin's "Type I Original Photo" captions). The object /
// office words are read in the title, then the head of the description; the
// EARLIEST-named domain wins ("Hendrix … Concert Full Ticket" is music,
// "Impeachment Trial Pass" political). Royalty needs a title + name ("Queen
// Victoria", "King Louis XIII"): Queen the band is music.
const CULT_TEXT_DOMAIN: [RegExp, string][] = [
  [/\b(?:astronauts?|cosmonauts?|nasa|apollo \d+|space shuttle|mercury seven|moonwalkers?)\b/i, 'space-science'],
  [/\b(?:signers? of the declaration|declaration (?:of independence )?signers?|presidents?|presidential|vice[- ]president|first lady|white house|senat(?:e|ors?)|congress(?:man|woman|ional)?|impeachment|(?:presidential|political) campaign|campaign (?:buttons?|posters?|pins?|banners?|ribbons?|badges?)|inaugura(?:l|tion)|jugate|supreme court|chief justice|governor|secretary of state|prime minister|parliament|mayor|ambassador|electoral|confederate president|political)\b/i, 'political'],
  [/\b(?:led zeppelin|concerts?|tour (?:posters?|programs?|books?|jackets?|shirts?|pass(?:es)?)|(?<!(?:photo|photograph|autograph|stamp|scrap|sticker|card|cabinet card) )albums?(?!\s+pages?)|rock band|the band|band[- ](?:signed|members?)|guitars?|singers?|songs?|songwriter|lyrics?|rock (?:and|&|n'?) roll|vinyl|gold record|platinum record|grammy|drum ?sticks?|drumheads?|setlist|set list|stage[- ](?:worn|played|used)|backstage|recording|motown|woodstock|orchestra|opera|symphony|composer|musical quot\w*|musical score|ballroom)\b/i, 'music'],
  [/\b(?:films?|movies?|motion picture|screen[- ](?:used|worn|matched)|production[- ](?:made|used|drawing|cels?|art)|film studios?|actors?|actress(?:es)?|one[- ]sheets?|lobby cards?|animation|animated|cels?|walt disney|disney|television|tv series|tv show|sitcom|episode|ursa|oscars?|academy awards?|emmys?|hollywood|filmmakers?|screenplay|shooting script|movie poster|dicaprio|winslet)\b/i, 'hollywood'],
  [/\b(?:wwii|ww2|wwi|world war|army|navy|naval|admiral|soldiers?|battle(?:ship|field)?|regiment(?:al)?|air aces?|luftwaffe|military|marine corps|usmc|usaf|pearl harbor|d-day|nazi|third reich|medal of honor|fighter pilot|(?:civil|revolutionary) war(?![- ](?:dated|date))|war of 1812|continental army|confederate|union army)\b/i, 'military'],
  // (Oct 8) ~28k historical culture lots fell to Entertainment for want of a
  // cue: the notorious (crime), the aviators and polar explorers (aviation —
  // filed military before), and the event / document / church words
  [/\b(?:gangsters?|mobsters?|mafia|mug ?shots?|outlaws?|bootlegg(?:er|ers|ing)|wanted poster|alcatraz|bank robber|serial killer|al capone|john dillinger|bonnie (?:and|&) clyde|clyde barrow|bonnie parker|baby face nelson|pretty boy floyd|machine gun kelly|billy the kid|jesse james|bugsy siegel|lucky luciano|dutch schultz|charles manson|lee harvey oswald|jack ruby|john wilkes booth|lizzie borden)\b/i, 'crime'],
  // (Oct 9 labels audit) the Massacre, the Capone family, the New York families
  [CRIME_EXTRA_RE, 'crime'],
  [/\b(?:aviation|aviators?|aviatrix|aeronaut\w*|airplanes?|aeroplanes?|airships?|(?<!led )zeppelin|hindenburg|lindbergh|spirit of st\.? louis|wright brothers|orville wright|wilbur wright|kitty hawk|amelia earhart|earhart|wiley post|bl[eé]riot|north pole|south pole|antarctic\w*|arctic expedition|polar expedition|peary|shackleton|amundsen|nansen|richard e\.? byrd|admiral byrd)\b/i, 'aviation'],
  // the Titanic of the 1997 film (a screen-used prop, a DiCaprio still) is film
  [/\b(?:titanic\b(?!.*\b(?:screen[- ](?:used|worn|matched)|production[- ](?:used|made)|dicaprio|winslet|james cameron|props?|1953|1997|20th century[- ]fox)\b)|lusitania|newspapers?|colonial (?:currency|notes?|bills?)|continental currency)\b/i, 'historic'],
  // case-sensitive church titles: John Pope the Union general is not a pope
  [/\b(?:Pope|POPE) (?:John|JOHN|Paul|PAUL|Pius|PIUS|Benedict|BENEDICT|Francis|FRANCIS|Leo|LEO|Gregory|Clement|Urban|Innocent|Sixtus|Julius)\b|\b(?:[Pp]apal|PAPAL|[Vv]atican|VATICAN|[Aa]rchbishop|ARCHBISHOP)\b|\b(?:[Cc]ardinal|CARDINAL) [A-Z]|\b(?:[Ss]aint|SAINT) (?:Teresa|Mother Teresa|John Paul|Padre Pio|Bernadette|Junipero|Elizabeth Ann Seton|Katharine Drexel)\b/, 'historic'],
  // case-sensitive: a royal title + a capitalised name ("King Louis XIII",
  // "QUEEN VICTORIA"); Prince the musician is not royalty
  [/\b(?:[Kk]ing|KING) (?:George|GEORGE|Louis|LOUIS|Henry|HENRY|Edward|EDWARD|Charles|CHARLES|William|WILLIAM|James|JAMES|Richard|RICHARD|Philip|PHILIP|Ferdinand|Francis|FRANCIS|Frederick|Gustav|Henri|Wilhelm|Christian|Olav|Alexander|Peter|Khalid|Fahd|Saud|Haakon|Leopold|Alfonso|Carlos|Juan|Umberto|Victor|Farouk|Hussein|Faisal|Kalakaua|Kamehameha)\b|\b(?:[Qq]ueen|QUEEN) (?:[Vv]ictoria|VICTORIA|[Ee]lizabeth|ELIZABETH|[Mm]ary|MARY|[Aa]nne|ANNE|[Mm]other|MOTHER|[Aa]lexandra|[Cc]harlotte|[Mm]arie)|\b(?:[Pp]rince|PRINCE)(?:ss|SS)? (?:of|OF) [A-Z]|\b(?:[Pp]rincess|PRINCESS) (?:Diana|DIANA|Grace|GRACE|Margaret|MARGARET|Anne|ANNE|Alexandra)\b|\b(?:[Pp]rince|PRINCE) (?:Albert|Charles|Philip|William|Harry|Edward|Andrew|Rainier|Henry|Frederick|Louis)\b|\b(?:[Ee]mperor|EMPEROR|[Ee]mpress|EMPRESS|[Cc]zar|CZAR|[Tt]sar|TSAR)\b|\b(?:[Rr]oyal [Ff]amily|[Dd]uke of|[Dd]uchess of|DUKE OF|DUCHESS OF)|\b(?:[Gg]rand [Dd]uke|[Gg]rand [Dd]uchess|GRAND DUKE|GRAND DUCHESS|[Aa]rchduke|ARCHDUKE|[Kk]aiser|KAISER)\b|\bFranz Joseph\b/, 'royalty'],
  [/\b(?:novels?|novelist|poets?|poems?|poetry|authors?|playwright|first edition)\b/i, 'literary'],
];
/** The curated domain of a lot's subjects. (wave 3) A subject read as a longer
 *  capitalised run ("marilyn monroe unpublished snapshot", "harry s truman
 *  typed letter") is looked up by its leading 2–3 words too. */
export function curatedDomainOf(subjects: readonly string[] | null | undefined): string | null {
  if (!Array.isArray(subjects)) return null;
  for (const s of subjects) {
    const d = SUBJECT_DOMAINS[s];
    if (d && d !== 'other') return d;
  }
  for (const s of subjects) {
    const w = s.split(' ');
    for (const n of [3, 2]) {
      if (w.length <= n) continue;
      const d = SUBJECT_DOMAINS[w.slice(0, n).join(' ')];
      if (d && d !== 'other') return d;
    }
  }
  return null;
}
/** the earliest-named text domain in `s`, or null */
export function cultureTextDomain(s: string): string | null {
  let best: string | null = null, at = Infinity;
  for (const [re, d] of CULT_TEXT_DOMAIN) {
    const m = re.exec(s);
    if (m && m.index < at) { at = m.index; best = d; }
  }
  return best;
}

/** (Oct 8) the couture houses whose garments sell as fashion, not costume */
const COUTURE_RE = /\b(?:christian dior|dior|issey miyake|chanel|balenciaga|givenchy|yves saint laurent|saint laurent|alexander mcqueen|vivienne westwood|jean paul gaultier|versace|schiaparelli|yohji yamamoto|comme des gar[cç]ons)\b/i;
/** ...worn or owned by a named person ("Elton John's Personally-Owned Versace Shirt") */
const CELEB_WORN_RE = /\b(?:stage|screen|film|tour|personally|concert)[- ](?:worn|owned|used)\b|\b(?:worn|owned) by\b|^[^,]{3,80}['’]s\b/i;

/** (Oct 8) a film / music sale */
const SHOWBIZ_SALE_RE = /hollywood|movie|film|entertainment|music|rock n'? ?roll|pop culture/i;

// sale-name fallback when no subject maps to a domain
const CULT_SALE_DOMAIN: [RegExp, string][] = [
  // (Oct 8) RR's single-theme sales ("Titanic II", "Gangsters, Outlaw &
  // Lawmen", "Science and Technology") — anchored: a "Fine Autographs …
  // Featuring Civil War / Royalty" sale, the "Civil War Auction" and the
  // "Rare Manuscript, Document & Autograph" sale are general autograph sales
  // (43–62% of their drilled lots are music / film / political)
  [/^titanic\b/i, 'historic'],
  [/^(?:old west, )?(?:gangsters|outlaws)\b/i, 'crime'],
  [/^science (?:&|and) tech/i, 'science'],
  [/marvels of modern music|rock n'? ?roll|music/i, 'music'],
  [/hollywood|movie|film|entertainment/i, 'hollywood'],
  [/president|political|white house/i, 'political'],
  // (r9) Christie's "The Origins Of Cyberspace" is a computing sale, not a space one
  [/cyberspace|computing|computers?\b/i, 'science'],
  [/\bspace\b|aviation/i, 'space-science'],
];

// ── science ─────────────────────────────────────────────────────────────────
const SCI_KIND: Record<string, string> = {
  'space-exploration': 'space', 'scientific-instruments': 'instruments',
  'science-tech': 'tech', 'meteorites': 'meteorites', 'fossils': 'fossils',
};
const SPACE_PROGRAM: [string, RegExp][] = [
  ['apollo', /apollo/i],
  // (Oct 9 labels audit) + the capsules by name ("Aurora 7 Flown Heat Shield")
  ['mercury-gemini', /\bgemini\b|\bmercury\b/i],
  ['mercury-gemini', MERCURY_CAPSULE_RE],
  ['shuttle-iss', /shuttle|sts-\d|\biss\b/i],
  // (wave 2) Skylab flew Apollo hardware (the Apollo Applications Program) —
  // read after an explicit shuttle-era mention ("Skylab and Shuttle-Era Suits")
  ['apollo', /skylab/i],
  // (W21) + the Soviet probes / stations / launchers by name ("Venera 4 Model", "R7 Rocket Model")
  ['soviet', /soyuz|sputnik|cosmonaut|vostok|voskhod|\bmir\b|lunokhod|\bsoviet\b|\bussr\b|\bn1-l3\b|gagarin|korolev|tereshkova|leonov|titov|komarov|\bvenera\b|\bsalyut\b|\bburan\b|\bbaikonur\b|\bzond\b|\bluna \d|\br-?7 rocket\b|\bvega (?:\d|probe)\b|\benergia\b/i],
  // (wave 2) RR's space catalogue titles a lot by the astronaut alone ("Neil
  // Armstrong Signed Photograph", "Gus Grissom Check"): the program of the
  // astronaut's era — Apollo crews and moon words first, then the Mercury /
  // Gemini-only names (a Schirra + Cunningham photo is Apollo 7). (r9) A
  // moonwalk word on a space lot ("ALDRIN'S MOONWALK", "Twelve Moonwalker
  // Signed Photographs") is Apollo — never one of Michael Jackson's (his
  // "Moonwalk" autobiography sat under Apollo; classify isSpaceMoonwalk)
  ['apollo', /\b(?:neil armstrong|buzz aldrin|michael collins|alan bean|edgar mitchell|(?:jim|james) irwin|(?:charlie|charles) duke|(?:gene|eugene) cernan|harrison schmitt|(?:al|alfred) worden|fred haise|jack swigert|stuart roosa|(?:ron|ronald) evans|walt(?:er)? cunningham|donn eisele|(?:bill|william) anders|(?:dave|david) scott|(?:pete|charles) conrad|rusty schweickart|first man on the moon|lunar|saturn v|command module)\b/i],
  ['apollo', /^(?!.*\b(?:michael jackson|jackson 5|thriller|motown|billie jean|danc(?:e|er|ers|ing))\b).*\bmoon ?walk/i],
  // (Oct 8) the Mercury names with a middle initial or alone ("Alan B.
  // Shepard", "John H. Glenn", "Grissom")
  ['mercury-gemini', /\b(?:john (?:h\.? )?glenn|(?:gus|virgil) (?:i\.? )?grissom|grissom|scott carpenter|(?:wally|walter) (?:m\.? )?schirra|schirra|deke slayton|(?:gordon|l\.? gordon) (?:l\.? )?cooper|(?:alan (?:b\.? )?)?shepard|liberty bell 7|friendship 7|freedom 7|ham the chimp|mercury (?:7|seven)|original seven)\b/i],
  // (Oct 8) the Apollo-era names that flew Gemini too (Lovell, Borman,
  // Stafford, Young, White), read after the Mercury / Gemini names (a Schirra +
  // Borman photo is the Gemini 6A / 7 rendezvous), and the F-1 engine
  ['apollo', /\b(?:(?:ed|edward) (?:h\.? )?white(?: ii)?|(?:roger )?chaffee|(?:jim|james) (?:a\.? )?lovell|lovell|(?:frank )?borman|(?:tom|thomas) (?:p\.? )?stafford|john (?:w\.? )?young|(?:rocketdyne )?f-?1 (?:rocket )?engines?)\b/i],
  // (Oct 8) the shuttle-era names, read after the Apollo crews (Apollo 11's
  // command module was also "Columbia")
  // (W21) + the shuttle commanders and crews RR titles alone ("Bob Crippen, Joe Engle, Richard Truly…")
  ['shuttle-iss', /\b(?:challenger|columbia|(?:christa )?mcauliffe|sally ride|(?:bob|robert) crippen|joe engle|richard truly|rick hauck|story musgrave|eileen collins|mae jemison|guion bluford|judith resnik|ellison onizuka|ronald mcnair|dick scobee|bruce mccandless|franklin chang-diaz)\b/i],
];
/** (Oct 8) the scientists a culture 'space-science' lot names → 'science' */
const SCIENTIST_RE = /\b(?:einstein|newton|curie|tesla|edison|darwin|hawking|galileo|faraday|bohr|oppenheimer|feynman|freud|pasteur|salk|sabin|schweitzer|morse|graham bell|marconi|fleming|lister|pauling|planck|jung|heisenberg|fermi|teller|watson|crick|carver|nightingale|goodall|tombaugh|hubble|sagan|scientists?|physicists?|chemists?|inventors?|nobel|dna|apple computer|steve jobs|wozniak|computer)\b/i;
/** (Oct 8) aviation pioneers / polar explorers inside a 'space-science' lot */
const AVIATION_RE = /\b(?:aviation|aviators?|aviatrix|airplanes?|aeroplanes?|airships?|(?<!led )zeppelin|hindenburg|lindbergh|wright brothers|orville wright|wilbur wright|earhart|wiley post|bl[eé]riot|sikorsky|whittle|chuck yeager|yeager|peary|shackleton|amundsen|byrd|explorers?)\b/i;
/** (Oct 8) a culture lot whose domain reads 'space-science' → the space
 *  program it names, a scientist ('science') or an aviator ('aviation'),
 *  else stays 'space-science' */
export function spaceScienceDrillOf(text: string): string {
  for (const [k, re] of SPACE_PROGRAM) if (re.test(text)) return k;
  if (AVIATION_RE.test(text)) return 'aviation';
  if (SCIENTIST_RE.test(text)) return 'science';
  return 'space-science';
}
const FLOWN_RE = /\bflown\b|carried aboard|lunar surface|surface[- ]carried/i;
const TECH_DRILL: [string, RegExp][] = [
  ['computing', /apple|steve jobs|macintosh|wozniak|computer|ibm\b|commodore|altair|enigma|microsoft|\bnext\b|calculator/i],
  ['physics-figures', /einstein|newton|curie|tesla|edison|darwin|hawking|galileo|faraday|bohr|oppenheimer|feynman|freud|pasteur/i],
];
const INSTR_DRILL: [string, RegExp][] = [
  ['globes', /globe/i], ['telescopes', /telescope/i], ['microscopes', /microscope/i],
  ['navigation', /sextant|octant|compass|astrolabe|orrery|planetari/i],
  ['medical', /medical|surgical|apothecary|anatomical|dental/i],
  ['precision-clocks', /clock|chronometer|regulator/i],
];

// ── art / design ────────────────────────────────────────────────────────────
const ART_KIND: Record<string, string> = {
  'print': 'prints', 'poster': 'prints',
  'original-2d': 'originals', 'work-on-paper': 'originals', 'painting': 'originals',
  'sculpture': 'sculpture', 'photograph': 'photographs', 'book': 'books',
};
// (wave 2) class 9 · art kinds the form key misses: an artist's BOOK with no
// "book" word (Ruscha's "Real Estate Opportunities", Warhol's "25 Cats
// Name(d) Sam", Matisse's "Florilège des Amours de Ronsard, Albert Skira",
// Picasso's "Vingt Poèmes"), a printed poster / magazine woodcut the form key
// read as a book ("New York is Book Country vintage poster"), an editioned
// multiple (skateboard decks are prints; a KAWS vinyl figure is sculpture),
// and a category the form key could not place.
const ARTIST_BOOK_RE = /\b(?:livres? d'artistes?|artists?'? books?|illustrated books?|zines?|vols?\.\s*[ivx\d]|volumes?|edited by|published by|skira|t[ée]riade|letterpress|black sparrow|po[eè]mes|poems|first edition|dummy cop(?:y|ies)|twentysix gasoline stations|every building on the sunset strip|real estate opportun\w*|various small fires|royal road test|nine swimming pools|some los angeles apartments|thirtyfour parking lots|a few palm trees|colored people|babycakes|dutch details|crackers|holy cats|a gold book|floril[eè]ge des amours|lettres portugaises|pasipha[ée]|po[ée]sies|vingt po[eè]mes|le chant des morts|toreros|1 cent life)\b/i;
const ART_PRINT_OBJECT_RE = /\b(?:posters?|woodcut|screenprint|silkscreen|lithograph|etching|offset)\b/i;
const ART_CAT_KIND: Record<string, string> = { print: 'prints', original: 'originals', sculpture: 'sculpture', photograph: 'photographs' };
/** (wave 5) a printmaking process named outright — a Bonhams title carries its
 *  medium AND its colophon ("Electric Chair Screenprint in colours, 1971 …
 *  published by Bruno Bischofberger"), so "published by" / "edited by" alone
 *  is no book evidence next to one */
const STRONG_PRINT_WORD_RE = /\b(?:lithograph\w*|screen ?print\w*|silkscreen\w*|s[ée]rigraph\w*|etching\w*|aquatint\w*|woodcut\w*|linocut\w*|engraving\w*|drypoint\w*|pochoir\w*)\b/i;
/** (wave 5) CERAMICS — Picasso's Madoura editions and the other fired-clay
 *  works — split from sculpture: a glazed pitcher and a bronze do not comp.
 *  Porcelain / bone china only as a VESSEL or table service (Koons's porcelain
 *  Balloon Dog multiples stay sculpture); Rashid Johnson's "ceramic tiles"
 *  panels are not ceramics. */
const CERAMIC_WORK_RE = /madoura|fa[iï]ence|earthenware|terre cuite|terracotta|engobe|empreinte originale|\bc[ée]ramique\b|\bceramics?\b(?!\s+tiles?)|\ba\.?\s?r\.?\s*(?:no\.?\s*)?\d{1,3}\b|alain rami[ée]/i;
const PORCELAIN_RE = /\b(?:porcelain|stoneware|bone china)\b/i;
const VESSEL_RE = /\b(?:vases?|bowls?|plates?|pitchers?|jugs?|dish(?:es)?|platters?|cups?|teapots?|vessels?|pots?|(?:tea|coffee|dinner|breakfast) (?:service|set)|place settings?)\b/i;
/** "glazed" is a ceramic word on the medium line — a FRAME is glazed too
 *  ("Framed and glazed"), and a title's "Maple Glazed Donut" is a subject */
const GLAZED_RE = /(?<!framed and )\bglazed\b(?!\s+(?:and )?fram)/i;
/** a cast / carved / fabricated material — never a ceramic */
const NON_CERAMIC_MATERIAL_RE = /\b(?:bronze|silver|argent|gold|repouss\w*|steel|aluminu?m|aluminium|iron|metal|wood|marble|stone|plaster|resin|vinyl|plastic|fiberglass|glass|lead|tin)\b/i;
function isCeramicWork(l: Lot, title: string, medium: string): boolean {
  const md = `${medium} | ${descHeadOf(l, 400)}`;
  const head = `${title} | ${md}`;
  // a bronze cast after a clay model ("bronze … the terracotta model") is a bronze
  if (/\bbronze\b/i.test(md) && !/madoura/i.test(head)) return false;
  if (CERAMIC_WORK_RE.test(head)) return true;
  if (PORCELAIN_RE.test(head)) return VESSEL_RE.test(head);
  if (GLAZED_RE.test(md) && !/\bframed\b/i.test(head)) return true;
  // a Picasso sculpture lot with no material line is a Madoura edition (his
  // cast works always name the bronze / sheet metal); Wright's bare "Tête"
  return l.artist === 'pablo-picasso' && !NON_CERAMIC_MATERIAL_RE.test(head);
}
function artKind(formKey: string, category: string, title: string, medium: string): string {
  const tm = `${title} ${medium}`;
  let k = ART_KIND[formKey] ?? null;
  if (formKey === 'object-edition') k = category === 'sculpture' ? 'sculpture' : 'prints';
  // (wave 5) a gallery mailer / invitation / ticket or a felt banner is filed
  // by its category ("Crying Girl" offset mailer → prints, "Les deux hiboux"
  // crayon-drawn announcement → originals) — 'other' held them
  if (formKey === 'ephemera' || formKey === 'textile') k = ART_CAT_KIND[category] ?? null;
  const bookText = STRONG_PRINT_WORD_RE.test(tm) ? tm.replace(/\b(?:published|edited) by\b/gi, ' ') : tm;
  if (k === 'books' && (/\bposters?\b/i.test(tm) || (ART_PRINT_OBJECT_RE.test(tm) && !/\bbooks?\b|\bvolumes?\b|\bvols?\./i.test(title)))) k = 'prints';
  else if (k !== 'books' && ARTIST_BOOK_RE.test(bookText) && !/\bplates?\b|\bfrom\b|\bportfolio\b/i.test(title)) k = 'books';
  return k ?? ((formKey === 'unknown' || formKey === 'design') ? ART_CAT_KIND[category] : null) ?? 'other';
}

const DESIGN_MATERIALS = ['walnut', 'teak', 'oak', 'rosewood', 'plywood', 'steel', 'aluminum', 'fiberglass', 'bronze', 'glass', 'upholstery'];

// Design MODEL vocabulary (Oct 6 2026 audit): the title of a design lot is
// often only a model code or a series name ("LCW", "DSR", "RKR-1", "ESU 400",
// "Guéridon, model no. 401", "PJ-SI-30-A", "Frenchman's Cove II", "Sundra
// dining suite") — the form ladder in comps.classifyForm reads none of them,
// and 2.6k lots sat in 'objects'. Read title + the head of the description
// (Bonhams prints the form there). Nouns carry no trailing \b: Bonhams glues
// the next field on ("Committee' Chairscirca 1953").
const DESIGN_KIND_WORDS: [string, RegExp][] = [
  ['lighting', /\b(?:lamps?|lampe|lighting|light fixture|wall[- ]light|ceiling light|floor light|potence|sconces?|applique|lanterns?|chandeliers?)/i],
  // (wave 4) + a wall unit, a bahut, a buffet / commode / vitrine / étagère
  ['case-storage', /\besus?\b|\b(?:eames storage unit|storage units?|wall units?|cabinets?|chests?|bookcases?|biblioth[eè]que|room divider|wall case|credenza|sideboards?|bahuts?|buffets?|commodes?|vitrines?|[ée]tag[eè]res?|dressers?|rangement|kornblut|pj-r-|wardrobes?|armoire|shelv(?:es|ing)|bookshel|nightstands?|night stands?|placards?)/i],
  // (wave 4) + a banquette
  ['seating', /\bbanquettes?\b|\b(?:lcw|lcm|dcw|dcm|dsr|dsw|dsx|dss|dar|dax|daw|rar|raw|rkr|pkw|pkc|lar|lax|lkr|lkx|dkr|dkx|dkw|es ?\d{3}|670|671)(?:s|-?\d)?\b|\b(?:pj-si|chairs?|armchairs?|fauteuils?|chaises?|chaise longue|lounge|stools?|tabourets?|bench(?:es)?|settees?|sofas?|canap[ée]|daybeds?|rockers?|rocking|ottomans?|seating|kangaroo|committee)/i],
  // (wave 4) + Jeanneret's IT-1 table code
  ['tables', /\bit-?1\b|\b(?:etr|ltr|ctw|otw|dtw|etw|ctm)(?:s|-?\d)?\b|\b(?:pj-ta|pj-bu|tables?|gu[ée]ridon|compas|desks?|bureau|frenchman'?s cove|minguren|dining suite|sundra|conoid dining)/i],
];
function designKind(formKey: string, title = '', desc = ''): string {
  // (wave 5) a "table lamp" / "desk lamp" is lighting, whatever the form key
  // read first ("Table Lamp1966walnut" — Bonhams glues the date on)
  if (/\b(?:table|desk|floor|standard|wall|reading)[- ]?lamps?/i.test(title)) return 'lighting';
  if (formKey.startsWith('seating')) return 'seating';
  if (formKey.startsWith('table') || formKey === 'desk') return 'tables';
  if (formKey === 'case') return 'case-storage';
  if (formKey === 'lighting' || formKey === 'lamp') return 'lighting';
  // the title decides first; the description only when the title names nothing
  if (/\b(?:mirrors?|miroir|vases?|bowls?|trays?|screens?|clocks?|sculptures?|rugs?|textiles?|beds?|headboards?)\b/i.test(title)) return 'objects';
  // the EARLIEST-named form wins ("Dining table and five chairs" is a table lot)
  for (const src of [title, desc]) {
    let best: string | null = null, at = Infinity;
    for (const [kind, re] of DESIGN_KIND_WORDS) { const m = re.exec(src); if (m && m.index < at) { at = m.index; best = kind; } }
    if (best) return best;
  }
  return 'objects';
}

// ── watches ─────────────────────────────────────────────────────────────────
/** (wave 5) a clock in a watch maker's sale ("desk clock", "Pendulette",
 *  "SILVER TRAVEL TIMEPIECE") — never the "crown at 4 o'clock" of a watch */
const WATCH_CLOCK_RE = /(?<!o['’])\bclocks?\b|\bpendulettes?\b|\bpendules?\b|\b(?:desk|table|travel|carriage|mantel|boudoir|alarm|car|dashboard)[- ]timepieces?\b/i;
/** a watch named anywhere in the title (a watch box is not a watch) */
const WATCH_NOUN_RE = /wrist ?watch|\bwatch(?:es)?\b(?!\s*(?:box(?:es)?|winders?|winding|stands?|straps?|cases\b|rolls?|pouch|display|holders?))|\bmontres?\b|\bchronograph|\btimepieces?\b|\bpocket\b/i;
/** an accessory noun in the lot's lead phrase */
const WATCH_ACCESSORY_RE = /\b(?:winders?|winding (?:box|case)|watch (?:box(?:es)?|stands?|cases\b|rolls?|pouch|display|holders?)|presentation box(?:es)?|boxes|straps?|buckles?|deployant|ashtrays?|statues?|statuettes?|figurines?|display(?: stand)?s?|dealer(?:'s)? signs?|accessor(?:y|ies))\b/i;

// ── pokémon ─────────────────────────────────────────────────────────────────
/** a slab grade: grader + number ("PSA GEM MT 10", "BGS PRISTINE 10", "CGC 9.5") */
const POKE_SLAB_RE = /\b(?:psa|bgs|cgc|sgc)\s+(?:[a-z]+[-+/ ]*){0,4}?\d{1,2}(?:\.5)?\b/i;
const POKE_PACK_WORD_RE = /\b(?:packs?|sealed|unopened|booster|box(?:es)?)\b/i;
/** non-card pieces: never cards whatever they include */
const POKE_MEMORABILIA_RE = /\b(?:shikishi|film reels?|film cels?|skateboards?|skate decks?|plush(?:ies)?|plushes)\b/i;
/** ...and the ones a card can be named after ("#1 Trophy Pikachu", "Trophy Card") */
const POKE_MEMORABILIA_LOOSE_RE = /\b(?:troph(?:y|ies)(?! cards?)|figurines?|statues?|figures?(?! collection| box))\b/i;
/** multi-card lots and sets — a set NAME ("Legendary Collection") is not one */
// (W21) + partial / master sets, Goldin's "Compete Set" typo, uncut sheets, a
// graded pair / trio, "(47 Cards, 45 Different)"
const POKE_LOTS_RE = /\blots? of\b|\b(?:near[- ])?(?:complete|compete|partial) (?:master )?sets?\b|\bmaster sets?\b|\buncut (?:sheets?|panels?)\b|\b(?:pair \(2\)|trio \(3\))|\(\d+ (?:different )?cards?\b|\b(?:card|graded|slabs?) collection\b|-graded (?:card )?collection\b|\bcollection \((?!\d+ (?:packs?|boxes|cases?|tins?|blisters?)\b)\d|\(\d+ (?:different|cards?)\)/i;
const POKE_ECARD_RE = /\b(?:aquapolis|skyridge|expedition|e-?card)\b/i;

// ── the stamps ──────────────────────────────────────────────────────────────
export interface SubCatStamp { subCat: string | null; drill: string | null; flown: boolean | null }

/**
 * Derive the (subCat, drill, flown) stamp for one lot. `sportMaps` supplies the
 * learned player→sport maps (built by corpus-normalize from lots whose sport
 * Goldin stamped directly) so unstamped cards/memorabilia inherit their
 * player's sport.
 */
/** The corpus-learned maps stampSubCats builds (corpus-normalize) — each a
 *  majority vote over the rows whose value is KNOWN from their own evidence. */
export interface SubCatMaps {
  /** sports: Goldin pid → sport, player slug → sport */
  byPid: Map<string, string>;
  byPlayer: Map<string, string>;
  /** the player slug of a sports row (card parse, roster athlete) */
  cardPlayer?: (l: Lot) => string | null;
  /** (wave 3) sports: card SET (year|set) → sport */
  bySet?: Map<string, string>;
  /** (Oct 8 sports audit) sports: a frequent MULTI-WORD player name (normalized,
   *  see nameKey) → sport — read off the title when no slug was parsed */
  byName?: Map<string, string>;
  /** the set keys of a card row, most specific first */
  setOf?: (l: Lot) => string[];
  /** (wave 3) culture: subject (person / franchise) → domain */
  bySubject?: Map<string, string>;
  /** (wave 3) watches: maker|reference → model family */
  byRef?: Map<string, string>;
  /** (Oct 9) culture: the person a bare-name title leads with (subjectNameOf
   *  key) → domain, learned from that person's domained lots — read only when
   *  every rule left the lot without a domain */
  byPerson?: Map<string, string>;
}

/** (wave 3) the head of a lot's description (the object line most houses
 *  print first) — the text the title-only readers fall back to */
export function descHeadOf(l: Lot, n = 300): string {
  return String(l.description || '').replace(/<[^>]+>|class="[^"]*"/g, ' ').slice(0, n);
}
/** (wave 3) a watch reference's join key: maker + the reference's core digits */
export function watchRefKey(l: Lot): string | null {
  const r = String(l.reference || '').toLowerCase().replace(/\s+/g, '');
  const core = (r.match(/^[a-z]{0,3}\d{3,6}/) || [])[0];
  return core ? `${l.artist}|${core}` : null;
}
/** the model family a watch text names, for the tracked maker */
export function watchFamilyOf(artist: string, hay: string): string | null {
  const fams = WATCH_FAMILIES[artist];
  if (!fams) return null;
  const h = hay.toLowerCase();
  for (const [fam, re] of fams) if (re.test(h)) return fam;
  return null;
}

/** (Oct 8 sports audit) the player-name join key: lower case, letters / digits
 *  / apostrophes only, single-spaced */
export const nameKey = (s: string): string => s.toLowerCase().replace(/[’]/g, "'").replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
/** a frequent multi-word player name the title spells out ("… Shohei Ohtani …"):
 *  every 2- and 3-word run of the title, looked up whole — never a single
 *  word, never a substring */
export function sportByName(title: string, byName: Map<string, string>): string | null {
  const w = nameKey(title).split(' ').filter(Boolean);
  for (let i = 0; i < w.length; i++) {
    for (const n of [3, 2]) {
      if (i + n > w.length) continue;
      const sp = byName.get(w.slice(i, i + n).join(' '));
      if (sp) return sp;
    }
  }
  return null;
}
/** a "player" slug that is a lot's opening words, not a person ("a-pair-of" —
 *  Christie's "A Pair of Staffordshire Figures" read tennis off it) */
export const JUNK_PLAYER_SLUG_RE = /^an?-(?![a-z]-)|^(?:pair|lot|set|group|collection|large|small|two|three|four|five|six|seven|eight|nine|ten|\d+)-|-(?:of|and|pair|lot|set|collection|group|figures?)(?:-|$)/;
/** a learned "player" name that is a team, a place, a lot phrase or a band
 *  ("Los Angeles", "Baseball Hall", "New York Giants", "The Beatles", "Babe Ruth
 *  Original") — never a byName key */
export const NOT_PERSON_NAME_RE = /\b(?:the|of|a|an|and|los|las|angeles|new|york|san|st|saint|louis|francisco|diego|chicago|boston|brooklyn|detroit|philadelphia|pittsburgh|cleveland|cincinnati|washington|baltimore|kansas|city|england|green|bay|hall|fame|all|star|stars|original|vintage|multi|signed|team|baseball|football|basketball|hockey|boxing|golf|soccer|club|cup|set|group|pair|lot|collection|best|home|run|nfl|nba|mlb|nhl|nl|al|pro|modern|great|greats|company|award|awards|banquet|wars|decals|type|national|american|league|series|world|olympic|olympics|summer|winter|games|game|rookie|card|cards|giants|yankees|dodgers|cubs|cardinals|sox|red|white|braves|mets|rangers|celtics|bulls|lakers|knicks|bears|jets|rams|patriots|padres|angels|browns|highlanders|beaneaters)\b/i;
/** Goldin stamps 'Golf' on any "Masters" — a He-Man "Masters of the Universe"
 *  cel or a SkyBox "Gem Masters" Barry Bonds card is not golf */
const GOLF_FALSE_STAMP_RE = /\bmasters of the universe\b|\bgem masters\b|\bold masters?\b|\bgrand ?masters?\b|\bmetal universe\b/i;
/** (Oct 8 sports audit) the card brands that print one sport when the title
 *  names none: modern Bowman (1989+; Bowman University / Football / Basketball
 *  / Hockey say so), Topps Now / Heritage / Update, NPB / KBO */
const BRAND_BASEBALL_RE = /\bbowman\b(?!.*\b(?:football|basketball|hockey|university|college|draft picks? (?:football|basketball)|nfl|nba|nhl|wnba)\b)|\btopps (?:now|heritage|update|series [12]|chrome update)\b(?!.*\b(?:basketball|football|soccer|f1|formula|ufc|wnba|ucl|uefa|mls|wwe|nba|nfl|nhl|premier|bundesliga|la liga)\b)|\bnpb\b|\bkbo\b/i;
function brandDefaultSport(title: string): string | null {
  if (!BRAND_BASEBALL_RE.test(title) || !/\bcards?\b|#|\bpsa\b|\bbgs\b|\bsgc\b|\bbox(?:es)?\b|\bpacks?\b|\brookie\b|\bauto(?:graph)?s?\b|\brefractor\b/i.test(title)) return null;
  // vintage Bowman (1948-55) printed baseball AND football / basketball
  const y4 = title.match(/\b(19[3-9]\d|20[0-3]\d)\b/);
  // Goldin's two-digit years ("97 Bowman's Best …") — the shared lead-year rule
  const y2 = y4 ? null : leadYearOf(title.trim(), { yearLed: true });
  const yr = y4 ? +y4[1] : y2 ? parseInt(y2.year, 10) : null;
  if (/\bbowman\b/i.test(title) && !/\btopps\b/i.test(title) && (yr == null || yr < 1989)) return null;
  return 'baseball';
}

/** (Oct 9 labels audit) the memorabilia junk drawer's passes and magazine
 *  covers, and the signed jerseys / bats a trophy house slug filed as trophies
 *  (taxonomy.ts sportsMemSubOf — the view-time read of the same rule) */
const MEM_KIND_SUB: Record<string, string> = { memorabilia: 'equipment', equipment: 'equipment', trophies: 'trophies' };
const MEM_SUB_KIND: Record<string, string> = { tickets: 'tickets', programs: 'programs', autographs: 'autographs' };
function sportsMemKindOf(title: string, kind: string | null): string | null {
  if (!kind || !MEM_KIND_SUB[kind]) return kind;
  return MEM_SUB_KIND[sportsMemSubOf(title, MEM_KIND_SUB[kind])] ?? kind;
}

export function subCatOf(l: Lot, sportMaps?: SubCatMaps): SubCatStamp {
  const vert = ARTIST_MARKET[l.artist as keyof typeof ARTIST_MARKET];
  const title = (l.title as string) || '';
  const formKey = (l.formKey as string) || 'unknown';

  if (vert === 'sports') {
    const kind = SPORTS_KIND[l.artist as string] ?? null;
    // (Oct 8) a Yu-Gi-Oh! / One Piece / Lorcana / Magic card or box filed as a
    // sports card keeps its slug but is no sports card: it carries no sport
    // and the card comp paths skip it (build-market, emit-value-book)
    if ((kind === 'cards' || kind === 'wax') && NON_SPORT_TCG_RE.test(title)) return { subCat: 'tcg-other', drill: null, flown: null };
    // (Oct 8 sports audit, Lots & Sets) a multi-card bulk lot ("Lot of (25)",
    // "(400) … Cards", "Shoebox Collection", "Complete Set") is its own kind —
    // the same detector parseCard's `multi` reads, so it never comps as a card
    const subCat = kind === 'cards' && isCardLotTitle(title) ? 'card-lots' : sportsMemKindOf(title, kind);
    let drill = sportSlugOf(l.sport);
    if (drill === 'golf' && GOLF_FALSE_STAMP_RE.test(title) && !/\bgolf/i.test(title)) drill = null;
    // (wave 3) a cricket / rugby / polo lot has no drill of ours
    if (!drill && NO_SPORT_DRILL_RE.test(title.replace(/\bpolo grounds\b/gi, ' '))) return { subCat, drill: null, flown: null };
    // (wave 3) a single-sport sale names the sport of every lot in it
    if (!drill) drill = sportOfSale(l.saleName as string, l.auctionHouse as string);
    // (wave 4) a PRE-WAR baseball issue names the sport before any learned
    // player vote: a name two athletes share ("1933 Goudey #214 John Kerr" —
    // the 1920s infielder, not the 1960s NBA center) must not take the other
    // one's sport (Goudey's multi-sport Sport Kings excepted)
    if (!drill && kind === 'cards') {
      const y = title.match(/^\s*(?:\d{1,4}\s+)?(?:(?:signed|autographed)\s+)?(18[6-9]\d|19[0-3]\d|194[01])\b/i);
      if (y && (BASEBALL_CODE_ANY_RE.test(title) || PREWAR_BASEBALL_ISSUE_RE.test(title)) && !NON_BASEBALL_ISSUE_RE.test(title) && !/sport kings|\bR338\b/i.test(title) && !sportWordOf(title)) drill = 'baseball';
    }
    if (!drill && sportMaps) {
      const pid = l._pid != null ? String(l._pid) : null;
      const card = l._card as { playerSlug?: string } | undefined;
      const raw = (l.playerSlug as string) || card?.playerSlug || (sportMaps.cardPlayer ? sportMaps.cardPlayer(l) : null) || null;
      const player = raw && !JUNK_PLAYER_SLUG_RE.test(raw) ? raw : null;
      drill = (pid && sportMaps.byPid.get(pid)) || (player && sportMaps.byPlayer.get(player)) || null;
    }
    if (!drill) drill = sportFromText(title);
    // (wave 3) the card's SET, learned from its sport-known siblings ("1952
    // Topps" is baseball, "Panini Prizm WNBA" basketball)
    if (!drill && sportMaps?.bySet && sportMaps.setOf) {
      for (const k of sportMaps.setOf(l)) { drill = sportMaps.bySet.get(k) || null; if (drill) break; }
    }
    // (wave 3) the vintage card houses title a non-baseball issue by its sport
    // ("1957 Topps Football", "1935 National Chicle Football"): a pre-1981
    // card there that names no sport, no known player and no learned set is
    // baseball (DEV: 25 of 29 such labelled lots)
    if (!drill && kind === 'cards' && VINTAGE_CARD_HOUSES.has(String(l.auctionHouse || ''))) {
      const y = title.match(/\b(18[6-9]\d|19\d\d)\b/);
      if (y && +y[1] <= 1980 && !NON_BASEBALL_ISSUE_RE.test(title)) drill = 'baseball';
    }
    // (Oct 8 sports audit, sport facet) a frequent multi-word player NAME the
    // title spells out, then the one-sport card brands
    if (!drill && sportMaps?.byName && !NO_SPORT_DRILL_RE.test(title)) drill = sportByName(title, sportMaps.byName);
    if (!drill && (kind === 'cards' || kind === 'wax')) drill = brandDefaultSport(title);
    return { subCat, drill, flown: null };
  }

  if (vert === 'watches') {
    // (wave 5) the non-watches the taxonomy filed under wristwatches: a desk /
    // travel / table timepiece is a clock, and a lot that NAMES no watch but
    // leads with a winder / box / strap / ashtray / statue is an accessory
    // (Cartier's movement maker "European Watch & Clock Co." and a striking
    // pocket "clock watch" are watches)
    const clockText = title.replace(/\b(?:watch\s*(?:&|and)\s*clock|clock\s*(?:&|and)\s*watch)\b/gi, ' ');
    const isClock = WATCH_CLOCK_RE.test(clockText) && !/wrist ?watch|bracelet watch|pocket ?watch|clock[- ]?watch/i.test(clockText);
    const isAccessory = !WATCH_NOUN_RE.test(title) && WATCH_ACCESSORY_RE.test(title.split(/\s+(?:with|on|and|for)\s+|[,;(]/i)[0]);
    const subCat = isClock ? 'clocks'
      : isAccessory && formKey !== 'pocket-watch' ? 'watch-accessories'
      : formKey === 'wristwatch' ? 'wristwatches'
      : formKey === 'pocket-watch' ? 'pocket-watches'
      : formKey === 'clock' ? 'clocks'
      : formKey === 'jewelry' ? 'jewelry' : null;
    let drill: string | null = null;
    if (subCat === 'wristwatches') {
      const a = l.artist as string;
      drill = watchFamilyOf(a, `${(l.reference as string) || ''} ${(l.modelKey as string) || ''} ${title}`);
      // (wave 3) the reference's family, learned from its titled siblings
      // ("Ref. 5513" is a Submariner, "3372" an Oyster Perpetual bubbleback),
      // then the description's object line (Phillips / Bonhams titles name
      // only the metal and the complications)
      if (!drill && sportMaps?.byRef) { const k = watchRefKey(l); drill = (k && sportMaps.byRef.get(k)) || null; }
      if (!drill) drill = watchFamilyOf(a, descHeadOf(l));
    }
    return { subCat, drill, flown: null };
  }

  if (vert === 'tcg') {
    // Pokémon's own axis: product form (sealed wax vs singles), era drill by
    // the leading year Goldin titles always carry ("1998 Pokemon Japanese …").
    // a card NUMBER makes it a single, whatever product it was pulled from
    // ("Stamp Box Full Art #227 Pikachu", "Card Pack 25th Anniversary #006",
    // "Collector Chest Holo #SM226") — 1.2k singles were filed sealed
    // (Oct 8) a slab grade with no pack / box word is a graded single ("Tag
    // Team Tins Sm168 … PSA MINT 9"); the non-card pieces (a shikishi board, a
    // skateboard deck, a trophy) and the multi-card lots / sets are their own
    // kinds
    const numbered = /#\s?[A-Za-z0-9]/.test(title);
    const slabSingle = POKE_SLAB_RE.test(title) && !POKE_PACK_WORD_RE.test(title);
    const sealedWord = /\b(booster|sealed|unopened|box(es)?|packs?|case|display|tins?|blister|bundle|elite trainer)\b/i.test(title);
    const subCat = (POKE_MEMORABILIA_RE.test(title) || (!numbered && !POKE_SLAB_RE.test(title) && POKE_MEMORABILIA_LOOSE_RE.test(title))) ? 'pokemon-memorabilia'
      // a lot of sealed packs / boxes is still sealed product
      : POKE_LOTS_RE.test(title) && !sealedWord ? 'pokemon-lots'
      : !numbered && !slabSingle && sealedWord ? 'pokemon-sealed' : 'pokemon-cards';
    // the year: four digits, else Goldin's two-digit lead ("99 Pokemon Japanese
    // Promo …"); the e-Card series (Expedition, Aquapolis, Skyridge — 2003 in
    // English) closes the WotC vintage era
    const y = (title.match(/\b(19|20)\d{2}\b/) || [])[0];
    const y2 = y ? null : title.match(/^\s*'?(\d{2})\s+(?:\S+\s+){0,2}?pok[eé]mon\b/i);
    const yr = y ? parseInt(y, 10) : y2 ? (+y2[1] >= 90 ? 1900 : 2000) + +y2[1] : null;
    // (Oct 9 labels audit) no year: a WotC set name ("Japanese Jungle #25") is vintage
    const drill = POKE_ECARD_RE.test(title) ? 'vintage' : yr ? (yr <= 2002 ? 'vintage' : yr <= 2016 ? 'classic' : 'modern') : POKE_VINTAGE_SET_RE.test(title) ? 'vintage' : null;
    return { subCat, drill, flown: null };
  }

  if (vert === 'culture') {
    const subCat = CULT_KIND[(l.itemClass as string) || ''] ?? 'other';
    const subjects = l.subjectKeys as string[] | undefined;
    let drill: string | null = curatedDomainOf(subjects);
    // (wave 3) the lot's own words, then the subject's domain learned from its
    // worded siblings (a bare "Schuyler Colfax" lot inherits "Schuyler Colfax
    // Signed Document as Vice President"), then the description's head
    // (Oct 8) the new historical cues (a Titanic, an outlaw, an airship) name
    // a FILM in a film / music sale ("THE OUTLAW" one-sheet, "Titanic, 1997")
    const sale = (l.saleName as string) || '';
    // (Oct 9 labels audit) ...and in a film-archive title ("Ursa Authentic",
    // "Production-Worn … from Die Hart (2020-Present)") — a John Wick soldier
    // costume read military; a band / an instrument names music, not a war or
    // an airship ("Led Zeppelin", "Army Themed Guitar", "Battle Flyer
    // Featuring Grandmaster Flash")
    // (a showbiz SALE alone never voids a military read: RR's general autograph
    // sales carry "entertainment" and Civil War letters)
    const showbizSale = SHOWBIZ_SALE_RE.test(sale), showbizTitle = isShowbizTitle(title);
    const textDomain = (s: string): string | null => {
      const d = cultureTextDomain(s);
      if ((d === 'aviation' || d === 'military' || d === 'historic' || d === 'royalty') && HIST_MUSIC_RE.test(title)) return 'music';
      if (d && (showbizSale || showbizTitle) && (d === 'historic' || d === 'crime' || d === 'aviation')) return null;
      return d === 'military' && showbizTitle ? null : d;
    };
    if (!drill) drill = textDomain(title);
    // (Oct 9) the Massacre / Prohibition read 'historic' off a "newspaper"
    if ((!drill || drill === 'historic') && isCrimeTitle(title)) drill = 'crime';
    if (!drill && sportMaps?.bySubject && Array.isArray(subjects)) {
      // a subject the curated list files 'other' (Civil War, Titanic, WWII)
      // spans domains — it is never learned
      for (const s of subjects) { const d = SUBJECT_DOMAINS[s] ? null : sportMaps.bySubject.get(s); if (d) { drill = d; break; } }
    }
    if (!drill) drill = textDomain(descHeadOf(l, 260));
    if (!drill) {
      for (const [re, d] of CULT_SALE_DOMAIN) {
        if (!re.test(sale)) continue;
        // (r9, QA4 D4n5) a space / aviation SALE names the domain only of a lot
        // that names a program, an aviator or a scientist: the culture lots left
        // in RR's "Space Exploration" sale are the ones the space router read as
        // not space (an astronaut's 1967 Plymouth GTX sat under Space & Science);
        // an AVIATION sale's unnamed hardware (a B-58 escape-capsule oxygen
        // system, a pressure suit) is aviation
        if (d === 'space-science' && spaceScienceDrillOf(`${title} ${(subjects || []).join(' ')}`) === 'space-science') { if (/aviation/i.test(sale)) drill = 'aviation'; break; }
        drill = d; break;
      }
    }
    // (Oct 9) the last resort: the person a bare-name title leads with ("Paul
    // Newman", "Huey Long Signature") takes the domain their worded lots carry
    if (!drill && sportMaps?.byPerson) {
      const k = subjectNameOf(title);
      if (k) drill = sportMaps.byPerson.get(k) || null;
    }
    // (Oct 8) a 'space-science' figure is a space program, a scientist or an aviator
    if (drill === 'space-science') drill = spaceScienceDrillOf(`${title} ${(subjects || []).join(' ')}`);
    // (Oct 8) a couture piece (a Dior gown from a sale, a McQueen jacket) is
    // not a costume or prop — unless a named person wore / owned it
    if ((subCat === 'worn-personal' || subCat === 'props') && COUTURE_RE.test(title) && !CELEB_WORN_RE.test(title)) return { subCat: 'other', drill, flown: null };
    return { subCat, drill, flown: null };
  }

  if (vert === 'science') {
    const subCat = SCI_KIND[l.artist as string] ?? null;
    let drill: string | null = null;
    let flown: boolean | null = null;
    if (subCat === 'space') {
      for (const [k, re] of SPACE_PROGRAM) if (re.test(title)) { drill = k; break; }
      flown = FLOWN_RE.test(title);
    } else if (subCat === 'tech') {
      for (const [k, re] of TECH_DRILL) if (re.test(title)) { drill = k; break; }
    } else if (subCat === 'instruments') {
      for (const [k, re] of INSTR_DRILL) if (re.test(title)) { drill = k; break; }
    }
    return { subCat, drill, flown };
  }

  if (vert === 'art') {
    const kind = artKind(formKey, (l.category as string) || '', title, String(l.medium || ''));
    return { subCat: kind === 'sculpture' && isCeramicWork(l, title, String(l.medium || '')) ? 'ceramics' : kind, drill: null, flown: null };
  }

  if (vert === 'design') {
    let drill: string | null = null;
    const mats = l.materialTokens as string[] | undefined;
    if (Array.isArray(mats)) for (const m of DESIGN_MATERIALS) if (mats.includes(m)) { drill = m; break; }
    return { subCat: designKind(formKey, title, String(l.description || '').slice(0, 300)), drill, flown: null };
  }

  return { subCat: null, drill: null, flown: null };
}

// ═══════════════════════════════════════════════════════════════════════════
// (Nov 29 2026) THE FORM OF AN AUTOGRAPH-HOUSE LOT — itemForm
//
// RR Auction comps were drawn across unlike forms (a signed photograph priced
// by the same signer's letters, cut signatures, checks and signed baseballs)
// because no stamp on an RR row says what the piece IS. Measured on the
// 249,980 served RR rows:
//   · formKey (comps classifyForm) is 'unknown' on 226,887 — it is the art /
//     design / watch form, never an autograph form;
//   · itemClass (corpus-normalize stampCultureAxes) is stamped on CULTURE
//     slugs only: 53,514 RR rows on the space, science and sports slugs carry
//     none ("John Glenn Signed Photograph", "Rod Carew Baseball", "Thomas
//     Edison Autograph Letter Signed" — the title says the form, nothing
//     keeps it); on the culture rows it lumps a bare signature, a signed
//     book, a signed baseball and a first-day cover as 'autograph-other'
//     (29,718), files a letter with a document, and reads the first noun
//     ("Les Paul Signed Photographs" → instrument, "Academy Award Winners
//     Signed Photographs" → award, "Johnny Cash Program Cover" → ticket);
//   · subCat is the rollup of those two (photos / documents / autographs /
//     'space' / 'autographs'), so it is no finer.
// autographFormOf reads ONE closed set of forms off the title, for every slug.
// null = the title names no form (RR's bare-name rows: "Woodrow Wilson",
// "Joan Crawford" — 30% of the house; only RR's own lot description could
// say, and the crawl does not keep it). 'mixed' = two forms sold together
// ("Tom Seaver Signed Photograph and Ball") — its own bucket, never a single.
//
// The reader is pure and title-only. Who stamps it: corpus-normalize
// (stampItemForm below is the one call), and the engine pools on equality.
// ═══════════════════════════════════════════════════════════════════════════
export const AUTOGRAPH_FORMS = [
  'signed-photo', 'photo', 'letter', 'manuscript', 'document', 'check', 'signature', 'book', 'cover', 'card', 'artwork', 'cel',
  'ball', 'equipment', 'garment', 'record', 'instrument', 'program', 'ticket', 'publication', 'poster', 'print',
  'medal', 'torch', 'badge', 'flag', 'patch', 'model', 'script', 'mixed',
] as const;
export type AutographForm = typeof AUTOGRAPH_FORMS[number];

const FORM_SIGNED_RE = /\b(?:signed|autographed|inscribed|twice-signed|multi-signed|crew-signed|team-signed|cast-signed|band-signed)\b/i;
/** the paper / flat autograph forms — judged first: a signed form outranks any object noun in the title
 *  ("Les Paul Signed Photographs" is a photograph, not a guitar) */
const FORM_TIER1: [AutographForm, RegExp][] = [
  // a trading card: a brand / number / grade names it (never "signed index card")
  ['card', /\b(?:trading|rookie|baseball|football|basketball|hockey|tobacco) cards?\b|\b(?:topps|bowman|fleer|donruss|upper deck|panini|goudey|o-pee-chee|perez-steele)\b/i],
  ['manuscript', /\b(?:manuscripts?|typescripts?|holographs?|handwritten (?:notes?|lyrics?|drafts?|pages?|poems?|speech(?:es)?|music|scores?|set ?lists?|recipes?|lists?|essays?|stor(?:y|ies)|verses?|prayers?|memoirs?)|autograph (?:quotations?|quotes?|poems?|lyrics?|musical quotations?|sentiments?|verses?|essays?|speech(?:es)?)|musical quotations?|quotations?|diar(?:y|ies)|journals?|notebooks?|log ?books?)\b/i],
  ['script', /\b(?:scripts?|screenplays?|teleplays?)\b/i],
  ['letter', /\b(?:letters?(?! opener)|(?:autograph|signed|handwritten|typed) notes?|notes? signed|telegrams?|correspondence|postcards?)\b/i],
  ['check', /\b(?:checks?|cheques?|bank drafts?)\b/i],
  ['document', /\b(?:documents?|endorsements?|appointments?|commissions?|land grants?|deeds?|contracts?|agreements?|pardons?|passports?|(?:war|confederate|treasury|savings|railroad) bonds?|stock certificates?|certificates?|military discharges?|ship'?s papers?|warrants?|receipts?|licen[cs]es?|indentures?|summons|proclamations?|broadsides?|diplomas?|invoices?|promissory notes?|pay(?:ment)? orders?|bills? of (?:exchange|lading|sale)|dockets?|memo(?:randum|s)?|legal briefs?|affidavits?|petitions?|visas?|ledgers?|free franks?)\b/i],
  ['cover', /\b(?:covers?|envelopes?|cachets?)\b/i],
  ['artwork', /\b(?:sketch(?:es)?|drawings?|paintings?|watercolou?rs?|caricatures?|doodles?|illustrations?|storyboards?|original (?:art|artwork|comic art|strip art)|artwork|self[- ]portraits?)\b/i],
  ['photo', /\b(?:photo(?:graph)?s?|photographic|portraits?|cdvs?|carte[- ]de[- ]visites?|cabinet (?:cards?|photos?)|tintypes?|daguerreotypes?|ambrotypes?|snapshots?|negatives?|polaroids?|(?:film|movie|publicity|press|production|studio) stills?|candids?|contact sheets?|transparenc(?:y|ies))\b/i],
  ['book', /\b(?:books?|bibles?|first editions?|autobiograph(?:y|ies)|biograph(?:y|ies)|memoirs?|novels?|hardcovers?|paperbacks?|volumes?|yearbooks?)\b/i],
  ['signature', /\b(?:signatures?|autographs?|autograph (?:albums?|books?)|album pages?|title pages?|(?:index|government|white house|business|calling|visiting|library|membership|social security|note|signed) cards?|signed (?:slips?|pages?|sheets?)|clipped|cut)\b/i],
];
/** the trade's format abbreviations, in capitals only ("als" / "ds" inside ordinary words never fire) */
const FORM_ABBR: [AutographForm, RegExp][] = [
  ['manuscript', /\b(?:AMQS|AQS|AMS)\b/],
  ['letter', /\b(?:ALS|TLS|LS|ANS)\b/],
  ['document', /\bDS\b/],
  ['cover', /\bFDCs?\b/],
];
/** object forms — read only when no flat form is named, and never off a narrative headline */
const FORM_TIER2: [AutographForm, RegExp][] = [
  ['cel', /\b(?:animation|production) cels?\b|\bcels?\b/i],
  ['medal', /\b(?:medals?|medallions?|medaillons?)\b/i],
  ['torch', /\btorch(?:es)?\b/i],
  ['badge', /\b(?:badges?|(?<!bowling )(?<![\d-])pins?(?! (?:electrical|connector))|pinbacks?|buttons?|insignia)\b/i],
  // a sport word before another object is an adjective ("Football Jersey", "Baseball Hall of Famers", RR's "Baseball:" section prefix);
  // "Ball" is also a surname (Lucille Ball)
  ['ball', /\b(?:(?:baseballs?|footballs?|basketballs?)(?!:| (?:jerseys?|helmets?|bats?|gloves?|caps?|cards?|uniforms?|programs?|hall|teams?|clubs?|leagues?|players?|legends?|greats?|stars?|games?|tickets?|troph(?:y|ies)|shoes?|cleats|photo|stadium|coach(?:es)?|jackets?|shirts?|pants|magazines?|contracts?|books?|guides?|equipment|memorabilia|collection|autographs?|signatures?|group|pennants?|pins?|awards?|rings?)\b)|soccer balls?|golf balls?|tennis balls?|volleyballs?|(?<!\b(?:Lucille|Alan|Ernie|George|Hugo|Michael|Lonzo|LaMelo|Harvey|Kenny|Zach|Hank) )balls?|pucks?)\b/i],
  ['equipment', /\b(?:bats?(?! masterson)|gloves?|mitts?|helmets?|rackets?|racquets?|golf clubs?|(?:hockey|cue|lacrosse) sticks?|trunks|cleats|skates?|goggles)\b/i],
  ['garment', /\b(?:jerseys?|uniforms?|jackets?|coats?(?! of arms)|shirts?|t-shirts?|dress(?:es)?|gowns?|suits?|hats?|caps?|shoes?|sneakers?|boots?|robes?|costumes?|neckties?|scar(?:f|ves)|vests?|sweaters?|bibs?|warm-?up tops?|flight suits?|coveralls?|pants|trousers)\b/i],
  ['instrument', /\b(?:guitars?|bass(?:es)?|drumheads?|drum ?sticks?|drums?|cymbals?|pianos?|keyboards?|saxophones?|trumpets?|violins?|harmonicas?|microphones?|amplifiers?|banjos?|ukuleles?|pick ?guards?)\b/i],
  ['record', /\b(?:albums?|(?<!\b(?:world|medical|military|service|court|police|arrest|school|track|criminal) )records?|lps?|45 ?rpm|cds?|cassettes?|acetates?|test pressings?|record sleeves?|album (?:covers?|sleeves?|flats?)|reel-to-reel|tapes?)\b/i],
  ['poster', /\b(?:posters?|one[- ]sheets?|lobby cards?|handbills?|flyers?|window cards?|standees?|banners?)\b/i],
  ['print', /\b(?:prints?|lithographs?|serigraphs?|giclees?|engravings?|etchings?)\b/i],
  ['program', /\b(?:(?<!\b(?:apollo|space|gemini|mercury|shuttle|skylab|training|test|lunar|missile|rocket) )programs?|programmes?|playbills?|menus?|scorecards?|invitations?|brochures?|pamphlets?)\b/i],
  ['ticket', /\b(?:tickets?|stubs?|passes|backstage pass|laminates?|credentials?)\b/i],
  ['publication', /\b(?:magazines?|newspapers?|sheet music|comic books?|catalogu?es?|magazine covers?|program covers?|calendars?)\b/i],
  ['flag', /\b(?:flags?|pennants?)\b/i],
  ['patch', /\b(?:patch(?:es)?|emblems?|decals?|beta cloth)\b/i],
  ['model', /\b(?:(?<!\b(?:pro|professional|store|player|game) )models?(?! (?:no\.?|\d|[a-z]?\d|sheets?))|replicas?|maquettes?|busts?|statues?(?! of liberty)|figurines?|action figures?|sculptures?)\b/i],
];
/** authentication / extras boilerplate that names a form the lot is not */
const FORM_NOISE_RE = /\b(?:letters?|certificates?) of (?:authenticity|provenance|opinion|appreciation)\b|\b(?:LOA|COA)s?\b|\b(?:PSA|JSA|BAS|Beckett|SGC|CAG)(?:\/DNA)?\b[^,;]*$|\bphoto(?:graph)?[- ]match(?:ed)?\b|\bphoto proof\b/gi;
/** RR's older titles are "<Subject>: <a sentence>" — prose, not a form line */
const NARRATIVE_RE = /^[^:]{2,70}:\s+(?:[A-Z][\w’'.-]*\s+){0,3}[a-z]+(?:\s+\S+){3,}/;

/** every form the text names, with where; tier 2 only when asked */
function formHits(text: string, tier2: boolean): { form: AutographForm; at: number; end: number }[] {
  const out: { form: AutographForm; at: number; end: number }[] = [];
  const scan = (rules: [AutographForm, RegExp][]) => {
    for (const [form, re] of rules) {
      const m = re.exec(text);
      if (m) out.push({ form, at: m.index, end: m.index + m[0].length });
    }
  };
  scan(FORM_TIER1);
  scan(FORM_ABBR);
  if (tier2) scan(FORM_TIER2);
  return out;
}

/**
 * The form an autograph-house lot's TITLE names, or null when it names none.
 * One closed set (AUTOGRAPH_FORMS) for every slug — culture, space, science
 * and sports alike. Title-only and pure.
 */
export function autographFormOf(l: { title?: string | null } | string | null | undefined): AutographForm | null {
  const raw = String((typeof l === 'string' ? l : l?.title) || '');
  if (!raw.trim()) return null;
  // quoted text is a work's title or a letter's words, never the form ('Leaves of Grass', "Some one has to stay home…")
  let t = raw.replace(/[“"][^”"]{2,}[”"]/g, ' ').replace(/(^|\s)['‘][^'’]{2,}['’](?=\s|$|[,.;:])/g, ' ').replace(FORM_NOISE_RE, ' ');
  const narrative = NARRATIVE_RE.test(raw);
  // the extras a lot is sold WITH are not its form ("Signed Baseball with Photograph of the Signing")
  // …nor is the work a signed book / album is OF ("Signed Book - Sketches by Boz", "Typed Letter Signed: …")
  const cut = (x: string, re: RegExp): string => {
    const at = x.search(re);
    return at > 8 && formHits(x.slice(0, at), !narrative).length ? x.slice(0, at) : x;
  };
  const head = cut(cut(t, /\s[-–—]\s|:\s/), /\s(?:with|from|including|plus|accompanied by|together with)\s/i);
  let hits = formHits(head, !narrative);
  if (!hits.length) return null;
  t = head;
  // "<Name> Card" by a card maker is a card; any other card word was read as a signature (index / government card)
  const has = (f: AutographForm) => hits.some(h => h.form === f);
  // a painted / drawn portrait is artwork, not a photograph
  if (has('artwork') && has('photo') && !/\bphoto(?:graph)?s?\b|\bphotographic\b/i.test(t)) hits = hits.filter(h => h.form !== 'photo');
  // an autograph album / album page is a signature, not a record; a program / magazine COVER is no postal cover
  if (has('signature') && /\b(?:autograph albums?|album pages?)\b/i.test(t)) hits = hits.filter(h => h.form !== 'record' && h.form !== 'book');
  if (/\b(?:magazine|program|programme|album|book|record|dust|comic|newspaper|box|time|life) covers?\b|\bcover (?:art|story|sheet|page|letter)\b/i.test(t)) hits = hits.filter(h => h.form !== 'cover');
  // the generic signature word yields to any named form ("Signed Photograph", "Document Signed … Signature")
  if (hits.length > 1) hits = hits.filter(h => h.form !== 'signature' || /\b(?:signatures?|cut|album pages?)\b/i.test(t.slice(h.at, h.end)));
  if (!hits.length) return null;
  hits.sort((a, b) => a.at - b.at);
  // two different forms joined by "and" / "&" / "," are one mixed lot
  for (let i = 0; i + 1 < hits.length; i++) {
    const a = hits[i], b = hits[i + 1];
    if (a.form === b.form) continue;
    const gap = t.slice(a.end, b.at);
    if (gap.length <= 24 && /^\s*(?:,|,?\s*(?:and|&|\+))\s/i.test(gap) && !/\b(?:of|from|for|in|on|at|by)\b/i.test(gap)) return 'mixed';
  }
  // tier 1 in table order (manuscript › letter › check › document › … › signature), else the object named first
  const t1 = FORM_TIER1.map(([f]) => f).find(f => hits.some(h => h.form === f));
  let form: AutographForm = t1 ?? hits[0].form;
  if (form === 'photo' && FORM_SIGNED_RE.test(t)) form = 'signed-photo';
  return form;
}

/** Stamp `itemForm` on an autograph-house row (RR Auction). Returns true when the row changed.
 *  corpus-normalize calls this once per row (after reclassify); the engine pools on the stamp. */
export function stampItemForm(l: { auctionHouse?: string | null; title?: string | null; itemForm?: string | null }): boolean {
  if (l.auctionHouse !== 'RR Auction') return false;
  const f = autographFormOf(l);
  if ((l.itemForm ?? null) === f) return false;
  if (f) l.itemForm = f; else delete l.itemForm;
  return true;
}

export { SUBCAT_LABELS, subCatLabel } from '../../app/lib/subcat-labels';
