# Review: exec/feed-retry

## Re-check of fca9cd7163d808cc9975bb1c77c6558f2e625eba

**Verdict: merge.** All three medium findings are resolved. Three low findings remain, none of which needs to hold the merge.
Only the changes since 34f3e70b0826b61bb3d3982166e579d1477e6dad were checked. The first review follows below, unchanged.

| Gate on the new head | Result |
|---|---|
| `npm run lint` | pass |
| `npm test` | 992 passed, 0 failed, 152 files |
| Placeholder build | pass |
| Scraper tests | not repeated, nothing in `scraper/` changed |

### The eight findings

| # | Status | Evidence |
|---|---|---|
| 1. Slow connections | resolved | At 300 kbit/s the feed now completes in about 10 min (time compressed 10 times), like the base. Limits are 45 s and 180 s |
| 2. Untested protections | resolved | See the removed guards below |
| 3. Hanging sign-in refresh | resolved | Real client, expired session, token request never answered: ends after 1,014 ms with a 1 s limit. Before: still pending after 15 s |
| 4. Late answer discarded | resolved | With the event loop blocked past the limit, the waiting answer is accepted |
| 5. Accessibility | partly | Icon name hidden, status region permanent, button outside it. Focus works except in A below. The button is still 36 px high, stated in `SUMMARY.md` |
| 6. Expensive case | resolved | One later page always failing: 27 requests and 10.6 MB per load, before 50 and 19.3 MB. The table is corrected |
| 7. Broken 200 answer | resolved | Retried, 3 requests in total, covered by a test |
| 8. Real-time waits in tests | resolved | The 800 ms waits are gone. The exit animation is now mocked, which hides A below |

**Removed guards.** I made 12 changes, one at a time, and the four test files (50 tests) failed each time: abort signal,
caller's signal, `.retry(false)`, 60 s for later pages, first-page limit for later pages, retry of 2xx errors, the limit
winning by itself, the pause for new pages, the separate last second, `role="status"`, parking the focus, and the check that focus is not stolen.

### New code, checked for new problems

- **Same rows, same order:** same SHA-256 as the base for 41,000 rows, 48 requests, at most 6 at once.
- **Pause while a page is retried:** no stall found. A retry never waits for another retry, and at most 10 are allowed per
  load. On a normal connection (250 ms per answer, one run each):

| Requests that fail | First version | New head |
|---|---|---|
| none | 6.0 s | 5.8 s |
| one | 5.5 s | 6.3 s |
| 2% | 6.3 s | 7.1 s |
| 5% | 6.6 s | 7.9 s |
| 10% | 6.7 s | 8.2 s |

  If the retried request itself hangs, no new page starts for up to 180 s and the load then fails. The first version
  failed in that case too.
- **Last second of the limit:** the total stays 45 s and 180 s. If the freeze begins within that last second, a waiting
  answer can still be lost. That costs one load and recovers by itself.
- **Late answer:** it is accepted only before the limit has ended the request, so a cancelled load cannot deliver rows.
- **Focus without pressing Retry:** in Chromium the focus stayed on the language button when the error appeared. After a
  successful retry, the next Tab goes to the first listing.

### Remaining findings

**A. Low: focus is not returned when a retry fails at once.** `components/listings/FeedHomeClient.tsx:86-89`

- **Trigger:** the retry is refused immediately (401 in Chromium), before the 0.28 s exit animation ends. The same button
  stays mounted, so its ref does not run again and focus stays on the invisible status region. The next Tab still moves on.
- **Offline and 5xx are not affected:** page retries make them take at least 1.2 s. In that case the focus did return.
- **Fix:** restore the focus in an effect when the view state becomes `error`, not in the button's ref.

**B. Low: a screen reader finds the error text twice.** `components/listings/FeedHomeClient.tsx:230-232`

