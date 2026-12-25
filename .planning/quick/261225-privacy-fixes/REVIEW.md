# Review: privacy fixes (A) and privacy text (B)

Base: `main` 3b91bdee0b58c36242bbb4c9b4f2fbc43f40c000.

| | Reviewed | Verdict |
|---|---|---|
| A | `exec/privacy-fixes` 471fa23e7a002b61b554c4d77130e064a5d63c8d | **Pass with small edits** |
| B | `exec/privacy-facts` dd8218cc3df363bf2434fa83fe3b237f2af88c3a | **Pass with small edits**; not true as written until B1 to B3 are settled |

"Must" means: settle before that branch is released. No finding in A breaks production; its two "must" items are goals of the task that are not met yet.

## Findings in A

| # | Severity | Must | Where | Concrete failure | Suggested fix |
|---|---|---|---|---|---|
| A1 | medium | yes | `components/detail/DetailFooter.tsx:6` | The contact link is fixed in a component that no page uses (same on `main`). In a browser, none of the 10 main pages has a contact link. The passing test renders the component alone. | Put the email link where people can reach it, for example a row in Settings, and test that page. Delete the unused footer, or use it. |
| A2 | medium | yes | `scripts/icon-names.mjs:6-11`, `lib/fonts/icon-font.test.ts:19` | The check does not see 8 of 17 ways to name an icon, among them ways the app uses today: a function that returns the name (`RunNowButton.tsx:40`, `ZonesSection.tsx:41`), a list of pairs (`SnagGapSteps.tsx:331`). Also `name={x ? 'a' : 'b'}`, `icon: x ? 'a' : 'b'`, `icon={x ? 'a' : 'b'}`, `name` after another attribute, an arrow function or `<` inside the tag. Such a new icon passes the tests and shows as its name in text: `rocket_launch` was 192 px wide. All icons used **today** are in the font. | One typed list of names (`IconName`) used by every icon, with the font built from it. Smaller: the test takes every quoted word that is a Material Symbols name and is neither in the font nor on a short list of exceptions. Correct the claim in the test title and SUMMARY that a name "never shows as text". |
| A3 | low | no | `app/icon-font.css`, `app/layout.tsx:20` | Not the "same look": Google's rules came after ours and won, now ours win. Six icon classes change size from 24 px: `feed-refresh-icon` 14, `dashboard-control-tile-icon` 16, `dashboard-alert-icon` 18, `dashboard-metric-card-icon` 18, `translation-queue-error-badge-icon` 12, `translation-queue-empty-icon` 48. These are the sizes `globals.css` asks for. Only the first is outside the admin area. | Accept it, and correct SUMMARY. |
| A4 | low | no | `app/sw.ts:88` | After the update, the address with the exact point that the old version stored stays in the cache `public-apis` of the browser (seen: `lat=45.4387654&lng=12.3354321`). It is not sent anywhere. | Use a new cache name and add `public-apis` to `OLD_CACHES`. |
| A5 | low | no | `lib/account/clear-device-data.ts:28` | A draft in a second open tab survives account deletion until that tab closes, because `sessionStorage` belongs to one tab. | Accept, or tell other tabs through a `storage` event. |

### What was checked and holds

- **Position.** With the device at 45.4387654, 12.3354321: choosing a place, posting, posting from an old exact draft, and browsing sent only 45.439, 12.335; no request held the exact point, also none to other sites. The API and the request to OpenStreetMap round again, so old pages and direct calls store and forward only the rounded point. Direct inserts into `listings` are closed by migration 051. Editing has no location field; messages, alerts and logs hold no point.
  A page still open in the old version does send the exact point to our own server until it reloads. It can then be in the host's request log. The server cannot prevent that.
- **Edges.** Rounding at the four borders of the supported area stays inside. A point in London gives the usual message. A missing place name falls back as before.
- **Icons.** All 93 in four styles (normal, light, filled, heavy), light and dark: identical pixels to `main`. The font on `main` had no filled or other weights either. 23 pages including 11 admin pages, light and dark, looked at next to `main`: apart from A3 only the moving map radar differs. No request to Google Fonts or Vinted.
- **Service worker.** `main` to A and A to `main`, with the worker of the other version: icons correct on the first load, after the change, after a reload and offline.
- **Deletion.** With the real worker: signed out, cookie gone, chosen place, filters, read marks, favourites and draft gone, place names gone. Only the device settings and "introduction seen" stay. A failed deletion clears nothing. Ordinary sign-out does not call this code. Unsent favourites of another person on the same browser are removed by deletion; `main` did that too.
- **Marketing box.** Gone, the old key is removed, nothing reads it. The introduction ran to the account step, and from the return after sign-in to the feed.

