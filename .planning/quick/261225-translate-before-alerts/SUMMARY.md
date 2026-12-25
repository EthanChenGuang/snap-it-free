# Translate before alerts: summary (2026-12-25)

Branch `exec/translate-before-alerts`, base `d07d4914e362f08255ca9eab53628508da795cd4`. No migration, no new UI or strings, no paid call.

## What a run of `/api/cron/match-alerts` does now

| Step | Until (from the start) | Work |
|---|---|---|
| 1 | 120 s | Translate the listings of pending events, oldest event first |
| 2 | about 60 s more | Match and push, as before (own limit of 40 s before the last page) |
| 3 | 240 s | Translate the newest untranslated active listings posted in the last 14 days |

The route may run 300 s. No request to a provider outlives the limit of its step. Eight requests run at a time, each for at most 20 s.

## Decisions

| Question | Decision | Why |
|---|---|---|
| Who translates | The website, as proposed. The worker still can, with the same code, if it ever gets a key | No key in GitHub, and only the site knows when matching starts |
| Shared code | `lib/admin/translation-batch.ts` for both. The worker's own copy `scraper/src/translate/engine.ts` is gone | One set of rules for cap, fallback, queue and log |
| Provider order | The chosen one, then the other only if it fails | The admin page asks both at once and pays both; that is not needed here. The admin page itself is unchanged |
| When to stop | Wrong key, no credit or unknown model: that provider is not asked again in this run. 8 failures in a row, or 20 unusable answers in a row: the same. The database cannot be written: at once | At most a handful of requests is lost, not hundreds |
| Too many requests (429) | Wait as long as the provider asks (without a hint 5 s, then 10 s), then go on with half as many requests at a time. Give up on the third limit in a row, or when asked to wait more than 20 s. Never past the limit of the step | One short limit must not cost twelve hours |
| Daily counter | Written only if nobody changed it since it was read; taken in blocks of 20, unused slots are returned | Scraper, site and admin rescue no longer overwrite each other. A killed process loses at most 20 slots of that day |
| What counts | A listing for which a provider may have charged (answer, timeout, broken connection). A refused request does not count | The 39 of today would now be 0 |
| Cap in the morning | The catch-up leaves 150 slots free before 12:00 UTC | New listings of the evening come first |
| Untranslated listing | If someone matches the original title, they get their push now and the event is done. If nobody does, the event stays pending for up to 24 h after it was created, then it is closed | Waiting costs nobody anything, and no event is pushed twice. 24 h leaves the match young enough for a push (48 h rule) |
| Translation switched off | No translation, no waiting | It will not come |
| Queue rows | A listing that failed itself gets a row (`Not translated: ...`), not one per outage: no row for a missing key, no credit or a limit. Later runs take these listings last and never twice in one run. After 3 failed runs they are left alone. A failure while the provider worked for nobody else does not count, unless the answer was unusable | Bad listings cannot block the others, and an outage gives nothing up |
| Unusable answers (also on the admin page) | Empty title; a text longer than 3 times the original plus 100 characters; a Chinese title without a Chinese character, unless the title is a name (next row). NUL and half emoji are removed; if the database still refuses the values, that counts for this listing only | Such a listing looked translated and was never found, or stopped the run |
| When a title may stay without Chinese | The model left it unchanged in Chinese and in English, and translated the description into Chinese. Without a description: the title has a digit and no word in lower case only (`iPhone 8`) | A name refused by mistake costs little: 3 tries, and the app shows the original title anyway |

Known limit: while translation is failing, a listing that one person matches in Italian is closed for the others who search in Chinese.
Avoiding it without double pushes needs a "pushed at" column.

## Privacy

People's own posts (`source = 'ugc'`) are left out in both queries and once more right before sending; tests cover all three.
The text sent is what the privacy page names (title, description, category) and the receivers are the two it names. No change needed.

## Existing queue rows (13777, "All translation providers failed")

I did not touch them. They have no function any more: the catch-up does not read their count, and a translated listing loses its row.
Proposal, a database write that needs the owner's approval:
`delete from public.translation_queue where last_error = 'All translation providers failed';`
Until then the admin page shows a number that is too high, and its "translate all" button would work through these rows without looking at the cap.

## Expected cost

At USD 0.00008 a listing (figure from the brief, `qwen/qwen3-30b-a3b-instruct-2507`):

| | Listings a day | USD a day |
|---|---|---|
| New listings | about 125 | 0.01 |
| First days, at the cap | 500 | 0.04 |

The 1548 waiting listings take about 4 days (500 a day less the new ones), more if the model is slow.

The model no longer depends on a setting: `qwen/qwen3-30b-a3b-instruct-2507` is the default in the code, and `OPENROUTER_FALLBACK_MODEL` still overrides it.
The old default `google/gemini-2.5-flash` was missing from OpenRouter's public model list on 2026-12-25, so check that Vercel does not still name it:
requests to OpenRouter would then most likely fail, and Gemini would do the work if its key is there.

