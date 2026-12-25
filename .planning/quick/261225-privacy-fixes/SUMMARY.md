# Privacy fixes in the app

Follow-up to section 6 of `.planning/quick/261225-privacy-facts/SUMMARY.md` (branch `exec/privacy-facts`). Base: `main` 3b91bdee0b58c36242bbb4c9b4f2fbc43f40c000. No migration, no stored row changed, no hosted data read.

| Point | Result |
|---|---|
| 1 Place name | Done. The browser sends a point with three decimals (`lib/geo/use-place-label.ts`). The server rounds again before asking OpenStreetMap, for pages still open in an older version (`lib/geo/nominatim.ts`). |
| 2 Pickup point | Done. The picker, the form and the API round it (`app/api/ugc/listings/route.ts`). The exact point is not stored. No existing text promised an exact point; the listing page already says "Approximate zone". Older listings keep theirs until they end. |
| 3 Fonts | Done. 93 icons, 10,448 bytes instead of 325,520, inside the style sheet (`app/icon-font.css`), so an icon name cannot show as text and icons work offline. Inter was already served from our own address. Licences: `public/fonts/`. |
| 4 Vinted | Done. Both lines removed. |
| 8 Marketing box | Done. Box and texts removed; the stored key is deleted on the next visit. |
| 9 Account deletion | Done. Chosen place, filters, read marks, drafts, closed notices and stored pages, place names, photos and maps are removed. Kept: language and appearance (reset to default), introduction seen, counting opt-out. |
| 10 Contact link | Done. Opens an email to support@laoxiang.app. |
| 11 Photo folder | Not done, see below. |

## What people may notice

- Points move by less than 80 m, about 5 px on the small map of a listing. In Venice the marker can land in a canal or on the next street.
- Distances under 1 km are shown in metres and can be off by that much. Listings from Subito already use an area point.
- Two posts from the same block share one point.

## Adding an icon

Use it, then run `node scripts/build-icon-font.mjs`. A test fails when an icon is missing from the font.

## Point 11: why not

The storage rule accepts an upload only into a folder named after the account ID (`supabase/migrations/007_ugc_messaging_reports.sql`). The check that a photo belongs to the person (`lib/listings/photo-hosts.ts`) and account deletion (`lib/account/delete-account.ts`) use the same folder. A random folder needs a migration with a table that links folder and person, or deletion would miss photos. The account ID in the address gives no access by itself.

## Requests to other companies on normal pages, after this change

| To | When |
|---|---|
| `images.sbito.it` (Subito) | every page (connection in advance); photos |
| Image servers of Vinted, Wallapop, Facebook | only if a listing from there is shown |
| `tiles.openfreemap.org` | map picker; small map of a listing when it is shown |
| Supabase | signing in, session, photos that users post |
| Google | only after pressing "Google" to sign in |

At build time Next.js downloads Inter from Google. Visitors do not.
The footer link "Safety" still opens Settings, which has no safety page. Not changed.

## Proposed plan for points 6 and 7 (deletes data, needs the owner)

Nothing below is built.

1. The owner chooses the periods. Proposal: ended posts with their photos after 30 days; ended listings of other sites after 30 days; stored matches after 90 days; translation counts after 7 days.
2. A first run only counts what would be deleted. The owner sees the numbers.
3. One daily job with the service role: read ended posts older than the period, delete their photo files, then the rows. Files first, so that a failure leaves a row to retry. Conversations about a post go with it, so people should be told in the app.
4. Photos uploaded without a post: delete files older than 7 days that no listing names.
5. The manual clean-up in the admin area uses the same code, because today it leaves the photos.
6. Limits per run, a log of counts only, and a switch to stop it. Then the privacy text gets the periods.

## Checks

| Check | Result |
|---|---|
| Red run before the changes | 14 of the new or changed tests failed |
| lint | clean |
| `npm test` | 1715 passed in 198 files, none failed |
| Build with placeholder values | ok, `public/sw.js` restored |
| Browser at 390 px, 10 pages, invented data | no request to Google Fonts or Vinted; no app error |
| Same look | 8 of 9 comparable pages identical to the pixel; the map differs only in its moving radar |
| Map | `?lat=45.439&lng=12.335` sent for the position 45.4387654, 12.3354321 |
| Posting form | sends 45.439, 12.335 |
| Account deletion | only the two device settings left in the browser |
| Server stopped | Settings opens with its icons from the service worker |

The browser runs blocked the service worker on the 10 pages, which causes one error message from its library; a separate run used the real one.
Not tested: real devices, Safari, real map tiles (a plain style stood in), a real post or deletion against a database, the admin area in the browser.
