# Alerts and notifications in Settings again (2026-12-25)

Branch `exec/settings-alerts`, base `419ff9c43e152a30a6280c116ec71bb0314c9c46`. The owner decided to show both sections again.
`lib/features/settings.ts` had no other use and is gone. No migration.

## Broken and fixed

Found by using every control in a browser (`controls-check.mjs`): 20 of 37 checks passed with the sections just switched on, 37 of 37 after the fixes. With the cases added after the review: 40 of 40.

| Control | Before | Now |
|---|---|---|
| Push, shared browser | Shown as on although the device was somebody else's | The owner is checked first |
| Push, no service worker | The switch stayed grey for ever | Says after 10 s that it did not work |
| Push, visitor | Grey without a reason | "Sign in to create and manage alerts" |
| Push, iPhone after "Continue without push" | "Not supported in this browser", no way back to the guide | "Install app" always opens the guide |
| Push, turning off fails | "Could not enable push" | Names the right problem |
| Quiet hours, quick changes | An earlier, slower request could win | One request after the other |
| Quiet hours, half-typed time | Error, and the field jumped back | Waits for a full time |
| Quiet hours cannot be read | Defaults shown; changing them overwrote the stored ones | Not shown |
| Sixth alert, created or resumed | Message always in Chinese | In the person's language |
| Alerts cannot be read | "No pushes configured", with no error at all when offline | Only the error |
| Pause or delete without a connection | Nothing happened | Says so |
| Keyword and region labels | Chinese colon in English and Italian | Own punctuation |
| Alert without push | Not explained | Existing note: matches appear in the badge and in New matches |

A fresh sign-in can be refused for a moment by the database API; alerts and quiet hours are now read again in that case, as elsewhere.

From `REVIEW.md`, "Recheck":
- R1: with an expired session and no connection, signing out leaves push on and shows a message.
- R2: the check after signing in reads the device again and leaves one that was turned on meanwhile.
- R3: turning push on again keeps the person's working device; the stored row is updated, not deleted first.

## Removed: a control without effect

"Sound alerts" stored a choice that nothing read; the app has no sound. The switch, its strings and the stored field are gone.

## Strings (en, it, zh)

- New: `settings.push.unsubscribeError`, `settings.signOutError`.
- Changed: `settings.push.description`. "Real-time alerts" was not true: the job runs twice a day.
- Removed: `settings.sound`.
- After the review, alerts are called alerts: `settings.zones.sectionTitle`, `addZone`, `unnamed`, `emptyTitle`, `emptyDescription`, `menuLabel`.

## Checked and right

- Create with keyword, city, both, and all cities; pause, resume, delete; alerts with an old zone; all without migration 040.
- Permission refused; browser without push; iPhone in a browser tab.
- Quiet hours past midnight. The job uses Rome time, also at midnight and in summer.
- `/settings?tab=alerts` opens a new alert for a signed-in person; a visitor sees the page with the sign-in hint. `/settings#matches`: earlier check, 28 of 28 again.

## Limits

- Five active alerts per person, enforced by the database (052), also for requests past the app.
- Not bounded: paused alerts (create, pause, repeat), and the keyword length for requests past the app (the app allows 100 characters). Tried locally as a signed-in person: 200 paused alerts with 5000 characters each were accepted.
- The job reads only active alerts, but five per account with very long keywords would still be read in every run. A small migration could limit both.

## After the review (`REVIEW.md` on `review/settings-alerts`)

| # | Result |
|---|---|
| F1 | Sections that keep something of a person start anew for the next one (`components/settings/per-person.tsx`): alerts, notifications with quiet hours, account, subscription. The two badge counts are kept with the person's id |
| F2 | Tests for all seven files; each put back to `main` alone makes one fail |
| F3 | The button is disabled and says "Loading…"; the wait for a session that cannot be renewed ends after 5 s |
| F4 | The answer to a change is applied to the list, which is not read again |
| F5 | 404 counts as deleted; the menu is locked while a change is on its way |
| F6 | Saving quiet hours ends after 10 s, with the usual message |
| F7 | The form opens without an old error |
| F8 | Left: push is shown as on when the owner of the device cannot be checked. It needs a third state and a new string |

The same fault as F1, found elsewhere in Settings:
- Quiet-hours changes still waiting when a person signed out would have been stored for the next person.
- The first of the two taps that delete the account stayed for the next person, who would have needed only one.
- A late answer could show the previous person's number of matches or messages in the badge.

## Not changed, to decide

- There is no control to edit an alert: delete it and create a new one. The server can do it.
- "Updated 3 d ago" is the time of creation; pausing does not change it.
- The gap between alert cards is larger than between other cards in Settings (`alerts-*.jpg`).
- Quiet hours are Rome time and the page does not say so. The same start and end means all day. They show only in a browser where push is on.
- `AlertsSection`, `PushToggleSection` and `ProfileSection` are used nowhere.

## Privacy page (not changed)

- "Information we collect" names "notification and zone preferences you save in Settings". Not named: the keywords and cities of alerts, the stored matches, and for push the device address with its keys and the browser's user agent.
- "Service providers" does not say that pushes go through the push service of the browser (Google, Apple, Mozilla or Microsoft).
- "Send alerts you opt into" and the text about deleting the account still hold.
