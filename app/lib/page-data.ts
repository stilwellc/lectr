/**
 * page-data.ts — the BUILD-TIME page payloads (scripts/emit-page-stats.ts).
 *
 * The full sold corpus (lots-*.json, ~35MB brotli) used to be the only way a
 * page could print a settlement number, a lot's comps, a maker's photo or a
 * maker's sold history. The emitter reads the same served shards the client
 * would have streamed, runs the SAME app/lib functions over them once a night,
 * and writes small files under /data/ray/pages/:
 *
 *   page-stats.json      settlement per market · maker faces · maker shard counts
 *                        · the ref/player directories
 *   lot-idx-XX.json      lot id → which served shard carries it (256 buckets)
 *   lot-pack-XX.json     per upcoming lot: the comp rows / band / appraisal /
 *                        reference band / provenance the certificate prints
 *   maker-<slug>-N.json  one maker's own rows (main + archive tier)
 *
 * Every loader here is module-cached, fails SOFT (null) so a data build that
 * predates the emitter degrades to the old corpus path instead of a blank page,
 * and is versioned by the crawl stamp so a new crawl is a new URL.
 */
import type { AuctionLot } from '../types';

/** FNV-1a 32 → 2 hex chars. Shared with the emitter — both sides MUST agree. */
export function bucketOf(id: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h & 0xff).toString(16).padStart(2, '0');
}

export interface SettlementStat {
  /** sold lots with a price in this market's served book */
  sold: number;
  /** median hammer vs estimate (the home slip's exact upper-middle pick) */
  medianPct: number | null;
  latest: string | null;
}
export interface MakerFace { url: string; val: number }
export interface RefIndexRow { maker: string; ref: string; n: number; med: number }
export interface PlayerIndexRow { slug: string; name: string; sport: string | null; n: number }
export interface SettledCallRow {
  id: string; k: string; d: string; sd: string; p: number; r: number; f?: number;
  m: string; t: string; a: string; h: string;
  /** the projection repeats verbatim across ≥3 lots that call night — an
      opening-bid ladder start, not a lot-specific read (hidden by the UI) */
  fb?: 1;
}
export interface PageStats {
  generatedAt: string;
  lastCrawl: string;
  settlement: Record<string, SettlementStat>;
  makerFaces: Record<string, MakerFace>;
  makerShards: Record<string, number>;
  refIndex: RefIndexRow[];
  playerIndex: PlayerIndexRow[];
  settled: Record<string, SettledCallRow[]>;
  /** (Oct 11) the graded Flags per market — scripts/accuracy-ledger patches
   *  this in the same nightly run (absent on an older data build) */
  flagOutcomes?: Record<string, FlagOutcomes>;
}

/** one graded Flag (the live accuracy ledger, hammer basis, graded on the
 *  last value served before the sale — no lookahead) */
export interface FlagOutcomeRow {
  id: string; sd: string; m: string; h: string;
  /** realized hammer USD (0 = bought in, a counted miss) */
  ham: number;
  /** the bar: the house-adjusted high the hammer had to clear (hammer USD) */
  top: number;
  hit: boolean;
  t?: string; a?: string;
}
export interface FlagOutcomes {
  asOf: string;
  /** the trailing window the counts cover */
  days: number;
  /** graded flags in the window · how many cleared the bar */
  n: number; hits: number;
  /** the newest graded flags (display slice) */
  rows: FlagOutcomeRow[];
}
/** THE per-market slice of a ledger's graded flags ('all' + every market a
 *  graded flag settled in) — the counts are the WHOLE window, rows a slice */
export function flagOutcomesByMarket(ledger: { asOf: string; flagged?: FlagOutcomeRow[] }, show = 8, days = 30): Record<string, FlagOutcomes> {
  const rows = ledger.flagged || [];
  const keys = ['all', ...Array.from(new Set(rows.map(r => r.m)))];
  const out: Record<string, FlagOutcomes> = {};
  for (const k of keys) {
    const rs = k === 'all' ? rows : rows.filter(r => r.m === k);
    out[k] = { asOf: ledger.asOf, days, n: rs.length, hits: rs.filter(r => r.hit).length, rows: rs.slice(0, show) };
  }
  return out;
}

