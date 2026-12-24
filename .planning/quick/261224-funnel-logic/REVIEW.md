# REVIEW: exec/funnel-logic

Reviewed `5b883899b36626d04e6a23fef7936a14f3642781` against `main` at `ac375b0d0b1ee1ce8714fcfb3853e098d105cdbf` (also the merge base), 2026-12-24.

**Verdict: fail, because of the favourites part only.** Favourites can still be lost: once in a way that exists on production today, and in two ways that this branch adds.
The service worker, onboarding, consent and report parts pass. The fixes are confined to `lib/favorites/`.

| # | Severity | Finding | On `main` too? | Fix before release |
|---|---|---|---|---|
| 1 | High | Items saved as a guest are lost at sign-in when the visitor lands on the feed | Yes | **Yes** |
| 2 | Medium | A favourite the server refused is deleted at sign-out | No, new | **Yes** |
| 3 | Medium | A session that cannot be renewed counts as signed out, and the ids are deleted | No, new | **Yes** |
| 4 | Medium | Ids can still be saved without an owner and reach the next person's account | Yes | Recommended, same lines |
| 5 | Low | `/list` is stored for a subscriber when the paywall is on | Yes, more broadly | No, before the paywall goes live |
| 6 | Low | No automatic check covers `app/sw.ts` itself | n/a | No |
| 7 | Low | An address with a one-time sign-in code is kept as a cache key | Yes | No |

Finding 1 is not a regression. It is marked because the brief requires that these items reach the account, and this branch rewrites the line that loses them.
If the orchestrator accepts it for this release, 2 and 3 remain.

## Findings

### 1. Guest favourites are lost at sign-in (high)
`lib/favorites/store.ts:116`, `lib/favorites/merge-on-login.ts:15`, `components/providers/FavoritesMergeProvider.tsx`

A visitor taps a heart in the feed while signed out, signs in, and lands on `/`. The item is in neither the account nor the device.
The store fetches `/api/favorites` and overwrites the ids on the device. The merge effect loads in a separate chunk, starts later, and finds only the account's own ids.

| Landing page | Delay added to both favourites calls | Reached the account, new build | `main` |
|---|---|---|---|
| `/` | 0, 150, 400 ms | 0 of 15 | 0 of 15 |
| `/` | 800 ms | 5 of 5 | 5 of 5 |
| `/favorites` | 0 ms | 0 of 5 | 0 of 5 |
| `/favorites` | 150, 400, 800 ms | 15 of 15 | 15 of 15 |
| `/settings` | any | 20 of 20 | 20 of 20 |

With the worker running, `/` on the new build: 0 of 8 at 150 and 400 ms, 4 of 4 at 800 ms. The item was saved by a real tap; the session cookie was set directly.
The turning point depends on the device and the network, so how often it happens on production is unknown.
A failed merge has the same result on a page with hearts: the ids are overwritten, and the next load has nothing left to merge.

**Fix:** make one shared function own the order. When ids without an owner exist and someone is signed in, merge first, then fetch. If the merge fails, do not overwrite them.
Add a test in which the store starts before the merge effect, and one in which the merge answers 500 while the fetch answers 200.

### 2. A favourite the server refused is deleted at sign-out (medium, new)
`lib/favorites/store.ts:243` with `lib/favorites/storage.ts:34`

`POST /api/favorites` answers 500. The heart turns red and the id is kept on the device only, now marked with the owner. If the person signs out before the next full page load, `claimFavoriteIds(null)` deletes it.
After signing in again at `/settings`: `main` has the item in the account, this branch does not. Without the sign-out, the next load still sends it in both builds.

**Fix:** keep unsent ids apart, per account, do not show them to anyone else, and send them when that account returns. Or do not show the heart as saved when the server refuses.

### 3. A session that cannot be renewed counts as signed out (medium, new)
`lib/favorites/store.ts:69`, `:144` and `:156`, `lib/favorites/merge-on-login.ts:45`

These places ignore the `error` of `getSession()`. With an expired token and the sign-in service answering 503 for 40 s, the session is null, and the device's ids and owner are deleted although the sign-in cookie is still there.
An unsent id is then lost for good; `main` kept it and merged it on the next load. Ids already in the account come back.
`FavoritesPageClient.tsx` already handles this error correctly.

**Fix:** call `claimFavoriteIds(null)` only after a `getSession()` without an error, or on `SIGNED_OUT`. Do not act on `INITIAL_SESSION` with a null session. Add a test for both files.

