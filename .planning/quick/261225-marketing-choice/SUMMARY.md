# The optional marketing choice (part E)

Plan: `PLAN.md` at f74898ecd06e8e5f5bae672b47d414593b44517f, sections 6 and 7. Design: `stitch/DESIGN.md` at d78cc507c6aae9036acca5af59dd7cfe883c3d78, sections 3 to 5. Base: `exec/privacy-fixes` ce78a144ca47bfbe15a2e709b60834e2c55de978 and `main` bcf093d12943ef01e66961594a2bbf7311171dc8, both merged in. No icon was added. No migration, no email, no hosted data.

## The flag

`NEXT_PUBLIC_MARKETING_CHOICE_ENABLED`, off unless exactly `true` or `withdraw`, read at build time.

| | Box and section | Requests | A yes | A withdrawal |
|---|---|---|---|---|
| Off (never on before) | Not there | None | Refused | Works, only for pages that are already open |
| `withdraw`: for switching off later | No box. The section only for people who have agreed, or when that cannot be read | One read in Settings | Refused | **Works, on new pages too** |
| On, 049 missing | Not there (Settings shows a locked switch until the first answer) | One read | Refused | Nothing on record |
| On, 049 applied, wording still a draft | There | Yes | **Refused, with the "not saved" message** | Works |
| On, 049 applied, wording final | There | Yes | Recorded, production only | Works |

**Once people have agreed, set the flag to `withdraw`, never to empty.** Empty would take away their switch. The app cannot tell by itself that the feature was on before without asking the server, which must not happen before it was ever on.

**The flag alone is not enough.** `MARKETING_CONSENT_IS_DRAFT` in `lib/marketing/consent-text.ts` is still `true`: the owner approved the wording, the lawyer has not answered. To switch on: lawyer's answer, 049, a final version name with that constant set to `false`, then the flag.

## What was built

- **Introduction**, account step, signed in: unticked box (`components/onboarding/MarketingChoice.tsx`). Offered only when it is certain that this person has not agreed. A tick is sent on Continue, in the background; an unticked box sends nothing. A tick never passes to the next person.
- **Settings**: section after notifications (`components/settings/MarketingEmailsSection.tsx`), with the states of the design. It starts anew for each person.
- **Shared requests**: `lib/marketing/choice.ts`. After every uncertain answer the stored choice is read again before anything is claimed. Reading waits for a change that is still on its way.
- **Route**: every request names the person the page was opened for (reading in the header `x-user-id`, so that no id is in an address). Without a name, or with somebody else signed in by now, nothing is answered or stored. A yes also names the version of the wording on the page; an older one is refused.
- **Messages in the introduction, also without the flag**: they now lie above it (`z-[160]`), at the top below its header, on the paywall too, and the failed choice and the failed sign-out stay 6 s. Other messages keep 2.5 s.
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

1. **Messages are at the top** while the introduction or the paywall is open. The design has them above the button, but the next steps have two buttons there. They cover no button and hide the heading for up to 6 s (`messages.jpg`). Decided after the review.
2. A withdrawal that a preview does not store shows "Could not save your choice" and the switch goes back to on. The design has the switch go back to off without a word, which is right only for a yes.
3. `min-h-11` alone made one-line Chinese rows 5 px taller. A negative margin keeps the 44 px and the old row height.
4. The line gap between the two parts of the box is 2 px, read from the images; the text of the design does not name it.

## Checks

| Check | Result |
|---|---|
| `npm run lint`, build with placeholder values | Pass |
| `npm test` | 1825 passed in 202 files |
| `check.sh`: Chromium, five production builds, local Postgres | 61 of 61. The pixel comparison with the base allows 2 of 255 levels: byte for byte, one or two of the 12 combinations differed in some runs (measured in two: at most 81 pixels, by 1 level) |
| `../261224-funnel-logic/db-gate.sh` (adapted: sets the flag, names the person and the version) | 4 of 4 |
| Guards broken on purpose, before the review | 11 of 12 noticed. The other one is a second safeguard: the box is also reset when the person changes |

`check.sh` covers: 360 and 390 px, zh, en and it, light and dark, flag on and off, with and without 049, recording in each language, failures, no answer, the limit, a changed account, a preview. With the flag off, the account step and Settings look the same as in the base commit in all 12 combinations. The introduction is light only, by design.

The builds with the flag on had the draft switch set to `false` in a separate copy; otherwise no yes could be recorded.

Images: `account.jpg`, `settings.jpg` (compared by eye with `1-*` and `2-*`), `messages.jpg`.

## Not tested

- Real sign-in, the hosted database, account deletion through the sign-in service.
- Real phones, screen readers, large system text, Safari and Firefox.
- The paid flow beyond the paywall screen.

## After the review

`REVIEW.md` at 1e9ad7aa16006e1ac2b9b12e443ebdd669f66584 on `review/funnel-admin`.

| Finding | Result |
|---|---|
| 1 "Not saved", but recorded | Fixed. If the second read fails too, Settings shows "could not load" with Retry |
| 2 Version of the wording | Fixed. An old yes gets 409 and the "not saved" message; a withdrawal is never refused. This changes the plan: the page now sends the version |
| 3 Message over the payment button | Fixed, checked at 360, 390 and 1280 px in three languages |
| 4 Who is signed in | Fixed for reading and saving |
| 5 Withdrawing after the switch-off | Fixed with the value `withdraw` |
| 6 Taps beside a message | Test added |

**Known limits**

- In the introduction, when the save and the second read both get no answer, the message still says "not saved", though it may be recorded. It points to Settings, which shows the truth. A more exact sentence would be a new text for the owner.
- A save that reaches the database only after the second read is not noticed until Settings is opened again.
- Browsers without the CSS selector `:has()` (before 2023) keep messages at the bottom.
