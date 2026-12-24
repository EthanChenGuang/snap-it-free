# REVIEW: onboarding funnel, parts A and B

## Re-check of the fixes

**Verdict: merge, with `NEXT_PUBLIC_ONBOARDING_FUNNEL_ENABLED` left off.** Six of the seven findings are resolved and one is partly resolved. Five low findings remain; none blocks the merge.

Checked 2026-12-24: `b8c4de13ae01d1bf04d656098ea9105aafa61cd7`, only the changes since `169d411130061a7cf01ed29d8a0add778e040ef3`. No product code was changed.

### Gates

| Gate | Result |
|---|---|
| `npm run lint`, placeholder build | Pass |
| `npm test` | 1140 of 1140 in 159 files |
| `supabase/tests/run-local.sh` | Pass, checks 042, 048 and 049 |
| Verify script with `--baseline 3dd88b09e8a735a05a03d20bb38e0326cec1bd2a` | 41 of 41 |
| Guards I removed or changed | App: 15 of 15 caught. Migration: 17 of 17 caught |
| Scraper tests | Not run; the diff does not touch `scraper/` |

### The seven findings

| # | Status | Evidence |
|---|---|---|
| 1. Reload counts `account` to `alerts` twice | Partly | The reported case is fixed, and removing any part of the rule fails a test. One rare path remains (R1) |
| 2. Two ends after Stripe | Resolved | The verify script now presses Back in Chromium against a stand-in for Stripe: the page is loaded again and only `checkout` is counted. Component tests also cover a restored page |
| 3. 049 can hold up sign-ins | Resolved | One transaction, 3 s limit, tested against a held lock |
| 4. Sequence rights | Resolved | Revoked and asserted; removing the line fails the check |
| 5. Link names the step after an opt-out | Resolved | The link is plain with the flag off, on a Preview and after an opt-out. Side effect: R2 |
| 6. Tests that miss guards | Resolved | Every gap that mattered is now caught |
| 7. Verify script claims | Resolved | The paid flow, request counts, queries and bodies are compared. Wording: R5 |

### Remaining findings

**R1. Low: a leftover saved `account` still allows a double count.** `lib/analytics/onboarding-funnel.ts:172`
- Trigger: press Google on the account step, but stay on or return to the same page (sign-in fails to start, or the browser restores the page on Back). Sign in with the code, reach `alerts`, reload. The saved `account` is still there, so `account` to `alerts` counts again.
- Reproduced in the component by putting the saved state back by hand.
- Fix: clear the saved state when the flow moves past `account`. This changes flow behaviour on reload, so accepting it as a listed limit is also reasonable.

**R2. Low, paid mode only: a new double count from the fix for 5.** `components/onboarding/OnboardingFlow.tsx:877`
- Trigger: reload at the paywall on the resume address, then sign in there by emailed link. The reloaded page is not counting, so the link no longer names `paywall`, and the new tab counts `account` to `alerts` to `paywall` a second time. Reproduced with the real component.
- It is rare, because someone on that address has usually signed in already.
- Fix: leave the step out only for the flag, a Preview, an opt-out or a privacy signal, not because the page was reloaded.

**R3. Low: check 049 now deletes tables for good, while its header still says "Rolls back its data".** `supabase/tests/049_onboarding_funnel_and_marketing_consent.check.sql:2` and `:92`
- Trigger: running this file by hand against any real database. It drops both tables outside a transaction, and with them the consent proof. The earlier version rolled everything back. `run-local.sh` itself only uses a throwaway container.
- Fix: correct the header, and stop at the top of the file unless the host is `127.0.0.1`.

**R4. Low: "run the whole file again" can fail in the same session.** `supabase/migrations/049_onboarding_funnel_and_marketing_consent.sql:5`
- Trigger: after the lock timeout, the session is still inside the failed transaction. Sending the file again as one query on that session gave `current transaction is aborted`. I did not check whether the Supabase SQL editor reuses its session.
- Fix: write "run `rollback;` first, then the whole file" in the header and in step G1.

**R5. Low: two labels say more than was compared.** `scripts/verify-onboarding-funnel.mjs`, `SUMMARY.md`
- The output line "same app requests (method, address, query, body, count)" includes link prefetches, which are compared by number only. "Same requests" in the summary's evidence list has no such note either; its last table does.
- Fix: add "link prefetches by number" to both.

### Questions asked

