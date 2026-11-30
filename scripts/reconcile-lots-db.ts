/**
 * reconcile-lots-db — settle the rows of the Supabase `lots` table that still
 * say 'upcoming' although the lot is no longer in the live book.
 *
 * WHY THEY STICK. scripts/sync-lots-db.ts upserts tonight's book and then
 * refreshes the rows that left it FROM THE CORPUS. Two kinds of row fell
 * through, and each stayed 'upcoming' until the 24-month age sweep:
 *   - a row the corpus no longer carries under that id (re-keyed, collapsed
 *     into another id, dropped by a dedupe): "unknown to the corpus (left for
 *     the age sweep)";
 *   - a row the corpus carries as 'upcoming' with no parseable close day, which
 *     normalize's 3-day demotion skips, so the sync wrote 'upcoming' back
 *     every night.
 * The sync now settles both as it goes (it calls planReconcile below); this
 * script clears the backlog and can be re-run at any time.
 *
 * THE DECISION is pure (planReconcile): DB rows that say upcoming + tonight's
 * book ids + the outcomes the corpus / sold ledger know + the id-alias map
 * → a list of changes, each with a reason. Applying the list and planning
 * again yields nothing (tested: scripts/__tests__/night-reconcile-lots.test.ts).
 *
 * DRY-RUN BY DEFAULT: prints the counts by reason and a sample, changes
 * nothing. `--write` applies. It refuses to write when the change set is more
 * than --max-fraction (default 0.5) of the table's upcoming rows, when the book
 * is empty, or when fewer than half of the book's ids are in the table (a
 * stale or wrong book file) — `--force` overrides.
 *
 *   SUPABASE_URL=… SUPABASE_SERVICE_KEY=… npx tsx scripts/reconcile-lots-db.ts            # dry run
 *   SUPABASE_URL=… SUPABASE_SERVICE_KEY=… npx tsx scripts/reconcile-lots-db.ts --write
 *
 * Reads the full corpus (data/corpus) when it is there — every outcome, and
 * the settled row is rebuilt from the corpus row exactly as the sync does —
 * else the served files (upcoming.json, sold-ledger-*.json: sold outcomes
 * only; everything else settles as 'unknown-result').
 */
import fs from 'fs';
import path from 'path';

export type DbRow = {
  id: string;
  status?: string | null;
  sale_date?: string | null;
  results_pending?: boolean | null;
  updated_at?: string | null;
};

/** what the corpus (or the sold ledger) knows about a lot that is not in the book */
export type Outcome = {
  status: string;
  priceUsd?: number | null;
  saleDate?: string | null;
  /** the full corpus row, when the caller has it (the settled row is rebuilt from it) */
  lot?: Record<string, unknown>;
};

export type Lookups = {
  /** ids served in tonight's live book */
  bookIds: ReadonlySet<string>;
  /** every lot the corpus / ledger knows that is NOT in the book, by its own id */
  outcomes: ReadonlyMap<string, Outcome>;
  /** alias id → canonical id (scripts/lib/id-aliases, public/data/ray/id-aliases.json) */
  aliases: Readonly<Record<string, string>>;
};

export type Reason =
  | 'sold'                    // the corpus / ledger has the result
  | 'bought-in'
  | 'withdrawn'
  | 'unknown-result'          // the corpus itself says the result is unknown
  | 'closed-awaiting-result'  // closed inside the grace window: stays 'upcoming', results_pending on
  | 'closed-no-result'        // the corpus still says upcoming, the grace has run out (or it has no close day)
  | 'alias-twin'              // the id was collapsed into a canonical id the corpus carries: the row leaves
  | 'left-book-no-result'     // not in the book, unknown to the corpus, sale day passed
  | 'vanished-before-sale'    // not in the book, unknown to the corpus, sale day still ahead, untouched for a week
  | 'undated-stale';          // not in the book, unknown to the corpus, no sale day, untouched for a week

export type Change = {
  id: string;
  action: 'update' | 'delete';
  reason: Reason;
  /** the id the outcome was found under, when it is not the row's own */
  via?: string;
  set?: { status: string; results_pending: boolean; price_usd?: number | null; sale_date?: string | null };
  lot?: Record<string, unknown>;
};

export type Plan = { changes: Change[]; kept: Record<string, number>; considered: number };

