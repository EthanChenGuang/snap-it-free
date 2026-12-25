# Settings follow-up (2026-12-25)

Branch `exec/settings-followup`, base `694693a1692049ec28d802e832b1bf2eecf47bcc`. Findings from the "Recheck" in `REVIEW.md` on `review/settings-alerts`. No migration, no new design.

| # | Result |
|---|---|
| N1 | Waiting quiet-hours changes go on after the person leaves Settings; coming back waits for them. Each one names the person it was made for, and the server refuses it (409) when somebody else is signed in |
| N2 | A new alert is added from the answer, without reading the list again. A list read before the last change is thrown away and read again |
| N3 | After a save without an answer, the stored quiet hours are read and shown; an error only when they differ |
| N4 | A logout request ends after 5 s. The session in this browser ends as with a refused connection; sessions on other devices stay |
| N5 | After a pause or delete without an answer, the stored list decides whether it failed |
| F8 | When it cannot be checked whose device it is, the switch is off and the text says so |

Requests of these sections now end after 10 s without an answer (`lib/fetch-with-limit.ts`).

Removed: `PushToggleSection`, `AlertsSection`, `ProfileSection` (used nowhere) and `iosDismissed`.

Strings (en, it, zh)
- New: `settings.push.checkError`.
- Removed with the components: `settings.profileTitle`; `settings.alerts.` sectionTitle, createButton, allZonesShort, emptyTitle, emptyDescription, enabled, disabled; `settings.push.` iosInstallRequired, howToInstall. Unused since the matches list hides when empty: `settings.matches.` emptyTitle, emptyDescription, loadError.

Checks: `controls-check.mjs` in `../261225-settings-alerts/` has three new cases, 43 of 43; `settings-check.mjs` 28 of 28.

Limits
- Closing the tab or loading another address still drops changes that wait; the one on its way is finished.
- If the person signs out and in again as themselves while a change waits, it is stored for them.
- Some strings were unused before and are left: `settings.alerts.` zoneLabel, zoneHint, mapCta; `settings.zones.` unnamed, defaultDescription, keywordAllZones, keywordInZone, zoneOnly; `settings.` profileInformation, close, languageNote.
