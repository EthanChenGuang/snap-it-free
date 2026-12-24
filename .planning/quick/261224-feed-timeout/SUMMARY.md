# Home feed statement timeouts (2026-12-24)

Branch `exec/feed-timeout`, from main 2480b73a4d91f960337a49d77d59afced959cf4b. Not merged, not deployed. Migration 047 is not applied anywhere.

## Root cause

1. No index matches the feed's order or conditions, so every feed query reads all live listings, even the server's "newest 24".
2. One visit ran about 46 such queries: 2 on the server, then 42 pages by OFFSET and 2 counts in the browser. The browser repeats its 44 every 5 minutes. Deep pages also sort the whole feed on disk (about 20 MB in each of 3 processes).
3. A few visitors at once overload the database, and the server query passes the 3 s limit of the `anon` role.

The logged error comes from the "newest 24" query, which has no OFFSET. OFFSET paging and the counts are the load that slows it down.

Reproduced locally: the old code under 12 staggered visitors produced the same Postgres error, `canceling statement due to statement timeout`. Production itself could not be inspected (Supabase connector: permission denied), so its plans, table size and applied migrations are inferred from the repository.

## What changed

- **Full feed in the browser, and `/api/onboarding/summary`:** pages are now ranges of the primary key, which already exists, and are sorted after download. No OFFSET, no count query. The total is the number of rows downloaded.
- **Failed read in the feed:** it was shown as "No active listings" (or "No matching items" with a filter). Now the feed stays in its existing "Searching..." state and retries after 5 s, 10 s, 20 s and so on, up to the normal 5 minutes.
- **Failed count on the locked home (paywall):** with a filter on, it said that no listings match. It now shows the neutral text.
- **Failed server count:** it is now logged. Before, it failed silently, so past count timeouts are missing from the Vercel logs.
- **`047_listings_feed_index.sql` (new, needs the owner):** one index that serves the two server queries. The code works with or without it.

## Numbers

Local Postgres 17, 41,000 live and 20,000 expired synthetic listings, 105 MB table. Buffers are 8 kB pages.

| Query (role anon) | Before | After |
|---|---|---|
| Newest 24, server | 13,478 buffers, 280 ms (cold) | with 047: 27 buffers, 0.3 ms |
| Exact count, server | 13,475 buffers, 68 ms | with 047: 475 buffers, 20 ms |
| One page of the full feed | 13,516 buffers plus disk sort, 102-123 ms | without 047: 887 buffers, 7.5 ms |

Old and new browser code through PostgREST, database limited to 2 CPUs and 1 GB:

| | Old code | New code | Old + 047 | New + 047 |
|---|---|---|---|---|
| One full load | 5.8 s, 44 requests | 1.0 s, 51 requests | 1.6 s | 1.0 s |
| 12 visitors, one every 0.3 s: failed full loads | 10 of 12 | 0 | 0 | 0 |
| Same: failed server feed reads | 1 | 0 | 0 | 0 |
| Same: slowest server read | 10.0 s | 2.6 s | 3.5 s | 0.5 s |

- Each load scenario ran once, so treat the times as indicative. The one failed server read was a connection-pool timeout; the statement timeouts were in the Postgres log.
- Old and new code returned identical rows in identical order (all 41,000 compared).
- Without 047 the server still makes two full reads per visit. The slowest read was 2.6 s against a 3 s limit, so the code change alone lowers the risk but does not remove it.

## Tests

- Paging: completeness, order, clustered ids, a failed page. These replace the 4 tests of the removed OFFSET pager.
- Retry and back-off, the feed on failure and when really empty, and the locked count. The two display tests were checked to fail without the fix.
- `supabase/tests/047_listings_feed_index.check.sql`: passes with the index, fails without it.

## Needs the owner

1. Approve and run migration 047: https://supabase.com/dashboard/project/wnerhajyjjmrtsdmdpzu/sql/new
   It only adds an index (3.8 MB locally, built in 0.1 s). Writes to `listings` wait while it builds; reads do not.
2. Approve merging this branch, which deploys production.

## Follow-ups, not done

- **Before the paywall goes live (048):** 048 makes the view a security barrier, so Postgres cannot use the index order for "newest 24" and subscribers get a full read again (85-129 ms locally). The count and the paging stay fast. A likely fix is to ask for the last few days first and widen only if fewer than 24 rows come back.
- **Onboarding:** the STATE.md note about phones downloading 41k rows is out of date; onboarding already uses the cached `/api/onboarding/summary`. The home feed itself still downloads every listing to filter in the browser, which needs server-side filtering to change.
- **Error text:** a "could not load, retry" message in the feed would be clearer than "Searching...". It needs new copy in `messages/`, which was out of scope.
- **Favorites:** a failed read there still shows "No favorites yet", although `favorites.loadError` exists.
