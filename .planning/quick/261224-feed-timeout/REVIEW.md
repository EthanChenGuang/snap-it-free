# Review: exec/feed-timeout

**Verdict: merge.** No blocker and no high finding. Run migration 047 first, then merge; either order is safe.
Findings 1 to 3 deserve a follow-up soon. Finding 4 must be handled before the paywall goes live.

Reviewed: 75e49733f9f214debc7a7ff797da9edd362003f6 against main 2480b73a4d91f960337a49d77d59afced959cf4b.
Read-only: no product code changed, shared database not touched. Production's plans, table size, PostgREST row
limit and applied migrations were not inspected; everything below comes from the code and a throwaway local stack.

## Gates on the reviewed sha

| Gate | Result |
|---|---|
| `npm run lint` | pass |
| `npm test` | 948 passed, 0 failed, 150 files (main: 942 in 149; 4 removed, 10 added) |
| Placeholder build | pass |
| Scraper tests | 261 passed, 0 failed, 41 files |
| `supabase/tests/run-local.sh` as committed | **fails** at migration 044, also a problem on main (finding 7) |
| Same script with 044 replaced by 048 from `exec/migration-replay` | 49 migrations applied; checks 042, 047 and 048 pass |

## Findings

### 1. Medium: when reads keep failing, "Searching..." never ends
`components/listings/FeedHomeClient.tsx:174-185`, `lib/listings/useListingsPoll.ts:67-72`

- **Trigger:** the phone is offline, or the full read fails every time. With no server rows the skeleton stays for
  ever. With a filter on, the label pulses for ever. With server rows and no filter, the feed shows 24 cards under
  the full total and scrolling stops there without explanation.
- **Judgement:** acceptable for this release. The old text ("No active listings") was false, and this state
  recovers by itself. It is not acceptable as the final state.
- **Fix:** expose `failedLoads` from the hook. After about 3 failures (35 s plus request time) show "could not
  load" with a retry button. This needs copy in en, it and zh.

### 2. Medium: one failed page throws away the whole download, and each retry starts from zero
`lib/listings/feed-window.ts:73-90`, `lib/listings/useListingsPoll.ts:67-72`

- **Trigger:** one page of about 49 fails. Reproduced by failing request 20 with a 500: 20.6 MB had been received
  and was all discarded. If 5% of pages fail independently, only about 8% of full loads succeed.
- **Why it matters more now:** the old code also discarded everything, but waited 5 minutes. The new code tries
  again after 5, 10, 20, 40 and 80 s, so a phone can download most of the feed several times.
- **Not a retry storm:** a full load reads about 42,000 buffers against about 354,000 before, so six complete
  attempts still cost less than one old load. If the first page fails, the attempt stops after one request.
- **Fix:** retry the failed page once or twice, with a short delay, before giving up on the load.

### 3. Medium: retry and poll can run two full loads at once; no jitter
`lib/listings/useListingsPoll.ts:39-52, 67-83`

- **Trigger:** slow failures. In a simulated hour where each load fails after 25 s, loads started at 0, 30, 65,
  110, 175, 280, 300 s and so on, with 2 running at once, so up to 12 requests in flight from one phone. After
  the back-off reaches 5 minutes, the retry and the poll still both fire, about 1.5 times the normal poll rate.
- **Also:** delays are fixed, so visitors who failed together retry together. There is no pause for a hidden tab.
- **Fix:** skip `refresh` while one is in flight (a ref), and add random jitter to the delay. Optionally skip
  while `document.hidden`.

### 4. Medium, go-live only: with the paywall gate on, the first page is a full read again
`lib/listings/feed-window.ts:64`

- **Trigger:** gate view (044, renumbered 048) applied and an active subscriber loads the feed. The first request
  has no id bound, so Postgres reads and sorts all live rows: 9,068 buffers and 60 ms, against 1,451 and about
  5 ms without the gate. `SUMMARY.md` says paging stays fast; that holds for the later pages (about 850), not this one.
- **Same cause:** "newest 24" (9,271 buffers, 57 ms) and similar listings (9,065 buffers) cannot use 047 behind
  the gate. The live count can.
- **Fix:** before go-live, give the first request an upper id bound and widen it if few rows return; read "newest
  24" from the last few days first.

### 5. Low: two behaviours have no test that can fail
`lib/listings/feed-window.test.ts:50`, `lib/listings/useListingsPoll.test.ts`

- Comparing timestamps as `Date` instead of text passes every test. The fixture ties microseconds to the day, so no
  two rows differ only below a millisecond. Give two rows the same millisecond.
- Removing the 5 minute cap on the back-off passes every test.

### 6. Low: inaccurate comment
`lib/listings/feed-window.ts:117-118` says PostgREST returns microseconds. It drops trailing zeros and returned five
different shapes locally. Text comparison is still right, because `+` sorts before `.` and before digits.

