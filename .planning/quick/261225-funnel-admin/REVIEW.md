# REVIEW: the onboarding report page, /admin/onboarding

Reviewed 2026-12-25: `exec/funnel-admin` at `5f6174ccb85a6ddd9ab38ffaca684fe8c86a7f3c` against `main` at `3b91bdee0b58c36242bbb4c9b4f2fbc43f40c000`. Both were the branch heads.

## Verdict: pass with small edits

**No finding has to be fixed before the release.** Without migration 049 the page only says that counting is not switched on, and that is true. Findings 1 and 2 should be fixed **before counting is switched on** (step G6 of the plan), because from then on the page shows numbers.

No arithmetic error and no access problem was found.

## Findings

| # | Severity | Before the release? | Finding |
|---|---|---|---|
| 1 | Medium | No; before counting starts | Hidden counts can still be worked out in more cases than stated, and the page says they cannot |
| 2 | Medium | No; before counting starts | "Target reached, about ±5" describes 56 days, but no view shows those 56 days |
| 3 | Low | No | "No data yet" also appears when there is older data, and it hides the target |
| 4 | Low | No | "28 days counted" is shown even if counting began yesterday |
| 5 | Low | No | Five behaviours that no test checks |

### 1. Hidden counts (medium)

`lib/admin/onboarding-funnel.ts:218` and `:230`, `components/admin/admin-messages.ts:541`, `SUMMARY.md:24` and `:26`

The page says a second number is hidden 以免相减算出那个小数字. These cases, built with the branch's own code, show otherwise:

- **Paid, exits at 提醒.** Shown: 账号 reached 650, left 100; 付费页 reached 546. So 650 - 100 - 546 = **4**, the count shown as 少于 10 次. The step hidden in addition is 预览, which does not help: 700 - 650 = 50.
- **Free, 稍后再说 itself is small.** Shown: 账号 reached 650, left 95; 提醒 left 20; 走完引导 530. So 650 - 95 - 20 - 530 = **5**. Nothing else is hidden. In paid mode, 已经是订阅者 follows the same way: 546 - 443 - 100 = 3.
- **A day counted again.** The numbers with and without that day differ by exactly that day. This follows from how the code works.

Cause: the second step is the smallest anywhere in the flow, but the flow has separate balances: 开场 to 城市, 预览, and 账号 with 提醒. Only a second hidden step in the **same** balance protects the first. In 1,000 invented paid reports, 1,501 of 6,509 hidden exits followed exactly from the numbers shown. 834 of them were at 账号 or 提醒, where hiding the other one would have helped. In 1,000 free reports it was 375 of 6,776, nearly all at 预览.

`SUMMARY.md` names the 预览 and 开场 cases, but not the three above. Its sentence "Only hiding 'reached' would prevent that" holds for 预览 only. "A hidden number is not sent to the browser" is not quite right either: the small rest of 继续 at 账号 is worked out in the browser (`OnboardingFunnelClient.tsx:156`).

The effect is small: only operators see the page, and they can read the raw table.

**Fix, smallest first:** end the sentence on the page with 有些小数字仍可能从其他数字推算出来, instead of the promise, and correct `SUMMARY.md`. **Better, in addition:** choose the second step within the same balance, and hide a second number when an end is small.

### 2. The target sentence and the numbers below it (medium)

`components/admin/admin-messages.ts:507` and `:509`, `components/admin/OnboardingFunnelClient.tsx:136`

With 8 runs a day reaching 账号, the 56 days hold 448 and the page says 已达到，误差约 ±5 个百分点或更小. The longest view is 28 days: its 账号 row has 224 runs and ±7. The owner is told that the number is precise enough, but the only percentage on the page is less precise. The percentage for the 56 days is not shown anywhere.

After 56 days the page also says 可以按现有次数判断 for any count, even 20 runs, where the page shows no percentage at all.

**Fix:** show the exit percentage and margin at 账号 for the 56 days next to the target, with the same rules for small counts. Or say that ±5 applies to the 56 days together and that the rows below have their own margin. Below 100 runs, say that a judgement is not possible.

### 3. "No data yet" with older data (low)

`lib/admin/onboarding-funnel.ts:276`, `components/admin/OnboardingFunnelClient.tsx:272`, `components/admin/admin-messages.ts:484`

With 300 starts 50 days ago and none since, the page says 还没有数据 and that the first numbers come the day after counting starts. The target disappears as well. This will happen to the free report 28 days after a change to the paid flow, and in the 7-day view after a quiet week.

**Fix:** if `target.startedOn` is set, say 这段时间没有数据 and keep the target visible.

### 4. Days counted (low)

`components/admin/OnboardingFunnelClient.tsx:118`

With one single day of data, 计入的日子 reads 28 天. The number is the length of the period minus the days left out, so in the first four weeks a daily average made from it is wrong.

**Fix:** count from `startedOn` when it is later than `from` and the current version is shown, or call the row 时间范围内的日子.

### 5. Not covered by a test (low)

20 deliberate errors were put into the code, one at a time. The unit tests noticed 13. The browser check covers two of the others: the skeleton while numbers change, and the link on `/admin`. These five are covered by neither:

- `OnboardingFunnelClient.tsx:156`: a rest of 1 to 9 in 继续 shown as an exact number
- `:197`: the number of unchecked days not limited to the period
- `:330`: the old dates staying visible while new numbers load
- `:136`: target reached and 56 days over at the same time, wrong sentence first
- `admin-messages.ts`: the address behind the new navigation entry (the existing test compares the key only)

**Fix:** one short assertion for each.