/** a display-grade comp row — the fields the certificate's comps/provenance
    rows read (never merged back into a pool) */
export type PackRow = Pick<AuctionLot, 'id' | 'title' | 'auctionHouse' | 'saleDate' | 'priceUsd' | 'status' | 'artist' | 'category'> &
  Partial<Pick<AuctionLot, 'url' | 'imageUrl' | 'medium' | 'saleName' | 'estimateLow' | 'estimateHigh' | 'repeatSaleGroupId'>>;

export interface LotPack {
  /** soldCompBand over main + archive (sports/science objects) */
  b?: { form: string; median: number; low: number; high: number; n: number; confidence: 'high' | 'medium' | 'low'; rows: PackRow[] };
  /** the call: the engine's pool resolved on the served book, else the
      client read (signalWithPool) — n/med/form/kind exactly as LotPage builds */
  c?: { n: number; med: number | null; form: string | null; kind: string; resolved: number; rows: PackRow[]; ps?: number[] };
  /** appraiseLot value (only when the page would fall through to it) */
  a?: number | null;
  /** science/culture reference band */
  r?: { kind: 'reference' | 'edition-like'; confidence: 'low'; med: number; q1: number; q3: number; n: number; scope?: string } | null;
  /** provenance rows (repeatSaleGroupId), oldest first */
  p?: PackRow[];
}

/** THE FALLBACK-PROJECTION RULE (one definition — the emitter and /receipts
 *  both call it). A bid projection ('vsbid') or shelf call ('gap') is
 *  bid × the close curve, so a lot nobody has bid on projects off the house's
 *  opening increment: the same starting bid yields the SAME number for every
 *  such lot that night ($691 ×3 on Sep 27). A projection repeated verbatim
 *  across ≥3 distinct lots on one call date carries no lot-specific read —
 *  it is marked `fb` and surfaces hide it rather than print it as a call. */
export function markFallbackProjections<T extends { id: string; k: string; d: string; p: number; fb?: 1 }>(rows: T[]): T[] {
  const groups = new Map<string, Set<string>>();
  for (const r of rows) {
    if (r.k !== 'vsbid' && r.k !== 'gap') continue;
    const key = `${r.k}|${r.d}|${Math.round(r.p)}`;
    (groups.get(key) || groups.set(key, new Set()).get(key)!).add(r.id);
  }
  return rows.map(r => {
    if (r.k !== 'vsbid' && r.k !== 'gap') return r;
    const n = groups.get(`${r.k}|${r.d}|${Math.round(r.p)}`)?.size || 0;
    return n >= 3 ? { ...r, fb: 1 as const } : r;
  });
}

const BASE = '/data/ray/pages';
const verOf = (v?: string) => (v ? `?v=${encodeURIComponent(v)}` : '');

/** null = not there (404: an older data build without this file) OR a failed read. The two are told apart for the
 *  caches below through `blip`: a 404 is an answer and is kept for the session; a network error or a 5xx is not, and
 *  the cache forgets it. (Nov 29: one dropped request used to be cached as "no such file" until a reload, which pushed
 *  the lot page and the maker rows onto the 15-shard corpus path for the rest of the session.) */
async function getJson<T>(url: string, blip?: () => void): Promise<T | null> {
  try {
    const r = await fetch(url);
    if (!r.ok) { if (r.status !== 404) blip?.(); return null; }
    return (await r.json()) as T;
  } catch { blip?.(); return null; }
}

let statsP: Promise<PageStats | null> | null = null;
/** page-stats.json (~tens of KB) — one fetch per session */
export function loadPageStats(): Promise<PageStats | null> {
  if (!statsP) { const p: Promise<PageStats | null> = getJson<PageStats>(`${BASE}/page-stats.json`, () => { if (statsP === p) statsP = null; }); statsP = p; }
  return statsP;
}

