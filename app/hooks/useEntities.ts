'use client';
/**
 * useEntities / useEntity — the entity summaries every /makers row reads
 * (makers overhaul P1, Oct 10 2026).
 *
 * SOURCE ORDER, per id:
 *   1. pages/entities-<market>.json (the nightly's one-stats-function
 *      summaries — scripts/emit-entities, data agent), on the slim v2 wire
 *      (app/lib/entity/wire decodes it; a v1 file still reads as-is). The
 *      main file holds makers + every live entity + the top sold-only; the
 *      rest sit in entities-<market>-tail.json, fetched only when a row
 *      needs an id the main file lacks (or a caller asks: opts.tail);
 *   2. FAIL-SOFT ADAPTERS over today's files, so the site never breaks on a
 *      data build that predates the entities files:
 *        mk:  stats.json (+ market.json verified movers, page-stats faces)
 *        cs:  cat-stats.json (per-sport rows under a sport pick)
 *        pl: / sj: / st:  the live book's own groups + players.json for
 *             athletes (what the ledger printed before the overhaul)
 *
 * Every bundle object is memoized against its inputs, so a row whose summary
 * did not change keeps its identity across filter re-cuts.
 */
import { useEffect, useMemo, useState } from 'react';
import { ARTISTS, ARTIST_LABEL, type Market } from '../constants';
import type { MarketStats } from '../types';
import type { CatStat } from '../../scripts/cat-stats';
import { useRayData } from './useRayData';
import { loadPageStats, bucketOf, type PageStats } from '../lib/page-data';
import { verifiedMovers, type VerifiedMover } from '../preview/terminal/verified';
import { taxonOf, SUBS, CAT_LABEL, SPORTS, subLabel, type CatKey } from '../lib/taxonomy';
import { subjectFeedHref } from '../lib/maker-subjects';
import {
  makerId, subId, kindOfId, subjectPartsOf,
  type EntitySummary, type EntityDetail, type EntitiesFile, type EntityRecord,
} from '../lib/entity/model';
import {
  DISCIPLINE, COLLECTION_CATS, REST_TAG, FR_DOMAIN, pageHrefOf, followKeyOf, KIND,
} from '../lib/entity/kinds';
import type { NameEntry } from '../lib/entity/live';
import { parseEntityId } from '../lib/entity/key';
import { playerHrefOf } from '../lib/entity/aliases';
import { MIN_MED_N } from '../lib/entity/stats';
import { decodeEntities, isEntitiesWire, ledgerNamesBy } from '../lib/entity/wire';
import { bestLotImage } from '../lib/img-host';
import { useFirstPaint } from '../components/FirstPaint';
import { fsVersion } from '../lib/first-screen';
import { afterFirstPaint } from '../lib/after-first-paint';

/** a summary + its detail when the source already holds it (the adapters do) */
export interface EntityBundle {
  s: EntitySummary;
  detail: EntityDetail | null;
  /** an entities-file summary: the complete quarters its spark covers */
  sparkQ?: string[] | null;
  /** a By-name subject: its best live photo (the unfiltered live group's first) */
  liveFace?: string | null;
}

/** a players.json dossier — the sold history an athlete row can honestly carry */
export interface PlayerRec {
  slug: string; name?: string; n: number; sport: string | null;
  cats: Record<string, { n: number; medUsd: number | null; ttmMedUsd: number | null }>;
  yearly?: { y: number; med: number; n: number }[];
  /** (pass 8) the career era: 10th–90th percentile of the sold cards' years (app/lib/player-era) */
  era?: { from: number; to: number; n: number } | null;
  objects: { id: string; d: string; p: number; t: string; cat: string }[];
  recent?: { id?: string; d: string; p: number; t: string; cat: string }[];
}

/* ── module caches (one fetch per session; remounts never refetch) ── */
const BASE = '/data/ray';
/** `blip` is called when the read FAILED (network, 5xx) as opposed to the file not being there (404, or the host's
 *  HTML page for a missing file): a failed read is not an answer and must not be remembered as one */
