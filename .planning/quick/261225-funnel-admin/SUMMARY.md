# SUMMARY: the onboarding report page, /admin/onboarding

Built 2026-12-25, corrected the same day after `REVIEW.md` on `review/funnel-admin`, on `exec/funnel-admin`, from `main` at `3b91bdee0b58c36242bbb4c9b4f2fbc43f40c000`.
Plan: part D of `PLAN.md` at `f74898ecd06e8e5f5bae672b47d414593b44517f`. Design: section 6 of `DESIGN.md` at `d78cc507c6aae9036acca5af59dd7cfe883c3d78`, approved by the owner.

## What was built

- `app/admin/onboarding/`: the page and its own style sheet. Dark mode rules apply to this page only.
- `components/admin/OnboardingFunnelClient.tsx`: all views. The chosen period, mode, version and days counted again are in the address (`lib/admin/onboarding-funnel-query.ts`).
- Navigation entry after 平台费用, and a link row on `/admin`, because phones have no sidebar.
- `lib/admin/onboarding-funnel.ts` (already on `main`): the median next to each jump, and the number of days with counts.

| State | The page says |
|---|---|
| 049 not applied, as in production | 统计还没有开启, no error, nothing in the server log. All other admin pages open |
| Empty table, or no rows for this mode | 还没有数据 |
| Rows, but none in this period | 这段时间没有数据, with the target and the days left out of it |
| Read failed | 无法加载数据，请重试, with a button |
| Not an operator, or signed out | Sent to `/` by the server before anything is read; the read checks again |

## Small numbers

Counts from 1 to 9 are not shown directly: the page says 少于 10 次, without "went on" and percentage, and draws the bar as wide as 10. **Many of them can still be worked out** from the other numbers, for example from how many runs reached two neighbouring steps, from the ends, or by counting a day again. The page says so. The small rest of 继续 at 账号 is worked out in the browser from two numbers that are both shown.

The first version also hid a second exit and sometimes 稍后再说 or 已经是订阅者. The review found that this did not keep its promise: 1,501 of 6,509 hidden exits still followed from the page. It is removed, by decision of the orchestrator: only operators see the page, and they can read the raw table.

## Differences from the design

- No 示例数据 tags, as decided.
- One more sentence under 怎么看这些数字: small numbers can sometimes be worked out.
- The target sentence starts with 最近 56 天（流程版本 1）, because the report on `main` counts 56 days whatever period is shown. Its ±5 is said to be that of the 56 days, and a second sentence gives the margin at 账号 for the period shown. After 56 days with 100 to 399 runs it says that a decision is possible, with the margin of the 56 days, as in the plan; below 100 that it is not.
- 计入的日子 became 有数据且已计入的日子 and counts only days with rows of this mode and version. A day without visits is therefore not in it.
- Days left out before the chosen period are listed too, marked as affecting the target only.
- An extra line says how many days could not be checked for a jump, when there are any.
- The margin is rounded as the design says; `main` rounded up. It differs by at most one point.

New texts that the owner has not seen:

| Where | Text |
|---|---|
| Without 049 | 统计还没有开启 / 数据库里还没有存放统计的表，所以现在没有数字。这不是故障，其他管理页面不受影响。 |
| No rows in this period | 这段时间没有数据 / 以前有过数据，但所选的时间范围内没有。 |
| No access | 无法读取数据：当前账号没有权限，或者服务器缺少读取数据的配置。 |
| Target | 最近 56 天（流程版本 1）到达「账号」… 已达到，这 56 天合计的误差约 ±5 个百分点或更小。 / 已满 56 天，可以按现有次数判断，这 56 天合计的误差约 ±5 个百分点。 / 已满 56 天，但不足 100 次，不能下结论。 |
| Period shown | 下面所选时间范围内，「账号」这一步的误差约 ±7 个百分点。 / 下面所选时间范围内，到达「账号」不足 100 次，没有百分比。 |
| Summary | 有数据且已计入的日子 |
| Days left out | 有异常的日子，已全部计入 / 不在所选时间范围内，只影响下面的目标 |
| 继续 at 账号 | （含「稍后再说」）, only when 稍后再说 itself is 1 to 9 |
| 怎么看这些数字 | 小数字不直接显示，但有些小数字仍可能从其他数字推算出来。 / 有 3 天之前的数据太少，无法判断那天是不是突然变多，所以照常计入。 |
| Paid mode | 付费页, 去了付款页（不等于已付款）, 已经是订阅者 |

## Evidence

| Check | Result |
|---|---|
| `npm run lint`, placeholder build | Pass |
| `npm test` | 1735 in 192 files, all pass |
| `browser-check.sh`: production build in Chromium, local Postgres and PostgREST, about 25 s | 99 of 99 pass |
| The five errors of the review that no test noticed, put in again one at a time | 5 of 5 now make a test fail |
| `261224-funnel-logic/db-gate.sh`: the report against SQL sums, with and without 049 | 4 of 4 pass |

`browser-check.sh` covers 360, 390 and 1280 px in light and dark with rows, with rows older than the period, with an empty table and without 049; also paid mode, two versions, a day counted again, a failed read, both kinds of refused visitor, and that the service key is in no answer of the app. The rows are invented and give the totals of the design, so the pages can be compared: `rows-360-390.jpg`, `states.jpg`.

The first build of the check had two mistakes of its own (invented rows that formed a real jump, and a width check on the wrong element); both were corrected before the result above.

## Not tested

- The hosted project and a real sign-in: the check replaces the sign-in service. The operator check itself is the real one.
- Real phones, Safari, screen readers, contrast with a tool.
- A service worker: blocked in the check. `/admin` is never stored by it, which has its own test on `main`.
