# PLAN: onboarding funnel (phase 1) and server-side marketing opt-in (phase 4)

Written 2026-12-24 on `3841fcadddeab04b6d2992b30518e4a6198764fa`. Planning only: no product code, no database access, no sign-ups, no spend.
Revised the same day after PLAN-CHECK (branch `review/onboarding-funnel-plan`); section 11 lists what changed.
All prices, limits and legal pages were read on 2026-12-24. **[LAWYER]** marks legal interpretation that a lawyer must confirm.

## 1. Recommendation

1. **Funnel: count it ourselves in Supabase, as daily totals per step, with no identifier. The only thing ever stored on the device is an opt-out, if the visitor makes one.** Extra cost: $0 at 1,000 and 10,000 visitors a month, and at 100,000 as long as the site stays within its free function calls (section 3).
2. **No consent banner; a notice and an off switch on the privacy page instead.** The Italian authority treats first-party, aggregate-only statistics like technical cookies: notice yes, consent no. [LAWYER] So phase 1 stops being "consent-gated". If the lawyer disagrees, do not switch it on (section 5).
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
| Per month at 1k / 10k / 100k | **$0 / $0 / $0** extra (see Capacity) | $0 until the database fills | $20.45 / $24.50 / $65 | $0 / $0 / $25 | $39 / $59 / $179 | $0 / $20 / $35 |
| Free tier | Shares Supabase's 500 MB and Vercel Hobby's 1M function calls | Same, but grows with visitors | Custom events are not on Hobby | 1M events, 1 year, 1 project | 30-day trial only | 100k events, 6 months; pauses when exceeded |
| Device storage | None, except an opt-out choice | None, unless a run id is kept | Vendor: no third-party cookies; hash made from the request | Cookie + localStorage by default; none with `cookieless_mode: "always"` | None | No cookies (vendor) |
| Consent | No, with notice [LAWYER] | Weaker case: one row per action, with a time | Unclear: a visitor hash is computed; Vercel makes no consent claim [LAWYER] | Default: yes. Cookieless: vendor says no banner [LAWYER] | Vendor says no; uses a daily hash of IP and browser [LAWYER] | Vendor says compliant; same question [LAWYER] |
| Effort | Medium: parts A, B, D | Medium, plus clean-up job | Low, plus own report | Low to medium, plus contract and privacy text | Low, plus contract and privacy text | Low, plus contract and privacy text |
| Lock-in | None | None | Medium | Medium | Low | Low (open source) |
| Database load | Probably 1 to 3 small writes per visit, 15 at worst | Up to 15 inserts per visit | None | None | None | None |

