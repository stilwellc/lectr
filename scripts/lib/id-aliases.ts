/**
 * LOT-ID ALIASES (W16, Oct 11 2026) — one lot, one id; every other id it was
 * ever carried under resolves to it.
 *
 * Christie's is crawled by two crawlers that mint different ids for the SAME
 * lot (both carry Christie's object id):
 *   christies-<objectId>      the per-artist page crawler (houses/christies.ts
 *                             parseChristiesJson: secondary title, start_date,
 *                             lot number, "<City> Sale <n>")
 *   christies-auc-<objectId>  the sale crawler (crawlChristiesAuctions: maker +
 *                             title, end_date, the sale's own name, no lot #)
 * The Oct 11 production segment carried 189 objects under both (177 live on
 * both sides, 12 with a result on one side). normalize's URL-scheme dedupe
 * caught them (same /lot/lot-<n> path), so no published count or median held
 * both — but it kept a STATUS-ranked survivor (sold beats upcoming, then the
 * lexically-first id): a live pair published `christies-<n>`, and the night the
 * sale crawler resolved the lot first the published id flipped to
 * `christies-auc-<n>` (4 such pairs that night) — a save, link or sold-ledger
 * lookup keyed under the first id stopped resolving. It also needs the URL:
 * a pair whose URL is an onlineonly / nulled dead-sso one is not caught at all.
 *
 * Now (dedupeChristiesIdSchemes, normalize, before the URL dedupe):
 *   - pairs are keyed by OBJECT ID (no URL needed), title-checked;
 *   - the CANONICAL id is fixed — `christies-<objectId>` — whatever either
 *     side's status, so it never flips;
 *   - the row's CONTENT is the better-resolved side (a result beats a live
 *     row, the URL dedupe's rank), its empty fields filled from the twin, the
 *     earliest firstSeen kept;
 *   - the twin's id is recorded on the row (`idAliases`), and build-market
 *     serves the alias → canonical map (public/data/ray/id-aliases.json) the
 *     /lot route, the saves resolution (app/lib/recs idAliases) and the
 *     Supabase lots sync (stale twin rows deleted) read.
 */

/** Christie's object id behind either crawler's lot id, or null. */
export function christiesObjectIdOf(id: string): string | null {
  const m = /^christies-(?:auc-)?(\d{5,})$/.exec(id);
  return m ? m[1] : null;
}

/** The canonical id of a Christie's lot id (`christies-<objectId>`), or null. */
export function canonicalChristiesId(id: string): string | null {
  const n = christiesObjectIdOf(id);
  return n ? `christies-${n}` : null;
}

type Row = Record<string, unknown> & { id?: unknown; auctionHouse?: unknown; status?: unknown; title?: unknown; firstSeen?: unknown; idAliases?: unknown; url?: unknown; saleDate?: unknown };

const STATUS_RANK: Record<string, number> = { sold: 0, bought_in: 1, upcoming: 2, 'unknown-result': 3, withdrawn: 4 };
const fold = (s: unknown): string => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** The two crawlers title one lot differently — the artist crawler the
 *  secondary title ("Grand Vase aux danseurs (A.R. 114)"), the sale crawler
 *  maker + title ("Pablo Picasso (1881-1973) Grand Vase aux danseurs (A.R.
 *  114)"). Same lot = one folded title inside the other. */
export function sameChristiesLot(a: Row, b: Row): boolean {
  const ta = fold(a.title), tb = fold(b.title);
  if (!ta || !tb) return true; // an untitled side: the object id alone
  return ta.includes(tb) || tb.includes(ta);
}

/** what a twin may lend the kept row: descriptive facts of the object, the
 *  same for both crawls of one lot (never status, prices, bids, live flags) */
const FILL_FIELDS = ['lotNumber', 'imageUrl', 'medium', 'dimensions', 'description', 'year', 'yearNum', 'heightCm', 'widthCm', 'depthCm',
  'provenance', 'literature', 'exhibited', 'estimateLow', 'estimateHigh', 'estLowNative', 'estHighNative', 'estLowUsd', 'estHighUsd'] as const;

