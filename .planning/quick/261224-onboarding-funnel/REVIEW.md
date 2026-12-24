# REVIEW: onboarding funnel, parts A and B

**Verdict: merge, with `NEXT_PUBLIC_ONBOARDING_FUNNEL_ENABLED` left off.** No blocker or high finding.
Fix 3 and 4 before migration 049 is applied, and 1, 2 and 5 before the flag goes on. The rest can wait.

Reviewed 2026-12-24: `exec/onboarding-funnel` at `169d411130061a7cf01ed29d8a0add778e040ef3` against `3dd88b09e8a735a05a03d20bb38e0326cec1bd2a`. No product code was changed.

## Gates

| Gate | Result |
|---|---|
| `npm run lint` | Pass |
| `npm test` | 1128 of 1128 in 159 files |
| Placeholder build | Pass |
| `supabase/tests/run-local.sh` | Pass, including checks 048 and 049 |
| `scripts/verify-onboarding-funnel.mjs --baseline 3dd88b09e8a735a05a03d20bb38e0326cec1bd2a` | 33 of 33, on the reviewed commit |
| Scraper tests | Not run; the diff does not touch `scraper/` |

## Findings

### 1. Medium: a reload on the resume address counts `account` to `alerts` twice
- **Where:** `lib/analytics/onboarding-funnel.ts:169`, `components/onboarding/OnboardingFlow.tsx:226`
- **Trigger:** come back from Google (or open the emailed link), continue to `alerts`, reload the page, walk to `alerts` again. The address keeps `?onboarding=resume` until the flow ends and the saved state is already cleared, so the reload looks like a newly opened email link.
- **Reproduced** with the real component, free mode: `account>alerts`, then `account>alerts`, `alerts>finished`.
- **Effect:** one extra move out of `account` per reload. This hides real exits at `account`, the step the plan wants to judge. The author's limit covers going back and signing in again, not a plain reload.
- **Fix:** with `?onboarding=resume` and no saved state, do not count when the navigation type is `reload` or `back_forward`. Add a component test.

### 2. Medium, paid mode only: one run can have two ends after Stripe
- **Where:** `lib/analytics/onboarding-funnel.ts:166`
- **Trigger:** sign in with Google, reach the paywall, go to Stripe, press the browser's Back button when the browser reloads the page instead of restoring it, then close the paywall. The paywall saved its state and the address still says `resume`, so a new run starts at `paywall`.
- **Reproduced** with the real component, simulating the reload: `paywall>checkout`, then `paywall>paywall_closed`. I did not test how often real browsers reload here.
- **Effect:** breaks the rule in PLAN 4.1 that every end is final. A second checkout instead of a close makes "left at paywall" one too low. Stripe's own cancel link is not affected: it returns to `/?checkout=cancel` and starts a new run, a limit the plan already lists.
- **Fix:** the same navigation check as in 1, also for a saved `paywall` state on the resume address.

### 3. Low: 049 can hold up sign-ins while it is applied
- **Where:** `supabase/migrations/049_onboarding_funnel_and_marketing_consent.sql:63`
- **Trigger:** applying 049 while another transaction is writing to `auth.users`. The foreign key takes a `SHARE ROW EXCLUSIVE` lock on that table (seen in `pg_locks`). It is short when nothing is in the way; otherwise the migration waits, and later writes to `auth.users` queue behind it.
- **Fix:** run it in one transaction that starts with `set local lock_timeout = '3s'`, and retry if it fails. Put this in step G1.

### 4. Low: `anon` and `authenticated` keep rights on the consent table's sequence
- **Where:** the same file, lines 62 and 72
- **Evidence:** after the replay, both roles have `USAGE`, `SELECT` and `UPDATE` on `marketing_consent_events_id_seq`, from default privileges. I found no way to use this through the API, which does not expose sequence functions. It does contradict "reachable by the service role alone".
- **Fix:** `revoke all on sequence public.marketing_consent_events_id_seq from public, anon, authenticated, service_role;` and an assertion in the check.

### 5. Low: the paywall's emailed link names the step even for visitors who opted out
- **Where:** `components/onboarding/PaywallScreen.tsx:97`
- **Trigger:** flag on, opt-out set, sign in by email from the paywall. The link still contains `resume_step=paywall`. Reproduced; no count is sent.
- **Effect:** the step sits in an address next to a personal sign-in code, and addresses can appear in hosting logs. PLAN 4.2 asks for the parameter, while 4.3 says steps never travel in the address.
- **Fix:** add it only when this run is being counted, and mention the parameter to the lawyer.

