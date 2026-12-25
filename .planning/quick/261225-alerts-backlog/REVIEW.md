# Alerts backlog: review (2026-12-25)

**Verdict: pass with small edits.** Fix finding 1 before the release. Nothing else blocks it.

- Reviewed: `3761cd8f092d30e9f5b091b735000d8ef262c4aa` (`exec/alerts-backlog`), against `main` `956aa3f8cc0dd0471580c20a9deb831336b91c2b`. Both checked on the remote.
- No product code was changed.

## Findings

| # | Severity | Before release? | Where | In short |
|---|---|---|---|---|
| 1 | medium | **yes** | `lib/user/notification-prefs.ts:68`, used at `lib/alerts/process-events.ts:79` | Quiet hours that cannot be read count as "no quiet hours" |
| 2 | medium | no, existed before | `components/settings/AccountHeaderSection.tsx:62`, `016_auth_alerts_push.sql` | Signing out keeps the device registered for that person |
| 3 | medium, later | no, 3 alerts today | `lib/user/locale.ts:73`, `lib/notifications/web-push.ts:95`, `lib/user/notification-prefs.ts:66` | Several hundred people with alerts stop every run |
| 4 | low | no | `lib/alerts/process-events.ts:153`, `app/api/alerts/matches/route.ts` | A listing without a place is matched and pushed, but its page is a 404 |
| 5 | low | no, existed before | `lib/alerts/db.ts:151` | Without 040, editing the keyword of a city alert loses the city |
| 6 | low | no, existed before | `lib/notifications/web-push.ts:68` | Devices that answer 404 are never removed |
| 7 | low | no | `lib/alerts/matcher.ts:17` | A keyword of only an accent matches everything |
| 8 | low | no | `lib/alerts/process-events.test.ts` | Paging past unmarked events has no test |
| 9 | low | no | `components/settings/MatchesSection.tsx` | A broad alert can only be cleared one listing at a time |

### 1. Quiet hours that cannot be read (fix first)

`loadUserQuietHours` returns an empty map on an error, and the job reads that as "nobody has quiet hours". Reproduced: a person with quiet hours all day, one matching listing, only the `user_notification_prefs` request fails. The push was sent.
The comment on `pushMatches` says that a failed read leaves the events for the next run. That holds for devices, not for this read. The old code had the same fallback, but the new design relies on the rule.
It needs a failed request and a person whose quiet hours cover the run, so it is rare. The fix is one line: `if (error) throw new Error(error.message);`. The job is the only caller. The events then stay pending, as for the devices. Add the case beside "leaves the matched events pending when the devices cannot be read".

### 2. Shared device

Subscriptions are unique per person and device, and signing out does not remove the row. If A signs out and B signs in on the same browser and turns push on, both rows hold the same address, and A's matches appear on B's screen. Read in the code, not reproduced in a browser.
Not caused by this branch, but the job now sends far more often than before. Suggested: call `unsubscribePush()` before signing out, and remove other people's rows for the same address on subscribing (needs the service role).

### 3. Ids of all alert owners in one address

The job puts the ids of all alert owners in the address of the `profiles` request, and a failure there now ends the run. Locally 400 people worked (15,672 characters) and 500 failed (19,572) with `fetch failed`; every event stayed pending, and every later run would fail the same way. The hosted gateway may have a lower limit; that was not tested.
Suggested: read in groups of 150, as `markProcessed` does. The three functions can share one helper. The open point about more than 1000 alerts can be solved at the same time.

### 4. Listing without a place

`listings_public` leaves out listings that have no zone and no city with coordinates. The job and the list read `listings`, which has no such rule. Reproduced: a keyword alert matched such a listing, the list showed 3 entries and 2 could be opened. A push for it leads to a 404. The badge can still be cleared, because the tap marks the match read.
How many such listings production has is unknown. Suggested: treat them as not available at line 153. That needs no query change, since the fields are already read.

### 5. Editing a city alert without 040

`insertAlert` puts the city in the keyword, `updateAlertRow` drops it. Reproduced without 040: `letto` + Padova, keyword changed to `letto matrimoniale`, city is now empty, so the alert covers all of Italy. With 040 it is correct. Pausing an alert is safe. The editing screen is switched off (`SETTINGS_FEATURES.pushManagement`), so nobody reaches this now; fix it before that screen returns, with `encodeAlertKeyword` as in `insertAlert`.

