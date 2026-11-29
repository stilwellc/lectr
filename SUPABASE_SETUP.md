# Turning on login (Supabase) — ~10 minutes

Login + per-user saved lots are already built into the app. They stay **dormant**
until you add two env vars, so nothing breaks in the meantime (saved lots keep
working off `localStorage`). Only the **save action** and the **`/profile`** page
are gated — everything else is public.

## 1. Create the project (free)
1. Go to https://supabase.com → **New project** (free tier). Pick a region near your users.
2. Wait for it to provision (~2 min).

## 2. Apply the schema — `supabase/migrations/`, in order
Open **SQL Editor** and run each file **in numeric order, 0001 through 0013**.
Every file is idempotent (safe to re-run on a live project; a fresh project and
the prod project converge on the same schema):

| # | file | what it creates |
| --- | --- | --- |
| 0001 | `migrations/0001_saved_lots.sql` | `saved_lots` + RLS, incl. `owned`, `saved_title`, `saved_artist`, `paid_usd`, `note` |
| 0002 | `migrations/0002_lots.sql` | `lots` (the nightly query-layer mirror) + public-read RLS + `updated_at` / `sale_date` indexes |
| 0003 | `migrations/0003_retention_loop.sql` | `saved_searches`, `alerts`, `collection_snapshots` + RLS |
| 0004 | `migrations/0004_indexes_and_constraints.sql` | alert/search indexes; **dedupes** `saved_searches` then adds `unique (user_id, query)` |
| 0005 | `migrations/0005_drop_emailed_at.sql` | drops `alerts.emailed_at`, the dedupe column of the old email digest (deleted Sep 2 2026). The only email today is the opt-in Daily Desk (0011) |
| 0006 | `migrations/0006_retention_purge.sql` | `retention_purge()` (seen alerts > 90d, snapshots capped at 400/user) + its pg_cron schedule (07:20 UTC) |
| 0007 | `migrations/0007_abuse_limits.sql` | length/range CHECKs (`NOT VALID` — new writes only) + per-user row caps via trigger: 1000 saved lots, 200 searches, 500 snapshots (service key exempt) |
| 0008 | `migrations/0008_return_loop.sql` | `event_counts` + `event_rate` + `track_event()` (anonymous daily product-event counts); `push_subscriptions` (≤ 10 per user) + `register_push_subscription()` / `unregister_push_subscription()`; service-only `push_log` and `push_lot_snap`; `pro_interest`; the service-only view `north_star_weekly` |
| 0009 | `migrations/0009_growth_loop.sql` | **requires 0008.** Replaces `track_event()` with the wider event vocabulary; `push_log.kind` also accepts `matches` |
| 0010 | `migrations/0010_my_max.sql` | `saved_lots.max_usd` — the reader's own max on a watch |
| 0011 | `migrations/0011_daily_desk_email.sql` | `email_prefs` (opt-in, off by default) + `email_daily_recipients()` (service only) + `email_unsubscribe(token)` (anon) |
| 0012 | `migrations/0012_result_dismissed.sql` | `saved_lots.result_dismissed` — "none of these were me" on a settled watch |
| 0013 | `migrations/0013_interests.sql` | `user_interests` (one row per user: `markets`, `min_usd`, `max_usd`) + owner-only RLS; read by the Daily Desk sender |

For 0006 enable **pg_cron** first (Database → Extensions) so the schedule
installs; without it the file still creates the function and prints a NOTICE
telling you to call it nightly via RPC with the service key instead.

**As of Nov 29 2026 production was missing 0008, 0009, 0012 and 0013** (0010 and
0011 were applied). To see what a project has:

```sql
select to_regclass('public.push_subscriptions') as m0008,
       to_regclass('public.user_interests')     as m0013,
       (select count(*) from information_schema.columns
         where table_schema = 'public' and table_name = 'saved_lots'
           and column_name in ('max_usd', 'result_dismissed')) as m0010_m0012_cols;  -- 2 = both applied
```

