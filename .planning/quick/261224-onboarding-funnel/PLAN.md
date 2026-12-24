# PLAN: onboarding funnel (phase 1) and server-side marketing opt-in (phase 4)

Written 2026-12-24 on `3841fcadddeab04b6d2992b30518e4a6198764fa`. Planning only: no product code, no database access, no sign-ups, no spend.
All prices, limits and legal pages were read on 2026-12-24. **[LAWYER]** marks legal interpretation that a lawyer must confirm.

## 1. Recommendation

1. **Funnel: count it ourselves in Supabase, as daily totals per step, with no identifier and nothing stored on the device.** Extra cost: $0 at 1,000, 10,000 and 100,000 visitors a month.
2. **No consent banner; a notice in the privacy page instead.** The Italian authority treats first-party, aggregate-only statistics like technical cookies: notice yes, consent no. [LAWYER] So phase 1 stops being "consent-gated". If the lawyer disagrees, do not switch it on (section 5).
3. **Marketing: ask after sign-in, unticked, and store each choice in an append-only server record.** Add a switch in Settings to withdraw. Do not import old ticks from devices. Send no marketing email until an unsubscribe link exists.
4. One additive migration (049) covers both. It touches neither `listings` nor any other existing table.

The funnel only produces data while onboarding runs in production (`NEXT_PUBLIC_ONBOARDING_ENABLED`). Whether it is on now was not checked.

## 2. What exists today

- Steps (`lib/paywall/onboarding-flow.ts`): `hook, how, weekly, map, favorites, contact, trust, interests, mobility, city, preview, account, alerts`, then `paywall` in paid mode. `contact` is skipped in Italian, `alerts` without push support, and Skip jumps to `preview`. In free mode "Not now" on `account` ends the flow. So comparing raw views of neighbouring steps would show people "leaving" who only skipped.
- There are no analytics of any kind.
- The marketing checkbox (`components/onboarding/steps/AccountStep.tsx`) writes `shoumanwu_marketing_optin` = `1`/`0` to localStorage before sign-in. **Nothing reads it.** It has no time, no wording version and no link to an account, and on a shared device it may be another person's.
- The privacy page names no controller and gives no contact address. It points to a Contact link in the footer, which opens `/settings`. It also omits Resend, which sends the sign-in emails (`HANDOFF.md` 3.3).
- The Settings notifications section is switched off (`SETTINGS_FEATURES.notifications = false`), so a marketing switch cannot live inside it.

## 3. Options compared

Visitors are people who start onboarding in a month. Hosted tools are priced at the longest path, 15 events per visitor (15,000 / 150,000 / 1,500,000 events), excluding page views and tax. Real use would be lower.

| | Own daily counters (**recommended**) | Own anonymous event rows | Vercel Web Analytics | PostHog Cloud EU | Plausible | Umami Cloud |
|---|---|---|---|---|---|---|
| Answers | Which step people leave at, skips, language/push detours, checkout starts | The same, plus paths and time per step | Event counts; no funnel report found in the pages read | Funnels and much more; funnels in cookieless mode not confirmed in the docs read | Funnels, 2 to 8 steps only (we have up to 15), same day only | Funnels |
| Per month at 1k / 10k / 100k | **$0 / $0 / $0** extra | $0 until the database fills | $20.45 / $24.50 / $65 | $0 / $0 / $25 | $39 / $59 / $179 | $0 / $20 / $35 |
| Free tier | Shares Supabase's 500 MB and Vercel Hobby's 1M function calls | Same, but grows with visitors | Custom events are not on Hobby | 1M events, 1 year, 1 project | 30-day trial only | 100k events, 6 months; pauses when exceeded |
| Device storage | None | None, unless a run id is kept | Vendor: no third-party cookies; hash made from the request | Cookie + localStorage by default; none with `cookieless_mode: "always"` | None | No cookies (vendor) |
| Consent | No, with notice [LAWYER] | Weaker case: one row per action, with a time | Unclear: a visitor hash is computed; Vercel makes no consent claim [LAWYER] | Default: yes. Cookieless: vendor says no banner [LAWYER] | Vendor says no; uses a daily hash of IP and browser [LAWYER] | Vendor says compliant; same question [LAWYER] |
| Effort | Medium: parts A, B, D | Medium, plus clean-up job | Low, plus own report | Low to medium, plus contract and privacy text | Low, plus contract and privacy text | Low, plus contract and privacy text |
| Lock-in | None | None | Medium | Medium | Low | Low (open source) |
| Database load | 1 to 3 small writes per visit | Up to 15 inserts per visit | None | None | None | None |