async function getJson<T>(url: string, blip?: () => void): Promise<T | null> {
  try {
    const r = await fetch(url);
    if (!r.ok) { if (r.status !== 404) blip?.(); return null; }
    // a host that answers a missing file with an HTML page fails the parse → null
    return (await r.json()) as T;
  } catch { blip?.(); return null; }
}
const verOf = (v?: string) => (v ? `?v=${encodeURIComponent(v)}` : '');
/** a decoded entities file (main or tail) */
export type LoadedEntities = EntitiesFile & { tier?: 'main' | 'tail'; tailN?: number; tailBy?: Record<string, number>; first?: boolean };
/** the v2 wire decoded; a v1 file (summaries inline) as-is; else null */
export function readEntitiesFile(j: unknown): LoadedEntities | null {
  if (isEntitiesWire(j)) return decodeEntities(j);
  return j && Array.isArray((j as EntitiesFile).entities) ? (j as EntitiesFile) : null;
}
const entitiesP = new Map<string, Promise<LoadedEntities | null>>();
/** a data build without entities files carries no entity-<bb> buckets either */
let entitiesMissing = false;
export function loadEntities(market: Market, ver?: string): Promise<LoadedEntities | null> {
  let p = entitiesP.get(market);
  if (!p) {
    // (Nov 29) one dropped request used to set the session-wide entitiesMissing latch and cache the null: every
    // dossier opened afterwards read "No sold history is filed under ... yet" until a reload. A failed read is now
    // forgotten (the next open asks again) and only a file that is really absent counts as a build without entities.
    let failed = false;
    const q: Promise<LoadedEntities | null> = getJson<unknown>(`${BASE}/pages/entities-${market}.json${verOf(ver)}`, () => { failed = true; })
      .then(j => {
        const ok = readEntitiesFile(j);
        if (!ok && failed) { if (entitiesP.get(market) === q) entitiesP.delete(market); }
        else if (!ok) entitiesMissing = true;
        return ok;
      });
    p = q;
    entitiesP.set(market, p);
  }
  return p;
}
const firstP = new Map<string, Promise<LoadedEntities | null>>();
/** (W27) the total market's first-screen entities slice (first/entities-
 *  all.json — the makers' summaries only, hash-stamped with the deploy's
 *  first-screen version): the roster's maker rows paint from it while the
 *  page holds its first-screen slice. A miss reads the whole file. */
export function loadEntitiesFirst(market: Market): Promise<LoadedEntities | null> {
  const v = fsVersion();
  if (!v || market !== 'all') return loadEntities(market);
  let p = firstP.get(market);
  if (!p) {
    p = getJson<unknown>(`${BASE}/first/entities-${market}.json?v=${encodeURIComponent(v)}`).then(j => {
      const ok = j && (j as { ver?: string }).ver === v ? readEntitiesFile(j) : null;
      return ok ? { ...ok, first: true } : loadEntities(market);
    });
    firstP.set(market, p);
  }
  return p;
}
const tailP = new Map<string, Promise<LoadedEntities | null>>();
/** the sold-only long tail (lazy: a row needs an id the main file lacks) */
export function loadEntitiesTail(market: Market, ver?: string): Promise<LoadedEntities | null> {
  let p = tailP.get(market);
  if (!p) {
    p = getJson<unknown>(`${BASE}/pages/entities-${market}-tail.json${verOf(ver)}`).then(readEntitiesFile);
    tailP.set(market, p);
  }
  return p;
}
let catP: Promise<Record<string, CatStat> | null> | null = null;
export function loadCatStats(): Promise<Record<string, CatStat> | null> {
  if (!catP) catP = getJson<{ rows?: Record<string, CatStat> }>(`${BASE}/cat-stats.json`).then(j => j?.rows ?? null);
  return catP;
}
let playersP: Promise<Map<string, PlayerRec> | null> | null = null;
export function loadPlayers(): Promise<Map<string, PlayerRec> | null> {
  if (!playersP) playersP = getJson<{ players?: PlayerRec[] }>(`${BASE}/players.json`)
    .then(j => (j?.players ? new Map(j.players.map(p => [p.slug, p])) : null));
  return playersP;
}
const detailP = new Map<string, Promise<Record<string, EntityDetail> | null>>();
/** buckets whose fetch failed (404, network, an HTML page) — so a caller can
 *  tell "this entity has no detail" from "the detail could not be read" */
const failedBuckets = new Set<string>();
export function loadEntityDetail(id: string, ver?: string): Promise<EntityDetail | null> {
  const b = bucketOf(id);
  let p = detailP.get(b);
  if (!p) {
    p = getJson<Record<string, EntityDetail>>(`${BASE}/pages/entity-${b}.json${verOf(ver)}`)
      .then(m => { if (!m) failedBuckets.add(b); return m; });
    detailP.set(b, p);
  }
  return p.then(m => (m && m[id]) || null);
}
/** true when `id`'s detail bucket was fetched and failed (not merely absent) */
export function entityDetailFailed(id: string): boolean { return failedBuckets.has(bucketOf(id)); }
/** one entity's summary from its market's entities file (null: absent) */
export async function loadEntitySummary(id: string): Promise<EntitySummary | null> {
  const p = parseEntityId(id);
  if (!p) return null;
  const f = await loadEntities(p.market);
  const hit = f?.entities.find(e => e.id === id);
  if (hit || !f?.tailN) return hit ?? null;
  // a sold-only entity outside the main tier: the tail holds it
  const t = await loadEntitiesTail(p.market);
  return t?.entities.find(e => e.id === id) ?? null;
}
/** test seam: forget every cached fetch */
export function _resetEntityCaches() { entitiesP.clear(); tailP.clear(); catP = null; playersP = null; detailP.clear(); failedBuckets.clear(); entitiesMissing = false; }

