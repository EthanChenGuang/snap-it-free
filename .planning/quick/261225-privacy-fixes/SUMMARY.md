# Privacy fixes in the app

Follow-up to section 6 of `.planning/quick/261225-privacy-facts/SUMMARY.md` (branch `exec/privacy-facts`). Base: `main` 3b91bdee0b58c36242bbb4c9b4f2fbc43f40c000, later merged with 243779463f02166e6e452979df5650cef173102c. No migration, no stored row changed, no hosted data read.

| Point | Result |
|---|---|
| 1 Place name | Done. The browser sends a point with three decimals (`lib/geo/use-place-label.ts`). The server rounds again before asking OpenStreetMap, for pages still open in an older version (`lib/geo/nominatim.ts`). |
| 2 Pickup point | Done. The picker, the form and the API round it (`app/api/ugc/listings/route.ts`). The exact point is not stored. No existing text promised an exact point; the listing page already says "Approximate zone". Older listings keep theirs until they end. |
| 3 Fonts | Done. 96 icons, 10,712 bytes instead of 325,520, inside the style sheet (`app/icon-font.css`), so there is no loading time in which a name shows, and icons work offline. An icon missing from the font would show as text; the type of `<Icon name>` prevents that at `npm run lint`. Inter was already served from our own address. Licences: `public/fonts/`. |
| 4 Vinted | Done. Both lines removed. |
| 8 Marketing box | Done. Box and texts removed; the stored key is deleted on the next visit. |
| 9 Account deletion | Done. Chosen place, filters, read marks, drafts, closed notices and stored pages, place names, photos and maps are removed. Kept: language and appearance (reset to default), introduction seen, counting opt-out. |
| 10 Contact link | Done, in Settings: rows for contact (email to support@laoxiang.app), privacy and terms, also signed out. The footer that held the old link was on no page and is removed. |
| 11 Photo folder | Not done, see below. |

## What people may notice

- Points move by less than 80 m, about 5 px on the small map of a listing. In Venice the marker can land in a canal or on the next street.
- Distances under 1 km are shown in metres and can be off by that much. Listings from Subito already use an area point.
- Two posts from the same block share one point.

## Adding an icon

Add its name to `lib/icons/names.ts` and run `node scripts/build-icon-font.mjs`. A test fails when list and font differ.

## After the review (REVIEW.md, 36463c390462ff168a9a29cc5b87e4f6ae215c8c on `review/privacy-fixes`)

| Finding | Result |
|---|---|
| A1, B4 | Rows at the end of Settings; the test renders the whole page, in three languages, signed in and out. |
| A2 | One component, `components/icons/Icon.tsx`, replaces 144 hand-written spans in 65 files. It accepts only names of the list. `components/icons/icon-names.test.tsx` holds 17 ways to name an icon, covering all that the review describes; each must be a type error. The review names eight unseen ways and gives no list of all 17, so the other nine are ours. |
| A3 | Accepted. Six icon classes now get the size that `globals.css` asks for (12 to 48 px instead of 24): one refresh hint in the feed, five in the admin area. So "same look" is true except for these. |
| A4 | New cache name; the old cache with exact points is deleted by the update. |
| A5 | Other open tabs drop their draft too. Text still visible in an open form stays until the page is left. |
| B3 | Place names expire 24 hours after they were stored. |

The first real case came with `main` 243779463f02166e6e452979df5650cef173102c, which uses the new icon `conversion_path`. Before any change, lint refused the name in the admin menu, and the test refused the three hand-written icons. All now use `<Icon>`, and that page's own browser check passes (99 of 99).

## Script for posts made before this change (not run)

`round-own-posts.sql`: count, change, check. It rounds `lat`, `lng` and `geom` of people's own posts and replaces their `content_hash`, once, after this branch is live. Needs the owner's approval, and cannot be undone. A post just outside the box of its city is rounded away from it, so it does not move to another city. `round-own-posts.test.sh` runs it on a local database with all 54 migrations: 19 checks passed. `content_hash` was made from title, photo and exact point, and on production signed-in people can read it for active posts, so the point could be worked out by trying. Nothing reads it for people's own posts: the scraper compares it only for its own sources, new posts only write it, and no index uses it. New posts make it from the rounded point.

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
| `npm test` | 1760 passed in 200 files, none failed (after the merge of `main`) |
| Build with placeholder values | ok, `public/sw.js` restored |
| Browser at 390 px, 10 pages, invented data | no request to Google Fonts or Vinted; no app error |
| Same look | 8 of 9 comparable pages identical to the pixel; the map differs only in its moving radar |
| End of Settings | three rows in en, it, zh, signed out; privacy opens |
| Two tabs | the draft in the second one is dropped |
| Map | `?lat=45.439&lng=12.335` sent for the position 45.4387654, 12.3354321 |
| Posting form | sends 45.439, 12.335 |
| Account deletion | only the two device settings left in the browser |
| Server stopped | Settings opens with its icons from the service worker |

The browser runs blocked the service worker on the 10 pages, which causes one error message from its library; a separate run used the real one.
Not tested: real devices, Safari, real map tiles (a plain style stood in), a real post or deletion against a database, the admin area in the browser.