## Findings in B

| # | Severity | Must | Where | Concrete failure | Suggested fix |
|---|---|---|---|---|---|
| B1 | high | yes | `messages/en.ts:389`, `it.ts:402`, `zh.ts:380` | Wrong: "shown for up to 180 days after they were published". When the scraper sees an older listing again, it gets 180 more days from that moment (`lib/listings/scraped-listing-ttl.ts:6-11`, `scraper/src/shared/persist.ts:68`). A listing published 200 days ago and still online is shown. | EN "...for up to 180 days after they were published or, if they are older, after we last saw them there." IT "...per 180 giorni al massimo dalla pubblicazione o, se sono più vecchi, dall'ultima volta che li abbiamo visti lì." ZH "自发布之日起最多展示 180 天；更早发布的，自我们最后一次在原网站看到之日起最多 180 天。" |
| B2 | high | yes | `messages/en.ts:345,362`, `it.ts:358,375`, `zh.ts:338,355` | "Rounded to about 100 meters" is untrue for posts made before A. SUMMARY section 7 says the page is fully true after 7 days, but only the public display ends then. The ended row keeps its exact point until a manual clean-up or account deletion, as the page itself says. | Preferred: round `lat`, `lng` and `geom` of existing posts once, after A is live (database write, owner approval). Otherwise add that posts from before the release date keep the point as marked. |
| B3 | medium | yes | `app/sw.ts:62`; `messages/en.ts:358`, `it.ts:371`, `zh.ts:351` | Place names are not limited to 24 hours: that cache counts from the last use (`maxAgeFrom: 'last-used'`), so a copy used every day without a connection stays longer. Pages, photos and maps are described correctly. | Remove `maxAgeFrom` in the code, or write "24 hours after they were last used". |
| B4 | medium | yes | `components/onboarding/PaywallScreen.tsx:437` | With the paywall off, no page links to `/privacy` or `/terms`; checked in the browser on the merge. The only links are on the paywall and in the unused footer. The new text would be live but hard to find. Already so on `main`. | A row in Settings, together with A1. |
| B5 | low | no | `app/api/ugc/upload/route.ts:55`; listings paragraph | The public address of a photo contains the account ID. The text says that anyone with the address can open the photo, but not this. | Add "The address contains your account ID", or fix the folder later. |
| B6 | low | no | `scraper/src/shared/persist.ts:22`; `messages/en.ts:352` | We also store listings from other sites that we do not show (rejected ones, with text) and our translations. The text speaks only of listings we show. | Add "We also keep our translations, and listings we decided not to show." |
| B7 | low | no | "What stays in your browser" | Missing: that the introduction was seen, the choice not to be counted, and with the paywall a chosen plan for up to 30 minutes. | Add "and that you have seen the introduction". |
| B8 | low | no | `messages/zh.ts:342` | Chinese says "Chinese contact helper", English and Italian "contact helper". The helper also works in English. | 联系助手 |
| B9 | low | yes | both pages | The date must be the day of release. The tests hold it too. | Change it when releasing. |

Every other sentence agrees with the code of A plus B, and I found no further difference in meaning between the three languages. The paid text was checked against the code and by the tests, not in a browser.

### Facts that could not be proved from the repository

- That Resend sends the sign-in emails (a setting), and that OpenRouter and the Gemini key are configured in production.
- What Supabase, Vercel, Google, OpenRouter and the push services log or keep. To check: Supabase normally keeps the IP address and browser name of a sign-in session. If this project does, "Information we store" lacks it.
- Which migrations are live. The deletion sentences rely on 007, 016, 017, 022, 042 and 046.
- That mail to support@laoxiang.app arrives.
- That the anonymous onboarding counting is off. The text does not mention it; decide on a sentence before it is turned on.

## What was run

| Check | A | B | A and B merged locally, no conflict |
|---|---|---|---|
| `npm run lint` | clean | clean | clean |
| `npm test` | 1715 passed, 198 files | 1719 passed, 191 files | 1740 passed, 199 files |
| Build with placeholder values | ok | ok | ok |
| Browser at 390 px | 23 pages, light and dark, and the flows above | not run alone | 23 pages light, posting, deletion, return to the introduction; privacy and terms in three languages, no overflow, links correct |