/** a promise's value as state (undefined = pending, null = absent).
 *  `keep`: while a NEW loader is pending, return the last one's value (a
 *  market switch keeps the ledger up instead of falling back to loading) */
function useLoad<T>(load: (() => Promise<T | null>) | null, keep = false): T | null | undefined {
  const [v, setV] = useState<{ f: unknown; v: T | null } | null>(null);
  useEffect(() => {
    if (!load) return;
    let on = true;
    load().then(x => { if (on) setV({ f: load, v: x }); });
    return () => { on = false; };
  }, [load]);
  if (!load || !v) return undefined;
  return v.f === load || keep ? v.v : undefined;
}

/* ── the quarter rule — the current quarter is a handful of early sales,
   never a print to draw (Rolex read −95% off one $851 lot) ── */
export function currentQuarter(now = Date.now()): string {
  const d = new Date(now);
  return `${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`;
}
export function completeQuarters<T extends { date: string | number }>(hist: readonly T[], now = Date.now()): T[] {
  const cur = currentQuarter(now);
  return hist.filter(p => String(p.date) !== cur);
}

const EMPTY_DETAIL: EntityDetail = { yearly: [], houses: [], cats: [], top: [], recent: [] };

/* ═════════ FAIL-SOFT ADAPTERS (pure) ═════════ */

/** a roster maker from stats.json — the exact figures the ledger printed */
export function makerBundle(slug: string, market: Market, st: MarketStats | null, verified: VerifiedMover | null, face: string | null, now = Date.now()): EntityBundle {
  const hist = completeQuarters(st?.priceHistory || [], now);
  const sparkVals = hist.slice(-12).map(p => p.medianPrice || p.avgPrice).filter(v => v > 0);
  const sold = st?.totalSoldTracked ?? null;
  const st12 = st as (MarketStats & { sold12m?: number; sold12mWindow?: { days: number } }) | null;
  // "12mo sold" only from compute-stats' calendar-365 field; else the last
  // four complete quarters, printed with the year they start in
  const velocityTrue = !!st12 && typeof st12.sold12m === 'number' && st12.sold12mWindow?.days === 365;
  const tail = hist.slice(-4);
  const tailCount = tail.reduce((s, p) => s + (p.totalSales || 0), 0);
  const record: EntityRecord | null = st?.recordPrice
    ? { p: st.recordPrice, d: String(st.recordDate || ''), t: st.recordTitle || '', h: st.recordHouse || '' }
    : null;
  const id = makerId(slug);
  const s: EntitySummary = {
    id, kind: 'maker', market,
    label: ARTIST_LABEL[slug] || slug,
    discipline: DISCIPLINE[slug] || null,
    face,
    page: pageHrefOf(id),
    sold,
    sold12m: velocityTrue ? st12!.sold12m! : tailCount,
    sold12mSince: velocityTrue ? null : (tail.length ? String(tail[0].date).slice(0, 4) : null),
    // (r8) a median prints only with its n, at n ≥ MIN_MED_N: stats.json's
    // 12-month median reads the same 365 days its sold12m counts
    med12m: velocityTrue && st12!.sold12m! >= MIN_MED_N ? st?.medianPriceLast12Months || null : null,
    med12mN: velocityTrue && st12!.sold12m! >= MIN_MED_N ? st12!.sold12m! : null,
    medScope: null,
    record,
    spark: sparkVals.length >= 4 ? sparkVals : null,
    sparkN: null,
    yoy: null,
    verified,
    // the ledger's existing "thin history" tag rule (all-time n < 50)
    thin: sold != null && sold > 0 && sold < 50,
    caps: { compare: KIND.maker.compare, follow: followKeyOf(id), dossier: true },
    revenue: st?.totalAuctionRevenue || 0,
  };
  const detail: EntityDetail | null = st ? {
    ...EMPTY_DETAIL,
    houses: (st.houseDistribution || []).map(h => ({ h: String(h.house), n: h.count })),
  } : null;
  return { s, detail };
}

