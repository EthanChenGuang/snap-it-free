# PLAN-CHECK: onboarding funnel and marketing opt-in

Checked 2026-12-24 at `5335fe3d0180c7a760187ad265c4606cc90c54db`. PLAN.md, OWNER-SUMMARY.md and both SQL drafts were not changed.

## Verdict: FAIL, small revision needed

The approach is sound: own daily counters, no identifier, consent stored after sign-in. The SQL works. Fix findings 1 to 5 in the plan before any code part starts. Findings 6 to 13 can be fixed in the same edit.

**Must fix**

### 1. High: closing the paywall is counted as finishing, not leaving
- **Evidence:** `OnboardingFlow.tsx` passes `onFinish={() => dispatch({ type: 'finish' })}` to `PaywallScreen`. The close button, the Escape key and the "coming soon" button all call it. PLAN 4.1 has only `finished` for this, and says finished runs are counted as leaving at no step. In paid mode, the paywall is the only way to reach `done` from inside the flow, so `finished` there means "closed the paywall without going to Stripe".
- **Effect:** the paid report would hide the most important exit, and the free/paid comparison in G would mislead. Free-mode numbers are not affected.
- **Fix:** add the end value `paywall_closed` and count it as leaving at `paywall`. Use `finished` in free mode only. Add a component test for the close button and Escape.

### 2. High: people who open the sign-in link are shown as leaving at `account`
- **Evidence:** the resume state is in `sessionStorage`, which belongs to one tab. The email link points to `/?onboarding=resume`. A link opened from a mail app gets a new tab with no saved state, so the flow restarts at `hook`. PLAN 4.6 mentions only "another browser"; the same browser has the problem too.
- **Effect:** every link user adds one false exit at `account` and one false start. Typing the code or using Google in the same tab is not affected.
- **Fix:** when the address has `?onboarding=resume` and there is no saved state, send no `start` and treat `account` as the furthest step. Then only moves past `account` count, and the totals balance. Test it, and correct 4.6.

### 3. High: the preview stop condition in G cannot be used
- **Evidence:** G says stop if "a row appears from a preview". The table has no origin column, so a preview row looks like any other row. "Feed errors rise" has no number, place or time window.
- **Checked:** the barrier itself is right. `VERCEL_ENV` is read on the server and previews write nothing if the route follows 4.3. What is missing is proof.
- **Fix:** in part B, run the real route against a local Postgres with `VERCEL_ENV=preview`, and again with it unset, and require zero rows. In G, confirm the table is still empty just before the production flag goes on. Name the feed error source, the baseline and the limit.

### 4. Medium: the row limit does not hold unless the route checks `v`
- **Evidence:** 4.3 lists what the route rejects; `v` and `mode` are not on the list. The SQL accepts any `smallint` version and any step matching `^[a-z_]{1,24}$`. Locally, 2,000 calls with invented versions and an invented step made 4,000 rows. The caller needs the service role, so the route is the only guard. 4.6 says nobody can fill the database.
- **Also:** the plan's 24,090 rows a year is 66 a day. The rules in 4.3 accept up to about 330 a day (105 forward pairs plus 60 end moves, in two modes), about 120,000 a year. That is still small.
- **Fix:** the route must require `v` to equal the current constant and `mode` to match the build. In SQL, limit `flow_version` to a small range and list the allowed steps in the checks.

### 5. Medium: part D cannot run in parallel with part B
- **Evidence:** the report needs step order, end values and flow version. B creates them in `lib/analytics/onboarding-funnel.ts`, but D depends only on A and C.
- **Fix:** make D depend on B, or let A or a small first part create the shared step file.
- **Also:** F edits the privacy page and `messages/*.ts`. The orchestrator's queue already has another privacy change (text sent to Google Gemini) in the same files. Put them in order.
- **Also:** C depends on "owner questions 1 and 3", but moving the box is question 2 in OWNER-SUMMARY.md.

**Should fix**

