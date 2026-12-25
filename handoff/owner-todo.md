# Owner items

0. Approve the release of PR 17 (merge train 1): https://github.com/EthanChenGuang/snap-it-free/pull/17 at b34e21a1706ff77664bba50a6c9d3b7ddcd6b2cb. Requested 2026-12-24 11:54Z.
1. Create index 047 (home feed): run the SQL from review/feed-timeout REVIEW.md at https://supabase.com/dashboard/project/wnerhajyjjmrtsdmdpzu/sql/new. Requested 2026-12-24 11:40Z.
2. Permission prompt in https://claude.ai/code/session_01X342smXi9u39D9Jo4hjPMv: read-only query, recommendation allow.
3. Not urgent: the Supabase connector cannot access project wnerhajyjjmrtsdmdpzu. Reconnect it with the owning account: https://claude.ai/customize/connectors

# Paywall go-live list (owner only)

- Check supabase_migrations.schema_migrations and whether has_active_subscription() and listings_paywall_teaser() already exist.
- Feed under the paywall gate: bound the first page by id; read the last few days first for "newest 24" (review/feed-timeout finding 4).
- The gate is now migration 048 (formerly 044). Never run 045 after it. No `supabase db push` before the history is checked.

Funnel plan (not urgent, asked 2026-12-24 12:06Z): own counters without a banner if the lawyer confirms; marketing question after sign-in, old ticks dropped; legal name and a mailbox that is read for the privacy page; one lawyer review together with the subscription terms.

Contact assistant, before train 2 (asked 2026-12-24 12:21Z): confirm that the Google project behind the Gemini key is on paid billing and has a spending or request limit; approve the privacy text once drafted; approve the real Gemini test; one signed-in pass on an iPhone. The permission prompt in the review session is resolved.

DONE 2026-12-24: the database permission script and PR 17.

DONE 2026-12-24: 047, 050, 051, 052, PR 18 to 21, a real post with a photo, a real translation.

Asked 2026-12-24 16:03Z: a yes in session_01X342siYpXf1kYGpF9SUpTv, so that it may push exec/db-limits.

OPEN, evening of 2026-12-24
- Try favourites once with a real sign-in
- Stitch key as a network secret (host stitch.googleapis.com, header X-Goog-Api-Key), needed for the four funnel designs
- Name and mailbox for the privacy page; the lawyer's answers to the five questions
- Try a real phone notification once (Settings, push on, alert with a common keyword)

OPEN, 2026-12-25: the four items above. Everything older in this file is done or superseded.

2026-12-25, 13:09Z: favourites, Stitch key and mailbox are done. OPEN: legal name for the privacy page; send the email to the lawyer; say whether a phone notification arrived.