/** a clean sub-category from cat-stats.json (per sport under a sport pick) */
export function subBundle(cat: CatKey, sub: string, label: string, market: Market, st: CatStat | null, sport: string | null, now = Date.now()): EntityBundle {
  const id = subId(cat, sub);
  const meds = completeQuarters((st?.q || []).map(([date, med]) => ({ date, med })), now).map(h => h.med).filter(v => v > 0);
  const sportsCat = cat === 'sports-cards' || cat === 'sports-memorabilia';
  const s: EntitySummary = {
    id, kind: 'sub', market, label,
    discipline: sportsCat && sport ? (SPORTS.find(x => x.key === sport)?.label ?? null) : CAT_LABEL[cat],
    face: null,
    page: pageHrefOf(id),
    sold: st?.sold ?? null,
    sold12m: st?.sold12m ?? 0,
    // (r8) n-gated, its n beside it
    med12m: st && st.sold12m >= MIN_MED_N ? st.median12m || null : null,
    med12mN: st && st.sold12m >= MIN_MED_N ? st.sold12m : null, medScope: null,
    record: st?.record ? { p: st.record.price, d: st.record.date, t: st.record.title, h: st.record.house } : null,
    spark: meds.length >= 4 ? meds : null,
    sparkN: null, yoy: null, verified: null,
    thin: !!st && st.sold < 50,
    caps: { compare: KIND.sub.compare, follow: followKeyOf(id), dossier: true },
    revenue: st?.revenue ?? 0,
  };
  return { s, detail: st ? { ...EMPTY_DETAIL } : null };
}

function topKey(m: Map<string, number>): string | null {
  let best: string | null = null, n = 0;
  m.forEach((c, k) => { if (c > n) { n = c; best = k; } });
  return best;
}

/** a collection-market subject (player / Pokémon / person / film / set …)
 *  from its live group — sold history only where it is really that
 *  subject's: an athlete's players.json dossier. No quarterly series exists
 *  per subject, so no curve — never a borrowed line. */
export function nameBundle(id: string, g: NameEntry, players: Map<string, PlayerRec> | null, dossiers: ReadonlySet<string>): EntityBundle {
  const rest = id.startsWith('~:');
  const s0 = g.subject;
  const subN = new Map<string, number>(), sportN = new Map<string, number>();
  for (const l of g.lots) {
    const t = taxonOf(l);
    const sk = `${t.cat}:${t.sub}`; subN.set(sk, (subN.get(sk) || 0) + 1);
    if (t.sport) sportN.set(t.sport, (sportN.get(t.sport) || 0) + 1);
  }
  const domSub = topKey(subN), domSport = topKey(sportN);
  const subTag = domSub ? subLabel(domSub.split(':')[0] as CatKey, domSub.split(':')[1]).replace(/ \(.*\)$/, '') : null;
  const isPlayer = s0?.kind === 'player' && !!s0.playerSlug;
  const pr = isPlayer ? players?.get(s0!.playerSlug!) : undefined;
  const rec = pr?.objects?.[0];
  let discipline: string | null;
  if (!s0) discipline = REST_TAG[g.market] ?? 'no subject named';
  else if (s0.kind === 'player') discipline = (domSport && SPORTS.find(x => x.key === domSport)?.label) || pr?.sport || subTag;
  else if (s0.kind === 'film') discipline = 'Film & TV';
  else if (s0.kind === 'franchise') discipline = FR_DOMAIN[s0.key.slice(3)] ?? 'Film & TV';
  else discipline = subTag;
  const dossier = isPlayer && dossiers.has(s0!.playerSlug!);
  const kind = kindOfId(id) ?? 'subject';
  const page = rest ? subjectFeedHref(g.market, '~')
    : dossier ? playerHrefOf(s0!.playerSlug!)
    : (() => { const p = subjectPartsOf(id); return p ? subjectFeedHref(p.market, p.key) : pageHrefOf(id); })();

  const s: EntitySummary = {
    id, kind: rest ? 'subject' : kind, market: g.market,
    label: s0 ? g.name : 'Other lots',
    subKind: s0?.kind ?? null,
    discipline,
    face: bestLotImage(g.lots),
    page,
    sold: pr ? pr.n : null,
    sold12m: null,
    // (r8) players.json's trailing-year medians ship no n — a median never
    // prints without its n, so the fail-soft row prints none
    med12m: null,
    med12mN: null,
    medScope: null,
    record: rec ? { p: rec.p, d: rec.d, t: rec.t, h: '', id: rec.id } : null,
    spark: null, sparkN: null, yoy: null, verified: null,
    thin: !!pr && pr.n < 50,
    caps: { compare: false, follow: dossier ? s0!.playerSlug! : null, dossier },
    revenue: 0,
  };
  return { s, detail: pr ? EMPTY_DETAIL : null };
}