- **Trigger:** moving through the page. The hidden status region and the visible notice contain the same two sentences
  (confirmed in Chromium's accessibility tree).
- **Fix:** put `aria-hidden` on the visible text, not on the button.

**C. Low, known: the Retry button is 36 px high.** It is a shared component, so changing it is a design decision.

### Still not verified

Real phones, screen readers, and the real compressed page size in production. The 24 cards under the full total when
reads fail remain deferred, as described in `SUMMARY.md`.

---

## First review, of 34f3e70b0826b61bb3d3982166e579d1477e6dad

**Verdict: merge after fixes.** No blocker and no high finding. Fix finding 1 before merging: it is a change of two
constants. Add the tests of finding 2 in the same commit. The rest can follow; finding 3 must be done before the paywall goes live.

Reviewed: 34f3e70b0826b61bb3d3982166e579d1477e6dad against 75e49733f9f214debc7a7ff797da9edd362003f6.
Read-only: no product code changed, no database accessed, no spend. Measurements use a local stand-in for the API with
41,000 synthetic rows, about 1.7 MB per page, 0.5 MB with gzip. Real page sizes, and whether production compresses
responses, were not checked. Nothing ran on a real phone.

## Gates on the reviewed sha

| Gate | Result |
|---|---|
| `npm run lint` | pass |
| `npm test` | 973 passed, 0 failed, 151 files |
| Placeholder build | pass |
| Scraper tests | 261 passed, 0 failed, 41 files |
| The four changed test files, 3 more runs in parallel | 41 passed each time |

## Findings

### 1. Medium, fix before merge: people on a slow connection lose the full feed
`lib/listings/page-retry.ts:11`

- **Trigger:** six later pages share the connection, so each has 60 s to arrive at a sixth of the speed. If one is late,
  the whole load is discarded, there is no page retry, and the next load starts from zero. The base had no limit.
- **Measured** with the real client code, time compressed 10 times (limits divided by 10, bandwidth multiplied by 10):

| Connection | Base | This branch |
|---|---|---|
| 300 kbit/s, gzip | complete, about 10 min | fails after about 76 s, every time |
| 400 kbit/s, gzip | not run | fails after about 71 s |
| 500 kbit/s, gzip | not run | complete, about 6 min |
| 1,000 kbit/s, no compression | complete, about 10 min | fails after about 75 s |
| 1,800 kbit/s, no compression | not run | complete, about 5.5 min |

- **Threshold:** about 0.8 kbit/s per KB of page as sent. Pages of 250 KB need about 200 kbit/s. Listing photos use the
  same connection, so the real threshold is higher.
- **Judgement:** yes, this makes some people worse off. They go from a slow full feed to never getting it, while each
  attempt downloads about 3 MB again. With server rows on screen they see 24 cards under the full total and no error.
- **Fix:** `{ first: 45_000, later: 180_000 }`. With these values the 300 kbit/s case completes with the same rows. The
  limit only has to end a dead request, so a long one is fine. The cost: three stalled first pages show the error after
  about 150 s, not 105 s. Better later: limit the time without new data, not the total time.

### 2. Medium: nothing tests that the feed uses the new protections
`lib/listings/client-queries.ts:35-36`

There is no test file for `client-queries.ts`; the hook and component tests replace it with a mock. I removed code and
ran the listing and onboarding tests (231). All still passed after each of these changes:

| Change | What would break |
|---|---|
| Remove `.abortSignal(pageSignal)` | the time limit stops working, so one dead request blocks every later load |
| Remove `.retry(false)` | hidden retries return, up to 4 times the requests |
| Do not pass the caller's `signal` | requests continue after leaving the page |
| Give later pages the 30 s limit | finding 1 becomes twice as bad |
| Do not retry status 0 | a lost connection fails the whole load |
| Remove `role="status"` from the error | the error is no longer a status region |

- **Fix:** test `fetchActiveListingsClient` with a stubbed `fetch`: one 503 gives exactly 3 requests, a request that never
  answers rejects at the limit, and an abort cancels the requests. Add one case each for the later limit and status 0.

### 3. Medium, go-live only: the time limit does not cover the sign-in refresh
`lib/listings/page-retry.ts:72`

- **Trigger:** paywall on, session expired, and the token request gets no answer. The Supabase client refreshes the session
  before it sends the page request, and that step ignores the abort signal. Reproduced: with a limit of 1 s, the page was
  still pending after 15 s. A dead listings request did stop at 1 s.
- **Effect:** the in-flight guard stays set until the browser drops the token request. The poll, the events and the retry
  button all join that load, so "Searching..." can stay with no error. The feed today uses the session-free client and is not affected.
- **Fix:** let the limit win by itself: `Promise.race` between the request and the abort.

### 4. Low: a page that arrived is discarded if its timer fired first
`lib/listings/page-retry.ts:73`

- **Trigger:** the phone freezes the page past the limit while an answer is waiting. On waking, the overdue timer runs
  first. Reproduced by blocking the event loop: a complete answer was reported as "no answer from the listings API".
- **Effect:** one lost load, then recovery after about 5 s.
- **Fix:** return the page if it has no error, even when `timedOut` is set.

### 5. Low: accessibility of the error state
`components/listings/FeedHomeClient.tsx:231-238`

- **Focus:** pressing Retry removes the button. Focus falls to the page body and stays there when the error returns
  (checked in Chromium with the keyboard). Keep the button mounted and mark it busy, or move focus back.
- **Icon text:** the status contains "inventory_2" as readable text. Add `aria-hidden` to the icon. The empty state had this already.
- **Announcement:** the status region is inserted together with its text, which screen readers may not announce. The button
  is also inside it. Keep a permanent status region for the text and put the button outside. Not tested with a screen reader.
- **Size:** the button is 68 by 36 px. That passes the WCAG minimum of 24 px but is below Apple's 44 px. Use `h-11`.

### 6. Low: the hourly request table leaves out the most expensive case
`lib/listings/page-retry.ts:39-54`, `SUMMARY.md` "Request counts"

- **Trigger:** the first page works and one later page always fails. The other five workers continue during the retries, so
  the load fetched 50 requests and 20.6 MB (gzip) before it was discarded. The base stops at the first error.
- **Scale:** at about 17 loads an hour, that is about 850 requests per phone, not 51 (calculated). It never exceeds 6 at once.
- **Fix:** correct the table. Optionally start no new pages while a retry is waiting, or keep finished pages for the next load.

### 7. Low: a 200 answer that is not valid JSON is not retried
`lib/listings/page-retry.ts:19`

- **Trigger:** a proxy or gateway returns a broken body with status 200. The client reports an error with status 200, which
  counts as "refused". The whole load is lost and retried after 5 s. From reading the code, not reproduced.
- **Fix:** treat an error with a 2xx status as worth retrying.

### 8. Low: the component tests wait in real time
`components/listings/FeedHomeClient.test.tsx:77-82`

`settle()` waits 800 real milliseconds for exit animations, so the file takes 7.8 s. It did not fail in 4 runs, but a busy
machine could exceed 800 ms. Wait for the expected text with `vi.waitFor` or switch animations off in the test.

## Copy

True, short and natural in all three languages, and consistent with the words already used in the feed ("listings",
"annunci", "物品"). Optional: "We're still trying. You can also retry now." reads a little more naturally in English.

## What I tried to break and could not

- **Same rows, same order:** old and new code returned identical data for 41,000 rows with mixed timestamp precision
  (same SHA-256), with 48 requests each and at most 6 at once.
- **One failed page:** the base lost the load; this branch completed it with 49 requests and identical data.
- **Client retries:** `.retry(false)` applies to that one request only. With every answer a 503, the feed sent 3 requests
  and the favorites query still sent 4, as before.
- **Two loads at once:** one scheduler, one timer, one guard. Unmount, remount and a changed interval abort the old load and
  start clean. A hidden page lets its timer pass, and becoming visible starts the overdue load.
- **Events arriving together:** each one replaces the same timer, so they cause one load.
- **Many phones recovering:** page retries (50-150%) and load retries (75-125%) are spread out. `online` starts a due load
  without jitter, but each phone gets that event at its own time.
- **Partial data, totals, filters:** a lost page rejects the whole load. The total is the number of rows loaded. Filters are
  applied to the current rows at display time, so they cannot be stale after recovery.
- **Error although listings exist:** it needs an empty screen, three failures and no full load yet. With a filter that
  matches none of the 24 server rows it appears too, which is correct.
- **Other screens:** favorites and the onboarding summary do not use the new code. No page renders the map and list
  components that share the hook. The locked teaser behaves as before on failure, but finding 1 applies to it, and it
  passes no abort signal, so its load continues after leaving. That was already so.
- **Real browser:** with every query failing, the error appeared after 23 s, and Retry brought the feed back.

## Open points

- With server rows on screen and reads failing, the unfiltered feed still stops at 24 cards under the full total.
  `SUMMARY.md` defers this because it needs design. It is the most likely way for people to meet a failure.
- Check the real compressed page size once. It decides how many people finding 1 affects.
