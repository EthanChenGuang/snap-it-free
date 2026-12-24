# REVIEW: exec/funnel-logic

**Latest result: the section "Favourites follow-up" at the end, for `8c09e5d17610fab28e73a67130f7ba4551fee317`: pass.** The sections before it describe earlier commits.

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
| Own browser cases | favourites 17 per build, sign-in timing 60 per build plus 12 with the worker, worker 9 |

The builds used the local address `http://127.0.0.1:54399`, which the browser checks need.

## Not tested

- Safari, Firefox, real phones and an app installed from the home screen.
- A real push service, hosted environments, real Google or email sign-in. Sign-in and the database were local stand-ins.
- `db-gate.sh`, `run-local.sh` and the scraper tests; CI covers the last two.
- How often finding 1 happens on production.

## Recheck

Reviewed `8e8e6569937fefb4168e3e07b4dcde5523151755`, the change since `5b883899b36626d04e6a23fef7936a14f3642781`; `main` is unchanged. 2026-12-24.

**Verdict: pass with small edits. Nothing has to be fixed before the release.**
All seven findings are fixed; for number 4, ids that `main` left on a device without an owner still go to whoever signs in next, as SUMMARY says.
In ordinary use no case lost a favourite, brought one back or gave it to another person. The one new loss needs a full device storage (R1).
R1, R2 and R3 are worth fixing soon; each is a few lines.

| # | Severity | Finding | On `main` too? |
|---|---|---|---|
| R1 | Medium, rare | Storage full: a signed-in person's like is never sent, yet the heart turns red | No, new |
| R2 | Medium | The favourites page can show an old list when opened from the tab bar | No, new |
| R3 | Low | Two quick taps show a message that the change is not in the account | No, new |
| R4 | Low | A heart can stay red in one tab after a removal in another | Not checked |
| R5 | Low | Many guest items, one of them deleted, and a slow database: repeated on every load, never finished | On `main` the whole merge fails |
| R6 | Low | An id the server cannot accept blocks everything after it, for good | No, new |
| R7 | Low | A like is not recorded while an expired session is being renewed | Yes |
| R8 | Low | An old tab can bring a removed favourite back, around the release only | From reading |
| R9 | Low | No test covers the way past a lock that is never released | n/a |

### Findings

**R1.** `lib/favorites/store.ts:281`. `addUnsent` throws before anything is sent, and `FavoriteButton.tsx:90` does not catch it. The heart stays red, there is no message, and no request leaves. `main` sent the like first, so it reached the account.
Fix: when the change cannot be stored, send it directly; if that fails too, return `refused`.

**R2.** `lib/favorites/store.ts:255`. The store reads the list again only when it has none. With the feed open, an item was added elsewhere; opening Favourites from the tab bar did not show it. `main` showed it. A reload does; returning to the app does too (tested later).
Fix: call `refresh()` when the favourites page opens.

**R3.** `lib/favorites/store.ts:284`. Like and unlike within a moment, with the API answering in 400 ms: the first tap finds the second one still unsent and reports `kept`. The person reads that the change is not in their account, and the heart turns red again for under a second. The end state is right.
Fix: report `kept` only if the stored value is still the one this tap wrote; otherwise leave the heart and the message to the later tap.

**R4.** `components/listings/FavoriteButton.tsx:91`. Like in tab 1, unlike in tab 2 before the answer. The account is right, but tab 1 still showed a red heart after 9 s, until a reload: the pending value never equals the store's again.
Fix: clear the pending value when the call ends and show the store's.

**R5.** `app/api/favorites/merge/route.ts:53` with `store.ts:49` and `:51`. When one listing is gone, the ids are saved one by one. With 60 guest items this worked at 150 ms per database call. At 250 ms the browser gave up after 10 s; two loads caused 102 and 62 database writes, and 61 entries were still unsent. It needs roughly 40 or more items in one request and over 200 ms per call.
Fix: look up which listings exist and save those in one call.

**R6.** `lib/favorites/store.ts:52`. The browser's id pattern is looser than the server's. `11111111-1111-1111-1111-111111111111` is sent, answered with 400, and the good id beside it did not arrive after two loads. Ids from the database's own generator pass, so this needs damaged device data.
Fix: use the same check on both sides, and on a 400 send the ids one by one and drop the refused one.

**R7.** `lib/favorites/store.ts:273`. The tap first waits for the session. With an expired token and a renewal that took 6 s, leaving after 2 s lost the like, although the page knew the person. The heart was already red.
Fix: when the person is known, record the change first.

**R8.** A tab opened before the release writes its whole list into the key that now means "guest items", and the new version adopts it. An item removed meanwhile in the new version can return once. SUMMARY mentions old tabs, not this effect. Two attempts to provoke it did not succeed. No action needed.

**R9.** With the fallback at `lib/favorites/store.ts:193` broken on purpose, all unit tests pass. In the browser it works, see below.

### The points asked about

| Point | Result |
|---|---|
| Guest items at sign-in | All arrive: 30 of 30 in `favorites-check.mjs`, 12 of 12 in own runs with the worker, 150 to 800 ms |
| Double and triple tap | End state right; R3 |
| Like, unlike, reload before any answer | Right: not in the account, nothing left on the device |
| Like, reload before the answer | Arrives. `main` lost it |
| Two tabs | Account right with and without the lock API; R4 |
| A likes on a slow connection, signs out, B signs in, A returns | In A's account only; B sees nothing of it |
| Refused by the server, then signed out | Kept, and sent when A returns |
| Server keeps refusing | No timer and no storm: five taps caused 8 calls, and the next 18 s with five simulated returns to the tab 8 more (corrected later: the first run did not trigger the returns) |
| Lock never released by another tab | The like arrived after 10 s |
| Deleted listing in the merge | The others arrive; R5 |
| Storage full | R1. Guest items stay on the device |
| Storage blocked | No hearts appear, the same as on `main` |
| Owner sent by the client | **The server uses the session only.** A different owner is answered with 409 for both a like and a removal, and neither account changed |
| Worker | `/list` and addresses with a sign-in code are no longer stored. `app/sw.ts` itself is unchanged; update, push and offline behave as in the first review |

