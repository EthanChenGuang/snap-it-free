# Review: small fixes

## Re-check

Re-checked `457d7952849f3bd2e2587417d7a329c69294e2fc`, only the changes since `a27773a1898070706981e3f7a2600d1369e58745`.

**Verdict: merge.** The findings below are resolved. Two low notes remain and can wait.

| Finding | State | Evidence |
|---|---|---|
| 1. Run with only invalid listings recorded as a success | Resolved | Worker tests with 50 of 50, 26 of 50 and 6 of 10 invalid listings end as `failed`, with one alert and without resetting the full refresh timer. With the previous product files they fail. |
| 2. Missing title or photo address stops the batch | Resolved | Both fields, for all four sources, now reject only that listing. The tests fail with the previous product files. |
| 3. Size limit of migration 050 | Accepted and documented | Only comments changed in the migration. |

**The limit** (more than half of a run of at least 10 listings) works as described: 25 of 50 and 9 of 9 stay a success.
The rejects of a smaller run are only recorded.

**After a failed run**, the valid listings stay saved. The next run time is not moved, so the source stays due and the next scheduler
tick (every 12 hours) tries again. A failed full run is followed by another full run until one succeeds. Other failed
validations already behave this way.

New notes:

1. **Low: a quiet incremental run can fail without a page change.** Rejected listings are not saved, so an incremental run reads them again
   while they are near the top of the page, whereas known valid listings are skipped and not counted. Seven lasting invalid listings and
   five new valid ones would give 7 of 12 and an alert at each run. Nothing is lost. From reading the code; how often it happens is unknown.
   If it does, count only rejects that are new since the last run.
2. **Low: wording in `SUMMARY.md`.** The 7.2 MiB result came from a 5.9 MiB file, which the route does not accept. The largest result
   from an accepted size was 7.1 MiB. The conclusion does not change.

| Gate on `457d7952849f3bd2e2587417d7a329c69294e2fc` | Result |
|---|---|
| `npm run lint` | pass |
| `npm test` | 1198 passed, 166 files, 0 failed |
| Scraper tests | 281 passed, 42 files, 0 failed |
| Placeholder build | pass |

## First review

Reviewed `a27773a1898070706981e3f7a2600d1369e58745` against `c38376c32b98f25b216ae76b883d770306afd080`, by a session that wrote none of it.

**Verdict: merge after finding 1 is fixed.** Findings 2 and 3 can wait.

## Findings

1. **Medium: a scraper run in which every listing fails the schema is now recorded as a success.**
   `scraper/src/shared/persist.ts:148` turns each schema error into a rejected listing, and `scraper/src/worker.ts` then finishes
   the run as `success` whatever the number of rejects. Before this branch the first such listing ended the run as `failed` and
   alerted the operator. The checks before saving only test that fields are filled, not that they are valid, so a changed photo
   address or date format could pass them. A batch of 50 listings with an invalid photo address returned
   `inserted 0, rejected 50` without an error. No alert reads the reject count, and a full run would also reset the full refresh timer.
   *Suggested fix:* count the schema rejects separately, and finish the run as `failed` with an alert when they are a large share of
   the batch (for example half). Add a test for it.
2. **Low: a missing field can still stop a batch.** Some normalizers read the title or photo address before the schema check, so an
   undefined value raises a `TypeError`, which is rethrown (title: Vinted and Facebook; photo address: Subito). The Subito HTTP
   extractor already drops listings without them. This is not new.
3. **Low: a strongly compressed WebP can grow more than the summary says.** A synthetic 27 megapixel photo grew 1.77 times at
   quality 30 and 2.9 times at quality 10. All results stayed below 10 MiB (largest 7.2 MiB), but a file close to 5 MiB at such
   a quality could pass the limit and would get an upload error. Ordinary phone photos are not expected to reach this.

## What was checked

| Question | Result |
|---|---|
| Posting with real photo addresses | Works. The upload route returns `<storage>/ugc-photos/<user id>/<uuid>.jpg`, built from the same setting the validator reads, and that form is accepted. The post form sends only addresses returned by the upload. Read and unit tested, not tried against real storage. |
| Scheduled jobs | They keep running with and without `CRON_SECRET`. With it, the scheduler sends the expected header, also for a value saved with spaces around it. Not tried on a deployment. |
| Migration 050 | The only upload path stores JPEG with type `image/jpeg`. Applied to a local Postgres 16 with the other migrations. See finding 3 for the size. |
| Photo hosts of existing listings | The public home page loaded 21,533 rows. All of their photo addresses are on `images.sbito.it`, which is accepted. The images it displayed answered 200 without a redirect. |
| Rejected listings | See finding 1. A database error still stops the run. |
| Deleted components | No import, dynamic import or script refers to any of the 13 files. Type check and build pass. |
| Focus and screen readers | The focus returns to Retry after a slow and after an immediate failure, and stays put when the user has moved on. The hidden block contains only text; Retry is outside it. Checked in jsdom, not with a screen reader. |
| Tests that cannot fail | None found among those tried. With the old product files, 11 app tests and 4 scraper tests fail. Removing only the new focus effect fails its test. |

## Gates on the reviewed commit

| Gate | Result |
|---|---|
| `npm run lint` | pass |
| `npm test` | 1198 passed, 166 files, 0 failed |
| Scraper tests | 266 passed, 41 files, 0 failed |
| Placeholder build | pass |

The `.check.sql` files were not run: the replay script needs Docker, which is not running here.