### 6. Medium: no rate limit on a public write address
- **Evidence:** the database function is closed to the publishable key (tested), so abuse goes through `/api/onboarding/funnel`. Anyone can post valid moves; `Sec-Fetch-Site` is easy to fake or omit. The plan admits that totals can be distorted, but sets no limit. Each fake call also uses the site's shared 1M function calls and a database connection.
- **Tried to disprove:** 60 local clients writing the same 8 rows for 8 seconds gave 17,262 calls, 27 ms on average, no failures. Locks are therefore not the main worry. Behaviour on hosted Supabase is unknown.
- **Fix:** add a Vercel firewall rate-limit rule for this path. [Vercel's page](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting) lists one rule per project and 1,000,000 allowed requests on Hobby. Check that the slot is free. Add "sudden jump in starts" to the report's warnings.

### 7. Medium: the accuracy figures apply only to the first step
- **Evidence:** ±5 points at 400 and ±10 at 100 are correct (95%, worst case: 4.9 and 9.8). But 400 is the number of starts. If 120 of them reach `account`, the figure for that step is about ±9. Comparing free with paid at 400 each gives about ±7. Lost sends, repeats and bots are not included in any of these.
- **Fix:** say "400 runs reaching the step you want to judge". Correct question 7 in OWNER-SUMMARY.md. Add an end date, because the traffic is unknown and 400 could take a long time.

### 8. Medium: legal points are stated more softly than the sources
All cited pages opened. Prices and most summaries match. Three differences:
- **EDPB 2/2023:** the plan says such script "can fall" under the cookie rule. Paragraph 33 says it "clearly falls within the scope", and paragraph 53 adds that locally produced information does not change that. Paragraph 56 does say consent is not always needed. So the design relies on the Garante's exemption, not on storing nothing.
- **Garante 7.2:** the plan quotes "un mero conteggio statistico" but omits the end of the sentence: processing "volta all'assunzione di decisioni di natura commerciale". The passage is about several sites of one owner, but the plan uses the numbers to decide about a paywall. The lawyer must see the full sentence. In the plan's favour, FAQ Q4 allows statistics for "ottimizzazione del sito" by the site owner.
- **Opt-out:** WP29 4.3 expects a "user friendly" opt-out. [MDN's data](https://github.com/mdn/browser-compat-data/blob/main/api/Navigator.json) shows Global Privacy Control only from Safari 27.3 and Chrome 159, and Do Not Track removed from Safari. Many phone visitors have no signal to send.
- **Fix:** correct the first two texts. Recommend a simple switch on the privacy page, unless the lawyer says it is unnecessary. A switch must remember the choice on the device, so ask about that too.

My reading of these texts is interpretation, like the plan's. The lawyer decides.

### 9. Medium: the counts reveal a little more than the plan and privacy text say
- **Evidence:** 4.5 excludes language and device. But a move that bypasses `contact` marks an Italian run, and one that bypasses `alerts` marks a browser without push, often an iPhone tab. 4.6 hides percentages below 100 runs, but not the counts. After one local run, the table held four rows with `runs = 1` for that day. On a quiet day, that can be matched to a sign-up by time.
- **Fix:** show "fewer than 10" for small counts in the report. Give the lawyer both facts with question 1. Do not promise that totals can never be linked to a person until the lawyer agrees.

### 10. Medium: some false exits are missing from the limits
- **Lost second send:** 4.2 says a lost send lowers totals and does not invent exits. That holds only for the first send. A phone user who switches to the mail app for the code has already sent moves up to `account`. If the next send is lost, they appear to leave there.
- **Bots:** not mentioned. A bot that runs scripts can open the flow and count as leaving at `hook`.
- **Repeats:** until onboarding is finished, every visit starts a new run. In paid mode, so does cancelling at Stripe.
- **Testing:** a production test with `?onboarding=1` comes back from Google as `?onboarding=resume`, so its later moves are counted.
- **Fix:** add these to 4.6 and to the report. Treat the `hook` exit rate as an upper limit.

### 11. Medium: some gates can pass without testing the claim
- "Applying twice works" is listed for A, but `run-local.sh` applies each migration once. I applied the draft twice by hand and it worked. Add it to the check.
- The browser check in B uses a fixture database. A fixture that accepts any call would not notice a wrong function name or argument. Run the route once against local Postgres with 049.
- The 200,000-run simulation covers the reducer only. It cannot see findings 1 and 2, which are in the components.
- `vitest.config.ts` collects `lib/**/*.test.ts` and `components/**/*.test.tsx`. A `.test.tsx` in `lib/` or a `.test.ts` in `components/` is silently ignored. Require the test count to rise.
- The browser check sets `VERCEL_ENV=production`. State that it must use a local database address and no real keys; otherwise test runs could reach production.

### 12. Low: the live check in G does not fit the report
- G4 compares one visit with "the next day's report", but D shows only 7 or 28 days. Other visitors are mixed in. Add a one-day view, or compare before and after at a quiet time.
- G5 compares moves out of `account` with new accounts. Those moves include "Not now" and people already signed in. Leave out `finished_guest` and expect a rough match only.

### 13. Low: smaller corrections
- **Consent proof:** deleting it with the account is safe for privacy but removes the evidence. [EDPB 05/2020](https://www.edpb.europa.eu/system/files/documents/files/file1/edpb_guidelines_202005_consent_en.pdf), paragraph 107, allows keeping it as long as strictly necessary for legal claims. Ask this before publishing "we delete this record".
- **"At most 3 requests per visit"** is an assumption. Every switch away from the page with new moves sends again; the limit is closer to 15.
- **Umami** counts each stored property as an event. The table ignores this, so its top figure could be higher. The recommendation does not change.

## Checked and correct

- **SQL:** the draft check passes alone, and after a full replay of 49 migrations on `exec/migration-replay` (`3d56ea9a0f5f324377b67dd949c4a70353a09f54`) plus 049, on `supabase/postgres:17.11.0.002`.
- **Access:** `anon` and `authenticated` cannot read either table or call any of the functions. The service role can read both tables, but gets "permission denied" on direct delete and truncate of consent records. The project owner can still change them in the dashboard.
- **Other SQL points:** `search_path` is empty in all three functions; RLS is on. Deleting the user removes the consent rows, and `deleteAccountData` does delete the user. The rollback advice (keep the tables) is right.
- **Counting:** my own 200,000 random runs on the real reducer gave no wrong exit step and at most 15 moves. Back, Skip, language switch and missing push are handled. Google sign-in in the same tab balances.
- **Previews:** the "every visit" rule does not matter, because previews send and write nothing.
- **Old marketing tick:** nothing in the code reads it.
- **Migration number:** 049 is reserved for this plan; 047 and 048 are used on other branches.
- **Prices:** Vercel, Plausible and Umami base prices match their pages. PostHog's free 1M events matches; I did not find its $0.00005 rate in the page text.
- **Vercel plan:** the terms limit Hobby to "personal or non-commercial use". The project's actual plan was not checked.

## OWNER-SUMMARY.md against PLAN.md

Prices, recommendations and the lawyer condition agree, and the language is plain. Change four things:
- Question 7: the ±5 applies to the first step only (finding 7).
- Say that numbers can be faked and that some exits are false (findings 2, 6 and 10).
- "付款页" should say Stripe's payment page, not our own paywall.
- Mention that the owner must switch the counter on in Vercel after release (step G3).

## Answers to the owner questions

| Question | My answer |
|---|---|
| 1. Own counters, no banner | Yes, if the lawyer agrees after seeing the full Garante sentence and findings 8 and 9 |
| 2. Move the box, drop old ticks | Yes, same as the plan |
| 3. Collect consent now, send later | Yes, same as the plan |
| 4. Migration 049 | Yes, but only after finding 4 is fixed and part A passes |
| 5. Controller and mailbox | Same as the plan |
| 6. One lawyer review | Yes; add the opt-out switch and how long to keep consent proof |
| 7. Wait for 400 runs | Yes, with an end date. Judge a step only when about 400 runs have reached it |

## Not checked

Production state, Vercel settings, hosted database speed, real phones, WeChat, and the Italian and Chinese wording by a native reader. Lint, build and the full test suite were not run, because this branch changes no code.
