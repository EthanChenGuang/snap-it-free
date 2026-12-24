# Small fixes, 2026-12-24

Branch `exec/small-fixes`, base `c38376c32b98f25b216ae76b883d770306afd080` (`ci/merge-train-2`).
Six of the seven fixes are done, one commit each, plus one added later (8). Fix 6 changes nothing: GitHub cannot do what was asked.
No database was accessed, nothing was spent, and migration 050 is not applied to any hosted project.

## 1. Limits on the `ugc-photos` bucket (migration 050)

- **Wrong:** migration 007 creates the bucket without a type list or a size limit.
- **Changed:** `050_ugc_photos_bucket_limits.sql` allows `image/jpeg` only, up to 10 MiB. It can run again safely and has
  its rollback in a comment.
- **Why JPEG only:** the upload route accepts JPEG, PNG and WebP, but converts all of them to JPEG before storing.
- **Why 10 MiB and not the route's 5 MiB:** the converted file can be larger than the upload. With synthetic photos of 12
  to 48 megapixels it was up to 1.48 times as large (WebP, quality 60). A 5 MiB limit would refuse some photos that work today.
- **Known limit:** a photo close to 5 MiB that more than doubles is refused with an upload error. That takes a WebP of very
  low quality and very high resolution. The largest result for an accepted upload, measured in the review, was 7.2 MiB, and no realistic
  photo above 10 MiB was found, so the limit stays.
- **Other writers:** none. The upload route is the only code in the app, scraper and scripts that writes to storage.
  Account deletion only lists and removes files.
- **Evidence:** the check file failed without the migration and passed with it, on a local Postgres 16 that held only the
  bucket table. The full replay needs Docker, so it runs in `db-checks` on GitHub.

## 2. Scheduled routes

- **Wrong:** the two routes had separate copies of the authorization check, and the User-Agent fallback also applied when
  `CRON_SECRET` was configured.
- **Changed:** both use `lib/cron/authorize.ts`. With `CRON_SECRET`, only the matching bearer value is accepted, compared in
  constant time. Without it, the fallback works as before.
- **Daily jobs:** Vercel Cron sends the bearer value by itself when `CRON_SECRET` is set. Spaces around the saved value are
  ignored on both sides, so a value saved with a stray space still works.
- **Evidence:** 2 route tests failed before the change. `score-appeal` had no test and now has one. Not tried against a deployment.

## 3. Admin translation retry

- **Wrong:** the retry route translated any listing it was given, including listings posted by users.
- **Changed:** it reads the listing's source and refuses user posts with a message, before calling a provider or writing.
  Scraped listings in the same request are still translated.
- **Evidence:** 2 tests, by id and with "all pending", failed before the change. `vitest.config.ts` gained one line so that
  tests in `app/api/admin` run.

## 4. Scraper batch

- **Wrong:** the four normalizers throw when a listing fails the schema, and `persistBatch` did not catch it. One bad listing
  ended the run and dropped every listing after it.
- **Changed:** the listing is logged in `scrape_rejects` as `schema_invalid: <fields>`, counted as rejected, and the batch
  continues. Other errors, such as a failed database write, still stop the run.
- **Alert (after review):** schema failures are counted separately. If they are more than half of a run of at least 10
  listings, the run is recorded as failed with the usual alert, and the full refresh timer is not reset. Valid listings of
  that run stay saved. Smaller runs only record the rejects.
- **Missing title or photo address (after review):** rejects that listing, for all four sources.
- **Evidence for both:** 3 worker tests for the failed run and 8 batch tests for missing fields failed before the change.
- **Evidence:** 4 tests (three Subito cases, one Vinted) failed with the schema error before the change. A fifth test
  checks that a database error still stops the run.

## 5. Home feed error state

- **A, focus:** a retry refused at once found the button still animating out, so nothing returned the focus. It now also
  returns when the state goes back to "error". The existing path for slower failures stays, because there the button
  appears later.
- **B, text read twice:** the visible error text is hidden from screen readers, which read it in the status region. The
  Retry button stays available to them.
- **Evidence:** one test each, both failing before the change. The focus test uses the real exit animation. Not tested with
  a screen reader or a real browser.

## 6. Names of the skipped CI jobs: not changed

- **Confirmed:** the skipped pull request jobs show their unevaluated expression as a name.
- **Cause:** when a job's `if` is false, GitHub does not evaluate its `name` and shows it as written. A constant name is
  therefore the same whether the job runs or is skipped.
- **Conflict:** these jobs must be called `types`, `tests` and so on when they run for a fork. With a constant name, the
  skipped ones would carry those names too, and a skipped check counts as passed.
- **Alternative, not done:** move the five jobs into a reusable workflow. The skipped duplicates would become one clean
  entry, but fork checks would be called `fork / types` and so on, and would not satisfy the required names.

## 7. Unused components (commit `5b1b9c6`, can be dropped alone)

- **Finding:** no page, script or test imports the six components. The only test that touched them scans all map components.
- **Deleted:** `StreetDumpForm`, `StreetDumpPinMap`, `PinMap`, `MapHomeClient`, `MapExplorer`, `ListingMap`, and what only
  they used: `ListingFeed`, `ListingCard`, `ReservedBadge`, `ListingPopup`, `FloatingMapSearch`, `LocateMeButton`,
  `ZoneFilterChips`. 13 files, 1,122 lines.
- **Kept:** `filterByZone` and `filterMapListings`, which have their own tests, and the texts in `messages/`, which are out of scope.
- **Evidence:** an import graph from all pages, routes and scripts shows no newly unreachable file. Lint and build pass.

## 8. Listing photo addresses (added on request)

- **Changed:** `lib/listings/photo-hosts.ts` validates photo addresses. A new listing takes only photos uploaded to the
  poster's own folder, and the appeal score reads photos only from our storage and the marketplaces' image hosts. Other
  listings are counted as `skipped`, not `failed`.
- **Evidence:** route, score and validator tests, failing before the change where the behaviour is new.

## Gates

| Gate | Fixes 1 to 5 | With the deletion |
|---|---|---|
| `npm run lint` | pass | pass |
| `npm test` | 1143 passed, 164 files | 1140 passed, 164 files |
| Scraper tests | 266 passed, 41 files | 266 passed, 41 files |
| Placeholder build | not run separately | pass |

The table does not include fix 8, whose results were sent with its head. No test failed or was skipped. The three tests fewer are the map scan, which runs once per map component.

## Open points

- No page or script imports 19 more component files, among them `ListPageClient`, `Header`, `NavMenuDrawer`, `AlertsSection` and several
  `components/detail/` files. They are not connected to the six components, so they were left.
