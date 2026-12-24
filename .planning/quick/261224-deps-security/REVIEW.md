# Review: dependency security updates

Reviewed `954c5b9c8de2e7d2d6c04670cc4f6b49708290e4` against `main` `2480b73a4d91f960337a49d77d59afced959cf4b`, by a session that wrote none of it.

**Verdict: merge.** No code change was needed. The train shortens the wording of `SUMMARY.md`.

## Lockfiles

- Every `resolved` URL is `registry.npmjs.org` and matches the package name and version. Every entry has a sha512 integrity hash, except the 12 wasm helper packages bundled inside `@tailwindcss/oxide-wasm32-wasi`, which ship in their parent's tarball.
- `npm audit signatures` verified registry signatures for all installed packages: root 468, scraper 384, scraper-admin 217.
- No package gained an install script. New package names are dependencies of vitest 4, vite 8, jsdom 27, linkedom and serwist.
- Lockfiles and `package.json` agree, and `npm ci` passes in all three packages.
- `sharp` and all of its platform binaries resolve to 0.35.5, with libvips packages at 1.3.4. That includes Linux x64 and arm64, glibc and musl. The installed Linux x64 binary reports libheif 1.23.5 and librsvg 2.63.2.

`npm audit`, re-run on both commits, total (critical / high / moderate):

| Package | Production before | Production after | All before | All after |
| --- | --- | --- | --- | --- |
| root | 22 (4 / 13 / 5) | 0 | 27 (6 / 15 / 6) | 0 |
| scraper | 32 (0 / 27 / 5) | 24 (0 / 21 / 3) | 37 (3 / 28 / 6) | 24 (0 / 21 / 3) |
| scraper-admin | 9 (2 / 4 / 3) | 0 | 9 (2 / 4 / 3) | 0 |

These equal the reported counts.

## Behaviour

| Package | Finding |
| --- | --- |
| next 16.4 | Read the 16.3 and 16.4 release posts, not the full commit list. The large changes are opt-in or Turbopack only; this app builds with webpack and does not enable Cache Components. Two default changes apply: Node streams for rendering and bundled prefetches. `next dev` now writes an `AGENTS.md` block, so developers may see that file change. |
| maplibre-gl 6.4 | No breaking change listed from 6.1 to 6.4.1. Typed map events compile. |
| serwist 9.5.15 | Dependency bumps only. |
| crawlee 3.18 | Fixes and opt-in features only. The changelog has no 3.18.2 entry, so that patch was not read. |
| vitest 4 | Constructor mocks need `function`; that is the edit made. |

### Scraper schema on zod 4

271 listing variants went through the old schema on zod 3 and the new one on zod 4.

- `raw_payload`: identical for every shape the four normalizers build, including undefined and null descriptions. zod 4 rejects class instances and symbol keys, which the normalizers never produce.
- `photo_url` and `external_url`: surrounding spaces and line breaks are now removed.
- `title`: the 500 limit now counts characters rather than UTF-16 units, so a few emoji titles that failed now pass.
- An infinite coordinate is now rejected when the other coordinate is missing. JSON sources do not produce this in practice.

One rejected listing still aborts its whole batch, because `persistBatch` does not catch schema errors. That was so before this change.

## Generated files and tests

- `public/maplibre/*` are byte-identical to the files in maplibre-gl 6.4.1.
- Test edits are equivalent. The same values are returned and no assertion changed. Counts equal `main`.

## Gates on the merged train

| Gate | Result |
| --- | --- |
| root lint, root build, scraper-admin build | pass |
| root tests | 942 passed in 149 files, 0 failed, 0 skipped |
| scraper tests | 261 passed in 41 files, 0 failed, 0 skipped |

Browser check on the production build, iPhone 13 viewport, mock listings and real OpenFreeMap tiles: 11 of 12 checks passed. Map, feed, listing page and service worker (158 precached entries) work with no page errors. The twelfth check required zero unsuccessful tile requests and saw 9. In three further runs each on the train and on `main`, all such requests were cancelled by the map itself, there were no HTTP errors, and every cancelled tile loaded later.

Not tested: a real marketplace crawl, signed-in pages, and the Vercel runtime.

## Still open

- 24 scraper advisories need crawlee 4.
