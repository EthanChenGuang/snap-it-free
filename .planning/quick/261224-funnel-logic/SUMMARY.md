# SUMMARY: onboarding report and marketing consent, logic only

Built 2026-12-24 on `exec/funnel-logic`, from `main` at `ac375b0d0b1ee1ce8714fcfb3853e098d105cdbf`.
Plan: `PLAN.md` on `plan/onboarding-funnel` at `f74898ecd06e8e5f5bae672b47d414593b44517f`, parts D and E without anything visible.

**State: built, used by no page.** Migration 049 is not applied to the shared database. The wording is a draft.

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
| App tests | 1358 in 174 files before, **1433 in 177 files** after, all pass |
| Lint, placeholder build | Pass |
| `supabase/tests/run-local.sh` | 54 migrations replayed, all checks pass |
| `.planning/quick/261224-funnel-logic/db-gate.sh` | 4 of 4 pass, 13 s. The real code and route handlers against local Postgres and PostgREST, without 049 and with it. Only sign-in and the draft switch are replaced |
| Guards broken on purpose | 25 of 25 made the tests fail |

The gate shows: without 049 every call answers as in the table above; previews and draft wording leave zero rows; the report equals the SQL sums over 3,318 rows although the database returned 500 at a time.

## Differences from the plan

1. **A yes is not recorded while the wording is a draft**, even after 049 is applied. Withdrawing works. Approval means changing `MARKETING_CONSENT_IS_DRAFT` and the version name.
2. `{ "stored": false }` also carries a `reason`.
3. The jump check compares starts of both modes and all versions together. Otherwise the first day of a new version or of the paywall would count as a jump.
4. The route test is in `lib/marketing/`, because `vitest.config.ts` does not run tests in `app/api/user/`.
5. The plan has a reload at `account` overstating exits there. `main` has since fixed most of it (`261224-onboarding-resume/SUMMARY.md`), so the page should state the remaining limit from that file.

## Decisions for the orchestrator before the page is built

- **The jump rule leaves out the first days after launch.** Days without rows count as 0, so the median stays 0 until 8 of the 14 days before have data. Until then, every day with 50 or more starts is left out, and with it its share of the 400 runs. Built as the plan says; `daysWithStartsBefore` lets the page explain it, and the owner can include the days. Suggestion: judge jumps only once 8 earlier days have data.
- **The 400-run target covers only the 7 or 28 days shown**, while the plan allows up to 8 weeks. Past 28 days it reads too low.
- **Small "went on" counts can still be worked out.** The plan hides "went on" when "left" is 1 to 9, but not the reverse: 100 reached and 95 left shows that 5 went on. Hiding "left" there would hide the number the report exists for.

## For the screens task

- The report page must show the limits of PLAN 4.6. The logic returns no text.
- **The service worker keeps answers of all `/api/` GET requests for a day** and replays them when the network fails or takes over 10 s, despite `no-store`. On a shared device that can be another account's consent. It already applies to the existing user routes; exclude this one in `app/sw.ts` before a screen reads it.
- The onboarding box and its `shoumanwu_marketing_optin` key are untouched.

## Not tested

- The hosted Supabase project, and a real signed-in session: sign-in is replaced in all tests.
- The wording: no owner approval, no lawyer, no native reader.
- If the lawyer wants proof kept after account deletion, 049 and possibly `consent.ts` change.
