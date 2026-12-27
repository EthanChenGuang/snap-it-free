# Orchestrator overlay: Snap-it-free (零元购 / ZeroDollar)

Project configuration for the `orchestrator` skill. It applies to the orchestrator and the sessions it starts.
The owner accepted the orchestrator's proposed settings on 2026-12-24 (§3, last row).
Names of secrets only, never values. This repository is public: no personal data, no private notes.

Last updated: 2026-12-27

## 1. Project

| Field | Value |
|---|---|
| `<PROJECT>` | Snap-it-free, a Next.js PWA for free second-hand listings (Subito), Supabase backend, Vercel hosting |
| Repository | `EthanChenGuang/snap-it-free` (public) |
| `<MAIN_BRANCH>` | `main`. **A merge to `main` deploys production.** |
| `<OPS_BRANCH>` | `ops/orchestrator` |
| `<AGENT_GUIDE>` | `CLAUDE.md`, then `handoff/HANDOVER.md` on the ops branch; `HANDOFF.md` is history |
| `<COMMON_BRIEF_PATH>` | `briefs/common.md` on the ops branch |
| `<WORKFLOW_COMMANDS>` | none in Claude sessions (GSD is installed for Cursor only). Skills: `verify-snap-it-free`, `verify-subscription-sync` |
| Plans and results | `.planning/quick/<yymmdd>-<slug>/` with `PLAN.md`, `SUMMARY.md`, `REVIEW.md`, `VERIFICATION.md`, `CHECKPOINT.md` |
| Git host access | `gh api` (REST) only; `gh pr` and GraphQL are refused in cloud sessions |

`HANDOFF.md` and `.planning/STATE.md` on `main` predate the merge of PR 10. Check their claims on the git host.

## 2. Reports

| Field | Value |
|---|---|
| `<REPORT_LANGUAGE>` | Chinese |
| Length and cadence | short; only when something changed or the owner is needed |
| Briefs, code, commits | English |

## 3. Owner rules

| Date | Rule as recorded in the repository | In practice | Source |
|---|---|---|---|
| 2026-11-08 | "Act autonomously. Do everything you are able to do yourself without asking the owner first" | Decide technical and design details; the approvals in §4 still apply | `CLAUDE.md` |
| undated | "always include a direct clickable URL to the exact page" | Every owner request carries the dashboard deep link | `CLAUDE.md` |
| 2026-11-07 | "any new or changed UI design goes through Stitch first" | Stitch project "ZeroDollar" 14038585397397220117 (the old project in `HANDOFF.md` §1 cannot be opened with the current key); copy-only and data-only changes are exempt | `HANDOFF.md` |
| 2026-11-04 | `preview/recent-changes` is "the only working branch" | **Superseded 2026-12-24**: each task has its own branch | `HANDOFF.md` |
| 2026-11-04 | "Never push to `main`, force-push, merge, deploy to production, run remote migrations, change Vercel settings, or delete data without Guang's confirmation." | See §4 | `HANDOFF.md` |
| undated | "do not write the EU 14-day withdrawal clause"; no free trial at launch | Leave both out | `HANDOFF.md` |
| 2026-12-24 | "全部按建议并公开推送" | Owner's reply to the orchestrator's proposal: the settings in §4, §5 and §10, one branch per task, ledger on `ops/orchestrator`, and publishing the skill in this public repository | session_01X342siFENgy87Jxru247FG |
| 2026-12-24 | "我现在有点忙，按照你的推荐，全速执行。花费超过 $3 的，再问我；别的都按照你的建议执行。" | Dispatch and decide without asking, up to the session limit. Spend estimated at USD 3 or more is asked first; the daily cap stays. Not read as consent to a production deploy or a database write: those are prepared and asked for, with a link | session_01X342siFENgy87Jxru247FG |
| 2026-12-24 | "从此用 token 连接这个 Superbase 数据库" | The token is a network secret of the cloud environment (`api.supabase.com`). Only the orchestrator uses it, for steps the owner approved. Children send no request to that host | session_01X342siFENgy87Jxru247FG |
| 2026-12-24 | "同意，以后直接上线" | Answer to: may the orchestrator release PR 20 and, from now on, code that passed the checks and the review. Roll back at once if a release breaks something. Database writes, payments, spend from USD 3, privacy text and service settings are still asked first | session_01X342siFENgy87Jxru247FG |
| 2026-12-27 | "我用另外一个 Claude 账号接手这个项目" | The project moves to another Claude account of the owner. The rules in this file stay in force; the new environment needs its own network secrets (`handoff/HANDOVER.md` §2) | session_01X342siFENgy87Jxru247FG |

