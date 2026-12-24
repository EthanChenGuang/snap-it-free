# The introduction no longer covers the feed for finished visitors

Base: `ac375b0d0b1ee1ce8714fcfb3853e098d105cdbf`. Branch: `exec/onboarding-reopen`.
Findings 9 and 8 of the review in `261224-onboarding-resume` (`2b9e8cd72db37d1658505b8b4a05036d00e53e76`). Both reproduced, both fixed.

## Finding 9: the emailed link reopened a flow that had ended (free and paid)

**Cause.** `?onboarding=resume` forced the flow open, whether or not it had ended.

**Fix** (`components/onboarding/OnboardingGate.tsx`). If the flow has ended and no live saved copy exists, the gate removes
`onboarding` and `resume_step` from the address and applies the ordinary rules. Other parameters stay, including the sign-in code,
so the link still signs the visitor in.

| Visitor on the resume address | Result |
|---|---|
| Finished, "Not now" or paywall closed; no copy or an expired one | feed, plain address |
| Unfinished: live copy, expired copy or another browser | flow, as before |
| Ended earlier, then started again with `?onboarding=1` and left to sign in | continues, because a live copy exists |
| `?onboarding=1` | always the flow, as before |

## Finding 8: the introduction covered the feed after checkout (paid only, not live)

**Cause.** The gate decides before `CheckoutReturnFromUrl` marks the flow complete. Looking at `?checkout` in the gate's effect is
not enough: the feed removes it in an effect that runs earlier.

**Fix.** The gate reads the address while it first renders, and stays closed for `checkout=success` and `checkout=pending`.
The same test is now shared with `CheckoutReturnFromUrl` (`isPaidCheckoutReturn` in `lib/paywall/checkout-return.ts`).

**Counters.** The unwanted opening also counted a second `start>hook` for each checkout. It no longer does.

## Not changed

`checkout=cancel` still opens the flow for an unfinished visitor. From reading the code, not run: it starts at `hook`, not on the
paywall, because a saved `paywall` step is only used on the resume address. Worth a decision before the paywall goes live.

## Evidence

| Check | Result |
|---|---|
| `npm run lint` | pass |
| `npm test` | 1374 passed in 174 files (16 new; 7 of them fail without the fix) |
| Placeholder production build | pass |
| `261224-onboarding-resume/verify.mjs`, extended, on the base commit | 66 of 74: the 8 failures are the two findings and the double count |
| The same on the fix, free and paid production builds | 74 of 74 |
| `scripts/verify-onboarding-funnel.mjs --baseline ac375b0d0b1ee1ce8714fcfb3853e098d105cdbf` | 41 of 41 |

New browser cases: the link after "Not now", after finishing in another tab, after closing the paywall, in another browser, with an
expired copy; `?onboarding=1` on a finished visitor; and the return from checkout, not active yet and active, each with a reload.

## Not tested

Real Google, email, Stripe and Supabase: all are local stand-ins. The `pending` return goes through the real return route without
Stripe keys; the `success` return loads the address that route redirects to, with an active subscription in the stand-in.
Hosted environments, Safari, Firefox and phones. The Preview-only rule that shows the flow on every visit has a unit test only.
