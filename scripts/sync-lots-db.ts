/**
 * Phase-2 DB sync — mirror the LIVE BOOK into the Supabase `lots` table so a
 * permalink can resolve ONE lot with one indexed fetch instead of streaming
 * the 25MB shards. Runs in the nightly sync job (after assemble).
 *
 * The table is a QUERY LAYER, not the source of truth — the R2 corpus is.
 *
 * RETENTION CONTRACT (Sep 2 2026 — the product-contract fix): the doc said
 * "rows are never deleted" while this script swept every non-upcoming row
 * nightly, so a /lot permalink died the night the lot sold. Now:
 *   1. every UPCOMING lot is upserted with its full queryable columns
 *      (updated_at = now) — the searchable live book;
 *   2. a row that LEFT the live book (it sold / was bought in / withdrawn)
 *      is REFRESHED from the corpus into a SLIM settled row — id, status,
 *      sale_date, price_usd, data — so the permalink keeps resolving with
 *      the outcome. Rows the corpus no longer knows at all are left as they
 *      are (they age out below);
 *   3. the SWEEP deletes only rows whose sale_date (or, lacking one,
 *      updated_at) is older than 24 MONTHS — the saveable window.
 * Same guards as before: a hollow run (0 upcoming, or < 50% of the table's
 * live rows) upserts but refuses to sweep. Every PostgREST call retries with
 * bounded backoff; an exhausted retry THROWS (the workflow step goes red).
 *
 * Needs SUPABASE_URL + SUPABASE_SERVICE_KEY (skips silently without them —
 * the site works fine off the shards alone).
 */
import { readCorpus, slimForClient, isServedUpcoming } from './corpus-io';
import { marketOf } from '../app/constants';
import { planReconcile, lookupsFromCorpus, applyChange, writeChanges, countByReason, type DbRow, type Change } from './reconcile-lots-db';

const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
const key = process.env.SUPABASE_SERVICE_KEY || '';
const RETAIN_MONTHS = 24;
const CHUNK = 500;

// ── PostgREST with bounded retry ────────────────────────────────────────────
// 4 tries, 2s → 4s → 8s backoff, on network errors / 5xx / 408 / 429. A 4xx
// contract error (bad column, RLS) is not retried — it would fail identically.
class Fatal extends Error {}
const RETRIES = 4;
async function rest(path: string, init: RequestInit = {}): Promise<Response> {
  let last: unknown = null;
  for (let attempt = 0; attempt < RETRIES; attempt++) {
    if (attempt > 0) await new Promise(r => setTimeout(r, 2000 * 2 ** (attempt - 1)));
    try {
      const res = await fetch(`${url}/rest/v1/${path}`, {
        ...init,
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
        signal: AbortSignal.timeout(90_000),
      });
      if (res.ok) return res;
      const msg = `[sync-lots] ${init.method || 'GET'} ${path.split('?')[0]}: ${res.status} ${(await res.text()).slice(0, 300)}`;
      if (res.status < 500 && res.status !== 408 && res.status !== 429) throw new Fatal(msg);
      last = new Error(msg);
    } catch (e) {
      if (e instanceof Fatal) throw e;
      last = e;
    }
    console.warn(`[sync-lots] attempt ${attempt + 1}/${RETRIES} failed: ${(last as Error)?.message || last}`);
  }
  throw last instanceof Error ? last : new Error(String(last));
}

/** page a read past PostgREST's 1000-row default cap */
async function restAll(path: string): Promise<any[]> {
  const PAGE = 1000;
  const out: any[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const page = await (await rest(`${path}&order=id&limit=${PAGE}&offset=${offset}`)).json();
    out.push(...page);
    if (page.length < PAGE) break;
  }
  return out;
}

async function upsert(rows: Record<string, unknown>[], label: string) {
  let done = 0;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK);
    await rest('lots?on_conflict=id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(chunk),
    });
    done += chunk.length;
    if (done % 5000 < CHUNK) console.log(`[sync-lots] ${label} ${done}/${rows.length}`);
  }
  console.log(`[sync-lots] upserted ${done} ${label} rows into public.lots`);
}

