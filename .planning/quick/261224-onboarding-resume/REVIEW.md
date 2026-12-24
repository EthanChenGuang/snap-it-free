# Review: onboarding answers survive the emailed link and a reload

**Verdict: pass with small edits.**
Reviewed `0e17f515d5766d898fb2d6e16056eb1b72b2c488` against `868dd5b90893d3c6ad3cd7571b21aa15a3a86db4` (the merge base, and `main` at review time).

Both reported cases are fixed. I found nothing that leaves a visitor stuck, shows the flow again after finishing, or overwrites
saved filters in free mode, the live setup. No finding blocks the release. Finding 1 is worth fixing first: it is two lines and
closes the remaining way to lose the answers.

## Findings

### 1. Medium, not a regression: a reload at the plain address after signing in discards the answers

`components/onboarding/OnboardingGate.tsx:50-58`. This is the executor's open point 2. **Confirmed by running it; the base ends the same way.**

| Free mode | Base | This branch |
|---|---|---|
| Sign in with the code at `/`, reload on `account` or `alerts` | flow closed, marked complete, no filters | same |
| Emailed link open in tab B, then reload tab A (still at `/`) | same for A | same for A, and the saved copy is deleted |
| ... then reload tab B | `hook` | `hook`, although B was on `account` before |

The second row was not in the summary. Tab B keeps its answers in memory, so it loses them only if it is reloaded too.

Likelihood (judgement, not measured): low for the code, since only the seconds between the code and the end of the flow are exposed.
Somewhat higher for the link, because phones reload background tabs by themselves. The visitor is not stuck: they get the
unfiltered feed.

Fix, tried in a scratch build: treat a live copy as an unfinished flow.

```ts
const inProgress = readResumeState() !== null; // Deletes an expired copy ...
...
if (!user || inProgress) {
```

With it, all the rows above return to `account` or `alerts` with the copy intact, and visitors who finished or have saved filters
still see no flow. The test "are deleted when free onboarding is closed for a signed-in visitor" must change, because it asserts
the present behaviour. Trade-off: someone who signs in elsewhere in the app, in a browser with a live copy and no saved filters, sees the flow.

### 2. Low, regression with the counters on: a second start is counted after an hour

`lib/analytics/onboarding-funnel.ts:176-189`, `lib/paywall/onboarding-flow.ts:231`.
Ask for the email at `/`, leave the tab for over an hour, reload. The copy has expired and `/` has no resume mark, so the
run counts from `start` again. Measured after walking back to `account`: `start>hook` twice and 24 moves, against once and 12 on
the base, whose copy had no time limit. The summary's limits do not mention it. Effect: some exits at `account` are overstated.
Fix: list it as a known limit, or keep a "counted" mark in `sessionStorage` that outlives the answers.

### 3. Low: the hour restarts each time the flow is opened

`components/onboarding/OnboardingFlow.tsx:277`, `lib/paywall/onboarding-flow.ts:273-278`.
A copy saved 50 minutes ago had age 0 after merely opening `/`. On a shared device each visit extends the time, so "for up to one
hour" in the proposed privacy sentence is not exact.
Fix: keep the original `savedAt` in `updateResumeState`, or word the sentence as "one hour after you last opened it".

### 4. Low: an answer changed after `alerts` is lost if the page is reloaded before returning to `account`

`components/onboarding/OnboardingFlow.tsx:277`.
From `alerts`, go Back to `city`, pick Verona, continue to `preview`, reload: the flow jumps to `alerts` and finishing applies
Padova. `alerts` does not show the city, so the visitor cannot notice. The base restarted at `hook` here.
Fix: also update the copy on earlier screens once this run has resumed or saved. Do not simply drop the screen condition: the
first render is an empty `hook` and would overwrite the copy.

### 5. Low, paid mode only (not live): a stale paywall copy can replace another person's filters

`components/onboarding/CheckoutReturnFromUrl.tsx:18`, `lib/paywall/checkout-return.ts:37-50`.
A closes the tab on the paywall. Within the hour B, with Verona saved, buys from the locked feed in the same browser and returns to
`/?checkout=success`: the feed switches to A's Padova and books. I ran this by loading the return address, not through Stripe. On the
base the copy belonged to A's tab. Only filters in this browser change, no account data.
Fix before the paywall is switched on: mark the checkout as started from onboarding in `sessionStorage`, and apply the copy only then.

### 6. Low: three lines are not protected by unit tests

Removing each of these left the 227 related tests green:

- `components/onboarding/PaywallScreen.tsx:232`, `onBeforeSend={onBeforeSignIn}`: covered by no test and not by `verify.mjs`. It works; I ran it.
- `components/onboarding/OnboardingFlow.tsx:874`, `onBeforeSignIn={persistForRedirect}`: covered by `verify.mjs` only.
- `components/onboarding/PaywallScreen.tsx:143`, `clearResumeState()` for an existing subscriber: covered by neither.

Fix: one test for the emailed route after "use another account", one for the existing subscriber.

### 7. Nit: two odd values pass validation

`lib/paywall/onboarding-flow.ts:236-239`. `PADOVA` passes because `isConsumerCityKey` ignores case, but is kept as written, so its
label is missing. `["books","books"]` shows two chips. The app never writes either.
Fix: `CONSUMER_CITY_KEYS.includes(...)` and a `Set`.

