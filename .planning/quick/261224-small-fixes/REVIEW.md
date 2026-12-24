# Review: small fixes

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
