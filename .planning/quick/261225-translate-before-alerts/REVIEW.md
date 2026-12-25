# Review: translate before alerts (2026-12-25)

Head reviewed: `f2f006419258b11572cc3e0246faf7501f684e2a` (both commits), against `main` `d07d4914e362f08255ca9eab53628508da795cd4`.

**Verdict: changes requested. One finding (F1) blocks the release; it is a small fix.**
Alerts, cap, privacy, route protection and the worker hold up. `db-checks` also has to be green first (see Gates).

## Findings

### F1. Important, blocks: one listing can stop translation for days
`lib/admin/translation-batch.ts:236` (`summary.stopped = 'database'`), `lib/admin/translate.ts:147` and `:170`

Any failed save ends the step, also when the cause is this one answer. Postgres refuses text with `\u0000` or half an emoji.
The listing gets no queue row, so it is never given up: every run asks for it again, pays again and stops there again.

Seen on local Postgres with PostgREST, 40 pending listings, the first with such an answer (same result for both kinds):

| Run | Step 1 translated | Step 3 translated | Events waiting after matching | Paid requests for the bad listing |
|---|---|---|---|---|
| 1 | 7, stopped `database` | 7, stopped `database` | 33 | 2 |
| 2 | 7, stopped `database` | 7 to 9, stopped `database` | 19 | 2 |
| 4 | 0, stopped `database` | 0, stopped `database` | 1 | 2 |

So a run translates about 14 listings, not hundreds. It lasts while the event is pending (about 24 h) and, in the catch-up, up to 14 days.
Events that are not reached in time close without a match in Chinese.

How it can happen: a seller's text asks for such a character, or the model repeats half an emoji. We send half an emoji ourselves
when the cut at 2000 characters goes through one (`translate.ts:147`, confirmed in the request body). How often a real model does this is not known.
`main` stops nothing in this case, it only fails that listing.

Fix: remove `\u0000` and lone surrogates from the answer (`toWellFormed()`) and do not cut inside a pair. Also treat a save refused because of
the data (SQLSTATE class 22 or 23, PostgREST `PGRST102`) as an unusable answer of that listing, and stop only for other errors. Add a test for each.

### F2. Medium, does not block: one 429 ends translation until the next run
`lib/admin/translation-batch.ts:30`, `:86`

A single "too many requests" drops the provider for the whole run. 60 listings, the 10th request answered 429: 15 translated, 45 left, the catch-up did nothing.
The next run is 12 hours later. With a Gemini key present the rest goes to Gemini, which costs far more. Suggest: a short wait and retry, drop after a few in a row.

### F3. Low: a "translation" that is not one is stored for good
`lib/admin/translate.ts:170`

An Italian `title_zh`, a title of 20,000 characters and a title with HTML and a link were all stored. The listing then counts as translated: the event closes and nothing tries again.
HTML is harmless (React escapes it, no raw HTML in the app). A very long title would make its push fail, and a seller could steer the text of a push.
Suggest a length limit for titles; a check for Chinese characters needs care with brand names.

### F4. Low: the cap counts listings, not requests
`lib/admin/translation-batch.ts:213`

If the first provider answers badly and the second is asked, both may charge: cap 5, 10 requests. The upper limit is 1000 requests a day, not 500.
Answers that were paid but unusable are not in the usage log, so the billing page shows too little.

### F5. Low: some failures repeat
- A listing that always times out is never given up (`:246` only counts unusable answers): one paid request per provider in each step that reaches it, for up to 14 days.
- Eight bad listings at the head of the queue drop the provider (`:86`). Three runs translated nothing, the fourth went on.
- Two overlapping runs pay twice for the same listings (60 listings, 120 requests). The cap still holds, and matches stay single.

### F6. Low: SUMMARY.md claims a test that is missing
It says tests cover the `ugc` filter in both queries. With both removed (`lib/listings/auto-translate.ts:93`, `:112`) all tests pass, because the last guard
(`translation-batch.ts`, `items.filter`) catches the posts. That guard is tested, so no post can leave.

## The seven questions

| Question | Result |
|---|---|
| 1. Alerts | No event lost, none matched twice. Killed in the middle: 60 of 60 events still pending, all matched by the next run. Two runs at once: 60 matches, 60 events processed once. Hanging provider: ended at its deadline (6.0 s of 6 s). Total failure: matching goes on, events wait 24 h, then close at the next run. Quiet hours and paging code are unchanged. Delays: F1, F2 |
| 2. Money | Six batches at once over a day change, cap 100: 100 requests, counter 100. A killed run left 24 slots counted for which no translation was logged (up to 8 of those requests were under way). See F1, F4, F5 |
| 3. Own posts | Never sent, also with a pending event. The privacy text names title, description, category, and both receivers, in all three languages |
| 4. Bad answers | Broken JSON, arrays, numbers and empty titles are refused. See F1, F3 |
| 5. Logs and route | An error text quoting key and title reached neither log nor response. 401 without the secret |
| 6. Worker | Starts in a copy with only `scraper/node_modules`, as in GitHub Actions, and went as far as its first database read. Without a key it does not touch the database for translation |
| 7. Tests | On `main`'s code 26 of the 53 tests that could load fail, and three test files cannot load. 15 of the 26 fail only because `main`'s result has no `waiting` field; the other 11 fail because the behaviour is missing. I then broke 10 single rules in the first commit: 9 were caught, the tenth is F6 |

## Second commit (default model and cost)

Correct. `qwen/qwen3-30b-a3b-instruct-2507` is on OpenRouter's public list at USD 0.10 and 0.30 per million tokens, as in the code; `google/gemini-2.5-flash` is not on it.
Its 8 new or changed tests fail on the first commit. I did not check the Gemini prices.
Before the release, check that `translation_provider` is `openrouter` and that Vercel's `OPENROUTER_FALLBACK_MODEL` is empty or names a served model.
Otherwise Gemini does the work, at about USD 1 a day at the cap by the author's estimate.

## Gates on f2f0064

| Gate | Result |
|---|---|
| lint, build | ok |
| `npm test` | 1900 passed in 206 files, 0 failed, 0 skipped |
| scraper | 282 passed in 42 files, 0 failed, 0 skipped |
| author's `verify.sh` (PostgREST 13.0.7) | ok, 500 translated, counter 500 |
| own cases | 20 scenarios with stubbed providers, local Postgres and PostgREST, run on both commits |
| CI | 5 of 6 checks green. **`db-checks` failed**: the registry refused the Postgres image ("Data limit exceeded"), so no migration ran. The branch changes no SQL, and the check was green on `bbe0e7b7710b1444c5511fcd213cc353fd6cf76f`. It needs a re-run |

## Not tested

Real providers and their speed, the hosted database, Vercel's 300 s limit, real pushes, a full crawl, the real migrations with this code (own cases use the author's small schema).
No paid call, no hosted data, no request to api.supabase.com.
