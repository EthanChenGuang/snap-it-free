# Home feed: recovery when reads fail (2026-12-24)

Branch `exec/feed-retry`, from 75e49733f9f214debc7a7ff797da9edd362003f6 (`exec/feed-timeout`). Not merged, no PR.
Follows `REVIEW.md` on `review/feed-timeout`, findings 1, 2, 3, 5 and 6. Finding 4 and migration 047 are untouched.
Updated after the review of this branch (26731e497d30798d4022f393e2da31febdd427a4); see "Second round".

## What changed

1. **Honest error.** After three failed loads with nothing to show, "Searching..." becomes a message with a retry button.
   Automatic retries continue behind it. Listings already on screen stay. The layout, icon and button are the existing
   empty state and `Button`; nothing new was designed.
2. **A failed page is retried** (`lib/listings/page-retry.ts`): up to twice, after about 0.6 s and 1.8 s (each 50-150%),
   with at most 10 retries per load. Refused requests (4xx, except 408 and 429) are not repeated. No new page starts
   while one is being retried, and when a page is lost for good the other requests of that load are cancelled.
3. **One load at a time** (`lib/listings/useListingsPoll.ts`): first load, retry, poll, events and button share one
   in-flight guard and one timer, and the next load is timed from the end of the last one. Retry delays are 5, 10, 20 s
   and so on up to 5 minutes, each 75-125%.
4. **Tests** for finding 5: timestamps that differ below a millisecond, and the back-off cap. Undoing either makes a test fail.
5. **Comment** on the timestamp format corrected (finding 6).

Copy (`feed.loadErrorTitle`, `feed.loadErrorDescription`, `feed.retry`):

| | Title | Description | Button |
|---|---|---|---|
| en | Couldn’t load the listings | We keep trying automatically. You can also retry now. | Retry |
| it | Impossibile caricare gli annunci | Continuiamo a riprovare in automatico. Puoi anche riprovare subito. | Riprova |
| zh | 暂时无法加载物品 | 我们会继续自动重试，你也可以立即重试。 | 重试 |

## Request counts

N is the number of pages in a clean load: 49 for 41,000 rows.

| | Before | After |
|---|---|---|
| Clean load | N = 49 | N = 49 |
| Worst case for one load | 4N = 196 | N + 10 = 59 |
| One page fails once (error 500) | 24, load lost, all downloaded again | 50, load complete |
| First page always fails, error 500 | 1 per load | 3 per load |
| First page always fails, error 503 or offline | 4 per load, 7 s | 3 per load, about 2 s |
| Loads in one hour if every load fails at once | about 30 | about 17, at most 22 |
| Requests in that hour, first page fails with 500 | about 30 | about 51, at most 66 |
| Requests in that hour, first page fails with 503 or offline | about 120 | about 51, at most 66 |
| One later page always fails with 500, per load (20th request, measured) | 23 | 26 (51 in the first version) |
| Requests in that hour, same case | about 690 | about 440 (850 in the first version) |
| Same case, but the last page is the bad one | about 1,470 | about 870, at most 1,120 |
| Requests in flight from one phone | 12 or more | 6 |

- 4N comes from supabase-js, which silently repeats 503 and network errors 3 times per request. That is now off for the
  feed, so the retries do not multiply.
- The cost: if every first page ends in a statement timeout, an hour makes about 51 requests instead of 30. They never overlap.
- The expensive case is one later page that always fails, because everything before it is downloaded and discarded each
  time. Pausing new pages during a retry limits it to what comes before the bad page. Going further means keeping finished
  pages between loads, which would mix rows of different ages; not done. Once the back-off reaches 5 minutes, the rate is
  that of the normal poll of a healthy feed (about 590 requests an hour).
- The hourly figures are calculated, for a visible page left alone. Events can add one load per 5 s at most, and only
  while the feed has never loaded. Each tap on the button can add one load.

## Decisions beyond the brief

- **Request time limit:** 45 s for the first page, 180 s for later ones, with no page retry after that. With an in-flight
  guard, one request that never answers would otherwise block every later load. The cost: a connection too slow for one
  page in that time never gets the full feed, and three stalled first pages show the error only after about 150 s.
- **Events:** the app had no focus or online handling. Coming back online or to the tab now brings a pending retry
  forward, never sooner than 5 s after the last failure. A hidden page skips its poll and catches up when visible.
- **Retry button:** it shows "Searching..." during that attempt and does not lengthen the back-off.
- **Shared code:** the locked paywall teaser uses the same download function, so it gets the page retry too. The
  onboarding summary route is unchanged.

## Evidence

Same rows, same order: old and new code returned byte-identical JSON for all 41,000 rows (same SHA-256), with timestamps
of mixed precision. A test with rows added and expired during a load with retries loses none of the rows that stay live.

Real Chromium, iPhone 13 size, zh, local production build with its service worker, local stand-in for the API:

| Scenario | Result |
|---|---|
| Offline at start (app opened from the service worker cache) | error after 21.1 and 23.1 s; retry shows searching, then the error again |
| Then online | listings after 1.9 and 1.4 s without a tap, one load of 50 requests |
| One page fails | feed complete on the first load, 50 requests, 41,000 counted |
| Every query times out after 3 s | error after 51.7 s, 9 requests, never 2 at once; the button recovers |
| Slow but working, 1.5 s per page | loads in 16.6 s, no error shown |
| First request never answers | given up at the limit, listings after 52.1 s |
| Retry with the keyboard while offline | focus waits on the status region, then returns to the button |
| Server rows on screen, browser reads fail | rows stay, no error |

Screenshots: `screens/error-zh-light.png`, `screens/error-zh-dark.png`. The stand-in is not Postgres or PostgREST. The
180 s limit, the slow connection and the token refresh are covered by unit tests only. Nothing ran on a real phone or
with a screen reader.

## Second round, by finding of the review

1. Limits raised to 45 s and 180 s. A test completes 41 pages of 500 KB at 300 kbit/s; it fails with the old limits.
2. New `client-queries.test.ts` runs the real supabase-js on a stubbed network. Removing the abort signal, the caller's
   signal, `.retry(false)`, the later limit, the status 0 retry or `role="status"` each made a test fail.
3. The limit now wins by itself, so it also holds when a session refresh never answers (tested with a hanging token).
4. An answer waiting while the phone had the page frozen is accepted: the last second of the limit is timed separately.
5. The status region is permanent and holds only the text, the icon name is hidden from screen readers, and focus returns
   to the button after a failed retry. The button size is unchanged (shared component).
6. Hourly table corrected above, and the expensive case roughly halved.
7. An error with a 2xx status (broken body) is retried.
8. The component tests no longer wait in real time: 0.3 s instead of 7.7 s.

## Gates

lint pass; 994 tests in 152 files, 0 failed (base 948 in 150); placeholder build pass; scraper 261 in 41 files, 0 failed.

## Deferred

- With some rows on screen and reads failing, a filtered feed keeps its small "Searching..." label, and an unfiltered one
  stops at 24 cards under the full total. A notice above the grid would be new design (Stitch first).
- The error uses the box icon of the empty state. A "no connection" icon would be a small design choice.
- Favorites still shows "No favorites yet" after a failed read.
- `SUMMARY.md` of 261224-feed-timeout lists the error text as open; this branch closes it.