export type PlanOpts = {
  /** days after the close a lot may wait for its result (normalize demoteStaleUpcoming uses 3) */
  graceDays?: number;
  /** days a row nobody knows must sit untouched before a future / missing sale day is given up on */
  vanishDays?: number;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayOf = (v: unknown): string | null => {
  const d = typeof v === 'string' ? v.slice(0, 10) : '';
  return DAY.test(d) ? d : null;
};
/** the corpus re-keys a re-listed lot with a trailing '~' (scripts/lib/push-plan) */
export const tildeTwin = (id: string): string => (id.endsWith('~') ? id.slice(0, -1) : `${id}~`);

const REASON_OF: Record<string, Reason> = { sold: 'sold', bought_in: 'bought-in', withdrawn: 'withdrawn', 'unknown-result': 'unknown-result' };

/**
 * The status a corpus row that is NOT in the live book settles to. A row the
 * corpus still calls 'upcoming' waits `graceDays` past its close for a result
 * (status stays 'upcoming', results pending); after that — or with no close day
 * at all — it is 'unknown-result', never a live-looking row.
 */
export function settledStatusOf(
  lot: { status?: unknown; saleDate?: unknown; saleDateTime?: unknown; resultsPending?: unknown },
  now: Date = new Date(), graceDays = 3,
): { status: string; resultsPending: boolean; reason: Reason } {
  const st = String(lot.status || '');
  if (st !== 'upcoming') return { status: st || 'unknown-result', resultsPending: false, reason: REASON_OF[st] ?? 'unknown-result' };
  const d = dayOf(lot.saleDate), dt = dayOf(lot.saleDateTime);
  const close = d && dt ? (dt > d ? dt : d) : (d || dt);
  const cut = new Date(now.getTime() - graceDays * 864e5).toISOString().slice(0, 10);
  if (close && close >= cut) return { status: 'upcoming', resultsPending: true, reason: 'closed-awaiting-result' };
  return { status: 'unknown-result', resultsPending: false, reason: 'closed-no-result' };
}

/**
 * THE DECISION. `rows` = table rows (only those with status 'upcoming' are
 * considered). Pure: no clock but `now`, no IO.
 */
export function planReconcile(rows: readonly DbRow[], lk: Lookups, now: Date = new Date(), opts: PlanOpts = {}): Plan {
  const graceDays = opts.graceDays ?? 3, vanishDays = opts.vanishDays ?? 7;
  const today = now.toISOString().slice(0, 10);
  const graceCut = new Date(now.getTime() - graceDays * 864e5).toISOString().slice(0, 10);
  const vanishCut = new Date(now.getTime() - vanishDays * 864e5).toISOString();
  const changes: Change[] = [];
  const kept: Record<string, number> = {};
  const keep = (why: string) => { kept[why] = (kept[why] || 0) + 1; };
  let considered = 0;
  const seen = new Set<string>();

  for (const r of rows) {
    const id = String(r.id);
    if (r.status !== 'upcoming' || seen.has(id)) continue;
    seen.add(id);
    considered++;
    if (lk.bookIds.has(id)) { keep('in-book'); continue; }

    // an id the build collapsed into another one: the canonical row is the lot
    const canon = lk.aliases[id];
    if (canon && canon !== id && (lk.bookIds.has(canon) || lk.outcomes.has(canon))) {
      changes.push({ id, action: 'delete', reason: 'alias-twin', via: canon });
      continue;
    }

    const twin = tildeTwin(id);
    const via = lk.outcomes.has(id) ? id : lk.outcomes.has(twin) ? twin : null;
    // the re-keyed lot is live under its other id: this row is still the book's
    if (!via && lk.bookIds.has(twin)) { keep('in-book-rekeyed'); continue; }
    const o = via ? lk.outcomes.get(via)! : null;
    const rowDay = dayOf(r.sale_date);

    if (o) {
      const day = dayOf(o.saleDate) ?? rowDay;
      if (o.status === 'upcoming') {
        // not in the book but the corpus has not resolved it
        if (day && day >= today) { keep('corpus-says-live'); continue; }
        const s = o.lot ? settledStatusOf(o.lot, now, graceDays) : settledStatusOf({ status: 'upcoming', saleDate: day }, now, graceDays);
        if (s.status === 'upcoming') {
          if (r.results_pending) { keep('awaiting-result'); continue; }
          changes.push({ id, action: 'update', reason: s.reason, ...(via !== id ? { via: via! } : {}), set: { status: 'upcoming', results_pending: true }, lot: o.lot });
          continue;
        }
        changes.push({ id, action: 'update', reason: s.reason, ...(via !== id ? { via: via! } : {}), set: { status: s.status, results_pending: false }, lot: o.lot });
        continue;
      }
      const set: NonNullable<Change['set']> = { status: o.status, results_pending: false };
      if (o.status === 'sold' && typeof o.priceUsd === 'number' && o.priceUsd > 0) set.price_usd = o.priceUsd;
      if (day && day !== rowDay) set.sale_date = day;
      changes.push({ id, action: 'update', reason: REASON_OF[o.status] ?? 'unknown-result', ...(via !== id ? { via: via! } : {}), set, lot: o.lot });
      continue;
    }

    // nobody knows this lot any more
    const untouched = typeof r.updated_at === 'string' && r.updated_at < vanishCut;
    if (rowDay && rowDay < graceCut) {
      changes.push({ id, action: 'update', reason: 'left-book-no-result', set: { status: 'unknown-result', results_pending: false } });
    } else if (rowDay && rowDay < today) {
      keep('within-grace');
    } else if (untouched) {
      changes.push({ id, action: 'update', reason: rowDay ? 'vanished-before-sale' : 'undated-stale', set: { status: 'unknown-result', results_pending: false } });
    } else {
      keep(rowDay ? 'future-sale-recently-seen' : 'undated-recently-seen');
    }
  }
  return { changes, kept, considered };
}

/** counts by reason, for the dry-run print */
export function countByReason(changes: readonly Change[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of changes) out[c.reason] = (out[c.reason] || 0) + 1;
  return out;
}

/**
 * May this plan be written? Refuses a change set larger than `maxFraction` of
 * the considered rows (above a small floor), an empty book, and a book most of
 * whose ids the table does not hold (a stale / wrong book file would settle
 * every live row). null = fine; a string = why not.
 */
export function refusalFor(plan: Plan, bookSize: number, opts: { maxFraction?: number; floor?: number } = {}): string | null {
  const maxFraction = opts.maxFraction ?? 0.5, floor = opts.floor ?? 50;
  if (bookSize === 0) return 'the live book is empty — a failed build, not a market fact';
  const inBook = plan.kept['in-book'] || 0;
  if (inBook < bookSize * 0.5) return `only ${inBook} of the book's ${bookSize} ids are 'upcoming' in the table (<50%) — the book file and the table disagree`;
  if (plan.changes.length > floor && plan.changes.length > plan.considered * maxFraction) {
    return `${plan.changes.length} changes is ${(100 * plan.changes.length / plan.considered).toFixed(1)}% of the ${plan.considered} upcoming rows (limit ${(100 * maxFraction).toFixed(0)}%)`;
  }
  return null;
}

/**
 * The full table row after a change. `full` = the row as the table holds it
 * (every column, so the upsert's proposed row passes the NOT NULL checks);
 * `rebuild` turns a corpus row into the `data` column (the sync passes
 * slimForClient). A settled row carries no live flag, like the sync's.
 */
export function applyChange(
  full: Record<string, unknown>, c: Change, nowIso: string,
  rebuild?: (lot: Record<string, unknown>) => Record<string, unknown>,
): Record<string, unknown> {
  if (c.action !== 'update' || !c.set) return full;
  const prev = (full.data && typeof full.data === 'object' ? full.data : {}) as Record<string, unknown>;
  const data: Record<string, unknown> = c.lot && rebuild ? { ...rebuild(c.lot), id: prev.id ?? full.id } : { ...prev };
  data.status = c.set.status;
  if (c.set.price_usd != null) data.priceUsd = c.set.price_usd;
  if (c.set.sale_date != null) data.saleDate = c.set.sale_date;
  if (c.set.results_pending) data.resultsPending = true; else delete data.resultsPending;
  const out: Record<string, unknown> = {
    ...full,
    status: c.set.status,
    results_pending: c.set.results_pending,
    signal_label: null,
    signal_pct: null,
    value: null,
    data,
    updated_at: nowIso,
  };
  if (c.set.price_usd != null) out.price_usd = c.set.price_usd;
  if (c.set.sale_date != null) out.sale_date = c.set.sale_date;
  return out;
}

// ── IO ───────────────────────────────────────────────────────────────────────

export type Rest = (path: string, init?: RequestInit) => Promise<Response>;
const inList = (ids: string[]) => encodeURIComponent(ids.map(a => `"${a.replace(/"/g, '')}"`).join(','));

/**
 * Write a plan in batches: for each batch read the full rows that STILL say
 * upcoming (a row another writer settled meanwhile is skipped), upsert the
 * changed rows, delete the alias twins. Returns what was written.
 */
export async function writeChanges(
  changes: readonly Change[], rest: Rest, nowIso: string,
  opts: { batch?: number; rebuild?: (lot: Record<string, unknown>) => Record<string, unknown>; log?: (m: string) => void } = {},
): Promise<{ updated: number; deleted: number; skipped: number }> {
  const batch = opts.batch ?? 100, log = opts.log ?? (() => {});
  let updated = 0, deleted = 0, skipped = 0;
  const ups = changes.filter(c => c.action === 'update');
  for (let i = 0; i < ups.length; i += batch) {
    const chunk = ups.slice(i, i + batch);
    const byId = new Map(chunk.map(c => [c.id, c]));
    const full = await (await rest(`lots?select=*&status=eq.upcoming&id=in.(${inList(chunk.map(c => c.id))})`)).json() as Record<string, unknown>[];
    const body = full.map(r => applyChange(r, byId.get(String(r.id))!, nowIso, opts.rebuild));
    skipped += chunk.length - body.length;
    if (body.length) {
      await rest('lots?on_conflict=id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(body) });
      updated += body.length;
    }
    if ((i / batch) % 10 === 9) log(`settled ${updated}/${ups.length}`);
  }
  const dels = changes.filter(c => c.action === 'delete').map(c => c.id);
  for (let i = 0; i < dels.length; i += batch) {
    const r = await rest(`lots?status=eq.upcoming&id=in.(${inList(dels.slice(i, i + batch))})`, { method: 'DELETE', headers: { Prefer: 'return=minimal,count=exact' } });
    deleted += Number((r.headers.get('content-range') || '').split('/')[1]) || 0;
  }
  return { updated, deleted, skipped };
}

/** outcomes + book from corpus rows (the sync's own view) */
export function lookupsFromCorpus(
  lots: readonly Record<string, unknown>[], isLive: (l: Record<string, unknown>) => boolean, aliases: Record<string, string> = {},
): Lookups {
  const bookIds = new Set<string>(), outcomes = new Map<string, Outcome>();
  const map: Record<string, string> = { ...aliases };
  for (const l of lots) {
    if (!l.id) continue;
    const id = String(l.id);
    if (isLive(l)) bookIds.add(id);
    else outcomes.set(id, { status: String(l.status || ''), priceUsd: (l.priceUsd as number) ?? null, saleDate: (l.saleDate as string) ?? null, lot: l });
    if (Array.isArray(l.idAliases)) for (const a of l.idAliases as unknown[]) if (String(a) !== id) map[String(a)] = id;
  }
  // an id the corpus still carries as its own row is not an alias
  for (const a of Object.keys(map)) if (bookIds.has(a) || outcomes.has(a)) delete map[a];
  return { bookIds, outcomes, aliases: map };
}

/** outcomes + book from the served files (sold results only) */
export function lookupsFromServed(dir: string): Lookups & { generatedAt: string | null } {
  const read = (f: string) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const up = read('upcoming.json');
  const bookIds = new Set<string>((up.lots as { id: string }[]).map(l => String(l.id)));
  const outcomes = new Map<string, Outcome>();
  const n = Number(read('sold-ledger-index.json').shards) || 0;
  for (let i = 0; i < n; i++) {
    const shard = read(`sold-ledger-${i}.json`) as Record<string, [number, string]>;
    for (const id of Object.keys(shard)) if (!bookIds.has(id)) outcomes.set(id, { status: 'sold', priceUsd: shard[id][0], saleDate: shard[id][1] });
  }
  let aliases: Record<string, string> = {};
  try { aliases = read('id-aliases.json').aliases || {}; } catch { /* no alias file: none */ }
  return { bookIds, outcomes, aliases, generatedAt: typeof up.generatedAt === 'string' ? up.generatedAt : null };
}

async function main() {
  const argv = process.argv.slice(2);
  const flag = (n: string) => argv.includes(n);
  const opt = (n: string) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
  const write = flag('--write'), force = flag('--force');
  const maxFraction = Number(opt('--max-fraction') ?? 0.5);
  const url = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
  const key = process.env.SUPABASE_SERVICE_KEY || '';
  if (!url || !key) { console.log('[reconcile-lots] SUPABASE_URL / SUPABASE_SERVICE_KEY not set — nothing to do'); return; }

  const rest: Rest = async (p, init = {}) => {
    let last: unknown = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      if (attempt > 0) await new Promise(r => setTimeout(r, 2000 * 2 ** (attempt - 1)));
      try {
        const res = await fetch(`${url}/rest/v1/${p}`, {
          ...init,
          headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
          signal: AbortSignal.timeout(90_000),
        });
        if (res.ok) return res;
        const msg = `[reconcile-lots] ${init.method || 'GET'} ${p.split('?')[0]}: ${res.status} ${(await res.text()).slice(0, 300)}`;
        if (res.status < 500 && res.status !== 408 && res.status !== 429) throw Object.assign(new Error(msg), { fatal: true });
        last = new Error(msg);
      } catch (e) {
        if ((e as { fatal?: boolean }).fatal) throw e;
        last = e;
      }
    }
    throw last instanceof Error ? last : new Error(String(last));
  };

  // the lookups: the full corpus when present, else the served files
  let lk: Lookups, rebuild: ((l: Record<string, unknown>) => Record<string, unknown>) | undefined, source: string;
  const io = await import('./corpus-io');
  const served = path.join(process.cwd(), 'public', 'data', 'ray');
  if (fs.existsSync(path.join(io.CORPUS_DIR, 'lots.json.gz')) || fs.existsSync(path.join(io.CORPUS_DIR, 'lots.json'))) {
    let fileAliases: Record<string, string> = {};
    try { fileAliases = JSON.parse(fs.readFileSync(path.join(served, 'id-aliases.json'), 'utf8')).aliases || {}; } catch { /* none */ }
    lk = lookupsFromCorpus(io.readCorpus(), l => io.isServedUpcoming(l), fileAliases);
    rebuild = l => io.slimForClient(l);
    source = 'the full corpus';
  } else {
    const s = lookupsFromServed(served);
    const ageH = s.generatedAt ? (Date.now() - Date.parse(s.generatedAt)) / 36e5 : Infinity;
    if (!(ageH < 36) && !force) { console.error(`[reconcile-lots] REFUSED: upcoming.json is ${Number.isFinite(ageH) ? ageH.toFixed(0) + 'h' : 'undated'} old — pull tonight's data first (or --force)`); process.exit(2); }
    lk = s;
    source = 'the served files (sold results only)';
  }
  console.log(`[reconcile-lots] lookups from ${source}: ${lk.bookIds.size} in the book, ${lk.outcomes.size} outcomes, ${Object.keys(lk.aliases).length} aliases`);

  const rows: DbRow[] = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await (await rest(`lots?select=id,status,sale_date,results_pending,updated_at&status=eq.upcoming&order=id&limit=1000&offset=${offset}`)).json() as DbRow[];
    rows.push(...page);
    if (page.length < 1000) break;
  }
  const now = new Date();
  const plan = planReconcile(rows, lk, now);
  console.log(`[reconcile-lots] ${plan.considered} rows say upcoming · ${plan.changes.length} to change · kept: ${JSON.stringify(plan.kept)}`);
  const by = countByReason(plan.changes);
  for (const r of Object.keys(by).sort((a, b) => by[b] - by[a])) {
    const sample = plan.changes.filter(c => c.reason === r).slice(0, 5).map(c => c.via ? `${c.id}→${c.via}` : c.id).join(', ');
    console.log(`  ${String(by[r]).padStart(6)}  ${r.padEnd(24)} e.g. ${sample}`);
  }
  if (!write) { console.log('[reconcile-lots] DRY RUN — nothing changed. Re-run with --write to apply.'); return; }
  const why = refusalFor(plan, lk.bookIds.size, { maxFraction });
  if (why && !force) { console.error(`[reconcile-lots] REFUSED: ${why}. Nothing changed (--force overrides).`); process.exit(2); }
  if (why) console.warn(`[reconcile-lots] --force: ${why}`);
  const done = await writeChanges(plan.changes, rest, now.toISOString(), { rebuild, log: m => console.log(`[reconcile-lots] ${m}`) });
  console.log(`[reconcile-lots] wrote: ${done.updated} settled, ${done.deleted} alias rows removed, ${done.skipped} skipped (no longer upcoming)`);
}

if (process.env.RAY_SKIP_MAIN !== '1' && process.argv[1] && /reconcile-lots-db\.ts$/.test(process.argv[1])) {
  main().catch(e => { console.error(e); process.exit(1); });
}
