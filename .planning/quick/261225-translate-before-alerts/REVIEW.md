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

# Recheck (2026-12-25)

Head: `874cf8ca23e67e5d8a92f520de599e0b00680276`. Range: from `f2f006419258b11572cc3e0246faf7501f684e2a`.

**Verdict: approved. Nothing blocks the release.** F1, F2, F3 and F6 are fixed, F5 for listings that keep failing. F4 and the double payment of overlapping runs are noted as known limits.
The sections above describe the older head.

## What was asked

| Point | Result |
|---|---|
| F1 cases | NUL and half an emoji are removed: 40 of 40 translated in the first run, asked once. A value refused by a database constraint: 39 of 40 translated, the bad one asked once a run and left alone after 3 |
| Waiting after a 429 | Cannot delay matching. With 12 s left in step 1: always 429 ended after 6.1 s, every second request 429 after 6.1 s, a `Retry-After` in the past after 2.1 s. No wait starts that would end less than 5 s before the limit. One 429 in 60: all 60 translated |
| Old live rows | Not counted. 50 listings with "All translation providers failed", `pending`, attempts 1 to 148: all 50 translated, rows gone. An old row with attempts 90 starts again at 1 with its first real failure |
| `title_zh` rule | Ordinary translations pass. See R2 for names |
| Admin retry and rescue | Both use the same cleaned and checked answer and handle a refusal as before (retry: error and queue row; rescue: listing stays, untranslated). Checked by code, existing tests and the shared function; the routes were not called with a login |
| Worker without a key | Starts with only `scraper/node_modules`, does not touch the database for translation |

## New findings, none blocks

### R1. Low: the second provider can be blamed without being asked
`lib/admin/translation-batch.ts:119` and `:342`

`begin` does not look at the deadline when no pause is running. If the first provider hangs until the limit of the step, the second one is then "asked" with no time left.
No request leaves, but it counts as `network`. Seen with 12 listings and two keys: 8 times `gemini network`, 0 requests to Gemini, and Gemini dropped for the rest of the run,
so the catch-up has no second provider. The version before had a check here. Needs two keys and a hanging first provider. Matching is not delayed and the next run starts afresh.
Fix: at the start of `begin`, return false when less than `MIN_REQUEST_MS` is left. Add a test with two providers.

### R2. Low: some names are refused
`lib/admin/translate.ts:179`

Refused: `Nintendo Switch` and `LEGO` without a description; `CD Vasco Rossi` as `Vasco Rossi CD`; `PS4` when the English title is `PS4 console`.
Each costs up to 3 paid tries, then the listing keeps its Italian title, also for English readers. Alerts lose little, since they also search the original title.
A milder rule: accept a `title_zh` without Chinese when all its words are in the original title and the description was translated.

### R3. Note
- A title with HTML or a link next to Chinese text still passes. It is shown as plain text.
- If the worker ever gets a key, its waits after a 429 have no overall limit, because it sets no deadline.

## Gates on 874cf8c

| Gate | Result |
|---|---|
| lint, build | ok |
| `npm test` | 1927 passed in 206 files, 0 failed, 0 skipped |
| scraper | 282 passed in 42 files, 0 failed, 0 skipped |
| `verify.sh` | ok, 500 translated, counter 500 |
| own cases | the 20 from before and 9 new ones; no event lost or matched twice, cap kept, no post sent, no key or text in logs |
| new rules broken one at a time | 8 of 8 caught by a test, among them the old-rows rule and the `ugc` filter of the events query |
| CI | 6 of 6 green, `db-checks` included |

Not tested: real providers (so also how often the title rule refuses real answers), the hosted database, Vercel's 300 s limit, real pushes, a full crawl, admin routes with a login. No paid call, no hosted data.

Still to check before the release: `translation_provider` and Vercel's `OPENROUTER_FALLBACK_MODEL`, see "Second commit".
