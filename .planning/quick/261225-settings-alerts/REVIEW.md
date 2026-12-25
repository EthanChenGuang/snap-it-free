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

# Recheck

Reviewed `9e0054dd144d1208519485f646c1a848996c28ed`, the change since `d90c4ec0a612c2c9200144ac52070e18fdc0d252`, 2026-12-25.

**Verdict: pass.** Nothing blocks the release. F1 to F7 are fixed. F8 is unchanged and listed. Five new findings can follow; N1 first.

| # | Severity | Before release | Finding |
|---|---|---|---|
| N1 | medium | no | A quiet-hours change that waits for an earlier one is lost when the person leaves Settings |
| N2 | low | no | An alert paused while the list is being read is shown as active again |
| N3 | low | no | Quiet hours saved, but the answer is lost or late: the page shows the old time |
| N4 | low | no | Sign-out stays on "Loading…" when the sign-in service never answers |
| N5 | low | no | Pause or delete done, but the answer is lost: the page says it failed |

## New findings

### N1 (medium): the second quiet-hours change is lost
`components/settings/NotificationsSection.tsx:149`. New in this change: `if (!mounted.current) return` drops waiting changes when the section goes away. It is meant for sign-out, but leaving Settings does the same.
Reproduced with 0.8 s per save: set Start to 21:00, End to 09:30, tap Home. The page showed 09:30; stored are 21:00 and the old 06:00. There is no message.
Fix: drop the change only when the person changed, not when the page did. For example, compare the user id of the current session with the id the section was made for. Add a test for each of the two.

### N2 (low): an old list overwrites a newer change
`components/settings/ZonesSection.tsx:151-152`. After creating an alert the list is read again. An alert paused during that read is shown as paused, then as active when the older answer arrives; the database has it paused. Reproduced with a 2.5 s read. By the code, a deleted alert comes back in the same way.
Fix: ignore a list answer that started before the last local change, or add the created alert from the POST answer and do not read the list again.

### N3 (low): quiet hours saved after the limit
`components/settings/NotificationsSection.tsx:151-171`. The server saved 21:00 but the answer did not come within 10 s: the page goes back to 23:00 with "Could not save quiet hours". A reload shows 21:00.
Fix: after a request without an answer, read the stored values again.

### N4 (low): sign-out without an answer from the sign-in service
`lib/auth/sign-out.ts:26`. The 5 s limit covers only reading the session. When `/logout` never answers, the button was still disabled with "Loading…" after 20 s. The push device was already removed, while the push switch still showed "on". A refused connection or an error 500 does sign out.
Fix: limit this wait too, then sign out with `scope: 'local'` or show the message.

### N5 (low): lost answer to pause or delete
`components/settings/ZonesSection.tsx:178-206`. The change is made, the answer is lost: the page says it failed and shows the old state. Trying again corrects it, for pause and for delete.
Fix, if wanted: read the list again after a request without an answer.

## Asked for, and right

- **Change of account on one page:** B never sees A's alerts, with a slow and with a failed answer. Answers to A that arrived after B signed in (match list and badge) showed nothing.
- **Session refresh:** the text typed in a new alert stays, and the list is not read again.
- **Sign-in from "Add alert":** goes on to the new alert, saves it, and leaves the page usable.
- **5 s limit of sign-out:** with a refresh that takes 7 s, the message comes after 6 s, the person stays signed in and push stays on; the next tap signs out. With an expired session and no connection, the message comes after 6 s instead of 26 s.
- **Pause and delete:** the state is right when the list cannot be read; a second quick delete gives no false error.
- **Quiet hours:** with an error answer the page goes back to the stored value.
- **Account deletion:** one tap sends nothing, the second sends one request; the person is signed out and lands on the home page. The deletion request itself was a stand-in.
- **Strings:** the six changed ones are true and match in en, it and zh. No old "push" wording is left for alerts.
- **Tests (F2):** each of the seven files put back to `main` makes one test fail. The same holds for the seven files with new behaviour put back to `d90c4ec`, and for the key per person.

## What ran on this head

| Check | Result |
|---|---|
| `npm run lint` | clean |
| `npm test` | 1680 passed in 189 files |
| Placeholder build | ok |
| `controls-check.mjs` | 40 passed, 0 failed |
| `settings-check.mjs` | 28 passed, 0 failed |
| Own browser cases at 390 px | 32 cases (22 from before, 10 new) and the screenshots |
| CI on the reviewed commit | 6 check-runs successful |

Same local setup and stand-ins as above.

## Not tested

- The points under "Not tested" above still hold.
- Late answers for the message badge and the subscription section were checked by reading the code and by the unit tests, not in the browser. The subscription section is hidden while the paywall flag is off.