**Cost.** One like now takes 2 calls to the app and 5 to Supabase, against 1 and 3, because the list is read again. Opening pages costs the same as on `main`: 34 API and 80 Supabase calls for the same journey.

### What was run

| Check | Result |
|---|---|
| `npm run lint` | pass |
| `npm test` | 1566 passed in 182 files |
| Placeholder production builds | 6 of 6 |
| `favorites-check.mjs`, alone | 46 of 46 |
| `sw-check.mjs` | 36 of 36 |
| `verify.mjs` | 74 of 74 |
| CI on the reviewed commit | 6 of 6 |
| Guards broken on purpose | 6 of 7 noticed; R9 is the seventh. The worker of `main` now fails 25 tests |
| Own browser cases | 17 earlier favourites cases, 21 new ones (12 of them also on `main`), 12 sign-in timing runs, 9 worker cases, push |

`sw-check.mjs`, `verify.mjs` and the own cases ran beside other browser checks, none beside the unit tests.

### Not tested

- Safari, Firefox, real phones and an installed app; also browsers that really lack the lock API (it was removed by script).
- Real sign-in, hosted environments and the real delay between the app and the database, which decides whether R5 can happen.
- `db-gate.sh`, `run-local.sh` and the scraper tests were not repeated; CI covers the last two.
- The wording of the new message in Italian and Chinese.

## Favourites follow-up

Reviewed `8c09e5d17610fab28e73a67130f7ba4551fee317` (`exec/favorites-polish`) against `main` at `ba876214d3750ae27c18470e8b7b649230203e46`. 2026-12-24.

**Verdict: pass. Nothing blocks the release.**
R1 to R7 and R9 are fixed. R8 is unchanged and accepted. No new loss and no request storm were found.

| # | Severity | Finding | Blocks |
|---|---|---|---|
| P1 | Low | The merge accepts 500 ids, but the lookup failed with 500 of them | No |
| P2 | Low | The merge now depends on the service key when a listing is gone | No |

**P1.** `app/api/favorites/merge/route.ts:54`, limit in `lib/favorites/schemas.ts:13`. All ids go into one address. With one deleted listing, 400 ids worked and 500 answered 500, most likely because the address was too long. Nothing is dropped. The browser sends at most 100, so only other callers can reach this.
Fix: lower the limit, or look the ids up in groups of 100.

**P2.** `app/api/favorites/merge/route.ts:54`. Only when a listing in the request is gone:
- Key missing: the route fails, nothing is saved or reported as gone, and the likes stay on the device. They wait until the key is back or the gone listing is no longer among them.
- Key expired, or of the role `anon`: an error, nothing is dropped.
- Key of the role `authenticated`: the lookup answers with an empty list, so every listing counts as gone and the likes are dropped. This needs a wrongly set key, which would break other parts of the app too.

No change is needed for the release. A `try` around the lookup would give a proper error message.

### The points asked about

| Point | Result |
|---|---|
| Service client only after the checks | Yes. Signed out (401), another owner (409), a bad id and more than 500 ids (400) never create it. Neither does a merge without a deleted listing |
| Input | Ids must match a strict pattern, so nothing can be added to the query. Upper case, the same id twice and a line break at the end are handled |
| What a signed-in person learns | Whether a listing with a known id exists, also a hidden one. No content. They could learn this before: saving a favourite directly fails only for ids that do not exist |
| Active, expired, hidden, claimed, reserved and past its date | **All six are accepted by the person's own insert.** The policy checks only the user id |
| The same six with two deleted ones | Six saved, only the two reported as gone, 3 database calls |
| A listing deleted between lookup and save | An error; the next attempt succeeds |
| Stale list or heart | Opening the favourites page and returning to the app read the list again. As on `main`, the feed keeps an old heart when the app was refocused on a page without hearts; the next return corrects it. New: a like no longer refreshes the other hearts |
| Two tabs | Both hearts right. 20 taps while another tab was syncing: no false message, no wrong end state |
| Full device | Like, and like then unlike: right in the account. When the server also refuses, the heart goes back with a message. Guest items stay and move once there is room |
| Server keeps refusing | Five taps and five returns to the app: 10 calls, against 16 on `main` |
| One like | 1 call to the app and 2 to Supabase, against 2 and 4 |

### What was run

| Check | Result |
|---|---|
| `npm run lint` | pass |
| `npm test` | 1589 passed in 182 files |
| Placeholder production builds | 2 of 2: branch and `main` |
| `favorites-check.mjs`, alone | 56 of 56 |
| CI on the reviewed commit | 6 of 6 |
| `supabase/tests/run-local.sh` | 54 migrations replayed, all checks pass |
| The real merge route against that Postgres through PostgREST | 16 cases; sign-in is replaced, the rights are real |
| Own browser cases | the 17 earlier ones and 27 others, 5 of them also on `main`; 12 sign-in timing runs |
| Guards broken on purpose | 5 of 5 noticed |

The local database had all migrations, also 048 and 049, which production does not have. Neither touches `user_favorites`.

### Not tested

- Safari, Firefox, real phones, hosted Supabase and a real sign-in.
- Whether the service key is set correctly on production.
- `sw-check.mjs` and `verify.mjs`: the worker and onboarding are unchanged.