### 8. Pre-existing, paid mode only: the intro covers the feed after the checkout return

In the run for finding 5 the `hook` step opened over the page, because the gate decides before the return marks onboarding
complete. This change does not touch that order. Not run on a base paid build or with an active subscription. Check it before the paywall goes live.

## The questions in the brief

1. **New and returning visitors, free mode.** Finished visitors, and visitors with saved filters, see no flow and keep their filters even
   with a live copy present. Old `sessionStorage` state is ignored: someone away at Google when the release lands restarts once at
   `hook`, can finish, and is not shown the flow again.
2. **Checkout, paywall, other account, sign-out.** Sign-out and "use another account" delete the copy, and the next sign-in saves it
   again (Google and emailed link). The one gap is finding 5.
3. **Shared device.** Someone opening `/` within the hour, before the first person finished or signed out, lands on `account` and sees
   city, interests and distance. No email or name. "Not now" applies those answers to the feed. Acceptable: low sensitivity, the
   answers are on screen, and Back changes them. Finding 3 is the small remedy.
4. **Validation.** Array, string, missing, text, infinite or future time, and a non-text step all restart at `hook` without
   errors. Unknown city, interest or mobility count as not given. The key is new, so older versions are never read. Remaining: finding 7.
5. **Counters.** Flag off: `startFunnelRun` returns before any new code, so nothing is counted, as on the base (read, plus the
   existing tests; no flag-off build was driven). Flag on: no double or lost counts beyond the stated limits except finding 2. The route
   the executor had not run (code sign-in, Continue, reload) was run in paid mode: it stays on `alerts` and counts nothing twice.
6. **Open point 2.** Finding 1.
7. **Would the tests fail without the fix?** Yes. I undid 19 parts of the change one at a time: 16 made tests fail, including the return
   to `sessionStorage` (18 failures) and deletion on read (3). The other three are finding 6.

## What I ran

| Check | Result |
|---|---|
| `npm run lint` | pass |
| `npm test` | 1351 passed in 174 files |
| Placeholder production build | pass |
| `verify.mjs`, on my own free and paid builds | 43 of 43 |
| Own browser cases in Chromium, on free, paid and base free builds | 7 of 7 assertions, plus the observations above |
| Undoing parts of the change | 16 of 19 caught |
| Fix for finding 1, scratch build | works; 1 existing gate test needs changing |

## Not tested

Real Google, email, Stripe and Supabase; hosted environments; Safari, Firefox, phones and the installed app; a base paid build; a
flag-off build in a browser. The scraper is untouched, so its tests were not run.

# Recheck

**Verdict for `e0a5798f09cfa64b4226491cdb25277dbda8aaff`: pass.** Only the change since `0e17f515d5766d898fb2d6e16056eb1b72b2c488` was reviewed.

| Finding | State |
|---|---|
| 1, 4, 5 | Fixed, checked in the browser |
| 2 | Listed as a known limit, with a sound reason |
| 6 | Tests added for all three lines (read; I did not undo the lines again) |
| 3, 7, 8 | Open, left on purpose. Check 8 before the paywall goes live: the intro still covers the feed after a checkout return |
| 9 | New in this review, but the base does the same |

### 9. Low to medium, pre-existing: a resume address sends a visitor who finished back into the flow

`components/onboarding/OnboardingGate.tsx:42`, `lib/paywall/gate.ts:99-101`. `?onboarding=resume` forces the flow open even when it is marked complete.
Run in free mode, in two ways:

- Ask for the email, tap "Not now", tap the emailed link later: the flow opens at `hook` over the feed.
- Two tabs, one of them on the resume address: finish in the other, reload this one: `hook`.

The saved filters stay as they are unless the visitor completes the flow again. The base does the same: in the first review, its tab at the
resume address opened at `hook` although the flow was marked complete. This change neither causes nor worsens it, so it does not block.
Suggested fix, not tried: do not open the flow for `resume` when it is complete and there is no live copy. `?onboarding=1` stays as it is.

## The points asked for

| Point | Result |
|---|---|
| Finished or skipped visitors are not sent back in | Holds at the plain address: two reloads and a new tab, for "Not now", "Not now" after asking for the email, and finishing signed in. Exception: finding 9 |
| Signed in without a copy sees the feed | Yes, also on a second reload. With a copy and saved filters: feed, filters kept, copy deleted |
| No reopening loop, two tabs | Both tabs reloaded in turn three times stay on `account`. After finishing in the plain tab, it stays closed |
| Filters after a checkout return | Right when unchanged, changed, expired, and changed plus expired, and still right on the next visit |
| Closing removes the copy | Yes in all three free endings, on the paywall's close button and on the checkout return |

## What I ran

| Check | Result |
|---|---|
| `npm run lint` | pass |
| `npm test` | 1358 passed in 174 files |
| Free and paid production builds | pass |
| `verify.mjs` on those builds | 55 of 55 |
| Own browser cases in Chromium | 17 of 17 assertions |

Two of the 17 failed at first because my script changed the filters in the "unchanged" case. I corrected the script and ran that case again.

Not tested: as in the first review. The checkout return was run by loading its address, not through Stripe.