### 7. Low, already on main: the committed check runner cannot reach the 047 check
`supabase/tests/run-local.sh` stops at 044, which needs `appeal_score` from 045. Merging `exec/migration-replay`
fixes it. A trial merge of the two branches has no conflicts.

### 8. Low: `if not exists` hides a broken index
`supabase/migrations/047_listings_feed_index.sql:7`

If someone first tries `CONCURRENTLY` and it fails, an invalid index with this name remains and 047 then reports
success without building anything (reproduced). The verification query below detects it.

## What I tried to break and could not

- **Id type:** every listing id is a random v4 uuid (`gen_random_uuid()` in 002, `randomUUID()` for user posts; the
  scraper never sets an id). Uneven ids only cost extra requests, because a full slice is read further.
- **Same rows, same order:** old and new code through PostgREST returned 41,000 identical rows in identical order,
  with mixed timestamp precision. 43 requests before, 49 now, at most 6 at once in both. The old poll sent one more
  count on top.
- **Rows changing during the read:** with rows added and expired continuously, the new code missed 0 of the rows
  that stayed live. The old code missed 623 (one run each).
- **Range edges:** bounds are "greater than" and "up to", so neighbouring slices share no row and leave no gap.
- **Lookback:** computed once per load, same 180 days.
- **Empty and small feeds:** one request.
- **A failed page:** never shown as a complete feed.
- **503 responses:** the Supabase client itself retries these 3 times over 7 s. It did so before this change too.
- **Consumers, by reading:** the onboarding summary still gets newest-first rows. Favorites and similar listings
  code is unchanged. `MapExplorer` and `ListPageClient` ignore `hasLoaded`, but no page renders them. Paid mode still uses the
  user's session. The total shown is now the number of rows loaded, so it always matches the list.
- **Replaced pager tests:** completeness, order, concurrency, short feed and failure are covered. Undoing overflow
  paging, error handling, tie-break, back-off or the locked count fix each made a test fail. The stale-count tests
  have nothing left to test.

Not measured: memory and time on a real phone. The download is the same size as before (45.9 MB of uncompressed
JSON with this synthetic data) and is now sorted on the phone.

## Migration 047

| Query as `anon`, 41,000 live rows | Without 047 | With 047 |
|---|---|---|
| Newest 24 | 8,241 buffers, 60 ms | 8 buffers, 0.1 ms |
| Live count | 8,238 buffers, 35 ms | 475 buffers, 8 ms |
| Similar listings, no zone | 8,238 buffers, 54 ms | 4 buffers, under 0.1 ms |

- **Match:** Postgres uses it for the real view, including the view's status, expiry and location conditions.
- **Blocking:** it built in 41 ms on 60,000 rows and 85 ms on 260,000 rows (406 MB), all in memory. Production will
  be slower with a cold cache, but seconds at most is a reasonable expectation. Reads continue; writes wait.
- **The real risk is the queue:** if another transaction holds the table, the build waits, and every scraper write
  waits behind it. The limits below stop that: the build gives up after 2 s waiting or 6 s in total, inside the 8 s
  limit of the API role in the Supabase image.
- **Not concurrently:** `CREATE INDEX CONCURRENTLY` fails inside a transaction (confirmed), and a failure can leave
  a broken index. The build is too short to justify that.

### SQL for the owner to approve

Run at https://supabase.com/dashboard/project/wnerhajyjjmrtsdmdpzu/sql/new, preferably while no scrape is running.
Tested as one message, twice in a row, inside an outer transaction, and against a blocked table.

```sql
begin;
set local lock_timeout = '2s';
set local statement_timeout = '6s';
create index if not exists listings_feed_idx
  on public.listings (posted_at desc, id desc)
  include (status, source, expires_at, zone, city, lat, lng, owner_user_id)
  where status in ('active', 'claimed');
commit;
```

If it reports a timeout, nothing was changed: run `rollback;` and try again later.

### Verification

Expect one row with `indisvalid` and `indisready` both true. No row means it was not created.

```sql
select c.relname, i.indisvalid, i.indisready, pg_size_pretty(pg_relation_size(c.oid)) as size, pg_get_indexdef(c.oid) as definition
from pg_index i join pg_class c on c.oid = i.indexrelid
where i.indexrelid = to_regclass('public.listings_feed_idx');
```

### Rollback

```sql
begin;
set local lock_timeout = '2s';
drop index if exists public.listings_feed_idx;
commit;
```

## Release order

1. **Index first.** It is safe with the current production code: it only adds an index and already speeds up the two server queries.
2. **Then the code.** It is also safe without the index: full-feed pages use the primary key. The two server
   queries would still read all live rows, so the timeout risk would be lower but not gone.

## The 044 interaction

The problem is real and only matters at go-live, because the gate view is applied together with the paywall flag.
It costs speed, not correctness. It is slightly wider than `SUMMARY.md` says (finding 4). 047 itself works before or
after the renumbered 048.
