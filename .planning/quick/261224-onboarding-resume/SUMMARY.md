# Onboarding answers survive the emailed link and a reload

Base: `868dd5b90893d3c6ad3cd7571b21aa15a3a86db4`. Branch: `exec/onboarding-resume`.

## Reproduced

On production builds of the base commit, free and paid, the flow restarted at `hook` without answers when the emailed link
opened in a new tab (account step and paywall) and when the page was reloaded after the Google return.

## The fix

- The saved copy moves from `sessionStorage` to `localStorage` (`shoumanwu_onboarding_resume_v3`): the step, city, interests,
  way of travelling, whether location was granted, and the time. No email, no account, no counter data.
- It is first written when the visitor leaves to sign in, or on the paywall, as before. It is no longer deleted when read:
  it follows the flow on the account and alerts steps.
- It expires one hour after the last save. Unknown steps or a time in the future reject it; unknown answers count as not given.
- It is deleted when the flow finishes, is skipped or closed, on any sign-out, when free onboarding is closed for a
  signed-in visitor, and, once expired, on the next visit to the feed.
- Signing out on the paywall ("use another account") also deletes it, so the paywall saves again before the next sign-in.
- Full browser storage crashed the page at the last step, before this change too. `writeFilterPrefs` now ignores that error.

## Counters

- A reload on the account or alerts step now continues the count. Before, it stopped, which overstated exits at `account`
  (first known limit in `261224-onboarding-funnel/SUMMARY.md`). The saved step only moves forward, so nothing is counted twice.
- By the same rule, a code sign-in followed by a reload should no longer count `account` to `alerts` twice (third limit there).
  That exact route was not run in a browser.
- Unchanged: a reload on the paywall stops the count, because it cannot be told from Back from Stripe.
- Unchanged: a visitor who continues in two open tabs is counted in both.

## Behaviour to know about

- Someone who left to sign in and opens the plain address in another tab within the hour now continues at the account step.
  Before, that tab started again. On a shared device, the next person could see those answers for up to an hour if the flow
  was neither finished nor signed out of.
- Not changed: in free mode, a visitor who signs in with the emailed code at the plain address and reloads before finishing is
  treated as an existing user. The flow closes and the answers are not applied (read from the code, not run).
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
| `npm test` | 1351 passed in 174 files |
| Placeholder production build | pass |
| `verify.mjs --repro` on the base commit | 1 of 6: both cases fail, as reported |
| `verify.mjs` on the fix | 43 of 43 |
| `scripts/verify-onboarding-funnel.mjs --baseline 868dd5b90893d3c6ad3cd7571b21aa15a3a86db4` | 41 of 41 |

`verify.mjs` covers, in Chromium: both cases, normal finish, skip, Back with a changed answer, expiry, two tabs, sign-out,
another account, and storage that refuses the answers. Sign-in, email and the database are local stand-ins.

## Not tested

Real Google, email and Stripe, hosted environments, Safari, Firefox and phones. An emailed link opened in a different browser
still restarts the flow, because browsers do not share storage; the emailed code avoids that.
