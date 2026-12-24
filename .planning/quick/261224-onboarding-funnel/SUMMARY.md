# SUMMARY: onboarding funnel, parts A and B

Built 2026-12-24 on branch `exec/onboarding-funnel`. The plan is `PLAN.md` on `plan/onboarding-funnel` at `f74898ecd06e8e5f5bae672b47d414593b44517f`.
Base: merge `3dd88b09e8a735a05a03d20bb38e0326cec1bd2a` of `3841fcadddeab04b6d2992b30518e4a6198764fa` and `3d56ea9a0f5f324377b67dd949c4a70353a09f54`. The only conflict was `.planning/ROADMAP.md`: it keeps the Phase 5 section and the renumbered migration 048.

Revised the same day after the review `68722a337efb44d1ce1f993f17d0489f34cf3c96`; see "Changes after the review".

**State: built and switched off.** Migration 049 has not been applied anywhere except throwaway local databases and the CI runner. The flag is not set in Vercel.

## What was built

**A. Database**
- `supabase/migrations/049_onboarding_funnel_and_marketing_consent.sql`: the approved draft, plus one transaction with a 3 s lock timeout and closed sequence rights.
- Its check, `supabase/tests/049_….check.sql`: the draft check, with additions. The service role cannot update, delete or truncate either table; withdrawing consent works after the daily limit on granting; the counter table has exactly its six columns; row-level security, `search_path`, lock timeouts, sequence rights, the advisory lock, the 16-move limit and the language list are all asserted; applying 049 while `auth.users` is in use gives up, leaves nothing behind and works when repeated.

**B. Counting**
- `lib/analytics/onboarding-funnel.ts`: steps, end values, version, the "furthest step" logic and the sender.
- `lib/analytics/onboarding-funnel-opt-out.ts`: `readFunnelOptOut()` returns true, false, or null when storage is unreadable. `writeFunnelOptOut(optOut)` returns false when the choice could not be saved. **Part F uses these two for its switch.**
- `app/api/onboarding/funnel/route.ts`: writes only when `VERCEL_ENV` is `production`, the flag is on and onboarding runs in this build.
- `OnboardingFlow.tsx`, `PaywallScreen.tsx`, `gate.ts` (`resume_step`) and a documented empty line in `.env.example`.
- `scripts/verify-onboarding-funnel.mjs`: the database gate and the browser check in one command.

## Evidence

| Check | Result |
|---|---|
| App tests | 1028 in 155 files before, **1140 in 159 files** after, all pass |
| Scraper tests | 261 in 41 files, before and after |
| `npm run lint` | Pass |
| Production build | Pass, six variants inside the gate |
| `supabase/tests/run-local.sh` | 50 migrations replayed; checks 042, 048 and 049 pass. Check 049 failed before the migration file existed |
| `scripts/verify-onboarding-funnel.mjs --baseline 3dd88b09e8a735a05a03d20bb38e0326cec1bd2a` | **41 of 41 pass** on `d46bb618b37d7e58dc46732ac7edf6e8f43285fa`; the only later commit edits this file |

What the gate shows, with real builds, Chromium, Postgres and PostgREST, all local:
- **Previews write nothing.** With `VERCEL_ENV=preview`, and with it unset, the browser sent its counts and the route answered 204. There were zero rows and zero database calls.
- **Production counts correctly.** Three tabs closed at different steps (Chinese at `how` and `account`, Italian at `trust`) and one finished visit gave exactly the expected rows. In the paid build, closing the paywall gave `paywall_closed`.
- **Route and database agree.** All 441 pairs of names were posted in each mode. The route wrote exactly the moves the database accepts: 83 free and 95 paid, 178 together as in the plan.
- **Requests carry no identity.** No cookie, although the browser held one for the site; no referrer; only version, mode and moves in the body.
- **Nothing is sent** after an opt-out, with Global Privacy Control, or with `?onboarding=1`.
- **Flag off behaves as before.** No counting request. Compared with the base commit: same requests (link prefetches by number only), browser storage and page content, on all 12 free steps and on the paid flow including its emailed link. React's generated element ids are ignored in that comparison, because they count renders.
- **A silent database** delays only the background request, which gets 204 after 2 s with one log line that does not contain the body.

## Deviations from the plan