### 4. Ids can still be saved without an owner (medium)
`lib/favorites/store.ts:183`, `:215`, `:252`

Only a successful `GET /api/favorites` writes the owner. When that request fails and person A then likes an item, the id has no owner. A signs out, person B signs in at `/settings`, and the item is in B's account. Reproduced on both builds.
SUMMARY says that this fault is stopped; that holds only after a successful fetch.

**Fix:** pass `userId ?? undefined` in all three writes. This relies on 2, otherwise more unsent ids are deleted at sign-out.

### 5. `/list` is stored for a subscriber (low, paid mode only)
`lib/pwa/cache-rules.ts:23`

`/list` redirects to `/`. A data (RSC) request follows the redirect, so the feed is stored under `/list` with the rule `public-page`, also while signed in. Reproduced on the paid build. It contains the paid feed, no personal data, and nothing in the app links to `/list`.

**Fix:** remove `/list` from the list, or refuse redirected answers in `cacheWillUpdate`.

### 6. No automatic check covers the worker (low)
With `app/sw.ts` from `main` put back, the unit tests of the touched folders all pass. Only `sw-check.mjs` notices, and CI does not run it.

**Fix:** a small test that every rule in `cache-rules.ts` reaches the intended handler, or `sw-check.mjs` in CI later. Until then, run it by hand for each change to the worker.

### 7. A sign-in code in a stored address (low)
The onboarding email returns to `/?onboarding=resume&code=…`, and the worker keeps that address for up to a day. The code works once and needs a second secret from the same browser. The earlier worker did the same.

**Fix:** drop `code` from the cache key, or do not store addresses that contain it.

## The seven questions

1. **Worker update: pass.** From the `main` worker, with two tabs open: no reload by itself, one active worker, old caches and their lists gone. The open page of the previous build went on to Settings and back, with no page errors. A push message sent through the browser's test interface was shown before and after the update. `sw.js` keeps its address and the manifest is unchanged, so installed apps and push subscriptions stay valid. Signed-out visitors can open visited pages offline, except favourites, which now show an error with a retry button (stated in SUMMARY).
2. **Personal data: pass while the paywall is off.** HTML, RSC and prefetch copies held none; only findings 5 and 7 slipped through. When the worker cannot read cookies, listing pages are not stored and the rest works. `/api/geo/reverse` keeps the coordinates of a chosen place for a day, as SUMMARY says.
3. **Favourites: fail**, findings 1 to 4. These cases passed: sign-out and sign-in again; A then B, also without a sign-out; ids without an owner once A has reopened the app; two tabs; sign-out while offline, which does end the session on the device. If A signed out before the release, ids without an owner still count as a guest's, as SUMMARY says.
4. **Onboarding: pass.** New visitors get the flow, finished ones do not, and the emailed link still signs in.
5. **Consent and report: harmless.** No page uses them. Reading answers `available: false` without 049. Writing does nothing outside production; there, a yes stops at the draft wording and a no at the missing function. This rests on the code, the unit tests and the author's `db-gate.sh`, which was not repeated.
6. **Cost: no increase.** The earlier rules also asked the network first. Four pages opened twice while signed in: 32 calls to `/api/` and 76 to Supabase, against 34 and 80 on `main`.
7. **Tests: they fail without the changes, except for the worker** (finding 6). Six changes undone or broken one at a time, all noticed: the gate, the favourites page, the claim, the owner mark, the merge's claim and the consent guard.

## What was run

| Check | Result |
|---|---|
| `npm run lint` | pass |
| `npm test` | 1506 passed in 181 files |
| Placeholder production builds | 6 of 6: `main` and branch, free and paid; branch with onboarding, free and paid |
| `sw-check.mjs` | 36 of 36 alone. 35 of 36 while the unit tests ran beside it: `/select-location` differed offline, taken as an effect of the load |
| `verify.mjs` | 74 of 74 |
| CI on the reviewed commit | 6 of 6 |
| Own browser cases | favourites 16 per build, sign-in timing 60 per build plus 12 with the worker, worker 9 |

The builds used the local address `http://127.0.0.1:54399`, which the browser checks need.

## Not tested

- Safari, Firefox, real phones and an app installed from the home screen.
- A real push service, hosted environments, real Google or email sign-in. Sign-in and the database were local stand-ins.
- `db-gate.sh`, `run-local.sh` and the scraper tests; CI covers the last two.
- How often finding 1 happens on production.