**Does the "not counted again" rule lose real runs?** Yes. Reproduced: come back from Google, reload before continuing, then finish. Nothing is counted, so this person appears to have left at `account`.
- **Direction:** it overstates exits at `account`. The old behaviour understated them.
- **Size:** each 1% of the runs reaching `account` that does this and then continues adds 1 percentage point. The plan's margin at 400 runs is ±5 points, so it matters only if several percent do it. Only people who left the page to sign in are exposed. Those from the emailed link are exposed longest, because they walk through the whole intro again.
- **How often:** unknown. I have no data, and nothing in the counters would show it. A phone that drops and reloads a background tab may count as a reload; test this in step G8.
- **Opinion:** accept it. The summary lists the limit; show it next to the `account` figure in part D as well.

**Is 3 s right for the live `auth.users`?** Yes. With another transaction holding the table, a sign-in write that arrived during the wait took 2.8 s and then succeeded, so the worst delay is about 3 s. Without a competing transaction the whole file took under 0.1 s. Local figures; apply it at a quiet time anyway.

**Can 049 still be repeated safely?** Yes. Repeating it kept an existing consent row and count, and did not wait for `auth.users` once the tables existed. After a timeout nothing is left behind. The one catch is R4.

**Are the two exclusions in the flag-off comparison honest?** Yes, apart from the labels in R5.
- **Prefetches:** I kept their full addresses and compared three rounds. The base build differed from itself in one of three paid rounds: `/post` or `/settings` was prefetched a second time. New against base differed in the same way only, and the number of prefetches was always equal. The exclusion hides no difference that I could find.
- **Service worker file:** only the new route's own build file is excluded, by its exact name. It is a real but harmless change with the flag off: the service worker stores one more file.

### Still open

- The lawyer's answer on consent proof still blocks applying 049, and the opt-out switch (part F) must exist before the flag goes on.
- Not verified: hosted Supabase and Vercel, real phones, real Stripe.

---

## First review

**Verdict: merge, with `NEXT_PUBLIC_ONBOARDING_FUNNEL_ENABLED` left off.** No blocker or high finding.
Fix 3 and 4 before migration 049 is applied, and 1, 2 and 5 before the flag goes on. The rest can wait.

Reviewed 2026-12-24: `exec/onboarding-funnel` at `169d411130061a7cf01ed29d8a0add778e040ef3` against `3dd88b09e8a735a05a03d20bb38e0326cec1bd2a`. No product code was changed.

### Gates

| Gate | Result |
|---|---|
| `npm run lint` | Pass |
| `npm test` | 1128 of 1128 in 159 files |
| Placeholder build | Pass |
| `supabase/tests/run-local.sh` | Pass, including checks 048 and 049 |
| `scripts/verify-onboarding-funnel.mjs --baseline 3dd88b09e8a735a05a03d20bb38e0326cec1bd2a` | 33 of 33, on the reviewed commit |
| Scraper tests | Not run; the diff does not touch `scraper/` |

### Findings

#### 1. Medium: a reload on the resume address counts `account` to `alerts` twice
- **Where:** `lib/analytics/onboarding-funnel.ts:169`, `components/onboarding/OnboardingFlow.tsx:226`
- **Trigger:** come back from Google (or open the emailed link), continue to `alerts`, reload the page, walk to `alerts` again. The address keeps `?onboarding=resume` until the flow ends and the saved state is already cleared, so the reload looks like a newly opened email link.
- **Reproduced** with the real component, free mode: `account>alerts`, then `account>alerts`, `alerts>finished`.
- **Effect:** one extra move out of `account` per reload. This hides real exits at `account`, the step the plan wants to judge. The author's limit covers going back and signing in again, not a plain reload.
- **Fix:** with `?onboarding=resume` and no saved state, do not count when the navigation type is `reload` or `back_forward`. Add a component test.

#### 2. Medium, paid mode only: one run can have two ends after Stripe
- **Where:** `lib/analytics/onboarding-funnel.ts:166`
- **Trigger:** sign in with Google, reach the paywall, go to Stripe, press the browser's Back button when the browser reloads the page instead of restoring it, then close the paywall. The paywall saved its state and the address still says `resume`, so a new run starts at `paywall`.
- **Reproduced** with the real component, simulating the reload: `paywall>checkout`, then `paywall>paywall_closed`. I did not test how often real browsers reload here.
- **Effect:** breaks the rule in PLAN 4.1 that every end is final. A second checkout instead of a close makes "left at paywall" one too low. Stripe's own cancel link is not affected: it returns to `/?checkout=cancel` and starts a new run, a limit the plan already lists.
- **Fix:** the same navigation check as in 1, also for a saved `paywall` state on the resume address.