/* ═════════ THE HOOKS ═════════ */

export interface Entities {
  /** where the summaries came from: the nightly's entities file, or the
   *  fail-soft adapters over today's files */
  source: 'entities' | 'adapter' | 'pending';
  /** roster makers (mk:), every market */
  makers: Map<string, EntityBundle>;
  /** By-category rows (cs: ids, cat-stats figures) — empty until cat-stats lands (subsReady) */
  subs: Map<string, EntityBundle>;
  /** By-name subjects (pl: / sj: / st: + each market's remainder row) */
  names: Map<string, EntityBundle>;
  subsReady: boolean;
  /** athletes' sold history has arrived (or isn't needed) */
  playersReady: boolean;
  /** the athletes with a /player dossier (page-stats playerIndex) */
  dossiers: ReadonlySet<string>;
  /** every summary the entities file holds for this market (main, + the
   *  tail once asked for) — the ledger's sold-only names; null on the
   *  adapter path (no file) */
  file: Map<string, EntityBundle> | null;
  /** the sold-only tail has arrived (or the file has none / wasn't asked) */
  tailReady: boolean;
  /** (r7, QA2 Q5/Q6) per market: the ledger names (players / subjects /
   *  sets) the tail holds that `file` does not yet — {} once the tail has
   *  joined; null while unknown (an older build's all-markets file, before
   *  the idle prefetch lands). The ledger's name counts add it, so a count
   *  never jumps when a search pulls the tail in. */
  tailBy: Readonly<Record<string, number>> | null;
  /** (W27) the summaries are the whole file's (false while the total
   *  market reads its makers-only first-screen slice) */
  fileFull: boolean;
}

const NO_SET: ReadonlySet<string> = new Set();
const NO_COUNTS: Readonly<Record<string, number>> = Object.freeze({});

export interface UseEntitiesOpts {
  /** the unfiltered By-name live groups (entity/live namesAll) — a subject
   *  exists on the ledger while something of it is live */
  namesAll?: Map<string, NameEntry>;
  /** By-category rows wanted (loads cat-stats on the adapter path) */
  subs?: boolean;
  /** athlete rows wanted (loads players.json on the adapter path, after first paint) */
  players?: boolean;
  /** the sports sport pick (cat-stats per-sport rows) */
  sport?: string | null;
  /** fetch the sold-only tail now (a reader searching / paging past the
   *  main list for sold-only entities). A row whose id the main file lacks
   *  fetches it regardless. */
  tail?: boolean;
  /** (W27) the page holds its first-screen slice: the total market reads
   *  the makers-only entities slice (loadEntitiesFirst) until this turns
   *  false, then the whole file (the slice stands until it lands) */
  first?: boolean;
}

/**
 * useEntities(market) — every entity summary the /makers ledger can show for
 * `market`, keyed by entity id.
 */
