# Onboarding interests and the feed's category filter

**Report checked:** "an interest picked in the onboarding does not set the category filter of the feed."

**Result:** not true for the normal routes. One narrower loss was real and is fixed.

## The bug

After a cancelled Stripe checkout (`/?checkout=cancel`) the onboarding reopens on its first step with no answers. Skipping
it and closing the paywall wrote those empty answers over the saved filters. An unanswered city kept the saved city, but
unanswered interests were written as "no category filter".

`onboardingFilterPrefs` (`lib/paywall/onboarding-interests.ts`) now keeps the saved categories when nothing was picked.
Picking "Everything" still clears them. The same rule applies to a forced `?onboarding=1` run that is skipped.

This needs the paywall flag, so free onboarding was not affected by it.

## Evidence

Production builds, `VERCEL_ENV=production`, Chromium, local stand-in for Supabase with 68 listings (17 categories, 2 cities).
Each run compared stored filters, filter pills and the listing cards shown (the count on the locked feed) with the picks.

| Route | Before | After |
|---|---|---|
| Free, "Not now": each of the 7 interests alone, three, all seven, "Everything", reload | pass | pass |
| Free: nothing picked and skip; pick then skip; go back and change | pass | pass |
| Free: Google return; email code in the same tab | pass | pass |
| Paid: close the paywall; Google return on the paywall; checkout success and pending | pass | pass |
| Paid: checkout cancelled, flow skipped, paywall closed | **categories lost** | pass |
| Free: emailed link opened in a new tab, flow skipped there | answers lost | not changed |
| Free: page reloaded after the Google return, before Continue, then skipped | answers lost | not changed |

The listing query never carries a category: the feed downloads every listing and filters in the browser, by design.
"Everything" is the first chip, and picking it (or all seven) means no filter. `free-onboarding.mjs` and the unit walk click
the first chip, so they always end without a category filter. That may be where the report came from; it is not confirmed.

## Open

In the last two rows the flow restarts from its first step and all answers are gone, the city included. The answers live in
`sessionStorage`, which a new tab does not share, and are deleted as soon as they are read. A visitor who answers again gets
the right filter. Keeping them would need a longer-lived store with an expiry, and touches the onboarding counters.

## Not tested

Real Google, email and Stripe (all stubbed), a hosted environment, real listings, the location (map) mode.
