# Alerts backlog: summary (2026-12-25)

Branch `exec/alerts-backlog`, base `956aa3f8cc0dd0471580c20a9deb831336b91c2b`. No migration, no new strings. The existing list of matches is shown in Settings again.

## Causes

| Fault | Evidence | Fix |
|---|---|---|
| 50 events a run, once a day, about 120 new a day | `BATCH_LIMIT`; old code locally: 106 calls for 50 events, 1150 of 1200 left | One run takes everything pending |
| Keywords were compared with the Italian title only, while the app suggests keywords in the person's language (`自行车、沙发`, `bike, sofa`) | The new matcher tests fail on the old code | Original title, or the title the person sees in their language (as in the feed search). Never a translation they do not see |
| Accents had to be identical (`como` did not find `Comò`) | same | Both sides without accents |
| Without migration 040, saving an alert with a keyword and "all cities" failed | PostgREST: `PGRST204 Could not find the 'city' column`; the fallback only ran when a city was chosen | The fallback runs whenever the column is missing |

Not faults: the city kept in the keyword (`@city:venice@...`), zone values (the same enum in both tables), upper and lower case.

The orchestrator read the three real alerts: Latin letters, five Italian title hits ever for one of them, none for the others.
So the empty `alert_matches` has an ordinary explanation, next to these faults.
Listings that were not translated (daily cap, failed translation) can still only be found in Italian.

## How a run works now

1. Read the alerts (`select *`, one request with or without the city column) and the languages of their owners.
2. Read pending events with their listings, 1000 at a time, oldest first. No new page after 40 s; the route may run 60 s.
3. Store matches, then mark events as processed. Listings that are no longer available give no match.
4. Matches posted within 48 hours lead to one push per person: the usual text for one, for several the newest title with the existing `settings.matches.badgeLabel` ("3 new matches"). Older ones are stored without a push.
5. Quiet hours and devices are read first, the events are marked next (only if still pending), the pushes go last.

A failed read or write leaves its events pending. The one remaining gap: a process that dies between the last mark and the sending loses those pushes (the matches are stored). The other order would send twice. Closing it fully needs a "pushed at" column.

## Measurements

Local `supabase/postgres` 17 with all migrations and PostgREST 13, once with and once without 040; 1200 pending events over ten days; 40 ms added per call; pushes to a local HTTPS server (`measure.ts`).

| | Old code | New code |
|---|---|---|
| Events handled in a run | 50 | 1200 |
| Database calls | 106 | 19 |
| Time | 0.6 s | 1.3 s |
| Read | 12 kB | 490 kB |
| Pushes | 1 | 3 (one per person, 111 matches) |

- A run with nothing pending: 3 calls.
- Killed at 8 points (before calls 2 to 19) with the final code, then repeated: always 1200 processed, 111 matches, one push per person.
- Two runs at the same moment, three times on the final code: no event was taken twice, and the next run finished the rest
  (98 to 200 events). Each run sends at most one push per person, so in one of the three a person got one from each run,
  about different listings.

To repeat: `KEEP_DB=1 supabase/tests/run-local.sh`, PostgREST on it with a local JWT secret, a self-signed certificate for `localhost`, then `tsx measure.ts <rest port> <db port> seed|run|kill:<n>|twice` with `LOCAL_JWT`, `TLS_KEY` and `NODE_EXTRA_CA_CERTS`.

## Schedule

`0 7 * * *` and `0 19 * * *` UTC. Vercel Hobby allows 100 jobs, each once a day, and starts them anywhere within the hour.

| Run | Rome, winter | Rome, summer | After the scraper finishes (05:15, 18:35) |
|---|---|---|---|
| Morning | 08:00-08:59 | 09:00-09:59 | 1 h 45 to 2 h 44 |
| Evening | 20:00-20:59 | 21:00-21:59 | 25 min to 1 h 24 |

From posting to push: best about 25 minutes, worst about 14 h 45. If a scraper run ends after the job, its items wait for the next job, up to about 13 h more. Someone whose own quiet hours cover both runs still gets no push.

## A better way (described, not built)

Vercel's new Schedules can run on Hobby every 15 minutes and call the same path with the same `CRON_SECRET`. A run with nothing pending costs 3 calls. Events would then have to wait during quiet hours, because the morning scraper run ends at about 06:15 in Rome. The documentation pages read do not state a price, so that needs checking first.
`docs/DEPLOY-RUNBOOK.md` §7 also describes an external job every 10 minutes. The growing backlog says it no longer runs.

## Migration 040

Not needed. It adds an empty `city` column, an index, and allows alerts with only a city. Tried on local rows: nothing in them changes, and cities kept in the keyword still work. It would save the failed first request when alerts are listed or created.

## Matches in Settings

- `MatchesSection` stands before the place of `ZonesSection`, for a signed-in person with at least one unread match. Nobody else sees a change.
- It shows the title in the person's language, the place of the listing, the keyword and the city or zone asked for. The `@city:` prefix is decoded on the server.
- Rule for unavailable listings: the list and the badge count only listings the person can open (`listings!inner` under row level security). Such a match stays stored, unseen. A listing found by several alerts counts once.
- Opening an entry lowers the badge at once and marks the match read. A push for one listing opens `/listing/<id>#match`, which does the same; the part after `#` never reaches the server. A push for several opens `/settings#matches`.
- Matches are loaded in the browser through `/api/`, which the service worker never stores.
- With migration 048, a person without a subscription cannot read listings, so they see neither list nor badge.

Browser check (`settings-check.mjs`): 28 checks passed at 390 px in zh, en and it, including the shared browser and editing a city alert (the push device is a stand-in). Production build, real API routes, local database without 040, 048 and 049; only signing in is a stand-in. Screenshots beside this file.

## After the review (`REVIEW.md` on `review/alerts-backlog`)

| # | Result |
|---|---|
| 1 | A failed read of quiet hours ends the run before anything is marked; the matched events stay pending. The same now holds for the subscription read under the paywall |
| 2 | `lib/auth/sign-out.ts` is the only way to sign out (guarded by a test). It removes this browser's device first, for at most 3 s, and signs out in any case. After signing in, a device in this browser that is not the person's own is dropped; turning push on always takes a new address. A dropped address stops working at the push service, so the service role is not needed; the old row goes at the next 404 or 410 |
| 3 | People are read in groups of 150 (`lib/supabase/select-for-users.ts`), alerts in pages of 1000 |
| 4 | A listing without a public place (rule of `listings_public`) gives no match |
| 5 | Without 040, editing a city alert keeps its city |
| 6 | Devices that answer 404 are removed, like 410 |
| 7 | A keyword without a letter or digit finds nothing |
| 8 | Test with 1100 matching events; it fails when the offset is undone |
| 9 | Left, see below |

## Open

- `lib/features/settings.ts` has `notifications` and `pushManagement` set to `false`, in every environment. Nobody can see, change, pause or delete their alerts, turn push on or off, or set quiet hours in Settings. The only way left to create an alert or turn on push is the onboarding step, when onboarding is on.
- A broad alert can be cleared from the badge only one listing at a time (review finding 9). "Mark all as read" needs a design first.
- Signing out now removes push from that browser. After signing in again it has to be turned on again, and with `notifications: false` Settings offers no way to do so.
- Signing out in Settings ends the session on all devices, but removes the push device only from the browser in use.