Sources:
- Vercel [Web Analytics limits](https://vercel.com/docs/analytics/limits-and-pricing), [custom events](https://vercel.com/docs/analytics/custom-events), [privacy](https://vercel.com/docs/analytics/privacy-policy), [pricing](https://vercel.com/pricing), [Hobby plan](https://vercel.com/docs/plans/hobby). Figures are Pro at $20 for one developer seat plus $0.03 per 1,000 events, before any included credit.
- [PostHog pricing](https://posthog.com/pricing) ($0.00005 per event after 1M; anonymous events only) and [data collection](https://posthog.com/docs/privacy/data-collection).
- [Plausible pricing](https://plausible.io/#pricing), [funnels](https://plausible.io/docs/funnel-analysis) (Business plan only), [data policy](https://plausible.io/data-policy). Business tiers used: 100k $39, 200k $59, 2M $179, read from the price table in the page source.
- [Umami pricing](https://umami.is/pricing). Every stored event property counts as another event. The table assumes none, with the move in the event name; one property per event would make it $0 / $20 / $80.
- [Supabase pricing](https://supabase.com/pricing).

**Why own counters.** They answer the question, cost nothing extra, and are the only option where no visitor hash is ever computed. The price is that we cannot see unique people, returning people, time per step or traffic source.

**Capacity.** A visit sends once each time the page is hidden with new moves. We assume about 3 sends; nobody has measured it, and the limit is 15. At 100,000 visitors that is about 300,000 function calls, or 1.5M at worst. Hobby includes 1M a month for the whole site, so the worst case would not fit. Going over on Hobby creates no bill, but [Vercel may pause the feature for up to 30 days](https://vercel.com/docs/plans/hobby), which would affect the whole site. On Pro, [extra calls cost $0.60 per million](https://vercel.com/docs/functions/usage-and-pricing), so 1.5M cost at most about $0.90, plus computing time. Check real use after launch.

**Database load.** Tested in a throwaway local Postgres on the first draft: 8 clients all updating the same 15 rows ran 43,236 calls in 15 s, 2.8 ms on average, no failures. The reviewer's 60 clients averaged 27 ms, also without failures. Hosted Supabase was not measured. The checks in the table accept at most 178 different rows a day, so even a flood adds at most 64,970 rows and about 7 MB a year per flow version. The feed's timeouts came from full reads of `listings` (`exec/feed-timeout`), which this never touches.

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
| `v` | Flow version, a constant in code. Raise it when steps are added, removed or reordered. A new step also needs a migration, because the table lists the allowed steps. |
| `mode` | `free` or `paid`; must match the running build |
| `moves[].from` | `start`, any intro step, `paywall` |
| `moves[].to` | any intro step, `paywall`, or an end value |

| End value | Mode | Meaning | Left? |
|---|---|---|---|
| `finished` | free | Reached the end of the flow | No |
| `finished_guest` | free | "Not now" on the account step | No, shown separately |
| `paywall_closed` | paid | Closed the paywall: close button, Escape, or continue on a notice screen | **Yes, at `paywall`** |
| `checkout` | paid | Sent to Stripe's payment page | No |
| `already_subscribed` | paid | Existing subscriber, sent to the feed | No |

- **Left at step S = moves into S minus moves out of S**, where `paywall_closed` does not count as a move out. Runs started = moves into `hook`. Going back and forth adds nothing.
- In paid mode the flow can only end from the paywall, so `finished` never occurs there.
- Checked with 200,000 random runs on the real reducer, in both modes, with back, skip, missing push, Italian, and 32,226 continuations in a new tab from the sign-in email: totals always balanced, and each run left at one step or had one end. This models the components' behaviour; part B must test the components themselves.
- **Every end value is final.** After it, nothing more is counted for that run, even if the browser's Back button restores the page from Stripe and the visitor then closes the paywall.
- No separate skip event is needed: a move from a value step before `city` straight to `preview` is a skip.
- Completed purchases are **not** funnel events. Read them from `subscriptions`. `checkout` means "went to Stripe", never "paid".

### 4.2 How the browser sends it

- Keep the furthest step and unsent moves in memory only (a React ref).
- Send when the page becomes hidden and when the flow ends. [MDN](https://developer.mozilla.org/en-US/docs/Web/API/Document/visibilitychange_event) calls the change to hidden the last event a page can reliably observe. If the first send is lost, the run is missing. If a later one is lost, the run wrongly appears to have left earlier (4.6).
- Use `fetch` with `keepalive: true`, `credentials: 'omit'`, `referrerPolicy: 'no-referrer'`. **Do not use `sendBeacon`**: it would attach the sign-in cookie.
- Coming back from Google sign-in, the flow resumes from its existing saved state. Take the resumed step as the furthest step and send no new `start`. Decide this before the first count.
- **Sign-in link from the email:** it opens a new tab, which has `?onboarding=resume` but no saved state, so the screens restart at `hook`. Send no `start` and treat `account` as the furthest step; only moves past `account` count. The paywall's own email link must add `resume_step=paywall`, so that `paywall` is used instead. Accept only these two values, and remove the parameter in `urlWithoutForceParam`.
- Send nothing when: the build is not production, the flag is off, the address has `?onboarding=1` (testing), the visitor has switched counting off, the opt-out cannot be read, or the browser sends Global Privacy Control or Do Not Track.
- **Opt-out switch** on the privacy page, on this browser only. Switching off writes one localStorage key and drops unsent moves; switching on again deletes the key. The key is never sent. If saving fails, say so.
- A failed send is ignored and never delays or changes the flow.

### 4.3 What the server does

- Return 204 without writing unless `VERCEL_ENV === 'production'` and the flag is on. **This is what keeps previews out of the shared database.** The browser check is only the first barrier.
- **Reject any `v` other than the current constant and any `mode` that does not match the build.** Also reject bodies over 2 KB, unknown steps, more than 16 moves, moves that do not go forward or do not chain, and requests whose `Sec-Fetch-Site` is present and not `same-origin` (easy to fake, so only a first filter).
- **Abuse:** the table refuses unknown steps, wrong ends, backward moves and versions outside 1 to 20, and each row stops at 20,000 a day. That is about six times the starts expected per day at 100,000 visitors a month. This limits storage, not false counts or function calls, and it lets a stranger freeze a day's count (4.6).
- **No Vercel rate-limit rule.** [Vercel](https://vercel.com/docs/vercel-firewall/vercel-waf/usage-and-pricing) lists rate limiting under priced features. Its [limits table](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting) includes one rule and 1M allowed requests on Hobby, but does not call it free, and Pro is usage-based. In a real attack, switch the flag off, or add a plain deny rule for this path: the same page says custom rules are free on all plans.
- Call `record_onboarding_moves` with the service role and a 2 s limit. On error, log the error message only, never the body, and still return 204.
- Never read or log the IP, user agent, cookies or session in this route. Steps travel in the body, never in the address, because addresses appear in hosting logs.

### 4.4 Data model (`049-draft.sql`)

`onboarding_funnel_daily`: `day` (Rome date), `flow_version`, `mode`, `from_step`, `to_step`, `runs`; primary key on the first five. No other columns. RLS on, no policies, no access for `anon` or `authenticated`. The service role can read it, and can write only through `record_onboarding_moves`. There is no report function: part D reads the daily rows, because it must be able to leave out single days. Constraints list the allowed steps, their order and the ends allowed in each mode.

### 4.5 What it must not collect

IP address (whole, shortened or hashed); any visitor, session, device or run id; user id or email; browser, device type or screen size; time of day; **language**, city, interests or travel answers; referrer or campaign tags; listing ids. Nothing written to or read from cookies or browser storage for this purpose, except the opt-out key. No joining with accounts, purchases or logs. Adding any of these reopens the consent question.

Language is excluded because the app reads it from device storage. **Two things still show indirectly:** a move that bypasses `contact` marks an Italian run, and one that bypasses `alerts` marks a browser without push, often an iPhone tab. The lawyer must know this.

### 4.6 Known limits, to be shown next to the numbers

**Exits that are not real**
- A phone user who switches to the mail app for the code has already sent moves up to `account`. If the next send is lost, they appear to leave there.
- Bots that run scripts can open the flow and count as leaving at `hook`. Treat the `hook` exit rate as an upper limit.
- Until onboarding is finished, every visit is a new run. So is a reload before the account step, and coming back after cancelling at Stripe. These are runs, not people.

**Missing or false counts**
- Visitors who opt out or use a privacy signal, and runs whose first send was lost, are missing.
- If the same person continues in both the old tab and the email's new tab, later moves count twice.
- A production test with `?onboarding=1` sends nothing, but after Google sign-in it returns as `resume` and its later moves count. Do not sign in during such a test.
- Anyone can post fake moves. They can distort totals but cannot read anything.
- **A stranger can freeze a day's count.** About 20,000 fake runs fill every row to the cap; the reviewer did it locally in 9 seconds by calling the database function directly. Real visits are then accepted but not counted until midnight in Rome, and this can be repeated daily. That day is already spoiled by the fake runs, so the report leaves such days out (part D).

**Small numbers**
- The report shows counts from 1 to 9 as "fewer than 10", and hides percentages below 100 runs. The raw table still holds exact counts, so on a quiet day the owner could match one to a sign-up by time.

**Accuracy** (95%, worst case; ignores all the errors above)

| Runs reaching the step being judged | Margin |
|---|---|
| 100 | ±10 points |
| 120 | ±9 points |
| 400 | ±5 points |

Comparing free with paid at 400 runs each gives about ±7 points. What matters is the number reaching **that step**, not the number of starts.

## 5. Legal position

| Source | What it says |
|---|---|
| Garante, [guidelines of 10 June 2021](https://www.garanteprivacy.it/home/docweb/-/docweb-display/docweb/9677876), section 7.2 | Analytics cookies equal technical ones if they cannot single a person out, serve only aggregate statistics, and concern one site or app. Third parties must not combine the data or pass it on. On statistics across several sites of one owner, it warns against anything that goes beyond "un mero conteggio statistico" and becomes "una elaborazione volta all'assunzione di decisioni di natura commerciale" (processing aimed at commercial decisions). |
| Garante, [cookie FAQ](https://www.garanteprivacy.it/faq/cookie), Q4, Q5, Q12 | Analytics may be treated as technical when used by the site owner "a fini di ottimizzazione del sito", for aggregate statistics. No consent for technical and analytics cookies. A notice is always required. No banner if only technical cookies are used; the notice may be in the privacy page. |
| EDPB, [Guidelines 2/2023](https://www.edpb.europa.eu/our-work-tools/our-documents/guidelines/guidelines-22023-technical-scope-art-53-eprivacy-directive_en), paras 33, 53, 56 | Script that makes the browser send information "clearly falls within the scope" of the cookie rule (33), even if the information is produced locally (53). That does not always mean consent; exemptions are assessed case by case (56). |
| [WP29 Opinion 04/2012](https://ec.europa.eu/justice/article-29/documentation/opinion-recommendation/files/2012/wp194_en.pdf), section 4.3 | First-party analytics are not strictly exempt, but low-risk with clear information, a user-friendly opt-out and anonymisation. |
| Council text of 19 October 2026, [14532/26](https://data.consilium.europa.eu/doc/document/ST-14532-2026-INIT/en/pdf), recital 44d | Proposes no consent for anonymous, aggregate audience measurement by the provider. **Not law**; the final text is open. |

**Does a design without a banner exist? Yes, the one in section 4**, on our reading of the Garante's position. It relies on the Garante's exemption, **not** on the fact that we use no cookies: the cookie rule very likely applies to our script. It is an interpretation, because the Garante writes about analytics cookies and we apply the same reasoning to counting without them.

**Why an off switch.** Browser signals are not enough: [MDN's data](https://github.com/mdn/browser-compat-data/blob/main/api/Navigator.json) shows Global Privacy Control only from Chrome 159 and Safari 27.3, and Do Not Track removed from Safari.

Questions for the lawyer:
1. Does the exemption cover this counting, including for visitors from other EU countries? Please consider that skipped steps hint at Italian users and browsers without push, and that a very quiet day can hold counts of 1. May we call the totals anonymous?
2. Is it a problem that the numbers help decide about design and the paywall? Please read the full 7.2 sentence quoted above.
3. Is the off switch enough, or unnecessary? May we store that choice on the device, and check for it on each run, without consent?
4. Does the marketing record prove consent? Must it be deleted with the account, or kept for a time for legal claims? [EDPB 05/2020](https://www.edpb.europa.eu/system/files/documents/files/file1/edpb_guidelines_202005_consent_en.pdf), para 107, allows keeping proof no longer than strictly necessary. **The answer can change migration 049**, so it is needed before 049 is applied.
5. Is the wording in section 7 sufficient, including the missing controller details?

**If the lawyer says consent is needed:** leave the flag off. Do not add a banner. It would sit in front of the first step, and only people who accept would be counted, so it would distort the very number we want. The fallback is what the server already knows: sign-ups, alerts and subscriptions per week. That shows results, but not where people leave.

## 6. Marketing opt-in design

Rules: [Codice Privacy art. 130](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2003-06-30;196~art130) requires consent for marketing email. [GDPR art. 7](https://gdpr-info.eu/art-7-gdpr/) requires proof, and withdrawal as easy as consent. [EDPB Guidelines 05/2020](https://www.edpb.europa.eu/system/files/documents/files/file1/edpb_guidelines_202005_consent_en.pdf), para 108: be able to show how and when consent was given and what the person was told.

- **Where:** the account step, after sign-in, in the existing "Signed in as …" view that every sign-in method reaches. Box unticked, saved when the user presses Continue. Remove the box from the signed-out view.
- **Why there:** the choice belongs to a verified account and never has to survive a redirect. The Garante has described [confirming the email address](https://www.garanteprivacy.it/home/docweb/-/docweb-display/print/7320903) as giving more certainty that consent is genuine; signing in by emailed code or Google should serve the same purpose [LAWYER].
- **Old ticks:** never import them. Delete the localStorage key when the account step loads.
- **Record:** `marketing_consent_events`: `user_id`, `granted`, `text_version`, `language`, `source` (`onboarding`, `settings`, `unsubscribe`), `created_at`. The latest row is the current state; no row means no. Rows are only added, and only on a change. Deleting the account deletes them, unless the lawyer advises keeping proof for a time; that would need a change to 049.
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

**Privacy page: onboarding statistics, with the switch below it.** It makes no promise that totals can never be linked to a person, until the lawyer answers question 1.
- en: When you go through the introduction, we count how many times each step is reached, as daily totals. We do not save your IP address, account, device or answers with these totals, and we use no cookies for them. We use them to improve the introduction and our service. Our hosting provider, Vercel, receives your IP address, as with any web request. You can switch this off below; we then remember that choice in this browser. We also do not count visits from browsers that send a Do Not Track or Global Privacy Control signal.
- it: Quando segui l'introduzione, contiamo quante volte viene raggiunto ogni passaggio, come totali giornalieri. Insieme a questi totali non registriamo indirizzo IP, account, dispositivo o risposte, e non usiamo cookie per calcolarli. Li usiamo per migliorare l'introduzione e il nostro servizio. Il nostro fornitore di hosting, Vercel, riceve il tuo indirizzo IP, come per ogni richiesta web. Puoi disattivare il conteggio qui sotto; in tal caso ricordiamo la tua scelta in questo browser. Non contiamo nemmeno le visite dei browser che inviano un segnale Do Not Track o Global Privacy Control.
- zh: 你浏览新手引导时，我们会统计每一步被打开的次数，只保存每天的总数。我们不会随这些总数记录你的 IP 地址、账号、设备或答案，也不为此使用 Cookie。这些数字用来改进引导和我们的服务。和任何网页请求一样，托管服务商 Vercel 会收到你的 IP 地址。你可以在下方关闭统计，我们会在这个浏览器里记住你的选择。如果浏览器发出 Do Not Track 或 Global Privacy Control 信号，我们也不会统计。

**Switch label**
- en: Count my steps in the introduction
- it: Conta i miei passaggi nell'introduzione
- zh: 统计我的引导步骤

**Privacy page: marketing emails.** The last sentence of each text may be published only after the lawyer answers question 4.
- en: We send marketing emails only if you agree. We keep a record of your choice, when you made it, and the wording and language you saw, so that we can prove it. You can withdraw at any time in Settings. We delete this record when you delete your account.
- it: Inviamo email promozionali solo con il tuo consenso. Conserviamo la tua scelta, il momento in cui l'hai fatta, il testo e la lingua che hai visto, per poterla dimostrare. Puoi revocare il consenso in qualsiasi momento dalle Impostazioni. Eliminiamo questi dati quando elimini il tuo account.
- zh: 只有在你同意后，我们才会发送推广邮件。我们会保存你的选择、选择的时间，以及你当时看到的文字和语言，用来证明你同意过。你可以随时在设置里撤回。删除账号时，这份记录也会一并删除。

Also needed on that page: who the controller is, a working contact address, users' rights including complaint to the Garante, and Resend as a provider. The text about Google Gemini is a separate task that lands first (part F).

## 8. Work parts (one session each)

Start all code parts from the release that contains `3841fcadddeab04b6d2992b30518e4a6198764fa`, on own branches. Common gates: `npm run lint`, `npm test`, `npm run build` as in the common brief. Name new tests `lib/**/*.test.ts` or `components/**/*.test.tsx`: `vitest.config.ts` silently ignores a `.test.tsx` in `lib/` or a `.test.ts` in `components/`. **Every code part must report the test count before and after, and it must rise.**

| Part | Depends on | Parallel with |
|---|---|---|
| A. Migration file and check | `exec/migration-replay` merged (without it, replay stops at 044) | B, C |
| B. Funnel client and route | Nothing to start; A to pass its database gate | A, C |
| C. Stitch designs | Owner questions 1 and 2 | A, B |
| D. Admin report | A, **B** (step order, end values and version come from B's file), C | E |
| E. Marketing opt-in | A, C, wording approved | D |
| F. Privacy page | **The separate Gemini privacy wording merged first**, then B, C and E; wording approved and lawyer's answers | None: same `messages/*.ts` files as E and Gemini |
| G. Release and check | A to F, lawyer's answers, migration applied | None |

### A. Migration file and check
- **Read:** the two drafts here, `supabase/tests/run-local.sh`, `supabase/migrations/042_subscriptions.sql`.
- **Write:** `supabase/migrations/049_onboarding_funnel_and_marketing_consent.sql`, `supabase/tests/049_onboarding_funnel_and_marketing_consent.check.sql`.
- **Tests:** counting and repeats; bad input refused; `anon` and `authenticated` refused on every table and function; no direct writes by the service role; consent changes, limit, unlimited withdrawal; account deletion removes rows; applying twice works (the check applies the migration again itself, because `run-local.sh` applies it once); unknown steps, versions and wrong ends refused; the daily cap. In the final check file, change `\ir 049-draft.sql` to `\ir ../migrations/049_onboarding_funnel_and_marketing_consent.sql`.
- **Done so far:** the revised drafts pass on an otherwise empty local `supabase/postgres:17.11.0.002`, and the table accepts all 56 different moves the simulation produced. They also pass after a full replay in number order: `exec/migration-replay` plus 046, 047 and 049, 51 files in all.
- **Gate:** `supabase/tests/run-local.sh` passes with every migration.
- **Stop if:** 049 is taken, an existing object would change, or the lawyer wants proof kept after account deletion (redesign first). Never apply it remotely.
- **Rollback:** delete the files. Once applied, leave the tables; unused, they do nothing. Dropping them would destroy consent proof.

### B. Funnel client and route
- **Read:** `lib/paywall/onboarding-flow.ts`, `lib/paywall/gate.ts`, `lib/supabase/service.ts`.
- **Write:** `lib/analytics/onboarding-funnel.ts` (steps, end values, version, pure "furthest step" function, sender), `lib/analytics/onboarding-funnel-opt-out.ts` and tests; `lib/paywall/gate.ts` (`resume_step`); `app/api/onboarding/funnel/route.ts`; `components/onboarding/OnboardingFlow.tsx`; `components/onboarding/PaywallScreen.tsx` (report `checkout` only when Stripe's address is returned, and `already_subscribed`, both only for `source === 'onboarding'`; `resume_step` in the email link); `.env.example`.
- **Flag:** `NEXT_PUBLIC_ONBOARDING_FUNNEL_ENABLED`, off unless `true`, read as a literal by browser and server.
- **Step list test:** compare the steps, their order and the end values in the code with the lists in the 049 file, and fail on any difference. Otherwise a new step without a migration makes the database refuse whole batches while the route still answers 204.
- **Unit tests:** the random-run check of 4.1 with a fixed seed; nothing sent for preview, local, flag off, `?onboarding=1`, opt-out or privacy signals; no cookies on the request; the route refuses every bad case in 4.3, including wrong `v` and `mode`; body never logged; the flow still works when the request fails.
- **Component tests** (the simulation cannot see these): the paywall's close button, Escape and notice button each give `paywall_closed`; `checkout` and `already_subscribed`; **closing the paywall after `checkout`, as after the Back button from Stripe, sends nothing more**; "Not now"; Italian; no push; resume with saved state; **email link without saved state**, from the account step and from the paywall.
- **Database gate:** run the real route against local Postgres with 049 behind a local PostgREST, so a wrong function name or argument fails. With `VERCEL_ENV=preview`, and again with it unset: **zero rows**. With `production`: the expected rows. **This gate must pass on the exact commit that is released** (step G4). It is the proof that previews write nothing: [Vercel sets `VERCEL_ENV`](https://vercel.com/docs/environment-variables/system-environment-variables) at build and at runtime, and without it the route writes nothing.
- **Browser check:** build with `VERCEL_ENV=production`, but **only** with a `127.0.0.1` database address and placeholder or local keys; the script must refuse any other address. Walk zh and it, close the tab at three different steps, compare the counts.
- **Stop if:** it needs any device storage beyond the opt-out key, or any field listed in 4.5.
- **Rollback:** flag off and redeploy.

### C. Stitch designs
- **Read:** `HANDOFF.md` section 1 (Stitch project and design system), `DESIGN.md`, `AccountStep.tsx`, `SettingsUi.tsx`, `AdminShell.tsx`.
- **Write:** `.planning/quick/261224-onboarding-funnel/stitch/` only: signed-in account step with the box, Settings section, admin funnel page, and the off switch on the privacy page. Phone sizes 360 and 390 wide, zh, en and it. Example figures in the admin design must be labelled as samples.
- **Gate:** owner sees the four designs. **Stop if:** Stitch is unavailable or would cost money.

### D. Admin report
- **Read:** `app/admin/billing/page.tsx`, `lib/admin/operator-access.ts`.
- **Write:** `app/admin/onboarding/page.tsx`, `components/admin/OnboardingFunnelClient.tsx`, `lib/admin/onboarding-funnel.ts` and tests, `lib/admin/dashboard-links.ts`, `components/admin/admin-messages.ts` (Chinese, like the rest of admin).
- **Reads:** the daily rows of `onboarding_funnel_daily`, in pages ordered by primary key: 28 days can exceed the 1,000 rows Supabase returns by default. Load 14 extra days for the jump check.
- **Leaves out whole days** on which any row reached the cap or the jump warning fired. It lists the days left out and why, and the owner can include them again. The 400-run target counts included days only.
- **Shows:** last 7 or 28 full days up to yesterday; free and paid separate; one flow version at a time; per step: reached and left, with `paywall_closed` counted as left. "Went on" only when "left" is 0 or at least 10, so that a hidden count is not simply subtracted. "次打开", never "人". Counts from 1 to 9 as "少于 10". Percentages only from 100 runs reaching that step, with the margin from 4.6. The limits from 4.6. An empty state that says there is no data yet. Warnings when a step has more moves out than in, when a row hits the daily cap, and when a day has at least 50 starts and more than three times the median of the 14 days before.
- **Tests:** arithmetic with skips, detours and every end value; hidden counts; thresholds; warnings; days left out and included again; more than 1,000 rows; empty data, non-operators refused.
- **Stop if:** it would read any other table. **Rollback:** revert the commit.

### E. Marketing opt-in
- **Read:** section 6, `EmailCodeSignIn.tsx`, `app/api/user/notification-prefs/route.ts`, `lib/account/delete-account.ts`.
- **Write:** `lib/marketing/consent.ts`, `lib/marketing/consent-text.ts` and tests; `app/api/user/marketing-consent/route.ts`; `AccountStep.tsx` and test; `components/settings/MarketingEmailsSection.tsx` and test; `SettingsPageClient.tsx`; `messages/en.ts`, `it.ts`, `zh.ts` (account and settings blocks).
- **Tests:** box starts unticked and appears only when signed in; unticked records nothing; an earlier yes is kept; old key deleted and never used; failed save does not block; withdrawal from Settings; signed-out request gets 401; preview stores nothing; text hash; same keys in all languages.
- **Stop if:** wording is not approved, or anything would send an email.
- **Rollback:** revert the commit and keep the table. If the switch goes, give users another way to withdraw, or treat all consents as withdrawn.

### F. Privacy page
- **Read:** section 7, `components/privacy/PrivacyPageClient.tsx` **as changed by the Gemini wording task**, the opt-out helper from B, the switch design from C.
- **Write:** `PrivacyPageClient.tsx` with a test, `components/legal/LegalDocumentPage.tsx` if the switch needs a slot, and the `privacy` block in the three message files, including both "last updated" dates.
- **Tests:** both sections and the Gemini text appear in all languages, in free and paid builds; same keys in all languages; the switch stores, clears and shows the choice, and reports a failed save; after switching off, a run sends nothing.
- **Stop if:** the Gemini wording has not landed, or controller name, contact address or approval is missing. Do not invent them.
- **Rollback:** revert only after the funnel flag is off.

### G. Release and check
1. Owner approves and runs 049. Confirm read-only that both tables exist and are empty.
2. Release A to F with the funnel flag off. Merging deploys production, so the owner approves it.
3. Check the live privacy page and its switch.
4. **Before go-live:** confirm that part B's database gate passed on the exact commit now running in production, and read-only that `select count(*) from public.onboarding_funnel_daily` is still 0. **If either fails, stop.** Do not test this through a Preview: a broken check would write to the shared production table, and the service role cannot delete the row.
5. **Error baseline:** in Vercel's production [runtime logs](https://vercel.com/chenguangregis-gmailcoms-projects/zerodollar/logs), count these messages over the last hour: `[listings] getActiveListings failed`, `[listings] getActiveListingsCount failed`, `[onboarding/summary] read failed`. Hobby keeps [one hour of logs](https://vercel.com/docs/logs/runtime), so do this just before step 6.
6. The owner sets the flag to `true` for **Production only** and redeploys the same commit.
7. Count the same messages after one hour, and in the baseline's clock hour the next day. **Switch the flag off if either count is at least 3 and above the baseline**, or if any `[onboarding/funnel]` line contains a body.
8. **Real phones** (not testable from a cloud session): on an iPhone, an Android phone and in WeChat's browser, at a quiet time. The owner notes today's rows in the [SQL editor](https://supabase.com/dashboard/project/wnerhajyjjmrtsdmdpzu/sql/new), opens the site in a private window, leaves at a chosen step, and runs the query again. The moves up to that step should each rise by one; another visitor at the same moment can blur this, so repeat if unclear.
   `select from_step, to_step, runs from public.onboarding_funnel_daily where day = (now() at time zone 'Europe/Rome')::date order by 1, 2;`
9. After a week, compare moves out of `account`, without `finished_guest`, with new accounts. Expect only a rough match: people already signed in are included, and some accounts are created elsewhere. Far fewer moves than new accounts suggests lost sends.
- **How long:** keep free onboarding running until about 400 runs have reached the step being judged, normally `account`, **or for eight weeks, whichever comes first**. If time runs out, use the margin for the number actually reached.
- **Rollback:** funnel flag off and redeploy. Keep both tables.

## 9. Needs the owner

| Kind | Item | Recommended answer |
|---|---|---|
| Choice | Own counters without a banner, with an off switch on the privacy page | Yes, if the lawyer confirms |
| Choice | Marketing box moves to after sign-in; old ticks are not used | Yes |
| Choice | Collect consent now, send nothing until unsubscribe exists | Yes |
| Choice | Run free onboarding in production until about 400 runs reach the account step, eight weeks at most, before the paywall | Yes |
| Database | Approve migration 049, once part A passes and the lawyer has answered question 4: [SQL editor](https://supabase.com/dashboard/project/wnerhajyjjmrtsdmdpzu/sql/new) | Yes |
| Spend | None for this plan. Vercel Pro, $20 a month, when charging starts: [billing](https://vercel.com/chenguangregis-gmailcoms-projects/~/settings/billing) | Budget for it at launch, not now |
| Spend | Lawyer: the five questions in section 5, together with the pending review of the subscription terms. No price was researched. | Yes, one combined review |
| Accounts | None | None |
| Setting | Switch the counter on: funnel flag, Production only, in step G6: [environment variables](https://vercel.com/chenguangregis-gmailcoms-projects/zerodollar/settings/environment-variables) | At G6, not before |
| Privacy wording | Section 7 texts, plus controller name and contact address for the [privacy page](https://zero.laoxiang.app/privacy) | Real legal name and a mailbox that is read |

## 10. Not verified

- Production state: onboarding flag, Vercel plan, visitor numbers, applied migrations.
- `keepalive` sending on closing the page in Safari, Firefox and WeChat (step G8).
- PostHog funnels in cookieless mode, and Umami's EU region. Neither was stated in the pages read.
- How many sends a visit really makes, and hosted Supabase's speed under these writes.
- The Vercel links in sections 8 and 9 are built from names in `HANDOFF.md` and were not opened.
- Italian and Chinese drafts have not been checked by a native reader.
- The GDPR article was read on an unofficial copy (gdpr-info.eu) because EUR-Lex did not respond.

## 11. Changes after PLAN-CHECK

Report: `4cad52df1075ad9a139c781274400e27e1481a9b`. All 13 findings were accepted.

| # | Resolution |
|---|---|
| 1 | New end value `paywall_closed`, counted as leaving at `paywall`; `finished` is free mode only, enforced in SQL; component tests in B |
| 2 | Email link without saved state: no `start`, furthest step is `account`. **Added:** the paywall's email link has the same problem and now carries `resume_step=paywall` |
| 3 | Zero-row gate in B on the released commit, empty-table check in G4, named log messages, baseline and limit in G5 and G7 |
| 4 | Route checks `v` and `mode`; SQL lists steps, order, ends and versions 1 to 20. Accepted rows fall to 178 a day |
| 5 | D depends on B; F comes after the Gemini wording, B, C and E; C's questions corrected to 1 and 2 |
| 6 | SQL daily cap and a jump warning. No Vercel rate-limit rule, because its page does not say it is free on Hobby; a free deny rule is the emergency brake |
| 7 | Accuracy is per step reached; free versus paid ±7; eight-week limit |
| 8 | EDPB and Garante texts corrected and quoted; off switch added; storing that choice is a lawyer question |
| 9 | Counts below 10 hidden; both indirect hints given to the lawyer; no "cannot be linked" promise in the privacy text |
| 10 | Lost later sends, bots, repeats, Stripe cancel and testing added to 4.6 |
| 11 | Second application inside the check, real route against local Postgres, component tests, rising test count, local-only address |
| 12 | Phone test compares rows before and after in SQL. No one-day view was added, because it would show "fewer than 10". Account comparison corrected |
| 13 | Consent proof is a lawyer question that blocks 049; sends per visit marked as an assumption, 15 at worst; Umami with one property noted |

## 12. Changes after the second check

Report: `b8de7192f7bdbe875079a45b0bbb3bb77df87169`, passed with small edits.

| # | Edit |
|---|---|
| N1 | 4.6 states that a stranger can freeze a day. The report leaves out capped and jump days, names them, and lets the owner include them. It reads daily rows, so the unused report function was removed from the draft SQL |
| N2 | Preview proof removed. G4 is now a read-only empty-table check, and B's gate must pass on the released commit |
| N3 | Owner summary lists the designs, the release approval and the phone test, not only the switch |
| N4 | Test in B compares the steps in the code with the 049 file |
| N5 | End values are final, with a test for Back from Stripe |
| Hobby limit | Section 3 states the pause of up to 30 days, and about $0.90 on Pro |