No failed and no skipped test in any run. Data in the browser runs was invented, served by a local stand-in for Supabase; other sites were answered locally.
On `main` and A alike, one page error comes from the service worker library when the test browser blocks the worker.

## Not tested

Real devices, Safari, an installed app and what a phone does with the email link; real map tiles; a real post or deletion against a database; migrations; the refresh hint in the feed (size measured, not seen on a page); admin dialogs and error states on a page (their icons were compared as a set); the scraper tests, because neither branch changes `scraper/`.

# Recheck (2026-12-25)

| | Reviewed | Verdict |
|---|---|---|
| A | `exec/privacy-fixes` ce78a144ca47bfbe15a2e709b60834e2c55de978, merged locally with `main` bcf093d12943ef01e66961594a2bbf7311171dc8 | **Pass.** Nothing blocks the release. |
| B | `exec/privacy-facts` 7f8ec3297e35a1974d856614a0a557ded696fe91, for the state after A and C | **Pass with small edits** (B10, B11) |
| C | `round-own-posts.sql` on A | **Pass with one small edit** (C1) before it runs |

All "must" findings of the first review are settled: A1, A2, B1, B3, B4 in code or text, B9 as one line (`lib/legal/last-updated.ts`), B2 by running C.

## New findings

| # | Severity | Blocks | Where | Concrete failure | Suggested fix |
|---|---|---|---|---|---|
| C1 | medium | running C | `round-own-posts.sql`, the update in step 2 | The exact point does not go away completely. `content_hash` stays the SHA-256 of title, photo address and the **exact** point. Without migration 048, as on production, any signed-in user can read that column for an active post; checked on a local database. With title, photo and rounded point known, only the last digits must be tried: a test point with 6 decimals was found in 0.3 s. 7 decimals, common for phone positions, are 100 times as many, so about a minute. A point tapped on the map has more digits and is out of reach. For the ended post only its owner and the server can read the hash. The claim "the exact points are gone afterwards" is therefore not true. | In the same update: `content_hash = encode(sha256(convert_to(l.id::text, 'UTF8')), 'hex')`; leave `content_hash` out of the "rest" comparison in the script and its test. I ran this version: 16 of 16 checks pass. The app never reads the hash of a user's post and the column has no unique index. |
| B10 | medium | B, if the live check says yes | `collectBody`, account paragraph, all languages | Taken as given that sign-in sessions hold IP address and browser name: "Information we store" does not say so. | Add to the end of the **account** paragraph. EN "For each sign-in we also store your IP address and the name and version of your browser and system." IT "Per ogni accesso conserviamo anche il tuo indirizzo IP e il nome e la versione del browser e del sistema." ZH "每次登录时，我们还会保存你的 IP 地址，以及浏览器和系统的名称与版本。" It belongs there and not under "Service providers", which says who receives the address, not that it is kept. How long it is kept must be checked in the live project before a period is promised; until then the sentence "Your other account data has no automatic deletion date" covers it. |
| B11 | low | B | `lib/legal/last-updated.ts:4` | The date must be the day of release. | One line, when releasing. |
| B12 | low | no | `messages/it.ts`, privacy and terms | The Italian app calls itself "ZeroEuro", its privacy page "ZeroDollar". Already so on `main`. | Owner's choice of name. |

If C is not run, the alternative sentence in SUMMARY section 7 of B is needed, and it is correct.

## A: what was checked

- **Icon component.** All 146 hand-written icons were compared with their replacement by script: name, classes, style and `aria-hidden` are the same for every one; only the order of `material-symbols-outlined` in the class list changed. In the browser, 24 pages including 13 in the admin area, light and dark, 2600 px high so that content below the first screen counts: every icon has the same size, colour, animation, fill setting, label and size of its button or link as on `main`, except the six sizes accepted in A3 and the new rows. Screenshots are identical apart from those, and the moving map radar. Looked at with my own eyes: Settings, feed, listing, posting and seven admin screens.
- **A missing icon really fails.** An unknown name in `<Icon>`: lint fails, the build fails too. A name on the list without a new font: test fails. A hand-written span: test fails. CI runs all three. The font holds all 96 listed icons, read from the font file itself.
- **Update of an old browser.** From `main` with its worker and a stored exact point: icons right on the first load, after the reload and offline; the old cache with the exact point is gone once the new worker runs.
- **New rows in Settings.** Signed out in three languages, signed in in Italian and English, light and dark: nothing cut off or covered by the navigation; privacy and terms open; the email row leaves the page as it is, without an error.
- **Other tabs.** Deleting the account removed the drafts in two other open tabs; after a reload the text was gone from the form. As SUMMARY says, text still visible in an open form stays until then, and typing on would store it again.
- **Place names.** With the connection cut, a copy 25 hours old was not used, one of 1 hour was.
- **Position.** Posting, old exact draft, browsing, London: again no request with the exact point.