const dayOf = (l: any): string | null =>
  typeof l.saleDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(l.saleDate) ? l.saleDate.slice(0, 10) : null;

/** the table row of a corpus lot (the identity + queryable columns) */
function rowOf(l: any, now: string): Record<string, unknown> {
  const v = l.value ?? null;
  return {
    id: String(l.id),
    artist: l.artist ?? null,
    market: l.artist ? marketOf(String(l.artist)) : null,
    status: l.status ?? null,
    sale_date: dayOf(l),
    price_usd: l.priceUsd ?? null,
    est_low_usd: l.estLowUsd ?? l.estimateLow ?? null,
    est_high_usd: l.estHighUsd ?? l.estimateHigh ?? null,
    title: l.title ?? null,
    image_url: l.imageUrl ?? null,
    house: l.auctionHouse ?? null,
    sport: l.sport ?? null,
    signal_label: v?.signal?.label ?? null,
    signal_pct: v?.signal?.beatRatePct ?? null,
    value: v,
    url: l.url ?? null,
    results_pending: !!l.resultsPending,
    data: slimForClient(l),
    updated_at: now,
  };
}

/** a hollow corpus must not settle the table: above this many rows the corpus
 *  does not know, the sync leaves them for scripts/reconcile-lots-db.ts */
export const ORPHAN_CAP = (bookSize: number) => Math.max(200, Math.round(bookSize * 0.1));

/**
 * STEP 2, pure: what happens to the table rows that said 'upcoming' and were
 * not refreshed by tonight's book. (Nov 29 2026) Before this, two kinds of row
 * stayed 'upcoming' for good — ~5,970 on the audit: a row the corpus no longer
 * carries ("unknown … left for the age sweep"), and a row the corpus still
 * calls 'upcoming' past normalize's grace or with no close day (written back
 * as 'upcoming' every night). The decision is planReconcile's:
 *   settled  — full rows rebuilt from the corpus lot (sold / bought in /
 *              withdrawn / unknown-result, or 'upcoming' + results pending
 *              inside the 3-day grace);
 *   orphans  — rows the corpus does not know: status-only changes (the row's
 *              own columns are kept) once the sale day is 3 days gone, or the
 *              row has sat untouched for a week;
 *   twins    — alias ids, which leave the table.
 */
export function settleStale(stale: readonly DbRow[], lots: readonly any[], nowDate: Date = new Date()): {
  settled: Record<string, unknown>[]; orphans: Change[]; twins: string[]; kept: Record<string, number>; reasons: Record<string, number>;
} {
  const now = nowDate.toISOString();
  const lk = lookupsFromCorpus(lots, l => isServedUpcoming(l as any, nowDate));
  // a row is stale only if the book did not refresh it: nothing here is "in the book"
  // results_pending is read as off so a lot waiting on its result is re-written
  // from tonight's corpus row every night, as it always was
  const plan = planReconcile(stale.map(r => ({ ...r, status: 'upcoming', results_pending: false })), lk, nowDate);
  const settled: Record<string, unknown>[] = [], orphans: Change[] = [], twins: string[] = [];
  for (const c of plan.changes) {
    if (c.action === 'delete') { twins.push(c.id); continue; }
    if (!c.lot) { orphans.push(c); continue; }
    // Sep 10 2026: carry the identity columns too. Postgres runs NOT NULL
    // checks on the PROPOSED insert row before ON CONFLICT resolves to an
    // update, so a settled payload that omits artist/title/house fails the
    // whole batch (23502 on bonhams-31790-1 took the sync job down) even
    // though the existing row has them. Same mapping as the upcoming row.
    const base = rowOf(c.lot, now);
    settled.push({
      ...base,
      id: c.id,
      status: c.set!.status,
      results_pending: c.set!.results_pending,
      signal_label: null,          // a settled lot carries no live flag
      signal_pct: null,
      value: null,
      data: { ...(base.data as Record<string, unknown>), status: c.set!.status, ...(c.set!.results_pending ? { resultsPending: true } : { resultsPending: undefined }) },
    });
  }
  return { settled, orphans, twins, kept: plan.kept, reasons: countByReason(plan.changes) };
}

