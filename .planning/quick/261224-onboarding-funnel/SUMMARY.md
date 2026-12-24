# SUMMARY: onboarding funnel, parts A and B

Built 2026-12-24 on branch `exec/onboarding-funnel`. The plan is `PLAN.md` on `plan/onboarding-funnel` at `f74898ecd06e8e5f5bae672b47d414593b44517f`.
Base: merge `3dd88b09e8a735a05a03d20bb38e0326cec1bd2a` of `3841fcadddeab04b6d2992b30518e4a6198764fa` and `3d56ea9a0f5f324377b67dd949c4a70353a09f54`. The only conflict was `.planning/ROADMAP.md`: it keeps the Phase 5 section and the renumbered migration 048.

**State: built and switched off.** Migration 049 has not been applied anywhere except throwaway local databases and the CI runner. The flag is not set in Vercel.

## What was built

**A. Database**
- `supabase/migrations/049_onboarding_funnel_and_marketing_consent.sql`: the approved draft, with only its header comment changed.
- Its check, `supabase/tests/049_….check.sql`: the draft check, plus four additions. The service role cannot update, delete or truncate either table; withdrawing consent still works after the daily limit on granting; granting stays limited after that; the counter table has exactly its six columns.

**B. Counting**
- `lib/analytics/onboarding-funnel.ts`: steps, end values, version, the "furthest step" logic and the sender.
- `lib/analytics/onboarding-funnel-opt-out.ts`: `readFunnelOptOut()` returns true, false, or null when storage is unreadable. `writeFunnelOptOut(optOut)` returns false when the choice could not be saved. **Part F uses these two for its switch.**
- `app/api/onboarding/funnel/route.ts`: writes only when `VERCEL_ENV` is `production`, the flag is on and onboarding runs in this build.
- `OnboardingFlow.tsx`, `PaywallScreen.tsx`, `gate.ts` (`resume_step`) and a documented empty line in `.env.example`.
- `scripts/verify-onboarding-funnel.mjs`: the database gate and the browser check in one command.

## Evidence

| Check | Result |
|---|---|
| App tests | 1028 in 155 files before, **1128 in 159 files** after, all pass |
| Scraper tests | 261 in 41 files, before and after |
| `npm run lint` | Pass |
| Production build | Pass, four variants inside the gate |
| `supabase/tests/run-local.sh` | 50 migrations replayed; checks 042, 048 and 049 pass. Check 049 failed before the migration file existed |
| `scripts/verify-onboarding-funnel.mjs --baseline 3dd88b09e8a735a05a03d20bb38e0326cec1bd2a` | **33 of 33 pass** on `0c18557ba214549eefba52cac85e2799cc80bb74`; the only later commit adds this file |

What the gate shows, with real builds, Chromium, Postgres and PostgREST, all local:
- **Previews write nothing.** With `VERCEL_ENV=preview`, and with it unset, the browser sent its counts and the route answered 204. There were zero rows and zero database calls.
- **Production counts correctly.** Three tabs closed at different steps (Chinese at `how` and `account`, Italian at `trust`) and one finished visit gave exactly the expected rows. In the paid build, closing the paywall gave `paywall_closed`.
- **Route and database agree.** All 441 pairs of names were posted in each mode. The route wrote exactly the moves the database accepts: 83 free and 95 paid, 178 together as in the plan.
- **Requests carry no identity.** No cookie, although the browser held one for the site; no referrer; only version, mode and moves in the body.
- **Nothing is sent** after an opt-out, with Global Privacy Control, or with `?onboarding=1`.
- **Flag off behaves as before.** No counting request. Compared with the base commit: same requests, same browser storage and identical page content on all 12 steps. React's generated element ids are ignored in that comparison, because they count renders.
- **A silent database** delays only the background request, which gets 204 after 2 s with one log line that does not contain the body.

## Deviations from the plan

1. **Unsent moves are also sent when the flow is taken off the page** without the page being hidden, for example by browser Back inside the app. Otherwise that run would be lost.
2. **An opt-out during a run stops that run for good**, even if counting is switched on again. Resuming would leave moves out of a step without the moves into it.
3. **Nothing is counted when neither onboarding nor the paywall is enabled.** The plan did not cover this; such a build has no valid mode.
4. **`resume_step=paywall` is added to the emailed link only when the flag is on**, so that the flag-off app is unchanged.
5. **`run-local.sh` accepts `KEEP_DB=1`**, so the gate can reuse its replayed database. Without it, the script works as before.
6. The random-run test uses 20,000 runs per mode, not 200,000, to keep the unit tests quick.

## Known limits, in addition to PLAN 4.6

- A visitor who goes from `alerts` back to `account` and then signs in with Google resumes at `account`, so `account` to `alerts` counts twice. Avoiding this would need device storage.
- Not tested: Safari, Firefox, WeChat and real phones (step G8), and hosted Supabase's speed.
- Icons show as text in the gate's screenshots because it blocks Google Fonts.

## Deferred

- Parts C to G. This includes the opt-out switch on the privacy page (F) and the consent screens (E). 049 already holds their table and function; no app code uses them yet.
- **Before 049 is applied:** the lawyer's answer to question 4 (keeping consent proof), as it can change the migration.
- **Before the flag goes on:** run the gate again on the exact released commit (step G4). It needs Docker, `psql` and Playwright, and takes about two minutes: `node scripts/verify-onboarding-funnel.mjs`.
