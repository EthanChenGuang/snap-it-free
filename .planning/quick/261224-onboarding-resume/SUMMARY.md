# Onboarding answers survive the emailed link and a reload

Base: `868dd5b90893d3c6ad3cd7571b21aa15a3a86db4`. Branch: `exec/onboarding-resume`.

## Reproduced

On production builds of the base commit, free and paid, the flow restarted at `hook` without answers when the emailed link
opened in a new tab (account step and paywall) and when the page was reloaded after the Google return.

## The fix

- The saved copy moves from `sessionStorage` to `localStorage` (`shoumanwu_onboarding_resume_v3`): the step, city, interests,
  way of travelling, whether location was granted, and the time. No email, no account, no counter data.
- It is first written when the visitor leaves to sign in, or on the paywall, as before. It is no longer deleted when read:
  it follows this run on every step after the first, also when the visitor goes Back and changes an answer.
- It expires one hour after the last save. Unknown steps or a time in the future reject it; unknown answers count as not given.
- It is deleted when the flow finishes, is skipped or closed, on any sign-out, on the checkout return, when free onboarding
  stays closed because feed filters are saved, and, once expired, on the next visit to the feed.
- In free mode, a live copy now means an unfinished flow, so a visitor who signed in and reloads the plain address gets back to
  their step. Before, they were taken for an existing user and the answers were discarded.
- The checkout return no longer applies the copy to the feed filters: the onboarding paywall has already written them, and the
  copy may be from another person who left the paywall within the hour.
- Signing out on the paywall ("use another account") also deletes it, so the paywall saves again before the next sign-in.
- Full browser storage crashed the page at the last step, before this change too. `writeFilterPrefs` now ignores that error.

## Counters

- A reload on the account or alerts step now continues the count. Before, it stopped, which overstated exits at `account`
  (first known limit in `261224-onboarding-funnel/SUMMARY.md`). The saved step only moves forward, so nothing is counted twice.
- By the same rule, a code sign-in followed by a reload should no longer count `account` to `alerts` twice (third limit there).
- Unchanged: a reload on the paywall stops the count, because it cannot be told from Back from Stripe.
- **Known limit, new:** if the visitor leaves for more than an hour after asking for the email and then reloads the plain
  address, the copy has expired and a second start is counted. This overstates exits at `account`. Avoiding it would need a mark
  on the device that serves only the counters, which the funnel plan rules out without consent.
- Unchanged: a visitor who continues in two open tabs is counted in both.

## Behaviour to know about

- Someone who left to sign in and opens the plain address in another tab within the hour now continues at the account step.
  Before, that tab started again. On a shared device, the next person could see those answers for up to an hour if the flow
  was neither finished nor signed out of.
- Someone who leaves the flow to sign in, then signs in elsewhere in the app within the hour and has no saved filters, sees the
  flow again at their step.
- Each save restarts the hour, so the limit is one hour after the last use of the flow (review finding 3, left as it is).
- Not changed: with browser storage blocked completely, the whole app fails to load, on the base commit too.

## Privacy page

No sentence describes browser storage, in any of the three languages, so none becomes false. Nothing was changed.
The nearest sentence is `collectBody`: "Account details (name, email, profile picture) when you sign in; listings, messages, and
favorites you create; notification and zone preferences you save in Settings." It does not mention onboarding answers, which
were already kept in the browser as feed filters. Optional addition, for the owner to approve:

> Your onboarding answers (city, interests, distance) are kept in your browser. While you sign in, a temporary copy lets you
> continue where you left off; it is used for up to one hour.

## Evidence

| Check | Result |
|---|---|
| `npm run lint` | pass |
| `npm test` | 1358 passed in 174 files |
| Placeholder production build | pass |
| `verify.mjs --repro` on the base commit, before the review | 1 of 6: both cases fail, as reported |
| `verify.mjs` on the fix | 55 of 55 |
| `scripts/verify-onboarding-funnel.mjs --baseline 868dd5b90893d3c6ad3cd7571b21aa15a3a86db4` | 41 of 41 |

`verify.mjs` covers, in Chromium: both cases, normal finish, skip, Back with a changed answer, expiry, two tabs, sign-out,
another account, and storage that refuses the answers. Sign-in, email and the database are local stand-ins.

## Changes after the review of `0e17f515d5766d898fb2d6e16056eb1b72b2c488`

| Finding | Resolution |
|---|---|
| 1, 4, 5 | Fixed, see "The fix". The gate test that asserted the old behaviour of 1 was changed |
| 2 | Known limit, see "Counters" |
| 3, 7, 8 | Left, as asked. 8 (the intro covers the feed after the checkout return) should be checked before the paywall goes live |
| 6 | Tests added; removing each of the three lines now fails one |

## Not tested

Real Google, email and Stripe, hosted environments, Safari, Firefox and phones. An emailed link opened in a different browser
still restarts the flow, because browsers do not share storage; the emailed code avoids that.