## What was checked

| Question | Result |
|---|---|
| Access | Signed out and ordinary person: 307 to `/`, nothing read. The read checks the operator again. There is no new API route. The service key was in no answer, and no server name (table, key, allowlist) is in the browser files |
| Without 049 | True text, no error in the server log, all seven other admin pages open |
| Empty table | True text. Finding 3 is about older data, not about an empty table |
| Other database errors | Missing privilege, wrong role, invalid key, no connection, 502 with HTML, and failure of the second read: all six give 无法加载数据. Without a connection it takes about 7 s |
| Arithmetic, invented visits | 150 data sets of single visits with skips, missing steps and every end, both modes, two versions: 24,300 step rows equal a separate count |
| Arithmetic, Postgres | 4,900 rows at 1,000 a page, 24 views, including 7 and 28 days and flagged days left out or included: equal to separate SQL sums. SQL found the same three flagged days |
| 56 days | Exactly 56 full days, the first one included; one day less is not enough |
| Rome | 10 moments around midnight, both clock changes, the end of the year and a leap day: correct |
| Other admin pages | 7 pages in light and dark at 1280 px, `main` against the branch: no difference in 12 computed style values of every visible element, apart from the two intended links. No style stays behind after visiting the report; the only difference was the hover state of one link under the mouse |
| Complexity | Reasonable. The two hiding functions are the hardest part, and choosing by balance (finding 1) could replace both |

| Command | Result |
|---|---|
| `npm run lint` | Pass |
| `npm test` | 1733 passed in 192 files |
| Placeholder build | Pass, on the branch and on `main` |
| `browser-check.sh` | 81 of 81 passed |
| `261224-funnel-logic/db-gate.sh` | 4 of 4 passed; check 049 passed |
| Own cases | 21 of 21 passed: 16 on arithmetic and dates, 2 on Postgres, 3 on the page's text |

All data was invented and all databases were local. The own cases are not committed.

## Not tested

- The hosted project and a real sign-in. The checks replace the sign-in service.
- Real phones, Safari, screen readers, contrast with a tool.
- The computed styles of the other admin pages at phone width.
- A database that answers very slowly, beyond the 0.7 s delay in the browser check.

# Recheck

Rechecked 2026-12-25: `exec/funnel-admin` at `e816cf3957f8c266388a7179746f27266deabf48`, only the change since `5f6174ccb85a6ddd9ab38ffaca684fe8c86a7f3c`. `main` is still at `3b91bdee0b58c36242bbb4c9b4f2fbc43f40c000`. Everything above this heading describes the earlier commit.

## Verdict: pass with small edits

**Nothing blocks the release.** All five findings are fixed. One new sentence contradicts the plan (R1). It can first appear 56 days after counting starts, so there is time to correct it.

| Earlier finding | Now |
|---|---|
| 1. Hidden counts | Fixed. The extra hiding is gone, by decision of the orchestrator. The page says 有些小数字仍可能从其他数字推算出来, which is true, and `SUMMARY.md` agrees. Counts of 1 to 9 are still not shown directly |
| 2. Target and margin | Fixed. ±5 is said to belong to the 56 days, and the period shown has its own sentence. With 448 runs in 56 days the page now also says ±7 for the 28 days, and "no percentage" for the 7 days |
| 3. No data yet | Fixed. Older data gives 这段时间没有数据, and the target stays visible |
| 4. Days counted | Fixed. The row counts days that have rows and are not left out |
| 5. Tests | Fixed. All five errors were put in again, and each made a unit test fail |

## New findings

### R1. After 56 days the page says the opposite of the plan (medium, does not block the release)

`components/admin/admin-messages.ts:511`, shown by `components/admin/OnboardingFunnelClient.tsx:118`

With 399 runs after 56 days the page says 已满 56 天仍不够，不能下结论, and in the next sentence a margin of about ±5. The plan limits free onboarding to eight weeks and says: "If time runs out, use the margin for the number actually reached." An owner who follows the page would keep waiting or drop a usable result.

The first review asked for "a judgement is not possible" **below 100 runs** only. The new text applies it to everything below 400.

**Fix:** from 100 runs, for example 已满 56 天，可以按现有次数判断，这 56 天合计的误差约 ±N 个百分点, with N from `marginPoints` for the 56 days. Below 100, keep the new text. If the stricter rule is intended, change the plan instead.

### R2. One part of the new empty view has no test (low, does not block the release)

`components/admin/OnboardingFunnelClient.tsx:242`: without the list of days left out in the view 这段时间没有数据, all unit tests still pass, and the browser check has no such day in that view. My own case shows that it works. **Fix:** one assertion.

## What was run

| Command | Result |
|---|---|
| `npm run lint` | Pass |
| `npm test` | 1734 passed in 192 files |
| Placeholder build | Pass |
| `browser-check.sh` | 99 of 99 passed |
| `261224-funnel-logic/db-gate.sh` | 4 of 4 passed; check 049 passed |
| Own cases | 25 of 25 passed: 16 on arithmetic and dates, 2 on Postgres, 7 on the page's text |
| Deliberate errors | 10 put in: the five from finding 5 and five in the new code. 9 noticed; the tenth is R2 |

The own cases now also compare the number of days with a separate count, in invented visits and in SQL.

The first start of the browser check, `db-gate.sh` and the Postgres cases failed because Docker was not running in the container. After starting Docker, all three passed.

## Not tested

- The comparison of the other admin pages with `main` was not repeated: the change touches no style sheet, no shared component and no text of another page.
- Everything under "Not tested" above still applies.
