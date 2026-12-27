# Handover: Snap-it-free (零元购 / ZeroEuro / ZeroDollar)

Written 2026-12-27 by the orchestrator session session_01X342siFENgy87Jxru247FG for a new Claude Code account of the same owner.
This file is the current state. Where older files disagree (`HANDOFF.md`, `.planning/STATE.md`, older ledger entries), this file wins; the git host wins over this file.
The repository is public: no secrets, no personal data in any file or commit.

## 1. State in one minute

- Live: https://zero.laoxiang.app. `main` is 12365ed90f465e674751c0f54f1df1a8595ccdca (PR 34, documentation only); the last code change is PR 33, 58862a78beb3226c120b056734230f15f66e9839. A merge to `main` deploys production.
- Nothing is running, nothing is half done, nothing is unpushed. All branches of this work are on GitHub. Every `exec/` branch is merged.
- No open PR belongs to this work. PR 8 (`feat/stripe-subscriptions`) and PR 4 (`cursor/rea-cloud-agent-setup-a2d0`) are older and open; ask the owner before touching them.
- Free for everyone; the paywall is off. Statistics of the introduction and marketing emails are built and switched off.
- Working: crawler twice a day (GitHub Actions), translation and alerts at 07:00 and 19:00 UTC (Vercel cron), appeal rating at 04:30 UTC.

## 2. What the new account must set up first

Nothing of the old Claude account moves over by itself: sessions, memory, cloud environments, network secrets, connectors and scheduled tasks stay there.

1. GitHub: connect it at https://claude.ai/connect-github and give the Claude GitHub App access to `EthanChenGuang/snap-it-free`: https://github.com/apps/claude/installations/select_target
2. A cloud environment for this repository with internet access. The old one had unrestricted network, no variables and no setup script.
3. Two network secrets in that environment. The owner enters them in the credential form or in the environment settings, never in the chat:
   - host `api.supabase.com`, header `Authorization`, prefix `Bearer`: a Supabase access token of the account that owns project `wnerhajyjjmrtsdmdpzu`. Create one at https://supabase.com/dashboard/account/tokens. Needed for read-only checks and for database steps that the owner approved.
   - host `stitch.googleapis.com`, header `X-Goog-Api-Key`, no prefix: the Stitch key. Only for new designs. Its account sees the project "ZeroDollar" 14038585397397220117, not the old project 9058658661756179433.
4. Optional: the Vercel connector (logs, deployments), https://claude.ai/customize/connectors. The Supabase connector never had access to this project; the token replaces it.
5. When the new account works: delete the old Supabase token on the same page.

The app does not depend on Claude. Its keys live on Vercel and in the GitHub Actions secrets and stay as they are.

## 3. How the work is done

Read in this order: `CLAUDE.md`, `.claude/rules/orchestrator-overlay.md`, `.claude/skills/orchestrator/SKILL.md` (all on `main`), then on `ops/orchestrator`: this file, `briefs/common.md`, `handoff/sessions-status.md`, `handoff/owner-todo.md`, the newest file in `handoff/ledger/`.

- The orchestrator writes no product code. It starts one executor per task on its own branch, then an independent reviewer, verifies on GitHub, merges, checks the live site, writes the ledger and tells the owner briefly in Chinese.
- Before starting children: put the new orchestrator's session id into the first line of `briefs/common.md`.
- Standing permission of the owner (overlay §3 and §4): code that passed all checks and an independent review is released without asking. Asked first, every time: database writes, payments, spend from USD 3, privacy text, account and service settings. Paywall migration 048 and `NEXT_PUBLIC_PAYWALL_ENABLED=true`: the owner only.
- Release: PR with `gh api`, wait for `mergeable_state` clean, 6 check-runs plus the Vercel status green on the full head sha, `main` unmoved, merge with that sha, production deployment `success`, live check. Rollback: https://vercel.com/chenguangregis-gmailcoms-projects/zerodollar/deployments, then revert on `main`.
- Helper scripts: `handoff/tools/`.
- Known hiccup: `db-checks` can fail with "Data limit exceeded" from the image registry. Re-run that job once.

## 4. Released from 2026-12-24 to 2026-12-26

| PR | What |
|---|---|
| 17 to 24 | CI checks, dependency updates, feed speed, contact assistant with translation, post form and large photos, introduction fixes, favourites, database permissions |
| 25 to 27 | Alerts without delay, alert and notification settings visible again, quiet hours |
| 28, 29 | Admin page `/admin/onboarding` for the numbers of the introduction; empty until counting starts |
| 30 | Privacy fixes: places rounded to about 100 m, own icon font, contact and legal links in Settings, deletion clears the browser |
| 31 | Marketing email choice, switched off |
| 32 | New privacy text, approved by the owner; `round-own-posts.sql` was run on the live database (2 rows, checked). Do not run it again; it is done |
| 33 | New listings are translated before alerts are matched. The crawler has no translation key; the website translates with its own |