export function useEntities(market: Market, opts: UseEntitiesOpts = {}): Entities {
  const { namesAll, subs: wantSubs = false, players: wantPlayers = false, sport = null, tail: wantTail = false } = opts;
  const firstSlice = !!opts.first && market === 'all' && !!fsVersion();
  const { statsByArtist, market: marketData, lastCrawl } = useRayData();

  // 1. the nightly's file (absent on an older data build → the adapters).
  // Asked for at mount, in parallel with the eager book: pages/* revalidate
  // (public/_headers), so no ?v= is needed, and the ledger waits for the
  // answer (source 'pending') rather than paint adapter figures that the
  // file's would then replace
  const loadFile = useMemo(() => (firstSlice ? () => loadEntitiesFirst(market) : () => loadEntities(market)), [market, firstSlice]);
  const fileQ = useLoad(loadFile, true);
  // (W27) a first-paint step (components/FirstPaint) reads the same served
  // files synchronously — the ledger as it stands once they have landed
  const fp = useFirstPaint();
  const fpFile = useMemo(() => {
    if (!fp) return undefined;
    const sliced = firstSlice ? readEntitiesFile(fp.read(`first/entities-${market}.json`)) : null;
    return sliced ? { ...sliced, first: true } : readEntitiesFile(fp.read(`pages/entities-${market}.json`));
  }, [fp, market, firstSlice]);
  const file = fp ? fpFile : fileQ;
  // the whole file loads behind the first paint (the slice's names wait on it)
  useEffect(() => {
    if (!firstSlice) return;
    let on = true;
    afterFirstPaint().then(() => { if (on) void loadEntities(market); });
    return () => { on = false; };
  }, [firstSlice, market]);
  const mainMap = useMemo(() => {
    if (!file) return null;
    if (file.lastCrawl && lastCrawl && file.lastCrawl !== lastCrawl) {
      // the coherence stamp: one crawl's summaries over another crawl's book
      console.warn(`[entities] entities-${market}.json is crawl ${file.lastCrawl}, the book is ${lastCrawl}`);
    }
    const m = new Map<string, EntityBundle>();
    const sparkQ = file.sparkQ ?? null;
    for (const s of file.entities) m.set(s.id, { s, detail: null, sparkQ });
    return m;
  }, [file, lastCrawl, market]);
  // the tail: only when asked, or when a live group's id is not in the main
  // file (the build's book and the reader's can differ by a crawl)
  const tailNeeded = useMemo(() => {
    // the first-screen slice holds makers only: names wait for the whole file
    if (!file || !file.tailN || !mainMap || file.first) return false;
    if (wantTail) return true;
    let miss = false;
    // only this market's live names (namesAll spans every market — a TCG
    // name is never in the sports file, and must not pull its tail)
    namesAll?.forEach((g, id) => { if (!miss && (market === 'all' || g.market === market) && !mainMap.has(id) && !id.startsWith('~:')) miss = true; });
    return miss;
  }, [file, mainMap, wantTail, namesAll, market]);
  const [warmTail, setWarmTail] = useState<{ market: Market; t: LoadedEntities | null } | null>(null);
  // the first keystroke used to pay the tail's fetch + parse + decode
  // (/makers 40→58ms blocking, Oct 10): warm it on idle after first paint so
  // a search finds it already decoded. The promise cache makes this the very
  // fetch the search would have made — never a second one.
  useEffect(() => {
    if (!file || !file.tailN || file.first) return;
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (h: number) => void };
    const run = () => { void loadEntitiesTail(market).then(t => setWarmTail({ market, t })); };
    if (w.requestIdleCallback) {
      const h = w.requestIdleCallback(run, { timeout: 4000 });
      return () => w.cancelIdleCallback?.(h);
    }
    const t = window.setTimeout(run, 1500);
    return () => window.clearTimeout(t);
  }, [file, market]);
  const loadTail = useMemo(() => (tailNeeded ? () => loadEntitiesTail(market) : null), [tailNeeded, market]);
  const tailFile = useLoad(loadTail);
  const fileMap = useMemo(() => {
    if (!mainMap || !tailFile || !tailNeeded) return mainMap;
    const m = new Map(mainMap);
    const sparkQ = tailFile.sparkQ ?? file?.sparkQ ?? null;
    for (const s of tailFile.entities) if (!m.has(s.id)) m.set(s.id, { s, detail: null, sparkQ });
    return m;
  }, [mainMap, tailFile, tailNeeded, file]);
  const source: Entities['source'] = file === undefined ? 'pending' : file ? 'entities' : 'adapter';

  // page-stats: maker faces + the athletes with a dossier
  const pageStatsQ = useLoad(loadPageStatsFn) as PageStats | null | undefined;
  const pageStats = fp ? fp.read<PageStats>('pages/page-stats.json') : pageStatsQ;
  const dossiers = useMemo(() => (pageStats?.playerIndex ? new Set(pageStats.playerIndex.map(p => p.slug)) : NO_SET), [pageStats]);

  // 2a. makers — stats.json is phase-1 eager, so this path is always ready
  const verifiedBySlug = useMemo(() => {
    const m = new Map<string, VerifiedMover>();
    if (marketData) for (const v of verifiedMovers(marketData)) m.set(v.slug, v);
    return m;
  }, [marketData]);
  // per-id bundle caches: a recompute (the sold-only tail joining on the first
  // keystroke) hands back the SAME bundle for every unchanged entity, so the
  // ledger's row cache hits and only the new rows are built (Oct 10)
  const [makerKeep] = useState(() => new Map<string, { f: EntityBundle | undefined; st: unknown; v: unknown; face: unknown; out: EntityBundle }>());
  const [nameKeep] = useState(() => new Map<string, { f: EntityBundle | undefined; g: NameEntry; pl: unknown; ds: unknown; out: EntityBundle }>());
  const makers = useMemo(() => {
    const m = new Map<string, EntityBundle>();
    for (const a of ARTISTS) {
      const id = makerId(a.slug);
      const fromFile = fileMap?.get(id);
      const st = statsByArtist[a.slug] || null, v = verifiedBySlug.get(a.slug) || null, face = pageStats?.makerFaces?.[a.slug]?.url || null;
      const hit = makerKeep.get(id);
      if (hit && hit.f === fromFile && hit.st === st && hit.v === v && hit.face === face) { m.set(id, hit.out); continue; }
      const ad = makerBundle(a.slug, a.market as Market, statsByArtist[a.slug] || null,
        verifiedBySlug.get(a.slug) || null, pageStats?.makerFaces?.[a.slug]?.url || null);
      // the file's summary, with what it doesn't carry yet ("Settled $", a
      // face where the build found none) from the same files as before
      const out = fromFile ? { ...fromFile, s: { ...fromFile.s, revenue: fromFile.s.revenue ?? ad.s.revenue, face: fromFile.s.face ?? ad.s.face } } : ad;
      makerKeep.set(id, { f: fromFile, st, v, face, out });
      m.set(id, out);
    }
    return m;
  }, [statsByArtist, verifiedBySlug, pageStats, fileMap, makerKeep]);

  // 2b. subs — By category is the CATEGORY's figures (cat-stats: every lot
  // in the sub, named or not). The entities file's cs: summaries are the
  // unnamed remainder only (a named lot keys to its subject), so they never
  // stand in for a category row.
  const catStats = useLoad(wantSubs ? loadCatStats : null);
  const subs = useMemo(() => {
    const m = new Map<string, EntityBundle>();
    if (!wantSubs || !catStats) return m;
    for (const c of COLLECTION_CATS) {
      for (const sub of SUBS[c.cat]) {
        const id = subId(c.cat, sub.key);
        const key = `${c.cat}:${sub.key}`;
        const sportsCat = c.cat === 'sports-cards' || c.cat === 'sports-memorabilia';
        const st = catStats[sportsCat && sport ? `${key}:${sport}` : key] || null;
        const label = c.prefix && !(c.cat === 'tcg' && sub.key === 'other-tcg') ? `${c.prefix} · ${sub.label}` : sub.label;
        m.set(id, subBundle(c.cat, sub.key, label, c.market, st, sport));
      }
    }
    return m;
  }, [wantSubs, catStats, sport]);
  const subsReady = !wantSubs || catStats !== undefined;

  // 2c. names — athletes' sold history after first paint (players.json ~3MB)
  const [playersLoad, setPlayersLoad] = useState<(() => Promise<Map<string, PlayerRec> | null>) | null>(null);
  const needPlayers = wantPlayers && source === 'adapter';
  useEffect(() => {
    if (!needPlayers || playersLoad) return;
    const t = window.setTimeout(() => setPlayersLoad(() => loadPlayers), 300);
    return () => window.clearTimeout(t);
  }, [needPlayers, playersLoad]);
  const players = useLoad(needPlayers ? playersLoad : null);
  const names = useMemo(() => {
    const m = new Map<string, EntityBundle>();
    if (!namesAll) return m;
    namesAll.forEach((g, id) => {
      // (r8) namesAll spans every market: on a market tab only that market's
      // names can be rows. Another market's id is never in this file, so it
      // fell to the fail-soft reader (~1K subject reads on /makers/m/sports
      // at boot) for a row the ledger then filtered out.
      if (market !== 'all' && g.market !== market) return;
      const fromFile = fileMap?.get(id);
      const hit = nameKeep.get(id);
      if (hit && hit.f === fromFile && hit.g === g && (fromFile || (hit.pl === players && hit.ds === dossiers))) { m.set(id, hit.out); return; }
      // the best live photo on a host every browser renders (app/lib/img-host)
      const liveFace = bestLotImage(g.lots);
      const out = fromFile ? { ...fromFile, liveFace } : { ...nameBundle(id, g, players ?? null, dossiers), liveFace };
      nameKeep.set(id, { f: fromFile, g, pl: players, ds: dossiers, out });
      m.set(id, out);
    });
    return m;
  }, [namesAll, players, dossiers, fileMap, nameKeep, market]);
  const playersReady = !needPlayers || players !== undefined;

  const tailReady = !tailNeeded || tailFile !== undefined;
  const tailBy = useMemo<Readonly<Record<string, number>> | null>(() => {
    if (!file || !file.tailN) return NO_COUNTS;
    if (tailNeeded && tailFile) return NO_COUNTS; // joined: the rows count themselves
    if (file.tailBy) return file.tailBy;
    if (market !== 'all') return { [market]: file.tailN };
    // an older all-markets build: count the warmed tail (idle prefetch)
    if (warmTail?.market === market && warmTail.t) return ledgerNamesBy(warmTail.t.entities.filter(e => !mainMap?.has(e.id)));
    return null;
  }, [file, tailNeeded, tailFile, market, warmTail, mainMap]);
  return { source, makers, subs, names, subsReady, playersReady, dossiers, file: fileMap, tailReady, tailBy, fileFull: !file?.first };
}
const loadPageStatsFn = () => loadPageStats();

