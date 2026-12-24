# Database rules for the API roles, 2026-12-24

Branch `exec/db-limits`, base `168b3f205bfee3ceee4c5868248aaa22600af4f2` (`main`). Migrations 051 and 052 state in the
database what the app does. The orchestrator reports both as applied to the live database on 2026-12-24.

## Rules

| Subject | Rule |
|---|---|
| Listings, signed-in users | read; set `status` and `reserved_at` on their own posts |
| `listings_public` | read-only |
| Tables in `public`, anon | reads `listings_public` only |
| Conversations | 5 new ones an hour per buyer; the server sets `created_at` |
| Alerts | 5 enabled ones per user; editing and disabling always work |
| Admin summaries | service role only |
| `is_operator()`, `listing_has_other_buyer_conversation()` | signed-in users and service role |
| Photo bucket | public links; signed-in users list their own folder |

## App

- The alert and conversation routes show their usual messages when the database reports a limit.
- Creating a listing uses the direct database connection (`SUPABASE_DB_USER`, by default the project's `postgres` role).
  That role must own `public.listings` or be a member of its owner.
- Step 8 of the old script `scripts/phase3-live-uat.mjs` creates listings with a user session, which these rules do not allow.
- New tables and views need their own grants review, because hosted projects grant rights on them by default.

## Tests

- Checks 051 and 052 act as anon, as the owner and as another user. They run on a local, empty database only.
- Check 042 expects that anon has no right on `subscriptions`.
- Route tests cover the messages for both limits, and that other errors are still reported as failures.
- Ten parallel requests for one user gave 5 conversations and 5 enabled alerts, on a local Postgres 16.