What breaks while a file is unapplied:
- **0008 / 0009** — `track_event` and `register_push_subscription` answer 404:
  no product-event counts and no browser push (the Account page still offers
  it, and the tap fails). Apply 0008 before 0009.
- **0010 / 0012 / 0013** — the app keeps working, but My max, "none of these
  were me" and quick-start interests last one session (a toast says so) and do
  not follow the reader across devices; the Daily Desk cannot read their
  markets or price range.
- **0011** — the Daily Desk switch in Account cannot save and nothing is sent.

The flat files beside `migrations/` (`saved-lots.sql`, `add-owned-column.sql`,
`add-costbasis-note.sql`, `retention.sql`) are the **superseded** originals,
kept as the historical record — do not run them on a new project.

## 3. Configure auth URLs
**Authentication → URL Configuration:**
- **Site URL:** `https://lectr.bid`
- **Redirect URLs** — exactly these, nothing broader:
  - `https://lectr.bid/**` — sign-in returns the user to the page they were on
    (`redirectTo = window.location.href`, app/lib/account.tsx), so any path +
    query string must be allowed. `/profile` alone is NOT enough.
  - `http://localhost:3000/**` — local dev only; delete it if you never sign in locally.
  - Do **not** add `https://*.pages.dev/**` or `https://www.lectr.bid/**` (www
    should 301 to the apex before any auth happens).

The client uses the **PKCE** flow (`flowType: 'pkce'`, app/lib/supabase.ts):
the redirect lands with `?code=`, which supabase-js exchanges and strips on
load. No template change is needed — the default *Magic Link* email template
(`{{ .ConfirmationURL }}`) works with PKCE. The one behaviour change: a magic
link must be opened in the **same browser** that requested it (the code
verifier lives in that browser's localStorage); otherwise the app clears the
dead `?code=` and tells the user to request a new link.

Email (magic-link) sign-in is on by default — you're done for magic link.

### Optional: Google one-click sign-in
1. In **Google Cloud Console** → APIs & Services → Credentials → create an **OAuth client ID** (type: Web).
   - **Authorized redirect URI:** `https://<your-project-ref>.supabase.co/auth/v1/callback`
2. In Supabase → **Authentication → Providers → Google** → paste the Client ID + Secret → enable.
   (Until this is done, the "Continue with Google" button just won't work; magic link always does.)

## 4. Get the keys
**Project Settings → API:**
- `Project URL` → `NEXT_PUBLIC_SUPABASE_URL`
- `anon` `public` key → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `service_role` key → `SUPABASE_SERVICE_KEY` (**secret** — the nightly sync/matchers only; never in the client build)

(The anon key is safe to expose publicly — RLS is what protects the data.)

## 5. Add the env vars everywhere the site is built
These are inlined at **build time**, so they must be present wherever `next build` runs:
- **Local:** copy `.env.local.example` → `.env.local` and fill both in.
- **Cloudflare Pages:** Settings → Environment variables → add both to **Production** (and Preview).
- **GitHub Actions (`deploy.yml`, `nightly.yml`):** add both as repo **Variables** (public-safe) and `SUPABASE_URL` + `SUPABASE_SERVICE_KEY` as repo **Secrets** for the nightly sync job.

## 6. Rebuild + deploy
Next build with the vars present flips auth on automatically: a "Sign in" appears
in the nav, the save button prompts sign-in, and `/profile` becomes per-user.
Existing localStorage saves upload to the account on first sign-in.

## Standing laws
- **ONE EMAIL, OPT-IN** (amended Oct 21 2026): alerts live in-product; the
  only mail is the Daily Desk, which a reader turns on in Account (0011,
  `RESEND_API_KEY` secret, `scripts/daily-desk-send.ts`). No other mailer.
- The `lots` table is a **query layer**, never the source of truth (R2 is). See
  `docs/data-pipeline.md` for its retention contract.
