# Dependency security advisories, 2026-12-24

Branch `exec/deps-security`, base `2480b73a4d91f960337a49d77d59afced959cf4b`. Node 22.24.0, npm 10.9.9. No `--force`.

## Result

`npm audit` totals (critical / high / moderate):

| Package | Production before | Production after | All before | All after |
| --- | --- | --- | --- | --- |
| root | 22 (4 / 13 / 5) | **0** | 27 (6 / 15 / 6) | **0** |
| scraper | 32 (0 / 27 / 5) | **24** (0 / 21 / 3) | 37 (3 / 28 / 6) | **24** (0 / 21 / 3) |
| scraper-admin | 9 (2 / 4 / 3) | **0** | 9 (2 / 4 / 3) | **0** |

Everything left in the scraper comes through `crawlee` 3 and needs `crawlee` 4 (see "Left").

## Versions changed

Direct dependencies, at the lowest version that clears the advisories unless noted:

| Package | From | To | Where |
| --- | --- | --- | --- |
| next | 16.2.12 | 16.4.5 | root |
| maplibre-gl | 6.0.0 | 6.4.1 | root |
| vite | 6.4.3 | 6.4.6 | root, scraper-admin |
| sharp | 0.35.3 | 0.35.5 | root |
| zod | 4.4.3 | 4.6.7 | root (4.6.6 clears it; serwist 9.5.15 requires `~4.6.7`) |
| @serwist/next, serwist | 9.5.12 | 9.5.15 | root |
| @tailwindcss/postcss | 4.1.14 | 4.1.15 | root (first version without the vulnerable `tar`) |
| express | 4.22.2 | 4.22.3 | root, scraper-admin |
| crawlee | 3.17.0 | 3.18.2 | scraper (first 3.x with the fixed `stream-json`) |
| vitest | 3.2.7 | 4.1.12 | root, scraper: **major**, tests only |
| jsdom | 26.1.0 | 27.0.1 | root: **major**, tests only |
| zod | 3.25.76 | 4.6.7 | scraper: **major**, one schema file |

- Transitive packages were moved with `npm update` inside their ranges, so they are at the newest allowed version, not the lowest: proxy-addr 2.0.8, body-parser, qs, ws, nanoid, semver, source-map-js, protobufjs, brace-expansion, postcss, browserslist, adm-zip, ip-address, http-cache-semantics.
- With vitest 4 the scraper's test-only `vite` resolves to 8.4.6 (was 7.3.6).
- `overrides` in the root `package.json` moves serwist's exact `semver` 7.8.5 pin to 7.8.6. Remove it when serwist updates its pin.
- `public/maplibre/*` are tracked copies of the map worker and were regenerated for 6.4.1. `next-env.d.ts` is the file Next 16.4 generates.

Code edits needed by the majors: `z.record(z.unknown())` became `z.record(z.string(), z.unknown())`; two constructor mocks in `notify.test.ts` became regular functions; `supabase-fetch.test.ts` got typed mocks. No test was removed, skipped or loosened.

## Image library

`sharp` moves to 0.35.5 (libheif 1.23.5, librsvg 2.63.2), which clears its advisories. JPEG, PNG, WebP and AVIF
inputs still convert to JPEG with EXIF removed.

## Browser evidence

Local production builds of base and branch, preinstalled Chromium, iPhone 13 viewport. Map tiles came from the real OpenFreeMap service. **The feed used a local mock with fixture listings**, not production data: the lookup of the Supabase publishable key was refused, and it was not sought elsewhere.

Branch, 12/12 checks passed:

- `/select-location`: 15 vector tiles loaded, 0 failed; worker files returned 200; the canvas had 9,631 colours (base 9,672). Same picture as base apart from the animated radar sweep. `after-map.png`, `base-map.png`.
- `/`: listing cards and photos shown, no horizontal overflow, no page errors. `after-feed.png`.
- Service worker: activated, controls the page after reload, 158 precached entries (base 158).
- `/listing/[id]`: renders without page errors.

## Existing bug found, not fixed

The pin map in the signed-in post form (`components/ugc/StreetDumpPinMap.tsx`) stays blank on **both** base and branch: it never imports `@/lib/map/maplibreWorker`, so the worker loads the page URL and no tile is requested. Seen by mounting the component alone on a temporary route; the signed-in form itself was not opened. If the user opened `/select-location` earlier in the same visit, the worker URL is probably already set and the map would work (not tested).

Adding `import '@/lib/map/maplibreWorker';` fixed it in a scratch build of this branch (4 tiles loaded). It is product code, so it is left for the owner of that area. `base-pin-blank.png`, `pin-with-one-line-fix.png`.

## Scraper checks

- `PlaywrightCrawler` with a proxy, session pool and one retry, against a local server in real Chromium: same output on crawlee 3.17.0 and 3.18.2. No real marketplace was scraped.
- 56 listing variants through the schema on zod 3 and zod 4: 55 identical. The other is a URL with a leading space, accepted by both; zod 4 trims the space.

## Gates on `acf9000600a563c2a36c46b23c862f7ada9309ab`

| Gate | Result |
| --- | --- |
| `npm ci` in root, scraper, scraper-admin | pass |
| root lint, build | pass |
| root tests | 942 passed in 149 files, 0 failed, 0 skipped |
| scraper tests | 261 passed in 41 files, 0 failed, 0 skipped |
| scraper-admin build | pass |
| scraper-admin lint | fails, same single error as base (`Sidebar.tsx` 155, TS2554) |

## Left, and why

- **crawlee 4** (24 scraper advisories: cheerio, domutils, parse5, css-what, minimatch and the crawlee packages that contain them). It is a major change to the library that runs every live crawl, and proving it needs real crawls through paid proxies.
- **npm 10 bug:** adding vitest 4 with npm 10.9.9 crashes with `Cannot read properties of null (reading 'edgesOut')`. These lockfiles were resolved with npm 11.21.3; npm 10 `ci` and `install` work with them. Use npm 11 if a later vitest change hits the crash.
