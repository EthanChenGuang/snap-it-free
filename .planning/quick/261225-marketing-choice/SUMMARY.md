# The optional marketing choice (part E)

Plan: `PLAN.md` at f74898ecd06e8e5f5bae672b47d414593b44517f, sections 6 and 7. Design: `stitch/DESIGN.md` at d78cc507c6aae9036acca5af59dd7cfe883c3d78, sections 3 to 5. Base: `exec/privacy-fixes` 471fa23e7a002b61b554c4d77130e064a5d63c8d. No migration, no email, no hosted data.

## The flag

`NEXT_PUBLIC_MARKETING_CHOICE_ENABLED`, off unless exactly `true`, read at build time.

| | Box and section | Requests | A yes | A withdrawal |
|---|---|---|---|---|
| Off | Not there | None | Refused | Works, for pages opened before it was switched off. Adds a row only after an earlier yes |
| On, 049 missing | Not there (Settings shows a locked switch until the first answer) | One read | Refused | Nothing on record |
| On, 049 applied, wording still a draft | There | Yes | **Refused, with the "not saved" message** | Works |
| On, 049 applied, wording final | There | Yes | Recorded, production only | Works |

**The flag alone is not enough.** `MARKETING_CONSENT_IS_DRAFT` in `lib/marketing/consent-text.ts` is still `true`: the owner approved the wording, the lawyer has not answered. To switch on: lawyer's answer, 049, a final version name with that constant set to `false`, then the flag.

## What was built

- **Introduction**, account step, signed in: unticked box (`components/onboarding/MarketingChoice.tsx`). Offered only when it is certain that this person has not agreed. A tick is sent on Continue, in the background; an unticked box sends nothing. A tick never passes to the next person.
- **Settings**: section after notifications (`components/settings/MarketingEmailsSection.tsx`), with the states of the design. It starts anew for each person.
- **Shared requests**: `lib/marketing/choice.ts`. Without an answer, the stored choice is read again before anything is claimed. Reading waits for a change that is still on its way.
- **Route**: the page names the person it was opened for; if somebody else is signed in by now, the answer is 409 and nothing is stored.
- **Messages in the introduction, also without the flag**: they now lie above it (`z-[160]`), and the failed choice and the failed sign-out stay 6 s. Other messages keep 2.5 s.
- **Switches in Settings, also without the flag**: 44 px to touch.
- **Old ticks**: the base branch already deletes them; nothing reads them.

## Limit and deletion

- Agreeing: 10 times within 24 hours, counted by the function in 049. Withdrawing has no limit.
- Deleting the account deletes the record: `lib/account/delete-account.ts` deletes the sign-in account, and 049 deletes the rows with it (`on delete cascade`). Nothing is missing. Checked on the local database by deleting the account row, not through the hosted sign-in service.
- **049 needs no change**, unless the lawyer wants proof kept after deletion.

## New texts, for the owner

Not in the approved designs, not checked by a native reader. Shown in Settings and in the introduction when the daily limit is reached (`settings.marketing.limited`):

| Language | Text |
|---|---|
| en | You switched these emails on too many times. Please try again in 24 hours. |
| it | Hai attivato queste email troppe volte. Riprova tra 24 ore. |
| zh | 这些邮件开启的次数过多，请 24 小时后再试。 |

All other texts are the approved ones, word for word.

## Differences from the design

1. **The message covers the top edge of "Turn on alerts".** The design drew it on the account step, where only one button is below it. The next step has two (`messages.jpg`, left). The text can be read and most of the button can be tapped; it goes after 6 s. Left as designed; to be decided.
2. A withdrawal that a preview does not store shows "Could not save your choice" and the switch goes back to on. The design has the switch go back to off without a word, which is right only for a yes.
3. `min-h-11` alone made one-line Chinese rows 5 px taller. A negative margin keeps the 44 px and the old row height.
4. The line gap between the two parts of the box is 2 px, read from the images; the text of the design does not name it.

## Checks

| Check | Result |
|---|---|
| `npm run lint`, build with placeholder values | Pass |
| `npm test` | 1754 passed in 200 files |
| `check.sh`: Chromium, production builds, local Postgres | 49 of 49 |
| `../261224-funnel-logic/db-gate.sh` (one line added: it sets the flag) | 4 of 4 |
| Guards broken on purpose | 11 of 12 noticed. The other one is a second safeguard: the box is also reset when the person changes |

`check.sh` covers: 360 and 390 px, zh, en and it, light and dark, flag on and off, with and without 049, recording in each language, failures, no answer, the limit, a changed account, a preview. With the flag off, the account step and Settings are the same pixels as the base commit in all 12 combinations. The introduction is light only, by design.

The builds with the flag on had the draft switch set to `false` in a separate copy; otherwise no yes could be recorded.

Images: `account.jpg`, `settings.jpg` (compared by eye with `1-*` and `2-*`), `messages.jpg`.

## Not tested

- Real sign-in, the hosted database, account deletion through the sign-in service.
- Real phones, screen readers, large system text, Safari and Firefox.
- The paid flow with the box: the same component, not opened in the browser.