If Gemini does the work and `gemini-flash-latest` is Gemini 3.8 Flash (likely, Google's page does not say), 400 input and 500 output tokens cost about
USD 0.002, or about USD 1 a day at the cap. Thinking tokens come on top, and the price doubles on 2027-01-01.

### What the usage log shows

| Case | Cost in the log |
|---|---|
| OpenRouter | What OpenRouter says it charged (`usage.cost`, in credits, taken as US dollars) |
| Gemini | The price of the model that answered (`modelVersion`, not the alias), thinking tokens included |
| No known price | An estimate at the rates of a Pro model (2 and 12 USD per million tokens), so rather too high, and ` (price unknown)` after the model name. The run line counts these as `unpriced` |

The column `cost_usd` may not be empty, so "unknown" stands in the model name; no migration needed. Rows written before keep their old numbers.
Prices were read on 2026-12-25 from https://openrouter.ai/api/v1/models and https://ai.google.dev/gemini-api/docs/pricing.

## How to see after the release whether the key works

The first run after the release is at 07:00 to 07:59 or 19:00 to 19:59 UTC.

1. Database, read-only, any time after a run:
   ```sql
   select date_trunc('hour', created_at) as hour, source, provider, model, count(*), sum(cost_usd)
   from translation_usage_log where created_at > now() - interval '1 day' group by 1, 2, 3, 4 order by 1;
   ```
   Rows in the hour of the run = the key works. `ingest` is step 1, `backfill` is step 3. No rows although listings are waiting = it does not.
   ```sql
   select count(*) from listing_events e join listings l on l.id = e.listing_id
   where e.status = 'pending' and l.source <> 'ugc' and l.title_zh is null;
   ```
   Right after a good run this is about 0.
2. The reason: log line `[translate] {...}` of `/api/cron/match-alerts` in the Vercel runtime logs
   (https://vercel.com/chenguangregis-gmailcoms-projects/zerodollar/logs). It is an error line if something failed. Look soon after the run; Hobby keeps logs only briefly.
   The answer of the route holds the same under `translation`.

   | In the line | Meaning |
   |---|---|
   | `"keys":[]` | No key on Vercel |
   | `"openrouter key_rejected"` / `"gemini key_rejected"` | Wrong or expired key |
   | `no_credit`, `rate_limited` | No credit, or quota reached |
   | `model_unavailable` | The provider does not know the model, for example an old name in `OPENROUTER_FALLBACK_MODEL` |
   | `"translated"` above 0 | Works |
   | `"stopped":"cap"` or `"time"` | Normal end; the next run goes on |
   | `"enabled":null` | The settings could not be read |

3. Without waiting for a run: "retry" for one listing on https://zero.laoxiang.app/admin/translation uses the same keys, costs one translation and shows the error text.

The admin billing page already shows translations and cost per day from the same log. There was no fitting place for the reason, so none was added.

## Checks

- `verify.sh <postgrest binary>` runs the real route and the real worker step on a local Postgres 16 with PostgREST 13 and a stubbed provider (small schema in `verify.sql`):
  60 new and 1500 untranslated listings. Without credit: 8 requests, counter 0, 59 events wait, the one Italian match goes through.
  Then with the worker translating 100 others at the same moment: 59 matches for 电脑, 500 requests = counter = usage log = cap, no post sent. A third run adds no match.
- Not tested: real providers, real speed of the model, the hosted database.
- The new tests fail on the old code: the worker without a key wrote 5 rows and counted 5 for 5 listings; parallel counting lost counts; no event waited.

## Open

- A listing whose text the seller changes keeps its old translation, because the worker has no key and the row is not empty. This was so before.
- The cap counts listings, not requests. If the chosen provider gives an unusable answer or times out and the other one is asked, both may charge: at most twice the cap.
  Paid but unusable answers are missing in the usage log, because every row there counts as a translated listing on the billing page.
- Two overlapping runs translate, and pay for, the same listings twice. Cap, matches and pushes stay right.
- The admin retry does not count under the cap (unchanged).
- `scripts/backfill-translation-usage-log.ts --force` deletes all rows with source `backfill`, which now includes the real costs of step 3. Do not run it with `--force`.

## After the review (`REVIEW.md` on `review/translate-before-alerts`)

| Finding | Result |
|---|---|
| F1 | Fixed, both ways. On the local PostgREST NUL gives `22P05` and half an emoji `PGRST102`; both are recognised |
| F2 | Fixed, see "Too many requests" |
| F3 | Fixed, see "Unusable answers" |
| F4 | Noted under Open |
| F5 | Fixed for failing listings, see "Queue rows". Overlapping runs: noted under Open |
| F6 | Tests added for both queries |

I broke ten of the new rules one at a time; a test failed each time.
