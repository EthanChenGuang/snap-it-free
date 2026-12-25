# Review: alerts and notifications in Settings again

Reviewed `d90c4ec0a612c2c9200144ac52070e18fdc0d252` against `main` `419ff9c43e152a30a6280c116ec71bb0314c9c46`, 2026-12-25.

**Verdict: pass with small edits.** F1 must be fixed before the release. The rest can follow.

| # | Severity | Before release | Finding |
|---|---|---|---|
| F1 | high | **yes** | After a change of account on the page, the alerts of the previous person are shown |
| F2 | medium | no, best together with F1 | Seven of the changed files can go back to `main` and all 1661 tests still pass |
| F3 | medium | no | Sign-out with an expired session and no connection is silent for 26 s |
| F4 | low | no | Paused alert still shown as active when only the reload of the list fails |
| F5 | low | no | Deleting twice quickly reports a failure although the alert is deleted |
| F6 | low | no | A quiet-hours request without an answer blocks all later changes, without a message |
| F7 | low | no | An error from a cancelled new alert is shown when the form is opened again |
| F8 | low | no | Push is shown as on when the owner of the device could not be checked |

## Findings

### F1 (high, fix before release): alerts of the previous person
`components/settings/ZonesSection.tsx:133-156` and `:234`. `alerts` is not cleared at sign-out, and `loading` stays false after the first load. Email-code sign-in happens on the same page, so nothing resets the section.

Reproduced in the browser: A has an alert and signs out in Settings; B signs in there with the email code.
- `/api/alerts` slow (2.5 s): B's account header is shown with A's keyword until the answer comes.
- `/api/alerts` answers 500: A's alert stays, with its menu, under "Could not load alerts".

The API and row level security are right: B gets 404 when changing or deleting A's alert. The leak is on screen only. `main` hides this section, so the release would expose it.

Same cause: a visitor with alerts who signs in on the page reads "No pushes configured" until the list arrives (reproduced, 1.5 s delay).

Fix: keep the user id with the list, as `MatchesSection` does (`{ userId, alerts }`). Show the list only when the id matches, show "Loading" until then, and ignore an answer that belongs to an earlier id. Clear `error` when the id changes. Add a unit test: A, signed out, B with a pending and with a failed request.

### F2 (medium): fixes without a test in CI
Each file put back to `main` in turn, with the five related test files and `app/api`: `AlertCreateSheet`, `NotificationsSection`, `ZonesSection`, `sign-out.ts` and `usePushSubscribe.ts` make tests fail. These seven do not. With all seven back at once the full suite is still 1661 of 1661:
- `app/api/user/notification-prefs/route.ts:48-55`: the 500 instead of defaults. This protects stored quiet hours. The unit test and `controls-check.mjs` both fake the 500, so neither reaches the route.
- `app/api/push/subscribe/route.ts:48-58` (upsert), `lib/alerts/db.ts:40-46` (retry)
- `components/settings/SettingsPageClient.tsx:34-36`: nothing in CI notices if the sections are hidden again
- `components/providers/PwaOnboardingProvider.tsx:52-57`, `components/settings/AccountHeaderSection.tsx:26-28`, `components/onboarding/SwitchAccountButton.tsx:25-31`

`controls-check.mjs` uses some of these paths, but it does not run in CI. Fix: at least a route test for the preferences read error, and one that both sections are rendered.

### F3 (medium): 26 s without an answer at sign-out
`lib/auth/sign-out.ts:14`, `components/settings/AccountHeaderSection.tsx:26`. With an expired session and no connection, `getSession()` retries the refresh. The message came after 26.5 s; until then the button looks unused. The result is right: still signed in, push device kept. `main` never shows a message here, so this is not a regression.
Fix: disable the button while waiting, and limit the wait for `getSession()` to a few seconds.

### F4 (low): paused, but shown as active
`components/settings/ZonesSection.tsx:171-186`. The PATCH works, the following GET fails: the database has the alert paused, the card says "Active" and the message is "Could not load alerts".
Fix: apply the alert from the PATCH answer to the list (and drop a deleted one) before reloading.

### F5 (low): deleting twice
`components/settings/ZonesSection.tsx:188-198`. While the first DELETE is on its way (0.7 s) the menu still works. The second gets 404 and the page says "Could not delete alert", although it is gone. In the same way, the menu still offers "Pause" while a pause is on its way.
Fix: treat 404 as deleted, and disable the menu of a card with a request on its way.

### F6 (low): quiet hours without an answer
`components/settings/NotificationsSection.tsx:136-153`. If the first PATCH never answers, later changes wait behind it. Reproduced: one request sent, the page shows 21:00, nothing is stored, no message after 3 s.
Fix: `signal: AbortSignal.timeout(10_000)` on the request; the existing error path does the rest.

### F7 (low): old error in a new form
`components/settings/AlertCreateSheet.tsx:40-43,74,84`. Save, cancel while it is saving, the request fails: the next time the form opens it starts with "Could not create alert".
Fix: clear the error when the form opens.

### F8 (low): owner of the device unknown
`lib/pwa/usePushSubscribe.ts:159-163`. When `GET /api/push/subscribe` fails, any device in the browser counts as "on", also one of somebody else. It needs the check after signing in to fail as well. Showing "on" is reasonable for the person's own device.
Fix, if wanted: a third state, "could not be checked".

## Checked and right

- **Push:** on, off, on again, reload, three clicks at once (one row); permission refused; no push support; worker never starts; somebody else's device; own device. The upsert has its unique key and its update policy (016, 017).
- **Quiet hours:** past midnight, fast changes, half-typed time, first saved and second failed (goes back to the first), unreadable settings not shown.
- **Alerts:** keyword, city, both, all cities, old zone; pause, resume, delete; the limit in the person's language; a real double click on "Save alert" creates one.
- **Links:** `?tab=alerts` and `#matches`.
- **Own data:** another person's alert gives 404 for PATCH and DELETE; a second tab hides the alerts after sign-out.
- **Stored page:** with the real service worker, no keyword or email address in any cache, while signed in and after signing out.
- **Sign-out:** offline with a valid session, server error 500, and device removal that hangs (3.1 s) all sign out.
- **Texts:** no key missing in en, it or zh; the new and changed strings are true. The rest of Settings is unchanged at 390 px for a visitor, a new account and an account with alerts.

## For the orchestrator

- The privacy page does not name alert keywords and cities, matches, or push device data (see `SUMMARY.md`, "Privacy page"). That text is the owner's decision; I do not count it as a code finding.
- `SUMMARY.md` refers to a "Recheck" in `REVIEW.md` (R1 to R3). That file is not in the repository at the reviewed commit.

## What ran

| Check | Result |
|---|---|
| `npm run lint` | clean |
| `npm test` | 1661 passed in 187 files |
| Placeholder build | ok |
| `controls-check.mjs` | 37 passed, 0 failed |
| `settings-check.mjs` | 28 passed, 0 failed |
| Own browser cases at 390 px | 22 cases and one set of 9 screenshots; F1 and F3 to F8 come from these |
| CI on the reviewed commit | 6 check-runs successful |

Local Postgres 17 with all migrations except 040, 048 and 049, PostgREST 13, production build, Chromium. Stand-ins: the sign-in service, and the browser's push service except in the stored-page case.

## Not tested

- A real push, a real iPhone, Safari and Firefox.
- Whether production has `NEXT_PUBLIC_VAPID_PUBLIC_KEY`. Without it Settings says that push is not configured on the server.
- Anything on a hosted environment.
