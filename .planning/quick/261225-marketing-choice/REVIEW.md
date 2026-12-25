# REVIEW: the optional marketing choice (part E)

Reviewed 2026-12-25: `exec/marketing-choice` at `bd8e68980247b36d8d94977bee9be2b19e672890`, only the change since `exec/privacy-fixes` at `471fa23e7a002b61b554c4d77130e064a5d63c8d`. The base has its own review. This file is on `review/funnel-admin`, because this session pushes to that branch only.

## Verdict: pass with small edits

**Nothing blocks a release with the flag off and without 049.** Then nothing is shown, requested or stored.

Findings 1 and 2 must be fixed **before the flag is switched on**, finding 3 **before the paywall is switched on**.

## Findings

| # | Severity | Fix before | Finding |
|---|---|---|---|
| 1 | Medium | the marketing flag | The page can say "not saved" although the yes is on record |
| 2 | Medium | the marketing flag | A page opened before a change of wording is recorded with the new version |
| 3 | Medium | the paywall | The message covers most of the payment button for up to 6 s |
| 4 | Low | the marketing flag | Two gaps in the check of who is signed in |
| 5 | Low | no date | Switching the flag off later removes the only way to withdraw |
| 6 | Low | no date | One new behaviour has no test |

### 1. "Not saved", but recorded (medium)

`lib/marketing/choice.ts:49` and `:53`

Without an answer, the page reads the stored choice again. That is right. But an answer that only says "something went wrong" is believed, although the database may have finished the work: when the route loses the connection to the database (its own 503, `failed`), or when the host answers 504 with an HTML page.

Built with the real route and a local Postgres, in both cases:

| Action | The page says | On record |
|---|---|---|
| Tick in the introduction | Your email choice was not saved | **yes** |
| Switch on in Settings | Could not save your choice, switch off | **yes** |
| Switch off in Settings | Could not save your choice, switch on | no |

The first two leave somebody recorded as agreeing who was told the opposite. Opening Settings again shows the true state.

**Fix:** read the stored choice again for every answer except `stored: true` and the reasons that are certain (`limited`, `not_production`, `switched_off`, `draft_wording`, `not_ready`, 400, 401, 409). If that read fails too, Settings should show "could not load" with Retry instead of a position.

### 2. The record can name words the person did not see (medium)

`lib/marketing/consent.ts:72`, `lib/marketing/choice.ts:45`

The page does not send the version it shows. The route writes the version of the running code. A page opened with `draft-1` and ticked after a release with `v2` was recorded as `true|v2|en|onboarding`. The record then proves the wrong text, which is what the version is for. Pages stay open for days, and old scripts can come from a cache.

The plan says that the server sets the version itself, so this follows the plan. It becomes real with the first change of wording after the switch-on.

**Fix:** send the version from `consent-text.ts` with the choice. Refuse a yes whose version is not the current one (409, "not saved"). Never refuse a withdrawal for this reason.

### 3. The message covers the payment button (medium)

`components/ui/toast.tsx:17`

Opened with the paywall on, at 360x740 and 390x844, in English and Italian: tick, Continue, "Not now" on the alerts step, and the message is still there on the paywall. It covers 37 of the 56 px of "Unlock my feed", and a tap in the middle of the button hits the message. The label cannot be read. It goes after 6 s at most.

On the alerts step it covers 16 of 56 px of "Turn on alerts", as `SUMMARY.md` says; the middle of the button stays free.

This also applies without the marketing flag: the failed sign-out has the same position and time on the paywall. Today the paywall is off, so nobody sees it.

**Fix:** show messages at the top while the introduction or the paywall is open.

**Other layers:** between the old value 100 and the new 160 the app has only the introduction with the paywall (150) and the menu button in the header (101), which is at the other end of the screen. Dialogs and sheets are at 50, so messages were above them before. The menus (200) and the drawer (300) stay above messages.

### 4. Who is signed in (low)

- `app/api/user/marketing-consent/route.ts:50`: a request without `userId` is accepted (tested: a yes gives 200). No earlier page ever sent a choice, so there is nothing to stay compatible with. **Fix:** make `userId` required.
- `lib/marketing/choice.ts:22` and `:49`: reading does not name the person. Page of A, cookie of B, and A's withdrawal gets no answer: the page reads B's "no" and shows A as withdrawn, without an error, while A's yes is still on record. This needs a change of account in another tab and a lost answer at the same moment. **Fix:** let the answer to the read carry the user id, and treat another id as "could not be read".

### 5. Switching the flag off again (low)

With the flag off, a person who agreed earlier sees no section, and nothing else in the app lets them withdraw. `.env.example` warns about this, and the plan does too, so it is a known limit. `SUMMARY.md` should say it in the "Off" row: withdrawing works only for pages that are already open. **Fix, if wanted:** keep the section for people who have agreed.

### 6. Tests (low)

14 errors were put in, one at a time. The unit tests noticed 12, and the browser check covers the 44 px. Neither notices when the area beside a message takes taps again (`pointer-events-none`, `components/ui/toast.tsx:17`). **Fix:** one assertion.

## What was checked

| Question | Result |
|---|---|
| Flag off | No box, no section, no request, no row. Account step and Settings are the same pixels as the base in all 12 combinations. A yes is refused, a withdrawal still works |
| Unticked box | Never sends anything and never withdraws. Whoever has agreed sees no box |
| Change of account | The tick does not pass on. Page of A with the cookie of B: 409, nothing stored for either |
| Double tap | Two requests, one row. 30 yes at the same time: one row |
| Draft wording, preview, missing 049 | A yes is refused in each case, and the person is told, except for the switch in a preview, which goes back without a word, as designed |
| Limit | Ten yes accepted, the eleventh refused, all twelve withdrawals accepted. Counted per person: another person is not affected. One second after 24 hours the oldest yes no longer counts |
| Wording | In en, it and zh, the text on screen has the hash that belongs to the recorded version and language, in the introduction. In Settings it equals the stored text |
| Complexity | Reasonable. All requests are in one small file |

| Command | Result |
|---|---|
| `npm run lint` | Pass. The first run failed on files of an earlier build of another branch; after deleting that build it passed |
| `npm test` | 1754 passed in 200 files |
| Builds | Pass: flag off, flag on, flag and paywall on, and the base |
| `check.sh`, with the base for the pixel comparison | 49 of 49 passed |
| `261224-funnel-logic/db-gate.sh` | 4 of 4 passed; check 049 passed |
| Own cases, page and real route on a local Postgres, with and without 049 | 10 of 10 ran as expected; findings 1, 2 and 4 come from them |
| Own browser cases on the paid flow | 4 of 4 ran; finding 3 comes from them |

The builds with the flag on had the draft constant set to `false` in a separate copy, as in the branch's own check. All people and data were invented. The own cases are not committed.

## Not tested

- Real sign-in, the hosted database, account deletion through the sign-in service. The tests replace the sign-in service.
- Real phones, screen readers, large system text, Safari and Firefox.
- The build with the flag on and the wording still a draft was not opened in a browser; the refusal was tested in the route.
- The paid flow in Chinese.
