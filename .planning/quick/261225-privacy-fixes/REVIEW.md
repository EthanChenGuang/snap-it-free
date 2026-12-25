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