/** prefetch By-category's figures ahead of the toggle (hover / focus) */
export function prefetchSubs(): void { void loadCatStats(); }

/**
 * useEntity(id) — one entity's summary + detail, when `enabled` (a dossier
 * opening). The detail comes from pages/entity-<bb>.json; on a data build
 * without those buckets, from the same old files the adapters read:
 * stats.json for a maker, cat-stats for a sub, players.json for an athlete.
 * `known` short-circuits with a bundle the caller already holds.
 */
/** `ver` (W30): the deploy's crawl stamp, when the caller holds it before
 *  the whole book (an entity page's first-screen slice) — the detail bucket
 *  then loads beside the slice instead of after the book */
export function useEntity(id: string | null, enabled = true, known?: EntityBundle | null, ver?: string): { summary: EntitySummary | null; detail: EntityDetail | null; loading: boolean; summaryPending: boolean } {
  const { statsByArtist, lastCrawl, loading: booting } = useRayData();
  const have = !!known?.detail;
  // the summary, when the caller holds none (an entity page): its market's
  // entities file; on a data build without one, the maker adapter (stats.json)
  const loadSummary = useMemo(() => (id && enabled && !known?.s ? () => loadEntitySummary(id) : null), [id, enabled, known]);
  const fileSummary = useLoad(loadSummary);
  const adapterSummary = useMemo(() => {
    if (fileSummary !== null || !id || kindOfId(id) !== 'maker') return null;
    const slug = id.slice(3);
    const st = statsByArtist[slug];
    return st ? makerBundle(slug, parseEntityId(id)?.market ?? 'all', st, null, null).s : null;
  }, [fileSummary, id, statsByArtist]);
  const summary = known?.s ?? fileSummary ?? adapterSummary ?? null;
  const summaryPending = !!loadSummary && fileSummary === undefined;
  const load = useMemo(() => {
    if (!id || !enabled || have || booting) return null;
    return async (): Promise<EntityDetail | null> => {
      const d = entitiesMissing ? null : await loadEntityDetail(id, lastCrawl);
      if (d) return d;
      // fail soft
      const k = kindOfId(id);
      if (k === 'maker') {
        const st = statsByArtist[id.slice(3)];
        return st ? makerBundle(id.slice(3), 'all', st, null, null).detail : null;
      }
      if (k === 'sub') {
        const rows = await loadCatStats();
        const body = id.slice(3);
        const st = rows?.[body] || null;
        return st ? { ...EMPTY_DETAIL } : null;
      }
      if (k === 'player') {
        const pl = await loadPlayers();
        const pr = pl?.get(id.slice(3));
        if (!pr) return null;
        return {
          ...EMPTY_DETAIL,
          yearly: pr.yearly || [],
          cats: Object.entries(pr.cats).map(([key, c]) => ({ key, label: ARTIST_LABEL[key] || key, n: c.n, med12m: null, med12mN: 0 })),
          top: pr.objects.map(o => ({ id: o.id, img: null, p: o.p, d: o.d, t: o.t, h: '', cat: o.cat })),
          recent: (pr.recent || []).map(o => ({ id: o.id || '', img: null, p: o.p, d: o.d, t: o.t, h: '', cat: o.cat })),
        };
      }
      return null;
    };
  }, [id, enabled, have, booting, lastCrawl, statsByArtist]);
  const loaded = useLoad(load);
  // the early read: the detail file only (its fail-soft adapters need the
  // book, so they stay on the path above); the same cached promise per bucket
  const loadEarly = useMemo(() => (id && enabled && !have && ver && !entitiesMissing ? () => loadEntityDetail(id, ver) : null), [id, enabled, have, ver]);
  const early = useLoad(loadEarly, true);
  if (have) return { summary: known!.s, detail: known!.detail, loading: false, summaryPending: false };
  const detail = early ?? loaded ?? null;
  return { summary, detail, loading: !detail && ((!!load && loaded === undefined) || (!!loadEarly && early === undefined)), summaryPending };
}
