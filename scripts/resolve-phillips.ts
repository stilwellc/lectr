/**
 * Resolve stuck-result Phillips lots against the public maker-lots API.
 *
 * The nightly crawl reads only the two newest pages of a maker's lots (houses/phillips phillipsLastPage). A lot it
 * caught right after its sale closed — before the price posted — is stored without a result, and once newer lots push
 * it past page two the crawl never reads it again: it stays bought_in (or pending, or unknown-result) for good.
 * api.phillips.com/api/maker/{id}/lots (the endpoint crawlPhillips walks) republishes every closed lot:
 *   hammerPlusBP  — the buyer-premium-inclusive realized total   hammerPrice — the hammer
 *   currencySign  — "$" / "£" / "€" / "HK$" …                    auctionStart/EndDateTimeOffset — the sale day
 * There is no per-lot API (every /api/lot/<id> shape 404s), so the maker walk is the only structured source.
 *
 * WHAT IS RESOLVED (phillipsTargets): lots held pending past their sale day, and bought_in / unknown-result lots whose
 * sale closed inside the lookback (120 days; `--all` = the whole history — 867 rows back to 2013 on the July segment,
 * which is every maker's full history walked) or that carry no sale date.
 *
 * THE VERDICT (adjudicatePhillipsLot — the crawler's own rules, through the same stampMoney):
 *   a price > 0 in a currency we convert → sold (premium-inclusive when hammerPlusBP is there, else hammer-only)
 *   the sale has not closed → untouched
 *   closed, a printed 0, more than 2 days ago → bought_in, marked unsoldExplicit (the house's own statement)
 *   closed, no figure at all → held pending for RESULT_PENDING_MS, then bought_in (inferred — no marker)
 *   a lot the API never returns, a maker we cannot map, a currency we cannot convert → untouched, never guessed
 *
 * A lot is matched on the numeric id of its detail URL (phillips.com/detail/<slug>/<id>, echoed in `detailLink`), or
 * on the crawler's own id (`phillips-<saleNumber>-<lotNumber>`). Maker ids come from the ARTISTS roster.
 *
 * DRY-RUN by default — prints what it would change. `--write` rewrites the phillips segment (local only; the nightly
 * owns the R2 push). Exit code 1 (after the write) when most maker walks failed: the workflow turns it into a warning.
 * Run: NODE_OPTIONS=--max-old-space-size=8192 npx tsx scripts/resolve-phillips.ts [--write] [--all] [--lookback-days N]
 * RAY_SKIP_MAIN=1 imports the functions without running anything (scripts/__tests__/night-phillips.test.ts).
 */
import type { AuctionLot, Currency, PriceBasis } from '../app/types';
import { ARTISTS, type ArtistConfig } from './lib/houses/artists';
import { detectCurrency, stampMoney, statusWithMoney } from './lib/houses/common';
import { phillipsDayStamp } from './lib/houses/phillips';
import { fetchWithRetry } from './lib/fetch-retry';
import { RESULT_PENDING_MS } from './lib/skip-set';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';
const CONC = 4;
const DAY_MS = 86_400_000;
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** how long after the close a printed 0 is read as "did not sell" rather than "not posted yet" */
export const PHILLIPS_ZERO_SETTLES_MS = 2 * DAY_MS;
/** bought_in / unknown-result lots are re-checked while their sale is this recent */
export const PHILLIPS_LOOKBACK_DAYS = 120;
/** runaway ceiling on one maker's walk (100 lots a page) — reaching it is reported, not silent */
export const PHILLIPS_RESOLVE_MAX_PAGES = 400;

export type RawLot = {
  detailLink?: string; url?: string; saleNumber?: string; lotNumber?: number | string;
  hammerPlusBP?: number | null; hammerPlusCommission?: number | null; hammerPrice?: number | null;
  currencySign?: string; lowEstimate?: number | null; highEstimate?: number | null;
  saleTypeId?: number | null; auctionStartDateTimeOffset?: string; auctionEndDateTimeOffset?: string;
};

type Lot = AuctionLot & { resultsPending?: boolean; unsoldExplicit?: boolean };

/** artist slug → Phillips maker id, from the roster crawlPhillips uses. */
export function phillipsMakerIds(artists: readonly ArtistConfig[] = ARTISTS): Record<string, string> {
  const map: Record<string, string> = {};
  for (const a of artists) if (a.phillips?.id && !(a.slug in map)) map[a.slug] = a.phillips.id;
  return map;
}

