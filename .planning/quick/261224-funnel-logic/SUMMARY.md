# SUMMARY: onboarding report and marketing consent logic, and the service worker's /api/ copies

Built 2026-12-24 on `exec/funnel-logic`, from `main` at `ac375b0d0b1ee1ce8714fcfb3853e098d105cdbf`.
Plan: `PLAN.md` on `plan/onboarding-funnel` at `f74898ecd06e8e5f5bae672b47d414593b44517f`, parts D and E without anything visible.

Second round the same day, after the orchestrator's decisions: jump check, target, and a fix for copies of personal answers.

**State:** the report and the consent route are used by no page; 049 is not applied to the shared database; the wording is a draft.
**The service worker change is live for every visitor once merged**, and has its own commit.

## What was built

- `lib/admin/onboarding-funnel.ts`: `loadFunnelReport({ now, days, mode, version?, includeDays? })` returns `ok` with the report, `forbidden`, `not_ready` (049 not applied) or `error`. It never throws. `buildFunnelReport` holds the arithmetic and needs no database. Counts from 1 to 9 leave the module as `few`, never as a number.
- `lib/marketing/consent-text.ts`: the draft wording, its version `draft-1` and a hash per language. A test fails when a text changes and its hash does not.
- `lib/marketing/consent.ts` and `app/api/user/marketing-consent/route.ts`.
- `lib/supabase/rest-error.ts`: one added function that recognises a table or function that does not exist.

| Request | Answer |
|---|---|
| GET or PUT, signed out | 401 |
| GET | 200 `{ available: true, granted }` |
| GET without 049 | 200 `{ available: false, granted: false }` |
| GET, read failed | 503 `{ error }`, never a "no" |
| PUT recorded, or already the current choice | 200 `{ stored: true, granted }` |
| PUT, bad body | 400 `{ error }` |
| PUT outside production | 200 `{ stored: false, reason: "not_production" }` |
| PUT without 049, a yes to draft wording, or a failed write | 503 `{ stored: false, reason: "not_ready" / "draft_wording" / "failed" }` |
| PUT, more than 10 yes a day | 429 `{ stored: false, reason: "limited" }` |

A caller must check `stored`, not only the HTTP status.

## Evidence

| Check | Result |
|---|---|
| App tests | 1358 in 174 files before, **1453 in 178 files** after, all pass |
| Lint, placeholder build | Pass. Do not run them at the same moment: the build rewrites `.next/types` while lint reads it |
| `supabase/tests/run-local.sh` | 54 migrations replayed, all checks pass |
| `.planning/quick/261224-funnel-logic/db-gate.sh` | 4 of 4 pass, 13 s. The real code and route handlers against local Postgres and PostgREST, without 049 and with it. Only sign-in and the draft switch are replaced |
| Guards broken on purpose | 25 of 25 in the first round and 15 of 15 in the second made the tests fail |
| `sw-check.mjs`, builds of `main` and of this branch in Chromium with the service worker | 11 of 11 pass, 32 s |

The gate shows: without 049 every call answers as in the table above; previews and draft wording leave zero rows; the report equals the SQL sums over 5,530 rows although the database returned 500 at a time.

## Differences from the plan

1. **A yes is not recorded while the wording is a draft**, even after 049 is applied. Withdrawing works. Approval means changing `MARKETING_CONSENT_IS_DRAFT` and the version name.
2. `{ "stored": false }` also carries a `reason`.
3. The jump check compares starts of both modes and all versions together. Otherwise the first day of a new version or of the paywall would count as a jump.
4. The route test is in `lib/marketing/`, because `vitest.config.ts` does not run tests in `app/api/user/`.
5. The plan has a reload at `account` overstating exits there. `main` has since fixed most of it (`261224-onboarding-resume/SUMMARY.md`), so the page should state the remaining limit from that file.

## Decided after the first round

- **Jumps are judged only when 8 of the 14 days before have starts.** `jumpCheck` says whether the last day could be judged and lists the days that could not. The daily cap applies from the first day. A flood below the cap in the first days is therefore not caught.
- **The 400-run target** counts the current flow version in the report's mode over the last 56 days, whatever days are shown. It returns the day counting started, the number reached and whether 56 full days have passed. `flaggedDays` covers the same 56 days, so the owner can see and include every day left out of the target.
- **Known limit, accepted (for the lawyer's question 1):** small "went on" counts can be worked out. The report hides "went on" when "left" is 1 to 9, but not the reverse: 100 reached and 95 left shows that 5 went on.

## Copies of personal answers on the device

The service worker kept the last 16 `/api/` GET answers for a day, despite `no-store`, and replayed them when the network failed or took over 10 s. In the check, person B on the same device got answers of person A from 14 routes.

`lib/pwa/api-cache.ts` now lists the public routes that may be stored. Any other `/api/` address is never stored or replayed, so a new route is safe until someone lists it. A test fails when a listed route looks at who is asking. Old copies, and the list of addresses kept beside them, are deleted when the new worker takes over, without reopening the app.

| GET route | Kind |
|---|---|
| `/api/onboarding/summary` | **Public**, may be stored |
| `/api/geo/reverse` | **Public**, may be stored. Its address contains the coordinates of the chosen place, which stay on the device for up to a day |
| `/api/alerts`, `/api/alerts/matches`, `/api/alerts/matches/unread-count` | Personal |
| `/api/favorites` | Personal |
| `/api/messages/conversations`, `/api/messages/conversations/[id]/messages` | Personal |
| `/api/subscription`, `/api/stripe/checkout/return` | Personal |
| `/api/user/delete`, `/api/user/marketing-consent`, `/api/user/notification-prefs` | Personal |
| `/api/admin/cleanup`, `config`, `config/proxy`, `jobs/[id]`, `operators`, `platform-usage`, `quota-usage`, `runs/[id]`, `sources`, `sources/[slug]`, `translation/cost`, `translation/pending-count` | Personal, operators only |
| `/api/cron/match-alerts`, `/api/cron/score-appeal` | Neither: scheduled jobs with a secret. Not stored |

**What changes for a visitor without a network** (measured; online the pages are the same):

| Page | Before | Now |
|---|---|---|
| Favourites, signed in | The saved list | **Stays on "Refreshing…"** with no message. By the code, no retry starts when the network returns; opening the page again helps |
| Messages | The last conversations | "Could not load messages. Try again." with a button |
| Settings, bottom bar | Last unread number | No number |

On a network slower than 10 s, these wait for the real answer instead of showing the old one. The same screens already appeared before whenever no copy existed.

The favourites page does not handle a failed request (`fetchFavoriteIds` in `FavoritesPageClient.tsx`). It is not changed here. The likely fix is the fallback to the ids in localStorage that it already uses for error answers, but those ids can also belong to the previous person on the device, so it needs a decision.

**Not covered by this fix, read in the code:** the service worker also stores pages for a day, among them `/post/manage`, `/messages/[id]` and `/admin`, which the server fills with personal data, and for an hour the browser's direct reads from Supabase, which can include the account's email.

## For the screens task

- The report page must show the limits of PLAN 4.6. The logic returns no text.
- The onboarding box and its `shoumanwu_marketing_optin` key are untouched.

## Not tested

- The hosted Supabase project, and a real signed-in session: sign-in is replaced in all tests.
- The service worker in Safari, Firefox and on real phones, an open conversation offline, and the admin pages offline.
- The wording: no owner approval, no lawyer, no native reader.
- If the lawyer wants proof kept after account deletion, 049 and possibly `consent.ts` change.
