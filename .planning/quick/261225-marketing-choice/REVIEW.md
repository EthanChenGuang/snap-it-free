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

# Recheck

Rechecked 2026-12-25: `exec/marketing-choice` at `821f4a0630613e4967fa916eae13ac219e9bfcca`, the change since `bd8e68980247b36d8d94977bee9be2b19e672890` without the merged parts, and the merges. `main` is at `e40d4c89313ba4741c8c9d3497175e64ef7e6dda`. Everything above this heading describes the earlier commit.

## Verdict: pass

**Nothing blocks the release with the flag empty.** All six findings are fixed. One small point is left, for before the flag is switched on (R1).

| Earlier finding | Now |
|---|---|
| 1. "Not saved", but recorded | Fixed. After a lost connection to the database and after a 504 page, the introduction and Settings show what is stored. If that cannot be read either, Settings says "could not load" with Retry |
| 2. Version of the wording | Fixed. A page with an older wording cannot record a yes, and the person is told. A withdrawal from the same page is accepted |
| 3. Message over the payment button | Fixed. It is below the header and covers no button |
| 4. Who is signed in | Fixed. Saving without a person gives 400. Reading or saving for somebody else gives 409. The lost withdrawal now reads "could not load" |
| 5. Switching off later | Fixed with the value `withdraw`, see below |
| 6. Taps beside a message | Fixed, with a test |

## Finding

**R1. In the introduction, "not saved" can still be wrong (low, before the marketing flag goes on).** `components/onboarding/MarketingChoice.tsx:40`: when the save and the second read both fail, the message says that the choice was not saved, although the yes may be on record. My case with both failures shows this. `SUMMARY.md` names it as a known limit, and the message points to Settings, which shows the truth. **Fix:** a sentence for this case, for example "We could not confirm your email choice. You can check it in Settings." It is a new text, so the owner has to approve it.

## The points asked about

| Question | Result |
|---|---|
| Merge | Both merges are clean, without changes by hand. Merging this head into `main` gives exactly the files of this head |
| Flag empty | No request, no row, no box, no section. The same pixels as `main` |
| Pixel comparison with a tolerance of 2 levels | **It hides nothing here.** I compared without a tolerance: account step and Settings, three languages, 360 px light and 390 px dark, 12 pictures: 0 pixels differ from `main`. Position, size and colours of the elements differ only where intended: the touch areas of the switch and of "Not you?", and the empty message area |
| Place of the sign-out message | 10 sizes from 320x568 to 1920x1200, also landscape, three languages, on the account step with the flag empty and on the paywall: below the header, no button covered, nothing over the message. It hides part of the heading for up to 6 s, as described |
| Messages on other pages | Sign-out message in Settings at 390 and 1280 px: same place, size and colours as on `main` |
| `withdraw` | No question and no request in the introduction. People without a yes see nothing in Settings. People with a yes can withdraw, also after a change of wording and after an uncertain answer, and cannot agree again. A yes is refused by the route. Any other spelling, such as `Withdraw`, counts as off |
| A yes by mistake | None found. Double tap, change of account, old wording, missing 049, draft, preview and all uncertain answers were run again |

**To remember at the switch-off:** the flag must be set to `withdraw`, not emptied. Emptied, people who agreed lose their switch. `.env.example` and `SUMMARY.md` say so.

## What was run

| Command | Result |
|---|---|
| `npm run lint` | Pass |
| `npm test` | 1825 passed in 202 files |
| Builds | Pass: flag empty, `true`, `withdraw`, `true` with the paywall, and `main` |
| `check.sh` | 61 of 61 passed |
| `261224-funnel-logic/db-gate.sh` | 4 of 4 passed; check 049 passed |
| Own cases, page and real route on a local Postgres, with and without 049 | 12 of 12 passed |
| Own browser cases | 33 of 33 passed: 20 on the sign-out message, 1 on other pages, 12 exact pictures |
| Deliberate errors in the new code | 10 put in, all 10 noticed by the unit tests |

The builds with `true` had the draft constant set to `false` in a separate copy.

## Not tested

- Real sign-in, the hosted database, account deletion through the sign-in service.
- Real phones with a notch, screen readers, large system text, Safari and Firefox. Browsers without `:has()` keep messages at the bottom, as `SUMMARY.md` says.
- A build with the flag on and the wording still a draft in a browser; the refusal was tested in the route.