#### 3. Low: 049 can hold up sign-ins while it is applied
- **Where:** `supabase/migrations/049_onboarding_funnel_and_marketing_consent.sql:63`
- **Trigger:** applying 049 while another transaction is writing to `auth.users`. The foreign key takes a `SHARE ROW EXCLUSIVE` lock on that table (seen in `pg_locks`). It is short when nothing is in the way; otherwise the migration waits, and later writes to `auth.users` queue behind it.
- **Fix:** run it in one transaction that starts with `set local lock_timeout = '3s'`, and retry if it fails. Put this in step G1.

#### 4. Low: `anon` and `authenticated` keep rights on the consent table's sequence
- **Where:** the same file, lines 62 and 72
- **Evidence:** after the replay, both roles have `USAGE`, `SELECT` and `UPDATE` on `marketing_consent_events_id_seq`, from default privileges. I found no way to use this through the API, which does not expose sequence functions. It does contradict "reachable by the service role alone".
- **Fix:** `revoke all on sequence public.marketing_consent_events_id_seq from public, anon, authenticated, service_role;` and an assertion in the check.

#### 5. Low: the paywall's emailed link names the step even for visitors who opted out
- **Where:** `components/onboarding/PaywallScreen.tsx:97`
- **Trigger:** flag on, opt-out set, sign in by email from the paywall. The link still contains `resume_step=paywall`. Reproduced; no count is sent.
- **Effect:** the step sits in an address next to a personal sign-in code, and addresses can appear in hosting logs. PLAN 4.2 asks for the parameter, while 4.3 says steps never travel in the address.
- **Fix:** add it only when this run is being counted, and mention the parameter to the lawyer.

#### 6. Low: some guards can be removed without a test failing
I removed or changed 31 guards in the app code; 23 were caught. I also made 14 changes to the migration; 7 were caught. The gaps that matter:

| Guard | Why it matters |
|---|---|
| `savedScreen` passed to the run (`OnboardingFlow.tsx:226`) | The resume test uses `?onboarding=resume` with `account`, which gives the same answer without it. Missing: a saved `paywall`, and a saved `account` without the parameter |
| `source === 'onboarding'` on the emailed link (`PaywallScreen.tsx:98`) | Without it, the locked view's link would become `/&resume_step=paywall`, a broken address on the paying path |
| `.catch(() => {})` on the request (`onboarding-funnel.ts:139`) | Two tests named for failed requests (`onboarding-funnel.test.ts:302`, `OnboardingFlow.funnel.test.tsx:232`) still pass without it |
| SQL: row-level security on both tables, both `search_path` settings, `lock_timeout`, the consent advisory lock, the 16-move limit, the language list | Check 049 still passes without each of them. The code has them today |

The other survivors are redundant with another guard, harmless, or covered by the verify script (the 2 s limit).

#### 7. Low: the verify script proves a little less than the summary says
- **Where:** `scripts/verify-onboarding-funnel.mjs:191` and `:475`
- "Flag off behaves as before" is compared with the base commit in **free mode only**. The paid flow, where `PaywallScreen` changed, is not compared. Reading the code and the unit test for the link found no difference there.
- "Same requests" compares unique method and path. It ignores how often a request is made, its query, body and headers, and everything under `/_next/`.
- The command in the summary's last line has no `--baseline`, so it skips the five comparison checks.
- **Fix:** add a paid flag-off variant, compare counts and queries, and put `--baseline` in the G4 command.

### Checked and found sound

- **Flag off:** no request, no storage read and no change to the emailed link. The only visible difference is that the new address answers a POST with 204 instead of 404.
- **Previews:** the route checks the runtime `VERCEL_ENV` before opening the database. Preview and unset both gave zero rows and zero database calls. If the variable is missing in production, nothing is counted, which is the safe direction. Do not run a local build with production variables pulled from Vercel: that would pass the check.
- **Migration:** applies twice; tables and functions are closed to `anon` and `authenticated`; the service role can only read the tables and call the functions. Null and malformed input is refused. Deleting a user as `supabase_auth_admin` removes the consent rows. No existing object changes.
- **Load:** 20 parallel clients on the same two rows made 16,439 calls in 5 s, none lost (local database).
- **Route:** the size limit counts bytes while reading; only the error message is logged; no cookie, address or browser data is read. There is no rate limit, as the plan accepts.
- **Counts:** Back, Skip, "Not now", language switch on `contact`, Escape, repeated hiding, unmount and React strict mode (with and without resume) are correct.
- **Paying path:** checkout, the Google return and the locked paywall behave as before. The hosted redirect list has `https://zero.laoxiang.app/**` according to `HANDOFF.md`; I did not check it live.

### The author's deviations and limits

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

### Open points

- The lawyer's answer on keeping consent proof still blocks applying 049.
- The opt-out switch (part F) must exist before the flag goes on.
- Not verified: anything on the hosted Supabase or Vercel projects, real phones, and real Stripe.