async function main() {
  if (!url || !key) { console.log('[sync-lots] SUPABASE_URL / SUPABASE_SERVICE_KEY not set — skipping DB sync'); return; }
  const lots = readCorpus() as any[];
  const now = new Date().toISOString();

  // ── 1. the live book: EXACTLY the served upcoming set ────────────────────
  // (Sep 27 2026) this used to take every status==='upcoming' row — 11,708
  // pushed while upcoming.json served 7,913: ~3.8k closed-but-unresolved lots
  // sat in the DB as live. Same predicate as build-upcoming now.
  const rows = lots.filter(l => l.id && isServedUpcoming(l)).map(l => rowOf(l, now));
  await upsert(rows, 'upcoming');

  // ── 1b. ONE LOT, ONE ROW (W16, Oct 11 2026) ──────────────────────────────
  // A lot the build collapsed from two ids (Christie's christies-auc-<n> twin
  // of christies-<n> — scripts/lib/id-aliases) left its other id behind in
  // this table: the corpus no longer knows it, so step 2 never refreshed it and
  // it sat here as a frozen 'upcoming' row until the 24-month sweep (44 such
  // objects held both ids on Oct 11, 40 of them a stale live twin). The alias
  // ids leave the table; /lot resolves them to the canonical id through the
  // served id-aliases.json.
  {
    const known = new Set<string>(lots.map(l => String(l.id)));
    const aliasIds = Array.from(new Set(lots.flatMap(l => (Array.isArray(l.idAliases) ? l.idAliases.map(String) : []))))
      .filter(a => !known.has(a));
    let removed = 0;
    for (let i = 0; i < aliasIds.length; i += 100) {
      const list = aliasIds.slice(i, i + 100).map(a => `"${a.replace(/"/g, '')}"`).join(',');
      const r = await rest(`lots?id=in.(${encodeURIComponent(list)})`, { method: 'DELETE', headers: { Prefer: 'return=minimal,count=exact' } });
      removed += Number((r.headers.get('content-range') || '').split('/')[1]) || 0;
    }
    console.log(`[sync-lots] alias ids (collapsed into a canonical lot): ${aliasIds.length} in the corpus map, ${removed} rows removed from the table`);
  }

  // ── 2. settle the rows that left the live book ───────────────────────────
  // Everything not refreshed above was upcoming last night and is not now.
  // Refresh each from the corpus into a SLIM settled row so its permalink
  // resolves with the outcome (the data column IS what LotPage renders).
  const stale = await restAll(`lots?select=id,sale_date,results_pending,updated_at&updated_at=lt.${encodeURIComponent(now)}&status=eq.upcoming`) as DbRow[];
  if (stale.length) {
    // every row NOT in tonight's served live book — incl. a closed lot still
    // 'upcoming' in the corpus (inside normalize's 3-day window before it is
    // demoted to unknown-result), which settles as results-pending. The
    // decision is settleStale's (above); nothing is left saying 'upcoming'
    // unless it is inside a grace window.
    const { settled, orphans, twins, kept, reasons } = settleStale(stale, lots, new Date(now));
    console.log(`[sync-lots] ${stale.length} rows left the live book: ${settled.length} settled from the corpus, ${orphans.length} unknown to the corpus settled as unknown-result, ${twins.length} alias twins · ${JSON.stringify(reasons)} · waiting: ${JSON.stringify(kept)}`);
    if (settled.length) {
      try { await upsert(settled, 'settled'); }
      catch (e) {
        // one row with a null identity column must not sink the other 1,600:
        // retry without the rows missing artist/title/house and say which.
        const msg = (e as Error).message || '';
        if (!/23502/.test(msg)) throw e;
        const keep = settled.filter(r => r.artist && r.title && r.house);
        const dropped = settled.filter(r => !(r.artist && r.title && r.house));
        console.warn(`[sync-lots] settled batch hit NOT NULL (23502); retrying without ${dropped.length} incomplete row(s): ${dropped.slice(0, 10).map(r => r.id).join(', ')}`);
        if (keep.length) await upsert(keep, 'settled');
        // the incomplete rows still settle: a status change on the row the
        // table already holds (its own columns satisfy the constraint)
        orphans.push(...dropped.map(r => ({
          id: String(r.id), action: 'update' as const, reason: 'closed-no-result' as const,
          set: { status: String(r.status), results_pending: !!r.results_pending, price_usd: (r.price_usd as number) ?? null, sale_date: (r.sale_date as string) ?? null },
        })));
      }
    }
    const loose = [...orphans, ...twins.map(id => ({ id, action: 'delete' as const, reason: 'alias-twin' as const }))];
    if (orphans.length > ORPHAN_CAP(rows.length) || rows.length === 0) {
      console.error(`[sync-lots] ORPHANS NOT SETTLED: ${orphans.length} rows the corpus does not know (cap ${ORPHAN_CAP(rows.length)} for a ${rows.length}-lot book) — a hollow corpus or a backlog. Review with: tsx scripts/reconcile-lots-db.ts (dry run), then --write.`);
    } else if (loose.length) {
      const done = await writeChanges(loose, rest, now);
      console.log(`[sync-lots] orphans: ${done.updated} settled, ${done.deleted} alias twins removed, ${done.skipped} skipped`);
    }
  } else {
    console.log('[sync-lots] no rows left the live book since the last sync');
  }

  // ── 3. SWEEP GUARD + the 24-month age sweep ──────────────────────────────
  // A hollow run — zero upcoming, or a live book that halved overnight — is a
  // crawler/corpus failure, not a market fact. Compare against the table's
  // current LIVE row count and skip only the sweep; the upserts stand.
  if (rows.length === 0) {
    console.error('[sync-lots] SWEEP REFUSED: 0 upcoming rows this run — refusing to touch public.lots beyond the upserts');
    return;
  }
  const head = await rest('lots?select=id&status=eq.upcoming', {
    method: 'HEAD',
    headers: { Prefer: 'count=exact' },
  });
  const liveCount = Number((head.headers.get('content-range') || '').split('/')[1]);
  if (!Number.isFinite(liveCount)) {
    console.error(`[sync-lots] SWEEP REFUSED: could not count live rows — skipping the sweep; upserts stand`);
    return;
  }
  if (rows.length < liveCount * 0.5) {
    console.error(`[sync-lots] SWEEP REFUSED: ${rows.length} live rows this run vs ${liveCount} in the table (<50%) — skipping the sweep; upserts stand`);
    return;
  }
  // Rows older than the saveable window: by sale_date where known, else by
  // updated_at (a row that never settled and never refreshed for 24 months).
  const cutoff = new Date(); cutoff.setUTCMonth(cutoff.getUTCMonth() - RETAIN_MONTHS);
  const cutDay = cutoff.toISOString().slice(0, 10);
  const cutIso = cutoff.toISOString();
  const swept1 = await rest(`lots?sale_date=lt.${cutDay}`, { method: 'DELETE', headers: { Prefer: 'return=minimal,count=exact' } });
  const swept2 = await rest(`lots?sale_date=is.null&updated_at=lt.${encodeURIComponent(cutIso)}`, { method: 'DELETE', headers: { Prefer: 'return=minimal,count=exact' } });
  const n = (r: Response) => (r.headers.get('content-range') || '').split('/')[1] || '?';
  console.log(`[sync-lots] swept rows older than ${RETAIN_MONTHS} months: ${n(swept1)} by sale_date < ${cutDay}, ${n(swept2)} dateless by updated_at`);
}

// RAY_SKIP_MAIN lets a test import settleStale without touching the network
if (process.env.RAY_SKIP_MAIN !== '1') main().catch(e => { console.error(e); process.exit(1); });
