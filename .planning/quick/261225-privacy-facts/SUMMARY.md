# Privacy page: what the app does today

Draft. Release only after the owner has approved the exact text (`OWNER-TEXT.md`). Base: `main` 3b91bdee0b58c36242bbb4c9b4f2fbc43f40c000.
The page describes the app **with** branch `exec/privacy-fixes` (in `main` since PR 30, e40d4c8) **and** after the points of earlier posts have been rounded once in the database (`.planning/quick/261225-privacy-fixes/round-own-posts.sql` **as on this branch**, which also replaces `content_hash`; the version in `main` from PR 30 lacks that. Needs the owner's approval). Release that branch first. Rows marked "fixed" below describe `main` before it.
Evidence is the code, except where marked. No hosted data or service settings were read.

## 1. Stored on the server (Supabase)

| Data | Evidence | On the old page |
|---|---|---|
| Email; with Google also name and picture | `lib/auth/use-oauth-sign-in.ts:18`, `components/onboarding/EmailCodeSignIn.tsx:83` | yes |
| Language | `supabase/migrations/017_user_locale.sql:4` | missing |
| IP address and browser name of each sign-in session | live database, read by the orchestrator (kept by Supabase, not by our code) | missing |
| Own listings: text, photos, exact pickup point (fixed: rounded), dates | `lib/ugc/insert-listing.ts:38`, `app/api/ugc/listings/route.ts:55` | listings only; public exact point missing |
| Photos: public bucket; embedded data removed | `supabase/migrations/007_ugc_messaging_reports.sql:93`, `lib/ugc/exif-strip.ts:3` | missing |
| Messages | `supabase/migrations/007_ugc_messaging_reports.sql:19` | yes |
| Reports with reason | `app/api/reports/route.ts:29` | missing |
| Favorites | `supabase/migrations/016_auth_alerts_push.sql:5` | yes |
| Alerts: keyword, area, city | `app/api/alerts/route.ts:63`, `lib/alerts/db.ts` (city kept in the keyword while 040 is not applied) | "zone preferences" only |
| Stored matches and read time | `supabase/migrations/016_auth_alerts_push.sql:101` | missing |
| Push address, two keys, user agent, language | `app/api/push/subscribe/route.ts:48` | missing |
| Quiet hours | `supabase/migrations/022_user_notification_prefs.sql:4` | vague |
| Translation count per day | `supabase/migrations/046_contact_translation_usage.sql:4` | yes |
| Subscription: Stripe IDs, status, plan, price, period end, cancel flag, overdue since | `supabase/migrations/042_subscriptions.sql:5`, `043_subscriptions_past_due_since.sql:8` | price, cancel flag, overdue missing |
| Listings of other sites, with the seller's free text; rejected ones too | `scraper/src/shared/persist.ts:92`, `:29` | missing |

Paywall off: the interface offers no checkout, and the page does not mention Stripe. `app/api/stripe/checkout/route.ts` checks the Stripe settings, not the paywall flag, so a hand-made request could still start one if Stripe is configured.

## 2. Kept in the browser

| Data | Evidence |
|---|---|
| Sign-in cookies (the only cookies set) | `lib/supabase/server.ts:7`, `lib/pwa/cache-rules.ts:57` |
| Onboarding answers, valid for one hour | `lib/paywall/onboarding-flow.ts:207` |
| Guest favorites; unsent changes of signed-in people | `lib/favorites/storage.ts:2` |
| Language, appearance, filters, chosen map point | `lib/settings/preferences.ts:53`, `lib/filter-prefs/storage.ts:110`, `lib/browse-center/storage.ts:47` |
| Reported listings, read messages, closed notices | `lib/reports/storage.ts:23`, `lib/messages/inbox-read-state.ts:29`, `components/messages/SafetyBanner.tsx:25` |
| Listing draft, until posted or the tab closes | `lib/post-draft/storage.ts:124` |
| Public pages and place names 24 h; photos and maps 1 h | `app/sw.ts:44`, `:62`, `:72` |
| Marketing checkbox (fixed: removed): stored here only, sent nowhere | `components/onboarding/steps/AccountStep.tsx:81` |

## 3. Services that receive something

| Service | What | Evidence | On the old page |
|---|---|---|---|
| Supabase | all of section 1; IP address | `lib/supabase/client.ts` | yes |
| Vercel | all requests; IP address | `vercel.json` | yes |
| Google sign-in | sign-in | `lib/auth/use-oauth-sign-in.ts:18` | yes |
| Gemini, contact helper | text of the field | `lib/contact/translate.ts:130` | yes |
| Gemini, rating | title, category, first photo; own and other sites' listings | `lib/listings/appeal-score.ts:82` | own listings only |
| Gemini or OpenRouter, translation | title, description, category of other sites' listings; never of users' posts | `scraper/src/translate/engine.ts:157`, `lib/admin/translate.ts:246`, `app/api/admin/translation/retry/route.ts:47` | missing |
| Resend | email address and sign-in code | `HANDOFF.md:39` (a setting, not visible in code) | missing |
| Nominatim | exact point (fixed: rounded to about 100 m) and language, from our server | `lib/geo/nominatim.ts:62`, `components/map/SelectLocationClient.tsx:139`, `:200` | missing |
| OpenFreeMap | IP address, map area | `lib/map/openfreemap-style.ts:5` | missing |
| Google Fonts (fixed: no longer used) | IP address, every visitor | `app/layout.tsx:42` | missing |
| Subito image servers; Vinted (fixed: only if one of its listings is shown) | IP address, every visitor (preconnect); photos | `app/layout.tsx:45-48` | missing |
| Browser push service | device address, encrypted notification | `lib/notifications/web-push.ts:55` | missing |
| Stripe (paywall on) | account email and ID | `app/api/stripe/checkout/route.ts:30` | what we send was missing |
| GitHub Actions, scraper proxy | carry the scraper's traffic; no account data | `.github/workflows/subito-scheduler.yml` | not added, see section 6 |
| Operator alerts (Telegram, email and others) | scraper run figures; no user data found | `scraper/src/alert/notify.ts` | not needed |

## 4. Wrong or no longer true on the old page

- Contact: the footer link opens Settings, which has no contact (`components/detail/DetailFooter.tsx:23`). Same text in the Terms. Now support@laoxiang.app.
- "In Venice": the app covers 13 Italian cities.
- "Zone preferences": now alerts with keywords and cities.
- Payments: the text implied that the email is stored with the subscription; it is sent to Stripe.
- Italian grammar error in the Google sign-in sentence.
- Nothing on retention, rights or data kept in the browser.

## 5. Retention that the code proves

- Own listing: 7 days shown (`app/api/ugc/listings/route.ts:53`), then status `expired`; deleted by a manual cleanup (`lib/admin/cleanup.ts:92`) or with the account. The cleanup leaves the photos.
- Other sites: 180 days from publication; an older listing gets 180 days from the last time it was seen (`lib/listings/scraped-listing-ttl.ts:6`, `scraper/src/shared/persist.ts:68`).
- Push address: removed when turned off, at sign-out, or on 404/410 (`lib/pwa/usePushSubscribe.ts:119`, `lib/auth/sign-out.ts:23`, `lib/notifications/web-push.ts:70`).
- Account deletion: `lib/account/delete-account.ts:4`, `supabase/migrations/022_user_notification_prefs.sql:28`; the rest by cascade.
- No other automatic deletion exists. The page says so.

## 6. Points a text cannot make right

Fixed on `exec/privacy-fixes`: 1, 2, 3, 4, 8, 9, 10. Open: 5, 6, 7 and 11; its SUMMARY.md has a plan for 6 and 7 and the reason for 11.

1. **Exact position to Nominatim**, as soon as the map opens with location allowed. Fix: round to 3 decimals (about 100 m) in the browser before the request.
2. **Exact pickup point is public.** It can be a home address. Fix: publish a rounded point; give the exact one in messages.
3. **Google Fonts** gets every visitor's IP address. Fix: host the icon font ourselves.
4. **Vinted preconnect** on every page, although that source is paused in the migrations. Fix: remove two lines in `app/layout.tsx`.
5. **Google name and picture** are stored, but no screen uses them. Fix: ask Google for the email only, if Supabase allows it.
6. **Photos stay public** after a listing ends or is cleaned up. Fix: delete the files with the listing.
7. **No time limit** for ended listings, matches and translation counts. Fix: a scheduled deletion after a period the owner chooses.
8. **Marketing checkbox** is shown but does nothing. Fix: hide it until the feature is on.
9. **Account deletion leaves** the chosen map point, filters and read marks in the browser (`lib/settings/preferences.ts:118`). Fix: clear them too.
10. **Footer "Contact" link** opens Settings. Fix: link to the support address.
11. **Photo addresses contain the account ID** (`app/api/ugc/upload/route.ts:55`). Fix: a random folder name.

If 6 or 7 is fixed, the sentences on photos and retention change too.

## 7. For the owner

- Approve the text.
- Legal name. Once known, add directly after the introduction: EN "The controller of your personal data is [legal name], reachable at support@laoxiang.app." IT "Il titolare del trattamento dei tuoi dati personali è [nome legale], contattabile all'indirizzo support@laoxiang.app." ZH "你的个人数据的控制者为[法定姓名]，联系邮箱：support@laoxiang.app。"
- Does mail to support@laoxiang.app arrive and get answered?
- Is OpenRouter configured in production? If not, its name can go.
- The date on both pages must be the release date. It is one line: `LEGAL_LAST_UPDATED` in `lib/legal/last-updated.ts`.
- Rounding the points of earlier posts. If the answer is no, add this sentence after "rounded to about 100 meters." in the listings paragraph, with the release date of the fixes:
  EN "Posts from before [date] keep the point as marked." IT "Gli annunci pubblicati prima del [data] conservano il punto come segnato." ZH "[日期]之前发布的物品保留当时标记的准确地点。"

## 8. For a lawyer

- Legal basis for each use: not stated on the page.
- Transfers outside the EU and contracts with the services: not stated.
- Sellers on other sites: how they must be informed, and the use of their text and photos, including by AI services.
- Whether the Gemini plan in use is allowed for this data and people in the EU, and what Google does with it.
- The image servers and the map service receiving the IP address without a choice.
- Whether GitHub and the scraper proxy must be named.
- Whether "no automatic deletion date" is acceptable; minimum age; the wording of the rights.

## After the review (REVIEW.md, 36463c390462ff168a9a29cc5b87e4f6ae215c8c on `review/privacy-fixes`)

B1: corrected with the reviewer's text. B2: written for the state after the rounding; alternative sentence in section 7. B3 and B4: fixed in the code of `exec/privacy-fixes`. B5, B6, B8: added. B7: added, also the chosen plan (30 minutes) in the paid text; the counting choice is left out because the counting is off. B9: one line.
Sign-in sessions: the orchestrator read on the live database that each row of `auth.sessions` holds an IP address and a browser name, and that the audit log table is empty. The page now says so. Signing out removes the row (https://supabase.com/docs/guides/auth/sessions: "removed from the database entirely"); signing out in Settings does this on all devices, switching the account in the introduction only in that browser. Deleting the account removes the rows by cascade (auth server migration `20220811173540_add_sessions_table`, read in the public image v2.180.0; the version of the hosted project was not checked). Without either, a session has no end by default.

Recheck (same file at 915b67f2ff03024964257390f950177cb7c544b3): C1 fixed in the script and its test. B10: the reviewer's sentence in the account paragraph, with the end that is proved above. B12: the message files name the app ZeroEuro in Italian and 零元购 in Chinese (`app.title`), so Privacy and Terms now do too. One Italian text outside these pages still says ZeroDollar: the install hint in `messages/it.ts` ("apri ZeroDollar dalla nuova icona").

## 9. Implementation

`LegalDocumentPage` accepts several paragraphs and makes web and email addresses clickable. Texts are in `messages/en.ts`, `it.ts`, `zh.ts`; the paid page adds the Stripe line, the payments section and the paid deletion text. No text on onboarding statistics, marketing emails or an EU withdrawal clause.

## 10. Gates

| Gate | Result |
|---|---|
| lint (`tsc --noEmit`) | clean |
| `npm test` | 1790 passed in 202 files, none failed (with `main` e40d4c8 merged) |
| build with placeholder values | ok, `public/sw.js` restored |
| Page at 390 px, en/it/zh, paywall off | `privacy-*-390.png`; no overflow, 3 links each |

After the fixes the texts were adapted and all gates were run again, with the same counts. The merge with `exec/privacy-fixes` has no conflicts; see the report for its test run.

Not checked: the live database, Vercel, Supabase and Resend settings; what the services keep in their own logs; the paid page in a browser (tests only); translations by a native speaker.
