# Owner items

1. Create index 047 (home feed): run the SQL from review/feed-timeout REVIEW.md at https://supabase.com/dashboard/project/wnerhajyjjmrtsdmdpzu/sql/new. Requested 2026-12-24 11:40Z.
2. Permission prompt in https://claude.ai/code/session_01X342smXi9u39D9Jo4hjPMv: read-only query, recommendation allow.
3. Not urgent: the Supabase connector cannot access project wnerhajyjjmrtsdmdpzu. Reconnect it with the owning account: https://claude.ai/customize/connectors

# Paywall go-live list (owner only)

- Check supabase_migrations.schema_migrations and whether has_active_subscription() and listings_paywall_teaser() already exist.
- Feed under the paywall gate: bound the first page by id; read the last few days first for "newest 24" (review/feed-timeout finding 4).
- The gate is now migration 048 (formerly 044). Never run 045 after it. No `supabase db push` before the history is checked.