Rows sourced from files are the repository's wording, not quotes of the owner's chat messages. New owner rules go here verbatim with date and session.

## 4. Authority and approvals

| Action | Who decides | Approval words |
|---|---|---|
| Technical and design choices | orchestrator, recorded | not needed |
| Merge to `main` (this is a production deploy), all checks green and the code reviewed | orchestrator, since 2026-12-24; the owner is told the result. Still asked first: a release that needs a database write, turns on payments, or changes the privacy text | not needed |
| Merge into a non-production branch, all checks and local gates green | orchestrator | not needed |
| Any write or migration on the shared Supabase project | owner, each time | "同意执行 <脚本>" |
| Vercel, Supabase, Stripe or Resend settings | owner, each time | |
| Spend at or above the threshold in §5 | owner, each time | "同意花费 <金额>" |
| Migration 048 (paywall gate, formerly 044) together with `NEXT_PUBLIC_PAYWALL_ENABLED=true` | owner only; never applied by an agent session | |
| Credentials, signatures, accepted risks, product direction | owner | |

- Relay the owner's words to a child: yes, exact words only.
- The owner must type in the child's own session: any step the child's permission layer refuses.

## 5. Spend

| Field | Value |
|---|---|
| `<SPEND_THRESHOLD>` | USD 3 per run. Below it: estimate written before, actual written after |
| Cap | total below USD 10 a day |
| Paid or metered services | Gemini, OpenRouter, DataImpulse proxy, Resend, Stripe (test mode) |
| Free tiers to respect | Vercel Hobby (100 deploys a day, daily crons, 300 s functions), Supabase Free. Every push to a branch builds a Vercel Preview, so push in batches |

## 6. Secrets and shell