Migrations on the live database: up to 047 except 040, plus 050, 051, 052. 048 is the paywall gate (owner only). 049 (statistics and consent tables) waits for the lawyer and the owner. Next free number: 053. Never use `supabase db push`.

## 5. All subtasks

Done and archived: every executor, reviewer, planner and train session, listed in `handoff/sessions-status.md`. Reviews are on the `review/*` branches (file `REVIEW.md` in the task's folder under `.planning/quick/`), the plan on `plan/onboarding-funnel`, the approved designs on `plan/funnel-designs`.

### Waiting for the owner

1. Send the prepared Italian email to the lawyer. The owner has the file; it is not in this public repository. The answers decide 5 below.
2. Legal name or company name for the privacy page.
3. Test from another mailbox that support@laoxiang.app receives mail. The address is public.
4. Say whether a real phone notification arrives. On 2026-12-27 there were 4 alerts, 1 device and 0 matches, so no push was ever sent to it.
5. Approve the text shown when the marketing switch is used too often (zh "这些邮件开启的次数过多，请 24 小时后再试。", it and en in the SUMMARY.md of `261225-marketing-choice`).
6. Decide how long data is kept. Proposal: ended posts and photos 30 days, ended listings of other sites 30 days, matches 90 days, translation counts 7 days. Needs work and a privacy text change.
7. Approve deleting the 13777 old rows in `translation_queue` where `last_error = 'All translation providers failed'` (count them again first). Until then nobody uses "translate all" on the admin page: it ignores the daily cap.

### Next steps that need no owner

A. Watch the translation catch-up. 2026-12-27 after the 07:00 UTC run: 703 of 1511 active listings of the last 14 days translated, USD 0.27 since the start. It should finish within a few days. Query: `translation_usage_log` by hour, source and model. Cheap model: `qwen/qwen3-30b-a3b-instruct-2507`; the fallback `gemini-3.8-flash` costs about 60 times more a listing.
B. Small translation improvements: no expensive fallback in the catch-up step; R1 and R2 in the REVIEW.md of `261225-translate-before-alerts` (a hanging first provider, names like "LEGO" refused).
C. S1 to S5 in the REVIEW.md of `261225-settings-followup` on `review/settings-alerts`.
D. Italian install hint still says ZeroDollar (`messages/it.ts`, near line 737); admin pages are hard to read in dark mode; the small findings of the favourites review.
E. Remove unused map and post-form components after confirming that they are unused.

### Needs an estimate or an approval first

F. Limits for paused alerts and keyword length (migration 053); random names for photo folders (migration), because photo addresses contain the account id.
G. crawlee 4 in the scraper: clears the remaining 24 dependency alerts, needs paid proxy crawls to prove.
H. Make the CI checks required on `main` (GitHub setting).

### Switching on statistics and marketing emails, in this order

1. The lawyer's answers. 2. Final wording; `MARKETING_CONSENT_IS_DRAFT=false`; a truer sentence for an uncertain save (R1 in the REVIEW.md of `261225-marketing-choice`). 3. Privacy page: paragraphs on statistics with a switch (part F of the plan) and on marketing emails (B13), approved by the owner. 4. The owner approves 049. 5. Flags `NEXT_PUBLIC_ONBOARDING_FUNNEL_ENABLED`, `NEXT_PUBLIC_MARKETING_CHOICE_ENABLED` on Vercel, set by the owner; part G of the plan. To stop marketing later use the value `withdraw`, never empty. No marketing email is sent until unsubscribing works.

Owner's decision of 2026-12-24: the app stays free until about 400 runs reach the account step, at most 8 weeks, then the paywall.

### Before the paywall (owner only)

Migration 048 together with the flag; check the migration history first; Vercel Pro is likely needed (USD 20 a month, Hobby is for non-commercial use); feed and favourites of subscribers offline; behaviour after a cancelled checkout; the matches list for people without a subscription; live Stripe mode. Details in `handoff/owner-todo.md`.

## 6. Do not

- Show watermarked photos, revive the AI cutouts, invent numbers or reviews.
- Write the EU 14-day withdrawal clause or offer a free trial (owner's decision).
- Run `scripts/backfill-translation-usage-log.ts --force`: it deletes real cost rows.
- Send people's own posts to a translation service: the privacy page says it does not happen.
- Read or print the secrets listed in overlay §6.

## 7. Not tested so far

A real push on a phone since the alert fix, Safari and Firefox, the paid pages with live Stripe, translations of the legal pages by native speakers.

On 2026-12-27 some requests from the old cloud container to the live site got a 403 security challenge from Vercel, while other requests and another machine got 200. No custom firewall rule and no attack was recorded. Compare from a second place before you call it an outage.
