# Owner items, 2026-12-27

Open items: `HANDOVER.md` section 5, "Waiting for the owner". Everything older is done or superseded (see the git history of this file).

## Paywall go-live list (owner only)

- Check supabase_migrations.schema_migrations and whether has_active_subscription() and listings_paywall_teaser() already exist.
- Feed under the paywall gate: bound the first page by id; read the last few days first for "newest 24" (review/feed-timeout finding 4).
- The gate is migration 048 (formerly 044). Never run 045 after it. No `supabase db push` before the history is checked.
- Confirm that the Google project behind the Gemini key is on paid billing and has a spending or request limit.
- One lawyer review for the subscription terms, together with the open questions on statistics and marketing emails.