/** numeric id at the tail of a phillips detail URL (phillips.com/detail/<slug>/<id>). */
export const detailId = (u: string): string | null => (u.match(/\/detail\/[^/?#]+\/(\d+)/) || [])[1] || null;

/** The lots worth asking the API about (see the header). */
export function phillipsTargets(lots: readonly Lot[], nowMs: number, opts: { all?: boolean; lookbackDays?: number } = {}): Lot[] {
  const today = new Date(nowMs).toISOString().slice(0, 10);
  const cut = new Date(nowMs - (opts.lookbackDays ?? PHILLIPS_LOOKBACK_DAYS) * DAY_MS).toISOString().slice(0, 10);
  return lots.filter(l => {
    if (l.auctionHouse !== 'Phillips' || !/\/detail\//.test(l.url || '')) return false;
    const day = (l.saleDate || '').slice(0, 10);
    if (l.status === 'upcoming') return !!day && day < today; // held pending past its sale day
    if (l.status !== 'bought_in' && (l.status as string) !== 'unknown-result') return false;
    return opts.all || !day || day >= cut;
  });
}

/** Index one API page: every lot under its detail id (`d:<id>`) and the crawler's id. */
export function indexMakerLots(data: readonly RawLot[], into: Map<string, RawLot> = new Map()): Map<string, RawLot> {
  for (const lot of data) {
    const id = detailId(lot.detailLink || lot.url || '');
    if (id) into.set(`d:${id}`, lot);
    if (lot.saleNumber && lot.lotNumber !== undefined && lot.lotNumber !== null && lot.lotNumber !== '') into.set(`phillips-${lot.saleNumber}-${lot.lotNumber}`, lot);
  }
  return into;
}

/** OUR lot's API record: by detail id, else by the crawler's id. Never fuzzy. */
export function findRaw(index: Map<string, RawLot>, lot: { id: string; url?: string | null }): RawLot | null {
  const d = detailId(lot.url || '');
  return (d && index.get(`d:${d}`)) || index.get(lot.id) || null;
}

export type PhillipsVerdict =
  | { kind: 'sold'; cur: Currency; hammer: number | null; premium: number | null; basis: PriceBasis; saleDate: string; estLow: number | null; estHigh: number | null }
  | { kind: 'unsold'; explicit: boolean; saleDate: string }
  | { kind: 'pending' }   // closed, results may still post
  | { kind: 'live' }      // the sale has not closed
  | { kind: 'none'; why: 'currency' | 'undated' };

export function adjudicatePhillipsLot(raw: RawLot, lot: Pick<Lot, 'saleDate' | 'estLowNative' | 'estHighNative'>, nowMs: number): PhillipsVerdict {
  const hammerBP = raw.hammerPlusBP ?? raw.hammerPlusCommission ?? null;
  const hammer = raw.hammerPrice ?? null;
  const soldPrice = hammerBP ?? hammer;
  const stamp = phillipsDayStamp(raw);
  const saleDate = (stamp || '').slice(0, 10) || (lot.saleDate || '').slice(0, 10);
  if (soldPrice != null && soldPrice > 0) {
    const cur = detectCurrency(raw.currencySign || '');
    if (!cur) return { kind: 'none', why: 'currency' };
    return {
      kind: 'sold', cur, hammer, premium: hammerBP, basis: hammerBP != null ? 'realized' : 'hammer-only', saleDate,
      estLow: raw.lowEstimate ?? lot.estLowNative ?? null, estHigh: raw.highEstimate ?? lot.estHighNative ?? null,
    };
  }
  const closeMs = stamp ? Date.parse(stamp) : (saleDate ? Date.parse(`${saleDate}T23:59:59Z`) : NaN);
  if (isNaN(closeMs)) return { kind: 'none', why: 'undated' };
  if (closeMs > nowMs) return { kind: 'live' };
  const age = nowMs - closeMs;
  if (soldPrice === 0) return age > PHILLIPS_ZERO_SETTLES_MS ? { kind: 'unsold', explicit: true, saleDate } : { kind: 'pending' };
  return age > RESULT_PENDING_MS ? { kind: 'unsold', explicit: false, saleDate } : { kind: 'pending' };
}

const PRICE_FIELDS = ['realizedUsd', 'realizedNative', 'hammerUsd', 'hammerNative', 'premiumUsd', 'premiumNative', 'hammerPrice', 'premiumPrice', 'priceUsd', 'priceBasis'] as const;

/** Write a verdict onto the row. Returns what changed: 'sold' · 'unsold' · null (row untouched). */
export function applyPhillipsVerdict(lot: Lot, v: PhillipsVerdict): 'sold' | 'unsold' | null {
  const L = lot as unknown as Record<string, unknown>;
  if (v.kind === 'sold') {
    const money = stampMoney({
      isSold: true, nativeCurrency: v.cur, saleDate: v.saleDate || null,
      hammerNative: v.hammer, premiumNative: v.premium, estLowNative: v.estLow, estHighNative: v.estHigh, priceBasis: v.basis,
    });
    Object.assign(L, money);
    if (v.saleDate) L.saleDate = v.saleDate; // the API's sale day (an unknown-result row has none)
    L.status = statusWithMoney('sold', money);
    L.resultsPending = false;
    delete L.unsoldExplicit;
    return 'sold';
  }
  if (v.kind === 'unsold') {
    // bought_in: the non-sold-null-price invariant — every realized field null
    for (const f of PRICE_FIELDS) L[f] = null;
    if (v.saleDate && !lot.saleDate) L.saleDate = v.saleDate;
    L.status = 'bought_in';
    L.resultsPending = false;
    // corpus-only marker: the house printed the zero — the crawl's results-pending net must not re-hold the lot
    if (v.explicit) L.unsoldExplicit = true; else delete L.unsoldExplicit;
    return 'unsold';
  }
  return null;
}

export interface MakerWalk {
  index: Map<string, RawLot>;
  pages: number;
  totalPages: number;
  /** every page read, or every wanted lot found before the end */
  complete: boolean;
  /** why the walk ended short, when it did */
  stop: string | null;
}

type FetchImpl = (url: string, init: RequestInit & { timeoutMs?: number }) => Promise<Response>;

/** Walk a maker's lots, newest first, until every lot in `want` is found or the pages run out. A failed page ends
 *  the walk with what was read (never throws); the caller leaves the lots it did not find untouched. */
export async function fetchMakerLots(makerId: string, want: readonly { id: string; url?: string | null }[], opts: { fetchImpl?: FetchImpl; pauseMs?: number; maxPages?: number } = {}): Promise<MakerWalk> {
  const doFetch: FetchImpl = opts.fetchImpl ?? ((url, init) => fetchWithRetry(url, init));
  const maxPages = opts.maxPages ?? PHILLIPS_RESOLVE_MAX_PAGES;
  const pauseMs = opts.pauseMs ?? 400;
  const w: MakerWalk = { index: new Map(), pages: 0, totalPages: 1, complete: false, stop: null };
  const allFound = () => want.length > 0 && want.every(l => findRaw(w.index, l));
  for (let p = 1; ; p++) {
    try {
      const r = await doFetch(`https://api.phillips.com/api/maker/${makerId}/lots?page=${p}&resultsPerPage=100`, { headers: { 'User-Agent': UA }, timeoutMs: 45000 });
      if (!r.ok) { w.stop = `HTTP ${r.status} on page ${p}`; break; }
      const j = await r.json() as { data?: RawLot[]; totalPages?: number };
      const data = Array.isArray(j.data) ? j.data : [];
      if (p === 1) w.totalPages = Math.max(1, Number(j.totalPages) || 1);
      if (!data.length) { if (p <= w.totalPages) w.stop = `empty page ${p} of ${w.totalPages}`; else w.complete = true; break; }
      w.pages = p;
      indexMakerLots(data, w.index);
    } catch (e) { w.stop = `page ${p}: ${String((e as Error)?.message || e).slice(0, 80)}`; break; }
    if (allFound() || p >= w.totalPages) { w.complete = true; break; }
    if (p >= maxPages) { w.stop = `page ceiling ${maxPages} of ${w.totalPages}`; break; }
    if (pauseMs > 0) await sleep(pauseMs);
  }
  return w;
}

/** A run that could not read most of its makers resolved nothing and must not read as clean. */
export const resolverBlind = (makers: number, makersFailed: number): boolean => makers >= 3 && makersFailed > 0.5 * makers;

// ── main ───────────────────────────────────────────────────────────────────
async function main() {
  const argv = process.argv.slice(2);
  const WRITE = argv.includes('--write');
  const lb = argv.indexOf('--lookback-days');
  const lookbackDays = lb >= 0 && Number(argv[lb + 1]) > 0 ? Number(argv[lb + 1]) : PHILLIPS_LOOKBACK_DAYS;
  const all = argv.includes('--all');
  // corpus-io is loaded here, not at import: a test importing this file must not touch the corpus paths
  const { readSegment, writeSegment } = await import('./corpus-io');
  const lots = readSegment('phillips') as unknown as Lot[];
  const now = Date.now();
  const targets = phillipsTargets(lots, now, { all, lookbackDays });
  const pending = targets.filter(l => l.status === 'upcoming').length;
  console.log(`[resolve] ${lots.length} phillips lots · ${targets.length} to resolve (${pending} held pending past their sale day · ${targets.length - pending} bought_in/unknown ${all ? 'in the whole history' : `closed in the last ${lookbackDays} days or undated`})${WRITE ? '' : ' · DRY-RUN'}`);
  if (!targets.length) return;

  const makers = phillipsMakerIds();
  // group by maker → one walk resolves every stuck lot of that maker
  const byMaker = new Map<string, Lot[]>();
  let unmapped = 0;
  for (const l of targets) {
    const mid = makers[l.artist];
    if (mid) (byMaker.get(mid) || byMaker.set(mid, []).get(mid)!).push(l);
    else unmapped++;
  }
  console.log(`[resolve] ${byMaker.size} makers to fetch · ${unmapped} lots with no Phillips maker id (left untouched)`);

  const tally = { sold: 0, unsold: 0, unsoldExplicit: 0, pending: 0, live: 0, currency: 0, undated: 0, notInApi: 0, notReached: 0 };
  const flipped: { lot: Lot; from: string }[] = [];
  let makersFailed = 0, pages = 0;
  const stops: string[] = [];
  const makerList = Array.from(byMaker.entries());
  for (let i = 0; i < makerList.length; i += CONC) {
    await Promise.all(makerList.slice(i, i + CONC).map(async ([mid, mLots]) => {
      const walk = await fetchMakerLots(mid, mLots);
      pages += walk.pages;
      if (!walk.pages) makersFailed++;
      if (walk.stop) stops.push(`maker ${mid}: ${walk.stop}`);
      for (const l of mLots) {
        const raw = findRaw(walk.index, l);
        // not found in a walk that ended short proves nothing; in a complete one the API does not list the lot
        if (!raw) { if (walk.complete) tally.notInApi++; else tally.notReached++; continue; }
        const v = adjudicatePhillipsLot(raw, l, now);
        const from = l.status as string;
        const did = applyPhillipsVerdict(l, v);
        if (did === 'sold') { tally.sold++; flipped.push({ lot: l, from }); }
        else if (did === 'unsold') { tally.unsold++; if (v.kind === 'unsold' && v.explicit) tally.unsoldExplicit++; }
        else if (v.kind === 'none') tally[v.why]++;
        else if (v.kind === 'pending' || v.kind === 'live') tally[v.kind]++;
      }
    }));
    await sleep(400);
  }

  const totalUsd = flipped.reduce((s, f) => s + (f.lot.realizedUsd || 0), 0);
  console.log(`\n[resolve] ${WRITE ? 'flipped' : 'would flip'} ${tally.sold}/${targets.length} to sold · $${Math.round(totalUsd).toLocaleString()} total realized (${flipped.filter(f => f.from === 'upcoming').length} from pending, ${flipped.filter(f => f.from === 'bought_in').length} from bought_in, ${flipped.filter(f => f.from === 'unknown-result').length} from unknown-result)`);
  console.log(`[resolve] bought_in: ${tally.unsold} (${tally.unsoldExplicit} on the house's printed 0, ${tally.unsold - tally.unsoldExplicit} resultless past the window) · still pending: ${tally.pending} · sale not closed: ${tally.live}`);
  console.log(`[resolve] untouched: ${tally.notInApi} not in the API · ${tally.notReached} not reached (walk ended short) · ${tally.currency} unconvertible currency · ${tally.undated} undated · ${unmapped} unmapped maker`);
  console.log(`[resolve] ${pages} API page(s) read · makers failed: ${makersFailed}/${makerList.length}${stops.length ? ` · short walks: ${stops.slice(0, 6).join('; ')}${stops.length > 6 ? ` … +${stops.length - 6}` : ''}` : ''}`);
  for (const f of flipped.slice(0, 15)) {
    console.log(`  ${f.lot.id}  [${f.from}] ${f.lot.nativeCurrency} ${(f.lot.realizedNative || 0).toLocaleString()} → $${Math.round(f.lot.realizedUsd || 0).toLocaleString()}  ${f.lot.artist}  ${(f.lot.title || '').slice(0, 45)}`);
  }
  const blind = resolverBlind(makerList.length, makersFailed);
  if (blind) console.log(`::error title=Phillips results are not being read::${makersFailed} of ${makerList.length} maker walks failed (${stops.slice(0, 3).join('; ')}); ${tally.notReached} closed lot(s) still have no result`);

  if (!WRITE) { console.log('\n[resolve] dry-run — pass --write to rewrite the phillips segment'); return; }
  writeSegment('phillips', lots as unknown as Record<string, unknown>[]);
  console.log(`[resolve] wrote ${lots.length} lots to segments/phillips.ndjson.gz (local only — nightly owns the R2 push)`);
  if (blind) process.exitCode = 1;
}
if (process.env.RAY_SKIP_MAIN !== '1') main().catch(e => { console.error(e); process.exit(1); });
