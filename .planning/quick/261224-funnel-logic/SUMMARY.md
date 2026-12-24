# SUMMARY: onboarding report and marketing consent logic, and what stays on a shared device

Built 2026-12-24 on `exec/funnel-logic`, from `main` at `ac375b0d0b1ee1ce8714fcfb3853e098d105cdbf`.
Plan: `PLAN.md` on `plan/onboarding-funnel` at `f74898ecd06e8e5f5bae672b47d414593b44517f`, parts D and E without anything visible.

Later rounds the same day, after the orchestrator's decisions: jump check, target, and personal data that stayed on
the device. The third round merges `exec/onboarding-reopen` at `2b4dd87286d033fda6787a3ba6cebb4e155e8e8d`.

**State:** the report and the consent route are used by no page; 049 is not applied to the shared database; the wording is a draft.
**The service worker and favourites changes are live for every visitor once merged**, and have their own commits.

## What was built

- `lib/admin/onboarding-funnel.ts`: `loadFunnelReport({ now, days, mode, version?, includeDays? })` returns `ok` with the report, `forbidden`, `not_ready` (049 not applied) or `error`. It never throws. `buildFunnelReport` holds the arithmetic and needs no database. Counts from 1 to 9 leave the module as `few`, never as a number.
- `lib/marketing/consent-text.ts`: the draft wording, its version `draft-1` and a hash per language. A test fails when a text changes and its hash does not.
- `lib/marketing/consent.ts` and `app/api/user/marketing-consent/route.ts`.
- `lib/supabase/rest-error.ts`: one added function that recognises a table or function that does not exist.

| Request | Answer |
|---|---|
| GET or PUT, signed out | 401 |
| GET | 200 `{ available: true, granted }` |
| GET without 049 | 200 `{ available: false, granted: false }` |
| GET, read failed | 503 `{ error }`, never a "no" |
| PUT recorded, or already the current choice | 200 `{ stored: true, granted }` |
| PUT, bad body | 400 `{ error }` |
| PUT outside production | 200 `{ stored: false, reason: "not_production" }` |
| PUT without 049, a yes to draft wording, or a failed write | 503 `{ stored: false, reason: "not_ready" / "draft_wording" / "failed" }` |
| PUT, more than 10 yes a day | 429 `{ stored: false, reason: "limited" }` |

A caller must check `stored`, not only the HTTP status.

## Evidence

| Check | Result |
|---|---|
| App tests | 1358 in 174 files before, **1566 in 182 files** after (16 come from the merged branch), all pass |
| Lint, placeholder build | Pass. Do not run them at the same moment: the build rewrites `.next/types` while lint reads it |
| `supabase/tests/run-local.sh` | 54 migrations replayed, all checks pass |
| `.planning/quick/261224-funnel-logic/db-gate.sh` | 4 of 4 pass, 13 s. The real code and route handlers against local Postgres and PostgREST, without 049 and with it. Only sign-in and the draft switch are replaced |
| Guards broken on purpose | 25 of 25 in the first round 15 of 15 in the second 23 of 23 in the third and 27 of 27 in the fourth made the tests fail; two needed a test added first |
| `favorites-check.mjs`, 38 cases with a delay of 0 to 1000 ms, failures, reload, two tabs, two people | 46 of 46 pass, 65 s; 33 of 46 before the fix |
| `sw-check.mjs`, free and paid builds of `main` and of this branch in Chromium with the service worker | 36 of 36 pass, 70 s |
| `261224-onboarding-resume/verify.mjs`, free and paid builds | 74 of 74 pass |
| `scripts/verify-onboarding-funnel.mjs --baseline ac375b0d0b1ee1ce8714fcfb3853e098d105cdbf` | 41 of 41 pass. An earlier run had 38: the new consent route's build file, now expected by name, and a font file that differed between two builds of the paid variant, gone in the repeat |

The funnel check ran on `6a26230ce4a15cdcdb3e6d8764eb1c88c1d0eeea`. The other browser checks and the database gate ran on builds of `43cdcfc3d07374b1778f3559ade63da6829d9f7a`; later commits change only two check scripts and this file.

The gate shows: without 049 every call answers as in the table above; previews and draft wording leave zero rows; the report equals the SQL sums over 5,530 rows although the database returned 500 at a time.

## Differences from the plan