### 6. Devices that answer 404

Only 410 removes a device. Push services also use 404 for a subscription that no longer exists. Reproduced: the row stays and is tried again in every run. Suggested: treat 404 like 410.

### 7. Keyword of only an accent

`fold` turns `U+0301` into an empty text and `´` into a space, so such a keyword matches every title, or every title with a space. Suggested: no match when the keyword is not empty but its folded, trimmed form is.

### 8. Missing test

Replacing `.range(unmarked, ...)` with `.range(0, ...)` leaves all tests green. With more than 1000 matching events that change would stop the run after the first page. The code is right (2,500 events, all matching, worked against the real database). Suggested: a test with more than 1000 matching events.

### 9. Clearing a broad alert

An alert for a whole city can produce many matches from the first run. The list shows 20 and each has to be opened. The count can always be cleared, and falls as listings end, but slowly. A "mark all as read" needs a design first.

## What was checked and is right

**The job**
- A failure was injected at 20 points (before a request, and after the database had done the work), then the job was repeated: always 330 of 330 events processed, 690 matches, at most one push per person and run.
- 2,500 events with two broad alerts: one run, 28 calls, 2,700 matches, 2 pushes. The limit of 1000 rows was active.
- An alert deleted during the run makes the page of matches fail. The events stay pending and the next run finishes them.
- Two runs at once: no event taken twice, nothing left over. One person got one push from each run, as SUMMARY.md says.
- Deleted, hidden and expired listings: no match, no push, queue empty.
- If the answer to the last marking request is lost, that push is not sent. The match stays visible in Settings. This is the right choice against double pushes.
- Time: 40 s for reading, 60 s for the route, 300 s allowed on Hobby. Requests to the database have no time limit of their own; if one hangs, the platform ends the run and the next one repeats it.
- Route: refused without the secret, with a wrong one, and with only the scheduler's User-Agent when a secret is set.

**Matching**: 1,391 keywords cut from 17 difficult titles that matched with the old rule still match. A translation the person does not see never matches. Zones, `@city:` and an unknown city code behave correctly.

**Matches and badge**: with row level security a person reads only their own matches, cannot mark those of others, and does not see hidden listings. Anonymous visitors read nothing. The settings page holds nothing personal, and `/api/` is never stored by the service worker.

**`vercel.json`**: valid. Vercel documents several jobs on one path with different schedules, 100 jobs per project, and once a day per expression on Hobby (https://vercel.com/docs/cron-jobs/manage-cron-jobs, https://vercel.com/docs/cron-jobs/usage-and-pricing). Vercel does not retry a failed run and may run one twice; the job handles both.

**Alerts with and without 040**: saving with a keyword only, a city only, and both works in both databases, and so does listing. Editing: finding 5.

## Would the tests fail without the changes?

Yes: 26 of 72 alert tests fail with the old code. Many of those fail because the test set-up fits only the new job, so single changes were also undone one at a time:

| Undone | Tests that fail |
|---|---|
| 48-hour rule | 1 |
| quiet hours | 1 |
| only pending events are marked | 1 |
| only events this run took are pushed | 2 |
| `!inner` in the list / in the count | 1 / 1 |
| saving without 040 | 1 |
| offset for unmarked events | **0** (finding 8) |
| filter for events already seen | 0 (a safeguard; no case found where it decides the result) |

## What was run

| Check | Result |
|---|---|
| `npm run lint` | clean |
| `npm test` | 1616 passed in 184 files |
| Build with placeholder values (local address on port 54399, which `settings-check.mjs` needs) | ok |
| `measure.ts`, database without 040, 048, 049 | 1200 events, 19 calls, 1.0 s, 111 matches, 3 pushes; killed before calls 6 and 15 and repeated: complete |
| `settings-check.mjs`, same kind of database | 23 passed |
| Own cases, without 040 and with 040 | failures are findings 1, 4, 5 (only without 040), 6 and 7 |

Databases: `supabase/postgres` 17.11 with the real migrations and PostgREST 13.0.4 with `max-rows` 1000, in Docker, removed afterwards.

## Not tested

- Anything hosted: production, Preview, the real gateway, the real cron call, real push services.
- The service worker's click on a push, and a shared device (finding 2), in a browser.
- The scraper tests: `scraper/` is unchanged.
- How the first run looks on the real pending events, including how many have no place.