| Field | Value |
|---|---|
| Never read or used | `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SERVICE_ROLE_JWT`, `SCRAPER_ADMIN_SERVICE_ROLE_KEY`, `SUPABASE_DB_PASSWORD`, `SCRAPER_SECRETS_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `CRON_SECRET`, `VAPID_PRIVATE_KEY`, `PROXY_URL`, `FB_SESSION_JSON` (owner may shorten this list) |
| `<SHELL_PREFIX>` | `env -u SUPABASE_SERVICE_ROLE_KEY -u SUPABASE_SERVICE_ROLE_JWT -u SCRAPER_ADMIN_SERVICE_ROLE_KEY -u SUPABASE_DB_PASSWORD -u SCRAPER_SECRETS_KEY -u STRIPE_SECRET_KEY -u STRIPE_WEBHOOK_SECRET -u CRON_SECRET -u VAPID_PRIVATE_KEY -u PROXY_URL -u FB_SESSION_JSON` |
| Usable by name | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (public reads), `VERCEL_BYPASS_SECRET` (Preview tests, allowed 2026-11-05), `STITCH_API_KEY` (design) |
| Entering a credential | platform credential form, or the settings deep link from `CLAUDE.md` |

The prefix does not cover connectors: Supabase and Vercel MCP tools reach the live projects. Children use them read-only.

## 7. Environments

| Name | Purpose | Where | Who may write |
|---|---|---|---|
| production | live app | https://zero.laoxiang.app (older host https://zerodollar-blond.vercel.app) | orchestrator, by the merge rule in §4 |
| Vercel Preview | one per pushed branch | Vercel project `zerodollar`, login-protected | code: any session. **Data: shares the production database**, so no sign-ups and no data writes |
| Supabase `wnerhajyjjmrtsdmdpzu` | the one shared database | https://supabase.com/dashboard/project/wnerhajyjjmrtsdmdpzu | owner approval, each time |
| disposable test | migrations and RLS checks | `supabase/tests/run-local.sh` | any session, but it needs Docker, which was not running in the cloud container on 2026-12-24 |

## 8. Deploy

- How: a merge to `main` builds production on Vercel. The scraper runs from `main` through GitHub Actions `subito-scheduler.yml` every 12 hours.
- Order: additive migration (approved) first, then code. 048 and the paywall flag ship together.
- Live check: the newest `Production` deployment on the git host has the merge sha and state `success`, and the site returns 200.
- Rollback: promote the previous deployment at https://vercel.com/chenguangregis-gmailcoms-projects/zerodollar/deployments, then revert on `main`.
- On hold: migration 048, the paywall flag, live Stripe mode.

## 9. Checks

CI (`.github/workflows/ci.yml`) runs types, tests, build, scraper tests and a migration replay on every pushed branch.

| Field | Value |
|---|---|
| `<CI_CHECK_COUNT>` | 6 successful check-runs (`types`, `tests`, `build`, `scraper-tests`, `db-checks`, `Vercel Preview Comments`; the last one is absent on `main`) plus 1 commit status (`Vercel`) |
| Allowed skips | the `pull_request` duplicates whose name contains `duplicate-` |
| Merge method | merge commit |

Local gates, always (measured 2026-12-24 on `main` 2480b73a4d91f960337a49d77d59afced959cf4b):

| Command | Time | Result |
|---|---|---|
| `npm ci` | 17 s | ok |
| `npm run lint` | 11 s | clean |
| `npm test` | 28 s | 942 passed in 149 files |
| `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_ANON_KEY=placeholder npm run build` | 50 s | ok |

Only when touched:

- `scraper/` → in `scraper/`: `npm ci`, then `SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_SERVICE_ROLE_KEY=placeholder npm test` (7 s, 261 passed)
- UI or onboarding → `verify-snap-it-free` skill
- Stripe sync, webhook, checkout return → `verify-subscription-sync` skill
- `supabase/migrations/` → `supabase/tests/run-local.sh`

Traps: without the placeholder values, the build stops at `/admin/billing` and 5 scraper test files fail to load. The build rewrites the tracked `public/sw.js`; restore it with `git checkout -- public/sw.js`.

## 10. Sessions and models

| Role | Model | Fallback |
|---|---|---|
| Code, fixes, debugging, review, verification, trains | opus | sonnet |
| Planning, research, design | opus | sonnet |
| Chores | sonnet | haiku |

| Field | Value |
|---|---|
| `<MAX_PARALLEL_SESSIONS>` | 4 |
| `<SELF_CHECK_MINUTES>` | 30 |
| Branch names | `plan/`, `exec/`, `review/`, `verify/`, `chore/`, `ci/merge-train-<N>` |

## 11. Project rules every child must know

- Never show watermarked listing photos: only `*-new-*` card presets (`lib/listings/subito-photo-url.ts` and its guard test).
- Listings of other sites are translated by the website before alerts are matched; people's own posts are never sent to a translation service.
- Listing images stay hot-linked. Call out anything that would make us host images.
- Do not revive AI cutouts or featured picks (`claude/featured-picks`); the owner rejected them.
- No invented reviews, counts, scarcity or discounts. Every number shown comes from real data or real prices.
- User-facing copy exists in `messages/en.ts`, `it.ts` and `zh.ts`; change all three.
- Migration numbers: the last on `main` is 052. Applied to the shared database: up to 047 except 040 (`alerts.city`, found missing on 2026-12-25; the code works without it), 050, 051 and 052. 048 is the paywall gate and is never applied with a release. 049 waits for the owner. Next free: 053, reserved by the orchestrator.
- Not edited by children: `CLAUDE.md`, `HANDOFF.md`, `.claude/rules/`, `.claude/skills/orchestrator/`, applied migrations.