Sources:
- Vercel [Web Analytics limits](https://vercel.com/docs/analytics/limits-and-pricing), [custom events](https://vercel.com/docs/analytics/custom-events), [privacy](https://vercel.com/docs/analytics/privacy-policy), [pricing](https://vercel.com/pricing), [Hobby plan](https://vercel.com/docs/plans/hobby). Figures are Pro at $20 for one developer seat plus $0.03 per 1,000 events, before any included credit.
- [PostHog pricing](https://posthog.com/pricing) ($0.00005 per event after 1M; anonymous events only) and [data collection](https://posthog.com/docs/privacy/data-collection).
- [Plausible pricing](https://plausible.io/#pricing), [funnels](https://plausible.io/docs/funnel-analysis) (Business plan only), [data policy](https://plausible.io/data-policy). Business tiers used: 100k $39, 200k $59, 2M $179, read from the price table in the page source.
- [Umami pricing](https://umami.is/pricing). Every stored event property counts as another event.
- [Supabase pricing](https://supabase.com/pricing).

**Why own counters.** They answer the question, cost nothing extra, and are the only option where no visitor hash is ever computed. The price is that we cannot see unique people, returning people, time per step or traffic source.

**Capacity.** With at most 3 requests per visit, 100,000 visitors make up to 300,000 function calls, out of the 1M a month that the whole site shares on Hobby.

**Database load.** Tested in a throwaway local Postgres: 8 clients all updating the same 15 rows ran 43,236 calls in 15 s, 2.8 ms on average, with no failures. Local speed is not Supabase speed; the point is that calls do not block each other badly. A year with every possible row filled is 24,090 rows and 4.5 MB. The feed's timeouts came from full reads of `listings` (`exec/feed-timeout`), which this never touches.

**Separate cost warning.** [Vercel's terms](https://vercel.com/legal/terms), section 4, allow Hobby "for your personal or non-commercial use" only. Charging for subscriptions very likely needs Pro ($20 a month) whatever is chosen here. The project's plan is taken from `HANDOFF.md`, not checked.

## 4. Funnel design

### 4.1 What is counted

One kind of event: **a run moved forward from its furthest step to a later one**. A "run" is one opening of the flow, not one person.

`POST /api/onboarding/funnel`
```json
{ "v": 1, "mode": "free", "moves": [["start","hook"],["hook","how"],["how","preview"]] }
```

| Field | Values |
|---|---|
| `v` | Flow version, a constant in code. Raise it when steps are added, removed or reordered. |
| `mode` | `free` or `paid` |
| `moves[].from` | `start`, any intro step, `paywall` |
| `moves[].to` | any intro step, `paywall`, `finished`, `finished_guest` ("Not now" on the account step), `checkout` (sent to Stripe), `already_subscribed` |

- **Left at step S = moves into S minus moves out of S.** Runs started = moves into `hook`. Going back and forth adds nothing.
- Checked against the real reducer with 200,000 random runs (back, skip, language switch, no push, both modes): every unfinished run was counted as leaving at exactly its furthest step, every finished run at none, and no run made more than 15 moves.
- No separate skip event is needed: a move from a value step before `city` straight to `preview` is a skip.
- Completed purchases are **not** funnel events. Read them from `subscriptions`. `checkout` means "went to Stripe", never "paid".

### 4.2 How the browser sends it

- Keep the furthest step and unsent moves in memory only (a React ref).
- Send when the page becomes hidden and when the flow ends. [MDN](https://developer.mozilla.org/en-US/docs/Web/API/Document/visibilitychange_event) calls the change to hidden the last event a page can reliably observe. If a send is lost, the whole batch is usually lost, which lowers totals rather than inventing people who left.
- Use `fetch` with `keepalive: true`, `credentials: 'omit'`, `referrerPolicy: 'no-referrer'`. **Do not use `sendBeacon`**: it would attach the sign-in cookie.
- Coming back from Google sign-in, the flow resumes from its existing saved state. Take the resumed step as the furthest step and send no new `start`. Decide this before the first count.
- Send nothing when: the build is not production, the flag is off, the address has `?onboarding=1` (testing), or the browser sends Global Privacy Control or Do Not Track.
- A failed send is ignored and never delays or changes the flow.

### 4.3 What the server does

- Return 204 without writing unless `VERCEL_ENV === 'production'` and the flag is on. **This is what keeps previews out of the shared database.** The browser check is only the first barrier.
- Reject bodies over 2 KB, unknown steps, more than 16 moves, moves that do not go forward or do not chain, and requests whose `Sec-Fetch-Site` is present and not `same-origin`.
- Call `record_onboarding_moves` with the service role and a 2 s limit. On error, log the error message only, never the body, and still return 204.
- Never read or log the IP, user agent, cookies or session in this route. Steps travel in the body, never in the address, because addresses appear in hosting logs.

### 4.4 Data model (`049-draft.sql`)

`onboarding_funnel_daily`: `day` (Rome date), `flow_version`, `mode`, `from_step`, `to_step`, `runs`; primary key on the first five. No other columns. RLS on, no policies, no access for `anon` or `authenticated`. The service role can read it, and can write only through the function.

### 4.5 What it must not collect

IP address (whole, shortened or hashed); any visitor, session, device or run id; user id or email; browser, device type or screen size; time of day; **language**, city, interests or travel answers; referrer or campaign tags; listing ids. Nothing written to or read from cookies or browser storage for this purpose. No joining with accounts, purchases or logs. Adding any of these reopens the consent question.

Language is excluded because the app reads it from device storage. Italian runs can only be guessed from moves that bypass `contact`.

### 4.6 Known limits, to be shown next to the numbers

- Runs, not people: someone who leaves half-way and returns is a new run. Reloading before the account step also starts a new run.
- Opening the sign-in email in another browser counts as one run that left at `account` and one new run.
- Runs of visitors who use a privacy signal, or whose last send failed, are missing.
- Anyone can post fake moves to a public address. They can distort totals but cannot read anything or fill the database, because only known steps are accepted.
- On a day with very few visitors, a count could be matched by hand to a sign-up. The report therefore hides percentages below 100 runs. [LAWYER] confirm that the data still counts as anonymous.
- With 100 runs a percentage is accurate to about ±10 points; with 400, about ±5. Wait for 400 before changing the design because of it.

## 5. Legal position

| Source | What it says |
|---|---|
| Garante, [guidelines of 10 June 2021](https://www.garanteprivacy.it/home/docweb/-/docweb-display/docweb/9677876), section 7.2 | Analytics cookies equal technical ones if they cannot single a person out, serve only aggregate statistics, and concern one site or app. Third parties must not combine the data or pass it on. |
| Garante, [cookie FAQ](https://www.garanteprivacy.it/faq/cookie), Q4, Q5, Q12 | No consent for technical and analytics cookies. A notice is always required. No banner if only technical cookies are used; the notice may be in the privacy page. |
| EDPB, [Guidelines 2/2023](https://www.edpb.europa.eu/our-work-tools/our-documents/guidelines/guidelines-22023-technical-scope-art-53-eprivacy-directive_en), paras 33, 53, 56 | Script that tells the browser to send information can fall under the cookie rule even without cookies. That does not always mean consent; exemptions are assessed case by case. |
| [WP29 Opinion 04/2012](https://ec.europa.eu/justice/article-29/documentation/opinion-recommendation/files/2012/wp194_en.pdf), section 4.3 | First-party analytics are not strictly exempt, but low-risk with clear information, an easy opt-out and anonymisation. |
| Council text of 19 October 2026, [14532/26](https://data.consilium.europa.eu/doc/document/ST-14532-2026-INIT/en/pdf), recital 44d | Proposes no consent for anonymous, aggregate audience measurement by the provider. **Not law**; the final text is open. |

**Does a design without a banner exist? Yes, the one in section 4**, on our reading of the Garante's position. It is an interpretation: the Garante writes about analytics cookies, and we apply the same reasoning to counting without cookies.

Questions for the lawyer:
1. Does section 7.2 cover this counting, including for visitors from other EU countries?
2. Is honouring browser privacy signals enough as an opt-out, or is a switch needed?
3. Is it a problem that the statistics are used to improve sign-up and sales? Section 7.2 warns against going beyond "un mero conteggio statistico" when discussing statistics across several sites.
4. Does the marketing record below prove consent, and may it be deleted with the account?
5. Is the wording in section 7 sufficient, including the missing controller details?

**If the lawyer says consent is needed:** leave the flag off. Do not add a banner. It would sit in front of the first step, and only people who accept would be counted, so it would distort the very number we want. The fallback is what the server already knows: sign-ups, alerts and subscriptions per week. That shows results, but not where people leave.

## 6. Marketing opt-in design

Rules: [Codice Privacy art. 130](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2003-06-30;196~art130) requires consent for marketing email. [GDPR art. 7](https://gdpr-info.eu/art-7-gdpr/) requires proof, and withdrawal as easy as consent. [EDPB Guidelines 05/2020](https://www.edpb.europa.eu/system/files/documents/files/file1/edpb_guidelines_202005_consent_en.pdf), para 108: be able to show how and when consent was given and what the person was told.

- **Where:** the account step, after sign-in, in the existing "Signed in as …" view that every sign-in method reaches. Box unticked, saved when the user presses Continue. Remove the box from the signed-out view.
- **Why there:** the choice belongs to a verified account and never has to survive a redirect. The Garante has described [confirming the email address](https://www.garanteprivacy.it/home/docweb/-/docweb-display/print/7320903) as giving more certainty that consent is genuine; signing in by emailed code or Google should serve the same purpose [LAWYER].
- **Old ticks:** never import them. Delete the localStorage key when the account step loads.
- **Record:** `marketing_consent_events`: `user_id`, `granted`, `text_version`, `language`, `source` (`onboarding`, `settings`, `unsubscribe`), `created_at`. The latest row is the current state; no row means no. Rows are only added, and only on a change. Deleting the account deletes them.
- **Wording proof:** `lib/marketing/consent-text.ts` holds the version and a hash of the text in each language. A test fails if the text changes without a new version.
- **API:** `GET` and `PUT /api/user/marketing-consent`. The server takes the user from the session and sets the wording version itself. Outside production, `PUT` stores nothing and answers `{ "stored": false }`.
- **Already agreed:** hide the box in onboarding. An unticked box must never withdraw an earlier yes.
- **Save fails:** onboarding continues, with a short message that emails can be switched on in Settings. Nobody is recorded as agreeing by mistake.
- **Settings:** a new section with one switch. Granting is limited to 10 times a day; withdrawing never is.
- **Before the first marketing email** (separate plan): working unsubscribe link, sender identity and contact address, recipient list read at send time, and the Garante's [April 2026 rules on tracking pixels](https://www.garanteprivacy.it/home/docweb/-/docweb-display/docweb/10241943).

## 7. Wording (drafts; owner approves, lawyer checks)

**Checkbox and Settings switch**
- en: Send me occasional emails about ZeroDollar: new features and offers. Optional. I can stop at any time in Settings.
- it: Inviatemi ogni tanto email su ZeroEuro: novità e offerte. Facoltativo. Posso smettere in qualsiasi momento dalle Impostazioni.
- zh: 偶尔给我发送零元购的邮件（新功能和优惠）。可不选，随时可以在设置里关闭。

**Privacy page: onboarding statistics**
- en: When you go through the introduction, we count how many times each step is reached, as daily totals. For this we use no cookies, store nothing on your device, and do not save your IP address, account, device or answers. We cannot link the totals to you. We use them only to improve the introduction. Our hosting provider, Vercel, receives your IP address, as with any web request. If your browser sends a Do Not Track or Global Privacy Control signal, we do not count your visit.
- it: Quando segui l'introduzione, contiamo quante volte viene raggiunto ogni passaggio, come totali giornalieri. Per farlo non usiamo cookie, non salviamo nulla sul tuo dispositivo e non registriamo indirizzo IP, account, dispositivo o risposte. Non possiamo collegare i totali a te. Li usiamo solo per migliorare l'introduzione. Il nostro fornitore di hosting, Vercel, riceve il tuo indirizzo IP, come per ogni richiesta web. Se il tuo browser invia un segnale Do Not Track o Global Privacy Control, non contiamo la tua visita.
- zh: 你浏览新手引导时，我们会统计每一步被打开的次数，只保存每天的总数。为此我们不使用 Cookie，不在你的设备上保存任何内容，也不记录你的 IP 地址、账号、设备或答案，无法把总数和你本人对应起来。这些数字只用来改进引导。和任何网页请求一样，托管服务商 Vercel 会收到你的 IP 地址。如果你的浏览器发出 Do Not Track 或 Global Privacy Control 信号，我们不会统计你的访问。

**Privacy page: marketing emails**
- en: We send marketing emails only if you agree. We keep a record of your choice, when you made it, and the wording and language you saw, so that we can prove it. You can withdraw at any time in Settings. We delete this record when you delete your account.
- it: Inviamo email promozionali solo con il tuo consenso. Conserviamo la tua scelta, il momento in cui l'hai fatta, il testo e la lingua che hai visto, per poterla dimostrare. Puoi revocare il consenso in qualsiasi momento dalle Impostazioni. Eliminiamo questi dati quando elimini il tuo account.
- zh: 只有在你同意后，我们才会发送推广邮件。我们会保存你的选择、选择的时间，以及你当时看到的文字和语言，用来证明你同意过。你可以随时在设置里撤回。删除账号时，这份记录也会一并删除。

Also needed on that page: who the controller is, a working contact address, users' rights including complaint to the Garante, and Resend as a provider. Google's AI, used by the contact assistant, is a separate open point in that landing summary.

## 8. Work parts (one session each)

Start all code parts from the release that contains `3841fcadddeab04b6d2992b30518e4a6198764fa`, on own branches. Common gates: `npm run lint`, `npm test`, `npm run build` as in the common brief. Put new tests under `lib/` or `components/`, which `vitest.config.ts` already includes.

| Part | Depends on | Parallel with |
|---|---|---|
| A. Migration file and check | `exec/migration-replay` merged (without it, replay stops at 044) | B, C |
| B. Funnel client and route | Nothing; uses the function signature in the draft | A, C |
| C. Stitch designs | Owner questions 1 and 3 | A, B |
| D. Admin report | A, C | B, E |
| E. Marketing opt-in | A, C, wording approved | B, D |
| F. Privacy page | Wording approved and lawyer's answer; merge after E (both edit `messages/*.ts`) | B, D |
| G. Release and check | A to F, migration applied | None |

### A. Migration file and check
- **Read:** the two drafts here, `supabase/tests/run-local.sh`, `supabase/migrations/042_subscriptions.sql`.
- **Write:** `supabase/migrations/049_onboarding_funnel_and_marketing_consent.sql`, `supabase/tests/049_onboarding_funnel_and_marketing_consent.check.sql`.
- **Tests:** counting and repeats; bad input refused; `anon` and `authenticated` refused on every table and function; no direct writes by the service role; consent changes, limit, unlimited withdrawal; account deletion removes rows; applying twice works. The drafts already pass these locally on `supabase/postgres:17.11.0.002` (on an otherwise empty database, not after a full replay).
- **Gate:** `supabase/tests/run-local.sh` passes with every migration.
- **Stop if:** 049 is taken, or an existing object would change. Never apply it remotely.
- **Rollback:** delete the files. Once applied, leave the tables; unused, they do nothing. Dropping them would destroy consent proof.

### B. Funnel client and route
- **Read:** `lib/paywall/onboarding-flow.ts`, `lib/paywall/gate.ts`, `lib/supabase/service.ts`.
- **Write:** `lib/analytics/onboarding-funnel.ts` (steps, pure "furthest step" function, sender) and tests; `app/api/onboarding/funnel/route.ts`; `components/onboarding/OnboardingFlow.tsx`; `components/onboarding/PaywallScreen.tsx` (report `checkout` and `already_subscribed`, only for `source === 'onboarding'`); `.env.example`.
- **Flag:** `NEXT_PUBLIC_ONBOARDING_FUNNEL_ENABLED`, off unless `true`, read as a literal by browser and server.
- **Tests:** the random-run check of 4.1 with a fixed seed; Italian, no push, skip, back, "Not now", resume after sign-in; nothing sent for preview, local, flag off, `?onboarding=1` or privacy signals; no cookies on the request; route refuses every bad case in 4.3 and never writes outside production; body never logged; flow still works when the request fails.
- **Browser check:** local production build with `VERCEL_ENV=production` and a **fixture** database: walk zh and it, close the tab at three different steps, compare the counts.
- **Stop if:** it needs any device storage, or any field listed in 4.5.
- **Rollback:** flag off and redeploy.

### C. Stitch designs
- **Read:** `HANDOFF.md` section 1 (Stitch project and design system), `DESIGN.md`, `AccountStep.tsx`, `SettingsUi.tsx`, `AdminShell.tsx`.
- **Write:** `.planning/quick/261224-onboarding-funnel/stitch/` only: signed-in account step with the box, Settings section, admin funnel page. Phone sizes 360 and 390 wide, zh, en and it. Example figures in the admin design must be labelled as samples.
- **Gate:** owner sees the three screens. **Stop if:** Stitch is unavailable or would cost money.

### D. Admin report
- **Read:** `app/admin/billing/page.tsx`, `lib/admin/operator-access.ts`.
- **Write:** `app/admin/onboarding/page.tsx`, `components/admin/OnboardingFunnelClient.tsx`, `lib/admin/onboarding-funnel.ts` and tests, `lib/admin/dashboard-links.ts`, `components/admin/admin-messages.ts` (Chinese, like the rest of admin).
- **Shows:** last 7 or 28 full days up to yesterday; free and paid separate; one flow version at a time; per step: reached, went on, left. "次打开", never "人". Percentages only from 100 runs. The limits from 4.6. An empty state that says there is no data yet. A warning when a step has more moves out than in.
- **Tests:** arithmetic with skips and detours, thresholds, empty data, non-operators refused.
- **Stop if:** it would read any other table. **Rollback:** revert the commit.

### E. Marketing opt-in
- **Read:** section 6, `EmailCodeSignIn.tsx`, `app/api/user/notification-prefs/route.ts`, `lib/account/delete-account.ts`.
- **Write:** `lib/marketing/consent.ts`, `lib/marketing/consent-text.ts` and tests; `app/api/user/marketing-consent/route.ts`; `AccountStep.tsx` and test; `components/settings/MarketingEmailsSection.tsx` and test; `SettingsPageClient.tsx`; `messages/en.ts`, `it.ts`, `zh.ts` (account and settings blocks).
- **Tests:** box starts unticked and appears only when signed in; unticked records nothing; an earlier yes is kept; old key deleted and never used; failed save does not block; withdrawal from Settings; signed-out request gets 401; preview stores nothing; text hash; same keys in all languages.
- **Stop if:** wording is not approved, or anything would send an email.
- **Rollback:** revert the commit and keep the table. If the switch goes, give users another way to withdraw, or treat all consents as withdrawn.

### F. Privacy page
- **Read:** section 7, `components/privacy/PrivacyPageClient.tsx`.
- **Write:** `PrivacyPageClient.tsx` and the `privacy` block in the three message files, including both "last updated" dates.
- **Tests:** both sections appear in all languages, in free and paid builds; same keys in all languages.
- **Stop if:** controller name, contact address or approval is missing. Do not invent them.
- **Rollback:** revert only after the funnel flag is off.

### G. Release and check
1. Owner approves and runs 049. Confirm read-only that both tables exist and are empty.
2. Release A to F with the funnel flag off. Merging deploys production, so the owner approves it.
3. Check the live privacy page. Then the owner sets the flag to `true` for **Production only** and redeploys.
4. On a real iPhone, a real Android phone and in WeChat's browser: the owner opens the site in a private window, leaves at a noted step, and the next day's report matches. **Not testable from a cloud session.**
5. Compare the week's moves out of `account` with new accounts from the same week. A large gap means lost sends.
- **Stop if:** feed errors rise after the flag goes on, a row appears from a preview, or the route logs a body. Switch the flag off first, then investigate.
- **Then:** let free onboarding reach 400 runs before the paywall goes live, so there is something to compare with.

## 9. Needs the owner

| Kind | Item | Recommended answer |
|---|---|---|
| Choice | Own counters without a banner, instead of a hosted tool | Yes |
| Choice | Marketing box moves to after sign-in; old ticks are not used | Yes |
| Choice | Collect consent now, send nothing until unsubscribe exists | Yes |
| Choice | Run free onboarding in production until 400 runs, before the paywall | Yes |
| Database | Approve migration 049, once part A passes: [SQL editor](https://supabase.com/dashboard/project/wnerhajyjjmrtsdmdpzu/sql/new) | Yes |
| Spend | None for this plan. Vercel Pro, $20 a month, when charging starts: [billing](https://vercel.com/chenguangregis-gmailcoms-projects/~/settings/billing) | Budget for it at launch, not now |
| Spend | Lawyer: the five questions in section 5, together with the pending review of the subscription terms. No price was researched. | Yes, one combined review |
| Accounts | None | None |
| Setting | Funnel flag, Production only, in step G3: [environment variables](https://vercel.com/chenguangregis-gmailcoms-projects/zerodollar/settings/environment-variables) | At G3, not before |
| Privacy wording | Section 7 texts, plus controller name and contact address for the [privacy page](https://zero.laoxiang.app/privacy) | Real legal name and a mailbox that is read |

## 10. Not verified

- Production state: onboarding flag, Vercel plan, visitor numbers, applied migrations.
- `keepalive` sending on closing the page in Safari, Firefox and WeChat (step G4).
- PostHog funnels in cookieless mode, and Umami's EU region. Neither was stated in the pages read.
- The Vercel links in section 9 are built from names in `HANDOFF.md` and were not opened.
- Italian and Chinese drafts have not been checked by a native reader.
- The GDPR article was read on an unofficial copy (gdpr-info.eu) because EUR-Lex did not respond.