const idxP = new Map<string, Promise<Record<string, number> | null>>();
const packP = new Map<string, Promise<Record<string, LotPack> | null>>();
function bucketFile<T>(cache: Map<string, Promise<T | null>>, kind: string, id: string, ver?: string): Promise<T | null> {
  const b = bucketOf(id);
  let p = cache.get(b);
  if (!p) { const q: Promise<T | null> = getJson<T>(`${BASE}/${kind}-${b}.json${verOf(ver)}`, () => { if (cache.get(b) === q) cache.delete(b); }); p = q; cache.set(b, p); }
  return p;
}

/** The lot's comp pack, or null (no pack: an old data build, or not an
    upcoming lot) — undefined never escapes: callers get a settled answer. */
export async function loadLotPack(id: string, ver?: string): Promise<LotPack | null> {
  const m = await bucketFile(packP, 'lot-pack', id, ver);
  return (m && m[id]) || null;
}

/** Shard code: 0..99 = lots-N.json, 100+ = sold-archive-(N-100).json.
 *  undefined = no index on this data build (the bucket didn't load). */
export async function loadLotShardCode(id: string, ver?: string): Promise<number | null | undefined> {
  const m = await bucketFile(idxP, 'lot-idx', id, ver);
  if (!m) return undefined;
  const c = m[id];
  return typeof c === 'number' ? c : null;
}

const shardP = new Map<number, Promise<AuctionLot[] | null>>();
/** Resolve ONE lot by fetching only the single served shard that carries it.
 *  `indexed: false` = no lot index on this data build (caller falls back to
 *  the corpus); `lot: null` with `indexed: true` = not on the book. */
export async function loadLotFromShard(id: string, ver?: string): Promise<{ lot: AuctionLot | null; indexed: boolean }> {
  const code = await loadLotShardCode(id, ver);
  if (code === undefined) return { lot: null, indexed: false };
  if (code === null) return { lot: null, indexed: true };
  let p = shardP.get(code);
  if (!p) {
    const file = code >= 100 ? `sold-archive-${code - 100}.json` : `lots-${code}.json`;
    // the shard paths are immutable-cached and ?v=-busted like useRayData's
    const q: Promise<AuctionLot[] | null> = getJson<AuctionLot[]>(`/data/ray/${file}${verOf(ver)}`, () => { if (shardP.get(code) === q) shardP.delete(code); });
    p = q;
    shardP.set(code, p);
  }
  const rows = await p;
  // a failed shard read is "unknown", never "not on the book"
  if (!rows) return { lot: null, indexed: false };
  return { lot: rows.find(l => l.id === id) || null, indexed: true };
}

const makerP = new Map<string, Promise<AuctionLot[] | null>>();
/** One maker's own rows (main + archive tier), from its maker shards. */
export function loadMakerLots(slug: string, shards: number, ver?: string): Promise<AuctionLot[] | null> {
  let p = makerP.get(slug);
  if (!p) {
    p = Promise.all(Array.from({ length: shards }, (_, i) => getJson<AuctionLot[]>(`${BASE}/maker-${slug}-${i}.json${verOf(ver)}`, () => { makerP.delete(slug); })))
      .then(parts => {
        if (parts.some(x => !x)) return null;
        const rows = ([] as AuctionLot[]).concat(...(parts as AuctionLot[][]));
        // the file omits `artist` (implied by the slug) — restore it
        for (const r of rows) (r as { artist: string }).artist = slug;
        return rows;
      });
    makerP.set(slug, p);
  }
  return p;
}

/** PackRow → the display-grade lot the comps rows render */
export function packRowsToLots(rows: PackRow[] | undefined): AuctionLot[] {
  return (rows || []) as unknown as AuctionLot[];
}
