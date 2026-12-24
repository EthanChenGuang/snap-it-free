# SUMMARY: quick 261224, migration replay and db-checks

Branch `exec/migration-replay`, based on `cc82a43834ea94c1f3009df675af991527d92874`.

## Cause
- `044_listings_paywall_rls.sql` selects `listings.appeal_score`, which `045_listing_appeal_score.sql` adds. A replay from an
  empty database stopped at 044 with `ERROR: column "appeal_score" does not exist`.
- The order was also wrong for a second reason: 045 recreates `listings_public` without the subscription gate. If 044 had
  succeeded, 045 would have removed the view's gate.

## Fix
- The paywall gate is renumbered from 044 to `048_listings_paywall_rls.sql`, after 045. Only its comments changed; the SQL
  statements are the same. Its check file is now `048_listings_paywall_rls.check.sql`, with unchanged assertions.
- References in code comments, tests, verification skills, `PRODUCT.md`, `ROADMAP.md` and `.continue-here.md` now say 048.
  The comment-only edits in `app/` and `lib/` do not change behavior. `teaser-sql-parity.test.ts` reads the new path.
- 042, 043 and 045 are untouched. Dated plans and summaries keep the old number as history.
- New CI job `db-checks` runs `supabase/tests/run-local.sh`. It uses no secrets and never connects to a hosted project.

## Is the old 044 applied in production?
**The migration history was not checked.** The Supabase connector refused `list_migrations`
(`MCP error -32600: You do not have permission to perform this action`), and no other route was tried.

The orchestrator decided to proceed on this evidence, which this session did not re-check:
- At 2026-12-24T11:24:00Z the public `/api/onboarding/summary` returned `venetoCount` 2239 (cache MISS). That route reads
  `listings_public` as anon, which would see zero rows with the gate in force.
- `HANDOFF.md` sections 2 and 3.6 record 044 as not applied.

So the view gate is not in force. This does not rule out a history entry, or that the functions or the table policy from the
old 044 already exist.

## Evidence that the end state is unchanged
Compared in throwaway `supabase/postgres:17.11.0.002` containers with `pg_dump --schema-only -n public`:

| Sequence | Result |
|---|---|
| Reference: 001-043, 045, then the original 044 | sha256 `e929e915d452e5ac3d2490f2dde7f30d051b83f0ee3b5466615fa4c19981e3a6` |
| New files in order, 048 applied over the existing view | identical |
| New files in order, 048 applied twice | identical |
| New files with the runner's own view drop before 048 | identical |

The reference is the go-live order that the original file's comment describes. The original files cannot be replayed in their
own order, so that order has no end state to compare with. The dump covers views, column order, policies, functions and grants
in `public`. Relative to the schema just before it, 048 changes only the two functions and their grants, the `listings` select
policy, and the view's gate and `security_barrier`.

`046_contact_translation_usage.sql` on `preview/recent-changes` was read, not replayed here. It touches none of these objects.

## Tests and runs
- Local: type check passed, 942 tests passed, replay applied 48 migrations and both check files passed.
- Red run, `8e50b687cb0a196ba3772b8febfb57d537e85ba0` (temporary commit that removed the subscription condition from the
  `listings` policy): https://github.com/EthanChenGuang/snap-it-free/actions/runs/51575236736
  Only `db-checks` failed: `authenticated, no subscription: listings rows 7, expected 0`.
- Green run, `d36a7e9997e56735943eec6a7cd210971fa86918` (normal revert):
  https://github.com/EthanChenGuang/snap-it-free/actions/runs/51576009483
  All five jobs passed; `db-checks` took 25 seconds.

`db-checks` blocks merging only after the owner adds it to the required checks for `main`.

## Paywall go-live: what the owner must know
1. **First check the production state.** Run this in the
   [SQL editor](https://supabase.com/dashboard/project/wnerhajyjjmrtsdmdpzu/sql/new):
   ```sql
   select version, name from supabase_migrations.schema_migrations order by version;
   select proname from pg_proc where pronamespace = 'public'::regnamespace
     and proname in ('has_active_subscription', 'listings_paywall_teaser');
   select policyname from pg_policies where schemaname = 'public' and tablename = 'listings';
   ```
   042, 043 and 045 must be there. If any object from the old 044 already exists, find out why before continuing. Running 048
   over it is safe.
2. Apply **`048_listings_paywall_rls.sql`** (not 044) together with `NEXT_PUBLIC_PAYWALL_ENABLED=true`, never before.
3. **Never run 045 again after 048.** It reopens `listings_public` to everyone. Any later migration that recreates the view must
   keep the gate; `db-checks` catches a lost gate in the repository, not in production.
4. Do not use `supabase db push` without checking the history first. `HANDOFF.md` says 045 is recorded as `20261109190000`, which
   does not match its file number, so the CLI may treat applied files, including 045, as new.

## References this session may not edit
- `HANDOFF.md` line 21 (section 2), line 38 (item 2b, "044 file updated to keep it") and line 43 (item 6, go-live): should say 048.
- `CLAUDE.md` and `.claude/rules/`: no reference to 044.
- Comments in the frozen migrations 043 (line 2) and 045 (line 5) keep the old number; the header of 048 explains it.
