# Photo upload size, 2026-12-24

Branch `exec/upload-size`, base `0f4872f07953837d9a406b50c900e5d7cda56084`.

## Cause

Vercel refuses request bodies over 4.5 MB before our route runs. The browser compressed only photos above 5 MiB, so photos between the two limits always failed with "Photo upload failed". Reproduced in Chromium on a build of the base commit, behind a local stand-in that answers 413 above 4.5 MB.

Whether the owner's photo was in this range is not known. HEIC content and types the route does not accept lead to the same message.

## Change

- One limit, `MAX_UPLOAD_BYTES` = 4,000,000 bytes per photo, for the browser and the route.
- JPEG, PNG and WebP within the limit go up unchanged. Anything else the browser can decode becomes a JPEG: longest edge 2560 px, quality 0.85, with three smaller steps only if it is still too large. Photos above 5 MiB used to shrink to 1280 px at 0.72.
- The browser checks the leading bytes too, so HEIC content declared as JPEG is converted where the browser can decode it. Where it cannot, the present error stays.
- The form no longer silently ignores a file without a type.
- The route logs one line per rejection: status, reason, type, size. No user id, file name or storage message. A malformed form now gets 400 instead of an unhandled 500.

A 413 from Vercel never reaches the route, so it still leaves no line in our log.

## Browser check

Production builds, Chromium, 390 px viewport, mocked session, local stand-ins for Supabase, the Vercel limit and the create call. JPEGs are 4032x3024 with EXIF orientation 6. "Created" means the form reached the create call.

| Photo | Base | Fix: request body | Fix: stored |
| --- | --- | --- | --- |
| JPEG 1.0 MB | created | 1,000,180 (unchanged) | 3024x4032 |
| JPEG 4.4 MiB | 413, error | 405,111 | 1920x2560, upright |
| JPEG 4.9 MiB | 413, error | 405,111 | 1920x2560, upright |
| JPEG 12 MB | created at 960x1280 | 1,333,160 | 1920x2560, upright |
| PNG 0.9 MB | created | 926,729 (unchanged) | 1000x750 |
| PNG 4.7 MB | 413, error | 170,691 | 2000x1500 |
| WebP 2.7 MB | created | 2,710,773 (unchanged) | 4032x3024 |
| AVIF (type not accepted) | 400, error | converted | 800x600 |
| JPEG without a type | ignored by the form | converted | 1920x2560, upright |
| HEIC, Chromium cannot decode | 400, error | not sent, same error | none |
| Three photos (4.9 MiB, PNG, 12 MB) | 413, error | all under the limit | three |
| JPEG 12 MB, page reloaded | created at 960x1280 | 199,721 | 960x1280 (draft copy) |

The pictures are synthetic and compress well; real photos will give larger bodies. The step-down and the limit hold for any content.

## Other reasons for the same message

| Suspect | Verdict | Evidence |
| --- | --- | --- |
| sharp missing in the production function | ruled out as far as a local build shows | the route's `.nft.json` lists `sharp-linux-x64-0.35.5.node` and `libvips-cpp.so.8.18.7`; the built route converted and stored photos |
| Photos restored from the draft, `dataUrlToPhotoFile` | ruled out | upload works after a reload; no Content-Security-Policy blocks `data:` addresses. After a reload the photo is the 1280 px draft copy |
| Byte check in `image-type.ts` | real for HEIC content named JPEG | 400 on base; now converted before sending where the browser can decode it |
| Type not accepted (HEIC, AVIF) | real | 400 on base; now converted where the browser can decode it |
| Storage bucket limit | ruled out | migration 050 allows JPEG up to 10 MB |
| Service worker | unlikely, by reading only | its caching rules cover GET requests; it was blocked in the test browser |

## Gates

| Gate | Result |
| --- | --- |
| lint, placeholder build | pass |
| `npm test` | 1334 passed in 173 files, 0 failed, 0 skipped |

The scraper is untouched.

## Not tested

- A real iPhone, Safari, or a real HEIC photo.
- The deployed function, signed in: it needs an account and writes data.
- A page opened before the deploy keeps the old browser code: its photos between 4.0 and 4.5 MB are refused until it is reloaded.