const aliasesOf = (r: Row): string[] => (Array.isArray(r.idAliases) ? (r.idAliases as unknown[]).map(String) : []);

/**
 * Collapse every Christie's object carried under both id schemes into ONE row
 * under the canonical id, in place. Idempotent (a second pass finds no pair;
 * the canonical row keeps its `idAliases`). Returns the pair count and the
 * alias → canonical map of this pass.
 */
export function dedupeChristiesIdSchemes(lots: Row[]): { pairs: number; aliases: Record<string, string> } {
  const byObj = new Map<string, number[]>();
  // (Nov 29 2026) THE THIRD SCHEME. An online-only lot is also crawled as `christies-<sale>.<lot>` ("christies-24248.11"),
  // which the object-id pattern above does not read, so every such lot was published twice: 75 pairs on the live book,
  // both rows sold at the same price on the same day, both feeding comps, medians and the accuracy ledger (the "art
  // drift" warning of Nov 23 was one Picasso ceramics sale counted twice). Both rows carry the same
  // `ObjectID=<sale>.<lot>` in their URL: that value joins a dot-scheme row to its object id, and a join made on it is
  // certain (the titles of the two crawls differ, so the title check below would refuse it).
  const saleLotOf = (r: Row): string | null => {
    const m = /[?&]ObjectID=(\d+\.\d+)/i.exec(String(r.url || ''));
    return m ? m[1] : (/^christies-(\d+\.\d+)$/.exec(String(r.id || '')) || [])[1] || null;
  };
  const objBySaleLot = new Map<string, string>();
  for (const r of lots) {
    if (r.auctionHouse !== "Christie's") continue;
    const n = christiesObjectIdOf(String(r.id || ''));
    const sl = n ? saleLotOf(r) : null;
    if (n && sl) objBySaleLot.set(sl, n);
  }
  const byUrl = new Set<number>();
  for (let i = 0; i < lots.length; i++) {
    const r = lots[i];
    if (r.auctionHouse !== "Christie's") continue;
    let n = christiesObjectIdOf(String(r.id || ''));
    if (!n) {
      const sl = saleLotOf(r);
      n = (sl && objBySaleLot.get(sl)) || null;
      if (n) byUrl.add(i);
    }
    if (n) (byObj.get(n) || byObj.set(n, []).get(n)!).push(i);
  }
  const drop = new Set<number>();
  const aliases: Record<string, string> = {};
  let pairs = 0;
  byObj.forEach((ix, n) => {
    if (ix.length < 2) return;
    const canonical = `christies-${n}`;
    // the better-resolved side carries the content; tie → the canonical side
    const sorted = ix.slice().sort((a, b) => {
      const ra = STATUS_RANK[String(lots[a].status)] ?? 9, rb = STATUS_RANK[String(lots[b].status)] ?? 9;
      if (ra !== rb) return ra - rb;
      return (lots[a].id === canonical ? 0 : 1) - (lots[b].id === canonical ? 0 : 1);
    });
    const keep = lots[sorted[0]];
    const twins = sorted.slice(1).filter(j => byUrl.has(j) || byUrl.has(sorted[0]) || sameChristiesLot(keep, lots[j]));
    if (!twins.length) return;
    pairs++;
    const ids = new Set<string>(aliasesOf(keep));
    for (const j of twins) {
      const t = lots[j];
      // the twin's descriptive facts the content side lacks (the lot number,
      // an image, dimensions …) — never a status / price / live flag
      for (const k of FILL_FIELDS) if ((keep[k] === undefined || keep[k] === null || keep[k] === '') && t[k] !== undefined && t[k] !== null && t[k] !== '') keep[k] = t[k];
      if (typeof t.firstSeen === 'string' && (typeof keep.firstSeen !== 'string' || t.firstSeen < keep.firstSeen)) keep.firstSeen = t.firstSeen;
      ids.add(String(t.id));
      for (const a of aliasesOf(t)) ids.add(a);
      drop.add(j);
    }
    ids.add(String(keep.id));
    ids.delete(canonical);
    keep.id = canonical;
    keep.idAliases = Array.from(ids).sort();
    for (const a of Array.from(ids)) aliases[a] = canonical;
  });
  if (drop.size) {
    let w = 0;
    for (let i = 0; i < lots.length; i++) if (!drop.has(i)) lots[w++] = lots[i];
    lots.length = w;
  }
  return { pairs, aliases };
}

