# Post form fixes, 2026-12-24

Branch `exec/post-form-fixes`, base `954c5b9c8de2e7d2d6c04670cc4f6b49708290e4` (`exec/deps-security`).

## Finding first: users do not see the blank pin map today

`StreetDumpPinMap` is used only by `StreetDumpForm`, and no page imports `StreetDumpForm`. The live `/post` page renders `PostForm`, which has no map of its own: it opens `/select-location?context=post`. That map already worked on the base commit, checked signed in with mocked auth. The bug below is real, but it sits in unused code.

## 1. Blank pin map

**Cause, confirmed in the browser.** In the webpack bundle MapLibre cannot work out its own worker address, so `lib/map/maplibreWorker.ts` has to set it. `StreetDumpPinMap.tsx` never imported that file. The browser started the map worker from the page URL (`/zz-street-dump`, the temporary test route) instead of `/maplibre/maplibre-gl-worker.mjs`, and no tile was ever requested.

**Every component that uses MapLibre:**

| Component | Used by a page | Worker import before | Now |
| --- | --- | --- | --- |
| `ugc/StreetDumpPinMap` | no | missing | added |
| `ugc/PinMap` | no | missing | added |
| `map/ListingMap` | no | only through its parent `MapHomeClient` | added |
| `map/SelectLocationMapPane` | `/select-location` | present | unchanged |
| `detail/DetailLocationMap` | listing detail | present | unchanged |

`LocateMeButton` and `SelectLocationClient` do not create a map themselves.

**Test:** `lib/map/maplibre-worker-import.test.ts` requires every component that renders a map to import the worker setup itself. It failed for the three components above before the fix.

## 2. Validate uploaded image content

**Cause.** The upload route relied on the type declared by the client.

**Fix.** `lib/ugc/image-type.ts` reads the format from the file's leading bytes. The route accepts JPEG, PNG and WebP and answers anything else, including an empty file, with the existing 400 `Invalid file type` before the image library is called. A truncated file still gets the existing 400 `Invalid image`.

**Accepted types did not change.** Both forms and the route already allowed exactly JPEG, PNG and WebP.

- The declared type is still checked first. A file whose content is one allowed format and whose declared type is another is still accepted, as before.
- iPhone: a file declared as HEIC was already refused by the route, and still is. iPhone photos rely on the browser supplying a JPEG, which iOS normally does because the form asks for JPEG, PNG or WebP. Photos over 5 MB are also re-encoded to JPEG in the browser. This change touches neither step. No real iPhone or HEIC file was tested.

**Limits kept:** 5 MB per file, and sharp's default of about 268 million pixels.

**Decoders not restricted in sharp.** `sharp.block` applies to the whole server process, not to one call. A strict list would also stop the daily appeal-score job from reading AVIF listing photos whenever both share a process. In a probe with sharp 0.35.5, content with one of the three accepted signatures but a different body was refused by that format's own decoder and did not fall through to another one.

**Tests:** `app/api/ugc/upload/route.test.ts` uses real sharp and mocked auth and storage. It covers the three accepted formats, other content under each allowed type, empty, truncated, oversized, undeclared type and signed out. The 8 wrong-content and empty cases failed before the fix. `vitest.config.ts` gained one line so tests in `app/api/ugc` run.

## Browser evidence

Local production builds of base and fix, Chromium with an iPhone 13 viewport, mocked session, local stand-in for Supabase auth and storage, real OpenFreeMap tiles. `StreetDumpForm` was mounted on a temporary route that is not committed.

| Check | Before | After |
| --- | --- | --- |
| `StreetDumpForm`: worker address | the page URL | `/maplibre/maplibre-gl-worker.mjs` |
| `StreetDumpForm`: tiles loaded | 0, blank | 4, map drawn |
| Live `/post` to location picker: tiles | 2, map drawn | 2, map drawn |
| JPEG uploaded from `/post` | 200, stored | 200, stored |
| Other content declared as JPEG, from `/post` | 200, stored | 400, nothing stored |

Images: `before-pin-map.png`, `after-pin-map.png`, `after-live-location-picker.png`.

Not covered: creating the listing (stubbed, it needs a database), `PinMap` and `ListingMap` in a browser, WebKit or a real iPhone. Service workers were blocked in the test browser, which caused one page error (`reading 'waiting'`) on both builds.

## Gates

| Gate | Result |
| --- | --- |
| root `npm ci`, lint, build | pass |
| root tests | 966 passed in 151 files, 0 failed, 0 skipped (24 new) |
| scraper `npm ci`, tests | pass, 261 passed in 41 files, 0 failed, 0 skipped |

## Deferred

- Decide whether to delete the unused `StreetDumpForm`, `StreetDumpPinMap`, `PinMap`, `MapHomeClient`, `MapExplorer` and `ListingMap`.
- A lower pixel limit would reduce peak memory for very large photos. Not changed, because it could refuse photos that work today.
