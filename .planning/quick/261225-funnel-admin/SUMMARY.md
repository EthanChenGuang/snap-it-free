# SUMMARY: the onboarding report page, /admin/onboarding

Built 2026-12-25 on `exec/funnel-admin`, from `main` at `3b91bdee0b58c36242bbb4c9b4f2fbc43f40c000`.
Plan: part D of `PLAN.md` at `f74898ecd06e8e5f5bae672b47d414593b44517f`. Design: section 6 of `DESIGN.md` at `d78cc507c6aae9036acca5af59dd7cfe883c3d78`, approved by the owner.

## What was built

- `app/admin/onboarding/`: the page and its own style sheet. Dark mode rules apply to this page only.
- `components/admin/OnboardingFunnelClient.tsx`: all views. The chosen period, mode, version and days counted again are in the address (`lib/admin/onboarding-funnel-query.ts`).
- Navigation entry after 平台费用, and a link row on `/admin`, because phones have no sidebar.
- `lib/admin/onboarding-funnel.ts` (already on `main`): the second hidden count, and the median next to each jump.

| State | The page says |
|---|---|
| 049 not applied, as in production | 统计还没有开启, no error, nothing in the server log. All other admin pages open |
| Empty table, or no rows for this mode | 还没有数据 |
| Read failed | 无法加载数据，请重试, with a button |
| Not an operator, or signed out | Sent to `/` by the server before anything is read; the read checks again |

## Hidden counts

1. When exactly one step has a hidden "left" (1 to 9), the next smallest is hidden too and reads 不显示: the smallest count of at least 10, or a zero if there is no other.
2. **The second hidden step is not enough at the end of the flow.** There, runs reaching 账号 minus 走完引导 minus 稍后再说 are exactly the exits at 账号 and 提醒. The sample of the design shows it: 655 - 417 - 140 - 90 = the 8 it hides at 提醒. So when one of those two is hidden, 稍后再说 is hidden as well, and "went on" at 账号 includes it, with a note. In paid mode the same holds for 付费页, and 已经是订阅者 is hidden.
3. A hidden number is not sent to the browser, and a small step's bar is drawn as wide as 10.

**What can still be worked out:** the page shows how many runs reached each step, as designed. Where nearly every run goes from one step to the next (预览 to 账号, or from the start to 预览), the difference between two of these numbers is the exits in between. Only hiding "reached" would prevent that. The page is for operators, who can read the raw table.

## Differences from the design

- No 示例数据 tags, as decided.
- 不显示 and the changed account line (above), and one more sentence that explains them under 怎么看这些数字.
- The target sentence starts with 最近 56 天（流程版本 1）: the report on `main` counts 56 days whatever period is shown. After 56 days with too few runs it says that a judgement is possible, with a larger error.
- Days left out before the chosen period are listed too, marked as affecting the target only.
- An extra line says how many days could not be checked for a jump, when there are any.
- The margin is rounded as the design says; `main` rounded up. It differs by at most one point.

New texts that the owner has not seen: 统计还没有开启 with its explanation, the texts named above, and those of the paid mode (去了付款页（不等于已付款）, 已经是订阅者, 付费页).

## Evidence

| Check | Result |
|---|---|
| `npm run lint`, placeholder build | Pass |
| `npm test` | 1733 in 192 files, all pass |
| `browser-check.sh`: production build in Chromium, local Postgres and PostgREST, about 25 s | 81 of 81 pass |
| `261224-funnel-logic/db-gate.sh`: the report against SQL sums, with and without 049 | 4 of 4 pass |

`browser-check.sh` covers 360, 390 and 1280 px in light and dark with rows, with an empty table and without 049; also paid mode, two versions, a day counted again, a failed read, both kinds of refused visitor, and that the service key is in no answer of the app. The rows are invented and give the totals of the design, so the pages can be compared: `rows-360-390.jpg`, `states.jpg`.

The first build of the check had two mistakes of its own (invented rows that formed a real jump, and a width check on the wrong element); both were corrected before the result above.

## Not tested

- The hosted project and a real sign-in: the check replaces the sign-in service. The operator check itself is the real one.
- Real phones, Safari, screen readers, contrast with a tool.
- A service worker: blocked in the check. `/admin` is never stored by it, which has its own test on `main`.