1. **Unsent moves are also sent when the flow is taken off the page** without the page being hidden, for example by browser Back inside the app. Otherwise that run would be lost.
2. **An opt-out during a run stops that run for good**, even if counting is switched on again. Resuming would leave moves out of a step without the moves into it.
3. **Nothing is counted when neither onboarding nor the paywall is enabled.** The plan did not cover this; such a build has no valid mode.
4. **`resume_step=paywall` is added to the emailed link only for a visitor who may be counted**: not with the flag off, on a Preview, with `?onboarding=1`, after an opt-out or with a privacy signal.
5. **`run-local.sh` accepts `KEEP_DB=1`**, so the gate can reuse its replayed database. Without it, the script works as before.
6. The random-run test uses 20,000 runs per mode, not 200,000, to keep the unit tests quick.

## Known limits, in addition to PLAN 4.6

- **A reload of the resume address stops the count for that visit** (review finding 1). If someone comes back from Google and reloads before continuing, they appear to leave at `account`. **This overstates exits at `account`:** each 1% of the runs reaching `account` that reload and then continue adds 1 percentage point. How often it happens is unknown and the counters cannot show it. Part D must say this next to the `account` figure; step G8 should test whether a phone that reloads a background tab triggers it. The other choice counted people twice, which hid real exits there.
- A reload or Back on the plain address still starts a new run, as PLAN 4.6 says.
- **A leftover saved `account` can still count `account` to `alerts` twice.** It needs someone to press Google, stay on or return to the same page, sign in with the code, reach `alerts` and reload. Clearing the saved state would fix it, but would also send flag-off visitors back to the first step after a reload at `alerts`, so it stays.
- A visitor who goes from `alerts` back to `account` and then signs in with Google resumes at `account`, so `account` to `alerts` counts twice. Avoiding this would need device storage.
- Not tested: Safari, Firefox, WeChat and real phones (step G8), and hosted Supabase's speed.
- Icons show as text in the gate's screenshots because it blocks Google Fonts.

## Deferred

- Parts C to G. This includes the opt-out switch on the privacy page (F) and the consent screens (E). 049 already holds their table and function; no app code uses them yet.
- **Before 049 is applied:** the lawyer's answer to question 4 (keeping consent proof), as it can change the migration.
- **Before the flag goes on:** run the gate again on the exact released commit (step G4). It needs Docker, `psql` and Playwright, and takes about two minutes: `node scripts/verify-onboarding-funnel.mjs --baseline 3dd88b09e8a735a05a03d20bb38e0326cec1bd2a`. Without `--baseline` it skips the flag-off comparison and says so.
- **Never run the 049 check by hand.** It drops both tables. It refuses any database that `run-local.sh` did not create.
- **Tell the lawyer** that a counted visitor's emailed sign-in link names the step `paywall` in its address, and addresses can appear in hosting logs.
- **Step G1:** if 049 stops with "canceling statement due to lock timeout", nothing has changed. Run `rollback;` first, then the whole file again: the session may still be inside the failed transaction.

## Changes after the review

| # | Resolution |
|---|---|
| 1 | With `?onboarding=resume`, a page loaded by reload or Back is not counted again, unless the tab saved `account` just before leaving to sign in |
| 2 | The same rule covers a saved `paywall`. Tested in components for a page loaded again and for one restored from the back/forward cache. In Chromium only the first can be tested: our pages are sent with `no-store`, so it loads them again |
| 3 | 049 is one transaction with `set local lock_timeout = '3s'`. The check applies it against a held lock, then repeats it |
| 4 | Sequence rights revoked for all API roles, and asserted |
| 5 | See deviation 4 |
| 6 | Tests added. Each guard was removed once: 11 in the SQL and 6 in the app, and all 17 were caught |
| 7 | The verify script compares free and paid builds with the base commit: address, query, body, relevant headers and count of requests, page content, the emailed link and the address after closing. Next's link prefetches are compared by number only, because the base build differs from itself in which link it prefetches twice. One addition is expected and excluded by name: the service worker also stores the new route's build file |

Re-check `d926a56e8d41d11249decfbf2db844c83fdda59f`:

| # | Resolution |
|---|---|
| R1 | Listed as a limit, with the reason |
| R2 | The emailed link names the paywall also after an uncounted reload, so the new tab does not repeat earlier steps |
| R3 | The 049 check says that it destroys data and refuses a database that is not on 127.0.0.1 or lacks the marker set by `run-local.sh`, which proves the refusal on every run. Both scripts also ignore an inherited `PGHOSTADDR` |
| R4 | "Run `rollback;` first" in the header of 049 and in step G1 |
| R5 | Both labels say that link prefetches are compared by number |
