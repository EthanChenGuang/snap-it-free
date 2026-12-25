# Review: Settings follow-up

Reviewed `2fd403ae3d07eb7ace9beb2e93aee836520ade57` against `main` `694693a1692049ec28d802e832b1bf2eecf47bcc`, 2026-12-25.

**Verdict: pass.** Nothing blocks the release. N1 to N5 and F8 are fixed. Five low findings can follow.

| # | Severity | Before release | Finding |
|---|---|---|---|
| S1 | low | no | A failed delete looks done when the list then answers 401 |
| S2 | low | no | Creating an alert is the one change left without a limit and without reading the list after a lost answer |
| S3 | low | no | A list answer that breaks off is shown as "No alerts yet" |
| S4 | low | no | Quiet hours: first save stored without an answer, second refused: the page shows the oldest values |
| S5 | low | no | No unit test that a new alert appears in the list |

## Findings

### S1 (low): 401 counts as an empty list
`components/settings/ZonesSection.tsx:155-161, 222`. The DELETE gets no answer and the list then answers 401 (the session ended in between). `loadAlerts` returns an empty list, so the alert counts as deleted. Reproduced: the alert is still in the database, the page says "No alerts yet", with no error. When the list fails in any other way, the error is shown and the alert stays.
Fix: return null with the load error for 401 too.

### S2 (low): creating an alert
`components/settings/AlertCreateSheet.tsx:67-91`. Not new in this branch, but the same fault as N5.
- Stored, but the answer is lost: "Could not create alert — try again". Trying again makes a second, equal alert. Reproduced: 2 rows.
- No answer at all: the form still says "Saving…" after 13 s.

Fix: use `fetchWithLimit`; without an answer, read the list and look for the new alert before showing the error.

### S3 (low): a list that breaks off
`components/settings/ZonesSection.tsx:159, 169`. `response.json()` throws, nobody catches it, and the page says "No alerts yet". Reproduced with a cut-off answer. `main` does the same.
Fix: treat an unreadable body like a failed read.

### S4 (low): two quiet-hours changes, both with a problem
`components/settings/NotificationsSection.tsx:163-166`. The first save is stored but its answer is lost; the second gets an error 500. The page goes back to 23:00 while 21:00 is stored. It does say "Could not save quiet hours", and a reload shows the right time.
Fix: keep what was read after the first save (`dndSaved.current = stored`) before the check for a newer change.

### S5 (low): test gap
With `AlertCreateSheet.tsx` put back to `main`, all 188 related tests still pass, although the new alert would not reach the list. `controls-check.mjs` covers it, but does not run in CI.

## Asked for

- **Waiting quiet hours and another person:** four quick changes by A, sign-out, B signs in on the same page. Four requests were sent: one stored for A, three refused with 409. B's own hours are untouched, B sees no message, and nothing more was sent afterwards.
- **Leaving Settings:** both changes are stored; coming back shows them.
- **409:** the right person gets 200. A request without a person, as an older page sends it, gets 200. Only another person's id gets 409. The service worker does not send this request.
- **Logout that never answers:** signed out after 5.2 s, in a second tab too. After a reload: visitor, no session cookie, nothing in local storage, `/api/alerts` answers 401.
- **Other devices:** the person is told nothing. After an unanswered logout, sessions on other devices may stay. The page never says that they end, and a refused connection or an error 500 already behaves this way. No false claim, so no finding.
- **Lists read again:** after a lost answer the page shows the stored state, for pause and delete, whether the change was made or not. A real error stays visible, except in S1. The list is read again only when a change was made meanwhile, so it does not loop.
- **F8:** when the owner cannot be checked, the switch is off with the new text; the device in the browser and the stored row stay. Tapping it then gives an error and changes nothing. Once the check works again, tapping it shows "on" with the same device.
- **Removed strings and components:** no use left in `app`, `components`, `lib` or the skills, and no dynamic key reaches these groups. Types and build pass. `checkError` is there in en, it and zh and is true.

## What ran on this head

| Check | Result |
|---|---|
| `npm run lint` | clean |
| `npm test` | 1694 passed in 190 files |
| Placeholder build | ok |
| `controls-check.mjs` | 43 passed, 0 failed |
| `settings-check.mjs` | 28 passed, 0 failed |
| Own browser cases at 390 px | 42 cases (32 from before, 10 new) and the screenshots |
| Changed files put back to `main`, one at a time | 5 of 6 make a test fail (see S5) |
| CI on the reviewed commit | 6 check-runs successful |

Local Postgres 17 without 040, 048 and 049, PostgREST 13, production build, Chromium. Stand-ins: the sign-in service, and the browser's push service except in the stored-page case.

## Not tested

- A real push, a real iPhone, Safari and Firefox, anything hosted.
- Whether production has `NEXT_PUBLIC_VAPID_PUBLIC_KEY`.
- An older build of the page against the new server: only its request was imitated.