1. **A yes is not recorded while the wording is a draft**, even after 049 is applied. Withdrawing works. Approval means changing `MARKETING_CONSENT_IS_DRAFT` and the version name.
2. `{ "stored": false }` also carries a `reason`.
3. The jump check compares starts of both modes and all versions together. Otherwise the first day of a new version or of the paywall would count as a jump.
4. The route test is in `lib/marketing/`, because `vitest.config.ts` does not run tests in `app/api/user/`.
5. The plan has a reload at `account` overstating exits there. `main` has since fixed most of it (`261224-onboarding-resume/SUMMARY.md`), so the page should state the remaining limit from that file.

## Decided after the first round

- **Jumps are judged only when 8 of the 14 days before have starts.** `jumpCheck` says whether the last day could be judged and lists the days that could not. The daily cap applies from the first day. A flood below the cap in the first days is therefore not caught.
- **The 400-run target** counts the current flow version in the report's mode over the last 56 days, whatever days are shown. It returns the day counting started, the number reached and whether 56 full days have passed. `flaggedDays` covers the same 56 days, so the owner can see and include every day left out of the target.
- **Known limit, accepted (for the lawyer's question 1):** small "went on" counts can be worked out. The report hides "went on" when "left" is 1 to 9, but not the reverse: 100 reached and 95 left shows that 5 went on.

## What stays on the device

The service worker kept answers for a day (other sites: an hour), despite `no-store`, and replayed them when the network failed; `/api/` also when it took over 10 s. Measured on a production build of `main`: after person A, person B on the same device could open A's listings, conversation, own listing page and the admin pages offline, and got A's answers from `/api/` and from Supabase, including the account's email. Signing out in between changed nothing.

`lib/pwa/cache-rules.ts` now names what may be stored. Everything else is never stored or replayed, so a new route or page is safe until someone lists it. Tests read the source of every GET route and page and fail when a listed one looks at who is asking.

| | Stored before | Stored now |
|---|---|---|
| `/api/` | Every GET answer | `/api/onboarding/summary`, `/api/geo/reverse` |
| Pages: HTML, data (RSC) and prefetch | Every page | `/`, `/favorites`, `/messages`, `/post`, `/privacy`, `/select-location`, `/settings`, `/terms`. The server sends them without personal data |
| `/listing/[id]` | Always | Only while signed out: the owner's version has extra fields |
| `/post/manage`, `/messages/[id]`, `/listing/[id]/posted`, `/admin`, unknown addresses | Yes | Never |
| Supabase, direct (`rest`, `auth`) | Yes | Never. Public listing photos in its storage may be stored |
| Other sites | Everything | Listing photos (Subito, Vinted, Wallapop, Facebook), map, fonts |
| The app's own files | Yes | Unchanged |

- **The feed page has no personal data while the paywall is off**: the server reads the listings without a session. With the paywall on, or with `?onboarding=1`, `/` depends on the subscription, and so does `/favorites` with the paywall on. They are then stored only while signed out.
- "Signed out" is read from the sign-in cookie, before the request and after the answer. Browsers whose workers cannot read cookies store none of these pages.
- Old copies, and the list of addresses kept beside them, are deleted when the new worker takes over, without reopening the app. Until a page is visited again, it does not open offline.

| GET route | Kind |
|---|---|
| `/api/onboarding/summary` | **Public**, may be stored |
| `/api/geo/reverse` | **Public**, may be stored. Its address contains the coordinates of the chosen place, which stay on the device for up to a day |
| `/api/alerts`, `/api/alerts/matches`, `/api/alerts/matches/unread-count` | Personal |
| `/api/favorites` | Personal |
| `/api/messages/conversations`, `/api/messages/conversations/[id]/messages` | Personal |
| `/api/subscription`, `/api/stripe/checkout/return` | Personal |
| `/api/user/delete`, `/api/user/marketing-consent`, `/api/user/notification-prefs` | Personal |
| `/api/admin/cleanup`, `config`, `config/proxy`, `jobs/[id]`, `operators`, `platform-usage`, `quota-usage`, `runs/[id]`, `sources`, `sources/[slug]`, `translation/cost`, `translation/pending-count` | Personal, operators only |
| `/api/cron/match-alerts`, `/api/cron/score-appeal` | Neither: scheduled jobs with a secret. Not stored |

**What a visitor notices.** Online: nothing on the pages compared.

| Without a network | Before | Now |
|---|---|---|
| Signed out: favourites | The saved list | Error with a retry button, after about 7 s. The list came from a direct Supabase answer |
| Signed out: all other pages, listings included | Open | The same |
| Signed in: favourites | The saved list | Error with a retry button; comes back by itself with the connection |
| Signed in: messages | The last conversations | Error with a retry button |
| Signed in: unread numbers | The last number | No number |
| Signed in: my listings, a conversation, any listing page, admin | Open if visited before | The browser's own "no connection" page |
| Paywall on, subscriber: feed and favourites | Open | The browser's own page. For a decision before the paywall goes live |

On a network slower than 10 s, signed-in pages wait for the real answer.

The favourites page shows the texts `favorites.loadError` and `favorites.retry`, which already existed in all three languages, in the layout of Messages. A request for the list counts as failed after 10 s, one for the listings after 20 s. It also no longer says "No favorites yet" when the listings could not be loaded.

## Favourites: who owns what

The review (`REVIEW.md` on `review/funnel-logic`) failed the third round because of favourites. One key on the device served as guest list, copy of the account and list of unsent items at once. `lib/favorites/store.ts` is now the only place that decides, with these rules:

1. **Without an account**, the ids live on the device (`shoumanwu_favorites`, as before).
2. **With an account**, the server's list lives in memory only. The device keeps just the changes the server has not confirmed, one key per change: `shoumanwu_favorites_unsent:<user>:<listing>`, `1` for a like, `0` for a removal.
3. **Shown** = the server's list plus the unconfirmed changes of the signed-in person.
4. **Signing in** turns the guest's ids into unconfirmed likes of that person. From then on they belong to nobody else.
5. **One way to the server:** first send the unconfirmed changes, then read the list. One run at a time, also across tabs. A change leaves the device only when the server has confirmed that same change.
6. **Signing out** hides unconfirmed changes and keeps them. They are sent when that person returns.
7. **A session that cannot be read** is neither signed in nor signed out: nothing is moved or deleted. A tap is refused with a message if it is unknown who is there.

The server checks the owner too: a change that arrives with another person's session is refused (409). "Reset cache and data" and deleting the account still clear everything on the device.

| Finding | Result |
|---|---|
| 1 Guest items lost at sign-in | Fixed by rules 4 and 5. Reproduced before: 0 of 4 at 0 and 150 ms on the feed; now 30 of 30 over 0 to 1000 ms and three landing pages |
| 2 Refused like deleted at sign-out | Fixed by rule 6. The heart stays on, with the message "This change is not in your account yet. We will try again." (new text `favorites.notSynced`, in en, it and zh) |
| 3 Session that cannot be renewed | Fixed by rule 7 |
| 4 Ids without an owner | Fixed by rule 2 |
| 5 `/list` stored for a subscriber | `/list` is no longer stored; a test refuses listed pages that redirect |
| 6 No check of the worker | `lib/pwa/sw.test.ts` runs `app/sw.ts` with a cache and network in memory. 27 of its tests fail with the worker of `main` |
| 7 Sign-in code in a stored address | Addresses with `code`, `token`, `token_hash`, `access_token` or `refresh_token` are never stored |

Found on the way, also on production: **one saved listing that was deleted meanwhile made the whole merge fail**, so no item reached the account. The route now saves the others and drops that one. A refused removal came back after a reload; it is now sent again.

**What a visitor notices:** a message when a like or removal does not reach the account. While signed in and offline, hearts of items liked earlier are not filled, because the account's list is no longer copied to the device. After signing out, a person's favourites do not show on that device.

**Known limits:** ids that `main` left on a device count as a guest's, once, for the next person who signs in. A heart tapped in a tab that was opened before the release still follows the old rules.

## For the screens task

- The report page must show the limits of PLAN 4.6. The logic returns no text.
- The onboarding box and its `shoumanwu_marketing_optin` key are untouched.

## Not tested

- The hosted Supabase project, and a real signed-in session: sign-in is replaced in all tests.
- The service worker in Safari, Firefox and on real phones. Older versions may not let a worker read cookies; there, listing pages are not kept for signed-out visitors either.
- A public listing page for a signed-in person in the browser check: the server also looks in Postgres directly, which the check does not have. A unit test covers its rule.
- Real sign-in by Google or email, and hosted Supabase: the browser checks set the session cookie themselves and use a local stand-in.
- The wording: no owner approval, no lawyer, no native reader.
- If the lawyer wants proof kept after account deletion, 049 and possibly `consent.ts` change.