### 6. Low: some guards can be removed without a test failing
I removed or changed 31 guards in the app code; 23 were caught. I also made 14 changes to the migration; 7 were caught. The gaps that matter:

| Guard | Why it matters |
|---|---|
| `savedScreen` passed to the run (`OnboardingFlow.tsx:226`) | The resume test uses `?onboarding=resume` with `account`, which gives the same answer without it. Missing: a saved `paywall`, and a saved `account` without the parameter |
| `source === 'onboarding'` on the emailed link (`PaywallScreen.tsx:98`) | Without it, the locked view's link would become `/&resume_step=paywall`, a broken address on the paying path |
| `.catch(() => {})` on the request (`onboarding-funnel.ts:139`) | Two tests named for failed requests (`onboarding-funnel.test.ts:302`, `OnboardingFlow.funnel.test.tsx:232`) still pass without it |
| SQL: row-level security on both tables, both `search_path` settings, `lock_timeout`, the consent advisory lock, the 16-move limit, the language list | Check 049 still passes without each of them. The code has them today |

The other survivors are redundant with another guard, harmless, or covered by the verify script (the 2 s limit).

### 7. Low: the verify script proves a little less than the summary says
- **Where:** `scripts/verify-onboarding-funnel.mjs:191` and `:475`
- "Flag off behaves as before" is compared with the base commit in **free mode only**. The paid flow, where `PaywallScreen` changed, is not compared. Reading the code and the unit test for the link found no difference there.
- "Same requests" compares unique method and path. It ignores how often a request is made, its query, body and headers, and everything under `/_next/`.
- The command in the summary's last line has no `--baseline`, so it skips the five comparison checks.
- **Fix:** add a paid flag-off variant, compare counts and queries, and put `--baseline` in the G4 command.

## Checked and found sound

- **Flag off:** no request, no storage read and no change to the emailed link. The only visible difference is that the new address answers a POST with 204 instead of 404.
- **Previews:** the route checks the runtime `VERCEL_ENV` before opening the database. Preview and unset both gave zero rows and zero database calls. If the variable is missing in production, nothing is counted, which is the safe direction. Do not run a local build with production variables pulled from Vercel: that would pass the check.
- **Migration:** applies twice; tables and functions are closed to `anon` and `authenticated`; the service role can only read the tables and call the functions. Null and malformed input is refused. Deleting a user as `supabase_auth_admin` removes the consent rows. No existing object changes.
- **Load:** 20 parallel clients on the same two rows made 16,439 calls in 5 s, none lost (local database).
- **Route:** the size limit counts bytes while reading; only the error message is logged; no cookie, address or browser data is read. There is no rate limit, as the plan accepts.
- **Counts:** Back, Skip, "Not now", language switch on `contact`, Escape, repeated hiding, unmount and React strict mode (with and without resume) are correct.
- **Paying path:** checkout, the Google return and the locked paywall behave as before. The hosted redirect list has `https://zero.laoxiang.app/**` according to `HANDOFF.md`; I did not check it live.

## The author's deviations and limits

| Item | Opinion |
|---|---|
| 1. Send on unmount | Accept |
| 2. Opt-out stops the run for good | Accept |
| 3. No counting without a valid mode | Accept |
| 4. `resume_step` only with the flag on | Accept, but narrow it further (finding 5) |
| 5. `KEEP_DB=1` | Accept; the default is unchanged |
| 6. 20,000 random runs | Accept; the seed is fixed. It does not model reloads, which is why it misses 1 and 2 |
| Limit: `account` counted twice after going back | Accept as a limit, but it is incomplete (finding 1) |
| Limit: Safari, Firefox, WeChat, phones, hosted speed untested | Accept; step G8 must cover them before the numbers are trusted |
| Limit: icons as text in screenshots | Accept |

## Open points

- The lawyer's answer on keeping consent proof still blocks applying 049.
- The opt-out switch (part F) must exist before the flag goes on.
- Not verified: anything on the hosted Supabase or Vercel projects, real phones, and real Stripe.