/** The alias → canonical map the served rows carry (`idAliases`), for
 *  public/data/ray/id-aliases.json. */
export function aliasMapOf(rows: Iterable<{ id?: unknown; idAliases?: unknown }>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of Array.from(rows)) {
    if (!Array.isArray(r.idAliases)) continue;
    for (const a of r.idAliases as unknown[]) if (String(a) !== String(r.id)) out[String(a)] = String(r.id);
  }
  return out;
}

// ── SOTHEBY'S (Nov 29 2026) ─────────────────────────────────────────────────
// One Sotheby's lot arrives under up to three ids:
//   sothebys-<uuid> / sothebys-alg-<uuid>   the sale crawler / the Algolia archive (the house's own lot id)
//   sothebys-<year>-<sale>-<lot-slug>       the artist-page crawler (houses/sothebys sothebysSeedId) — the lot PATH
//   sothebys-<lot-slug>                     the artist-page crawler before Nov 29 — NOT an identity: a lot slug is
//                                           unique only inside its sale ("femme-debout": four 2026 sales)
// The lot page path joins them. normalize's URL dedupe already kept one row per path (the crawled one), but it
// recorded nothing: the id a save or a link was made under simply stopped resolving the night the sale crawler first
// saw the lot. dedupeSothebysIdSchemes collapses each path to ONE row and records every retired id on it
// (`idAliases` → id-aliases.json, as for Christie's):
//   · a crawled row on the path → it is the row (its id, its facts); the artist-page rows fold into it
//   · none → the row lives under the path id; a row still under the old slug id is renamed to it
// Measured: July segment — 227 artist-page rows, 1 sharing a path with a crawled row, 53 sharing a lot slug with a
// crawled row of ANOTHER sale (the collisions the slug id could not tell apart). Nov 29 live book — 12 of 223
// Sotheby's lots under the slug id.

const SOTHEBYS_LOT_PATH = /^\/(?:[a-z]{2}\/)?buy\/auction\/(\d{4})\/([a-z0-9-]+)\/([a-z0-9-]+)$/;
// the same read as normalize's isCrawledId
const SOTHEBYS_CRAWLED_ID = /^sothebys-(?:alg-|[0-9a-f]{8}-[0-9a-f]{4}-)/i;