## B: what was checked

Every changed sentence in English, Italian and Chinese agrees with the code and with the other two languages: account ID in the photo address, translations and listings not shown, introduction seen, the 180 days, the chosen plan for 30 minutes, the name of the helper. The text for the owner is the same as the Chinese page. With C done, "rounded to about 100 meters" is true for the stored points; C1 closes the rest.

## C: what was checked

- Its own test: 16 of 16 on a throwaway database with all 54 migrations.
- My own copy of the live case, two exact posts (one active, one expired) and one already rounded: step 1 says 2; the number 3 stops and changes nothing; the number 2 changes `lat`, `lng` and `geom` of exactly those two and no other column; no event was created; step 3 says 0 and 0; repeating with 2 stops, with 0 changes nothing.
- Listings of other sites are untouched. A post cannot change its city.
- On production, step 1 must show `to_change` = 2. Any other number: stop and look. Backups made earlier keep the exact points as long as they exist.

## What was run

| Check | A with `main` | A, `main` and B, no conflicts |
|---|---|---|
| `npm run lint` | clean | clean |
| `npm test` | 1761 passed, 200 files | 1790 passed, 202 files |
| Build with placeholder values | ok | ok |
| Browser at 390 px | update from the old worker | all other browser checks above; privacy and terms in three languages |

No failed or skipped test. The first build of A with `main` failed because it overlapped my own trial with an unknown icon; the repeat on the unchanged code passed.

Not tested: real devices, Safari, an installed app, what a phone does with the email row; real map tiles; a real post or deletion; C against the live database; icons in admin dialogs and error states on the page (compared in the code only); the paid privacy page in a browser; the scraper tests, because `scraper/` is unchanged. Still not provable here: Resend, OpenRouter and Gemini settings, and that mail to support@laoxiang.app arrives.

## Last recheck (2026-12-25)

Reviewed: `exec/privacy-facts` c562f42681468ee808cde06b06e16030fa83934d, merged locally with `main` 109bf3e8eac6bcdd704d1184272a8669b62a4e46. No conflicts.

| | Verdict |
|---|---|
| Text | **Pass.** Before release only the date (B11), and the script must have run. |
| Script `round-own-posts.sql`, as on this branch | **Pass.** Nothing blocks it except the owner's approval. |

- **C1 settled.** `content_hash` of the changed posts is now made from the id alone; all other rows keep theirs. Its test: 19 of 19 on a throwaway database with all migrations. The version in `main` from PR 30 still lacks this: run the one from this branch. On production, step 1 must show `to_change` = 2.
- **B10 settled.** The sentence is in the account paragraph and means the same in three languages. The second sentence, on deletion, fits the code: signing out in Settings ends all sessions, switching the account in the introduction ends the one in that browser, deleting the account removes the user. That Supabase then removes the row, and that the audit log table is empty, rests on the author's sources and the orchestrator's reading of the live database; I did not check either.
- **B12 settled.** Privacy and Terms use the name of the app in each language: ZeroDollar, ZeroEuro, 零元购. The text for the owner has the same changes.
- **With PR 31.** The text stays true while `NEXT_PUBLIC_MARKETING_CHOICE_ENABLED` is empty: Settings shows no email choice and sends no request about it.

| # | Severity | Blocks | Point |
|---|---|---|---|
| B13 | medium | turning the marketing flag on, not this release | The text says nothing about marketing emails. Before the flag is set, add that the choice, its time, language and wording are stored, and what the emails are sent for. |
| B14 | low | no | If the sign-out request fails (`lib/auth/sign-out.ts:26`), the browser is signed out but the session row can stay on the server. "We delete this when you sign out there" is then not true for that case. Acceptable; a retry would close it. |
| B15 | low | no | `messages/it.ts:737`: the install hint still says ZeroDollar. The author noted it too. |

Run on the merge: lint clean; `npm test` 1854 passed in 204 files, none failed or skipped; build with placeholder values ok; privacy, terms and settings at 390 px in three languages, nothing cut off.
Not tested: the script and the deletion of session rows on the live database; the paid pages in a browser; the marketing choice with its flag on, which is not part of this review; real devices.
