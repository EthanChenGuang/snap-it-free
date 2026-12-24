# SUMMARY: favourites, follow-up to the recheck

Branch `exec/favorites-polish` from `main` at `ba876214d3750ae27c18470e8b7b649230203e46`, 2026-12-24.
Findings R1 to R9 are in `261224-funnel-logic/REVIEW.md` at `b3fa6070637b9dc8acc6ee690fe1d11fbeb49fca` on `review/funnel-logic`. The state model in `261224-funnel-logic/SUMMARY.md` still holds.

| # | Result |
|---|---|
| R1 Device full | Fixed. A signed-in person's like is sent at once; if that fails, the heart goes back with a message. The same message for a visitor without an account. Changes already waiting are still sent, and guest items move to the account all together or not at all |
| R2 Old list on the favourites page | Fixed. Opening the page reads the list again |
| R3 False message on quick taps | Fixed. Only the last tap decides on the heart and the message |
| R4 Red heart after a removal in another tab | Fixed. When the request ends, the heart shows what the store says |
| R5 Large merge with a deleted item | Fixed. At most 3 database calls per 100 items instead of one per item: save, look up which exist, save those |
| R6 One bad id blocks the others | Fixed. The browser and the server use the same check, which accepts whatever Postgres accepts |
| R7 Like during a slow session renewal | Fixed. For a person who is known, a tap waits 300 ms at most, then it is recorded |
| R8 Tab from before the release | Not changed: a removed item can return once. It passes as such tabs are closed |
| R9 Lock that is never released | Unit tests added, for the lock held and for the way past it |

The lookup in R5 uses the service role and reads only ids: with the person's own rights, expired or reserved listings look deleted, and their likes would be dropped.

## Requests

To the app; the calls to the favourites table are the same number. Signed in, measured in Chromium, three runs with equal results on this branch and one on `main`.

| Action | `main` | Now |
|---|---|---|
| Open the feed | 2 | 1 |
| One like or one removal | 2 | 1 |
| Open the address `/favorites` | 2 | 1 |
| Favourites from the tab bar | 0 | 1, needed for R2 |
| Open the settings | 0 | 0 |

## Evidence

| Check | Result |
|---|---|
| `npm test` | 1566 in 182 files before, **1589 in 182 files** after |
| Lint, placeholder build | Pass |
| `261224-funnel-logic/favorites-check.mjs`, extended | 56 of 56. On `main`, 8 of the 10 new checks fail. Run on `9ea2f702a7fb88709cacbd5cd4802de1f7fe4f37`; later commits add only unit tests and this file |
| Guards broken on purpose | 12 of 17 noticed at first; tests added for the other 5, which are noticed now |
| `sw-check.mjs` | Not run: `app/sw.ts` and its rules are unchanged |

## Not tested

- Safari, Firefox and real phones; hosted Supabase; a real sign-in.
- R7 has a unit test only.
- The merge against a real Postgres: the browser check uses a stand-in that answers with the same error code.