/** The lot page a Sotheby's url names, or null when it is not a lot page (an artist page, a search). */
export function sothebysLotPath(url: unknown): { year: string; sale: string; lot: string; key: string } | null {
  const p = String(url || '').replace(/^https?:\/\/[^/]+/i, '').split(/[?#]/)[0].replace(/\/+$/, '').toLowerCase();
  const m = SOTHEBYS_LOT_PATH.exec(p);
  return m ? { year: m[1], sale: m[2], lot: m[3], key: `${m[1]}/${m[2]}/${m[3]}` } : null;
}

/** `sothebys-<year>-<sale>-<lot-slug>` for a lot url, or null. */
export function sothebysPathId(url: unknown): string | null {
  const p = sothebysLotPath(url);
  return p ? `sothebys-${p.year}-${p.sale}-${p.lot}` : null;
}

export const isSothebysCrawledId = (id: unknown): boolean => SOTHEBYS_CRAWLED_ID.test(String(id || ''));

// A FOLD NEVER LOSES A SALE (Nov 30 2026). The first scheduled night folded 573 artist-page rows into their paths'
// rows and the segment came out 384 sold rows short of the last-good one (69,141 → 68,757; the per-house shrink gate
// refused it). Most of those are the second copy of a sale the kept row also holds. But the kept row is the sale
// crawler's whatever its status, and the sale crawler is the one that cannot see a gated sale's prices (its lots
// settle to an INFERRED bought-in — resolve-sothebys exists for that): where the artist page printed the price and
// the crawled row has no result, the fold dropped the only record of the sale. Now the folded row's result moves onto
// the kept row first. Not when the house itself said unsold (`unsoldExplicit`), not onto a withdrawn lot, and only
// when the two rows agree on the sale day and the currency (a row under the old slug id may have been re-pointed at
// another sale's lot, which is why that id was retired).
const RESULT_FIELDS = ['realizedUsd', 'realizedNative', 'hammerUsd', 'hammerNative', 'premiumUsd', 'premiumNative', 'hammerPrice', 'premiumPrice',
  'priceUsd', 'priceBasis', 'buyerPremiumPct', 'fxRate', 'fxAsOf'] as const;
const soldWithPrice = (r: Row): boolean => r.status === 'sold' && (Number(r.realizedUsd) > 0 || Number(r.priceUsd) > 0);
const dayOf = (r: Row): string => String(r.saleDate || '').slice(0, 10);
/** Whether `keep` (no result of its own) may take the sale `seed` records. */
export function sothebysFoldCarriesSale(keep: Row, seed: Row): boolean {
  if (!soldWithPrice(seed) || keep.status === 'sold' || keep.status === 'withdrawn' || keep.unsoldExplicit) return false;
  if (!dayOf(keep) || dayOf(keep) !== dayOf(seed)) return false;
  const kc = keep.nativeCurrency ?? keep.currency, sc = seed.nativeCurrency ?? seed.currency;
  return !kc || !sc || kc === sc;
}

export interface SothebysFold {
  /** lot paths that held more than one row */
  pairs: number;
  /** lone slug-id rows renamed to their path id */
  renamed: number;
  /** alias → id of every row touched */
  aliases: Record<string, string>;
  /** rows removed (each one's facts and id live on in its path's row) */
  folded: number;
  /** removed rows that were sold with a price — the count the segment's sold total drops by */
  foldedSold: number;
  /** …of those, the kept row was already a priced sale (a second copy of one sale) */
  soldTwins: number;
  /** …the kept row had no result and took the folded row's (ids of the kept rows) */
  carried: string[];
  /** …the kept row has no result and could not take it: the house said unsold, the lot was withdrawn, or the rows
   *  disagree on the day or the currency (ids of the kept rows). Each is a sale record the fold drops — read these. */
  soldLost: string[];
}

/**
 * One Sotheby's lot path, one row, in place. Idempotent. See SothebysFold for what it reports.
 */
export function dedupeSothebysIdSchemes(lots: Row[]): SothebysFold {
  const byPath = new Map<string, number[]>();
  const heldIds = new Set<string>();
  for (let i = 0; i < lots.length; i++) {
    const r = lots[i];
    if (r.auctionHouse !== "Sotheby's") continue;
    heldIds.add(String(r.id || ''));
    const p = sothebysLotPath(r.url);
    if (p) (byPath.get(p.key) || byPath.set(p.key, []).get(p.key)!).push(i);
  }
  const drop = new Set<number>();
  const aliases: Record<string, string> = {};
  let pairs = 0, renamed = 0, foldedSold = 0, soldTwins = 0;
  const carried: string[] = [], soldLost: string[] = [];
  const rankOf = (i: number) => STATUS_RANK[String(lots[i].status)] ?? 9;
  byPath.forEach(ix => {
    const seeds = ix.filter(i => !isSothebysCrawledId(lots[i].id));
    if (!seeds.length) return; // two crawled rows on one path: normalize's URL dedupe owns that pair
    const crawled = ix.filter(i => isSothebysCrawledId(lots[i].id));
    const canonical = sothebysPathId(lots[ix[0]].url)!;
    let keepIx: number, keepId: string;
    if (crawled.length) {
      // the survivor normalize's URL dedupe would pick among crawled rows: status, then the lexically first id
      keepIx = crawled.slice().sort((a, b) => rankOf(a) - rankOf(b) || (String(lots[a].id) < String(lots[b].id) ? -1 : 1))[0];
      keepId = String(lots[keepIx].id);
    } else {
      // artist-page rows only: the better-resolved one carries the content; tie → the one already under the path id
      keepIx = seeds.slice().sort((a, b) => rankOf(a) - rankOf(b) || (lots[a].id === canonical ? 0 : 1) - (lots[b].id === canonical ? 0 : 1)
        || (String(lots[a].id) < String(lots[b].id) ? -1 : 1))[0];
      keepId = canonical;
    }
    const keep = lots[keepIx];
    const twins = seeds.filter(i => i !== keepIx);
    if (!twins.length && keep.id === keepId) return; // one row, already under its id
    const ids = new Set<string>(aliasesOf(keep));
    for (const j of twins) {
      const t = lots[j];
      if (soldWithPrice(t)) {
        foldedSold++;
        if (soldWithPrice(keep)) soldTwins++;
        else if (sothebysFoldCarriesSale(keep, t)) {
          for (const k of RESULT_FIELDS) keep[k] = t[k] ?? null;
          if (t.nativeCurrency !== undefined) keep.nativeCurrency = t.nativeCurrency;
          if (t.currency !== undefined) keep.currency = t.currency;
          keep.status = 'sold';
          keep.resultsPending = false;
          carried.push(keepId);
        } else soldLost.push(keepId);
      }
      for (const k of FILL_FIELDS) if ((keep[k] === undefined || keep[k] === null || keep[k] === '') && t[k] !== undefined && t[k] !== null && t[k] !== '') keep[k] = t[k];
      if (typeof t.firstSeen === 'string' && (typeof keep.firstSeen !== 'string' || t.firstSeen < keep.firstSeen)) keep.firstSeen = t.firstSeen;
      ids.add(String(t.id));
      for (const a of aliasesOf(t)) ids.add(a);
      drop.add(j);
    }
    if (twins.length) pairs++; else renamed++;
    ids.add(String(keep.id));
    ids.delete(keepId);
    heldIds.delete(String(keep.id));
    keep.id = keepId;
    heldIds.add(keepId);
    keep.idAliases = Array.from(ids).sort();
    for (const a of Array.from(ids)) aliases[a] = keepId;
  });
  if (drop.size) {
    for (const j of Array.from(drop)) heldIds.delete(String(lots[j].id));
    let w = 0;
    for (let i = 0; i < lots.length; i++) if (!drop.has(i)) lots[w++] = lots[i];
    lots.length = w;
  }
  // THE OLD SLUG ID, RE-DERIVED. The nightly merge rewrites a re-crawled row from the fresh crawl and its `idAliases`
  // does not survive that — but an artist-page row's old id is known without it: `sothebys-<lot-slug>`. It goes to one
  // row only (the old id never told lots of different sales apart): a row that already records it keeps it; otherwise
  // the live lot, then the latest sale.
  const owned = new Set<string>();
  for (const r of lots) if (r.auctionHouse === "Sotheby's") for (const a of aliasesOf(r)) owned.add(a);
  const claim = new Map<string, Row[]>();
  for (const r of lots) {
    if (r.auctionHouse !== "Sotheby's" || isSothebysCrawledId(r.id)) continue;
    const p = sothebysLotPath(r.url);
    if (!p || r.id !== `sothebys-${p.year}-${p.sale}-${p.lot}`) continue;
    const legacy = `sothebys-${p.lot}`;
    if (owned.has(legacy) || heldIds.has(legacy)) continue;
    (claim.get(legacy) || claim.set(legacy, []).get(legacy)!).push(r);
  }
  claim.forEach((rows, legacy) => {
    const r = rows.slice().sort((a, b) => Number(b.status === 'upcoming') - Number(a.status === 'upcoming')
      || String(b.saleDate || '').localeCompare(String(a.saleDate || '')) || (String(a.id) < String(b.id) ? -1 : 1))[0];
    r.idAliases = Array.from(new Set([...aliasesOf(r), legacy])).sort();
    aliases[legacy] = String(r.id);
  });
  return { pairs, renamed, aliases, folded: drop.size, foldedSold, soldTwins, carried, soldLost };
}
