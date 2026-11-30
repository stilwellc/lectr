-- 0014 · lots — settle the rows stuck 'upcoming' (Nov 29 2026).
-- ~5,970 rows of public.lots said 'upcoming' for lots that had left the live
-- book: the nightly sync (scripts/sync-lots-db.ts) only refreshed a row it
-- could still find in the corpus, and left the rest "for the age sweep" (24
-- months). The sync now settles them as it goes; this clears the backlog.
--
-- This is the part expressible in SQL alone — no book, no corpus: a row the
-- sync has not touched for 36 hours is in neither (the sync rewrites every
-- live row, and every row the corpus knows, each night), so its result is
-- unknown. It becomes 'unknown-result', the state the lot page already
-- renders for a closed lot with no published result.
--
-- For the rows whose RESULT is known under another id (an alias or a re-keyed
-- '~' id) run the script FIRST — it writes sold / bought-in outcomes and
-- removes alias twins:   tsx scripts/reconcile-lots-db.ts   (dry run; --write)
--
-- Idempotent: every statement only matches rows that still say 'upcoming';
-- a second run changes nothing. Run in the Supabase SQL editor. Statement 0
-- is the dry run — read its counts before running the updates.

-- 0. DRY RUN: what the two updates below would change
select
  count(*) filter (where sale_date < current_date - 3)                                             as sale_day_passed,
  count(*) filter (where (sale_date is null or sale_date >= current_date)
                     and updated_at < now() - interval '7 days')                                   as untouched_for_a_week,
  (select count(*) from public.lots where status = 'upcoming')                                     as all_upcoming
from public.lots
where status = 'upcoming'
  and updated_at < now() - interval '36 hours';

-- 1. the sale day is more than 3 days gone (normalize's grace) and the sync no
--    longer refreshes the row
update public.lots
set status          = 'unknown-result',
    results_pending = false,
    signal_label    = null,
    signal_pct      = null,
    value           = null,
    data            = case when jsonb_typeof(data) = 'object'
                           then jsonb_set(data - 'resultsPending', '{status}', '"unknown-result"'::jsonb)
                           else data end,
    updated_at      = now()
where status = 'upcoming'
  and sale_date < current_date - 3
  and updated_at < now() - interval '36 hours';

-- 2. no sale day, or one still ahead, and nothing has refreshed the row for a
--    week: the lot left the book before it sold
update public.lots
set status          = 'unknown-result',
    results_pending = false,
    signal_label    = null,
    signal_pct      = null,
    value           = null,
    data            = case when jsonb_typeof(data) = 'object'
                           then jsonb_set(data - 'resultsPending', '{status}', '"unknown-result"'::jsonb)
                           else data end,
    updated_at      = now()
where status = 'upcoming'
  and (sale_date is null or sale_date >= current_date)
  and updated_at < now() - interval '7 days';

-- the reconcile and the sync's step 2 both filter on status
create index if not exists lots_status_idx on public.lots (status);
