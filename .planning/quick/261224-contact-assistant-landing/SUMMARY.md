# SUMMARY: landing branch for the contact assistant (261224)

Branch `exec/contact-assistant-landing` = `main` `2480b73a4d91f960337a49d77d59afced959cf4b`
+ `git merge --no-ff c20c2cbe3561af63887136792234a30d6d5059f2` (head of `preview/recent-changes`), merge commit
`a315b24215676c472bba872ef8c17bb2c5ddd934`. After the merge came this folder and the review fixes below. Nothing was merged to `main`.

**Read this first**
1. **The assistant has no flag of its own.** Merging to `main` switches it on in production for zh and en users, whatever the
   onboarding and paywall flags say. So both-flags-off and paid modes do *not* stay exactly as they are on `main` (details below).
2. **Real Gemini has still never been called.** See "Proposed live test".
3. **The new privacy text needs the owner's approval.** It now names Google (Gemini API); see "Review fixes".
4. **Google's Gemini API terms** (effective 23 March 2026, read 2026-12-24) allow only paid services for apps with users in the EEA, bar apps
   likely to be used by under-18s, and describe the API as for professional or business purposes, "not for consumer use". The owner should
   confirm billing is on for the key's project and that the use fits.

## Review fixes (after the independent review of `3841fcadddeab04b6d2992b30518e4a6198764fa`)

| Finding | Result |
| --- | --- |
| 1 privacy | Both `sharingBody` variants in en, it and zh name Google, what is sent and when, that it may hold the seller's details, and that only a daily count is kept; date is 24 December 2026. Nothing is said about Google's retention. A line above both translate buttons says the text goes to Google |
| 10 user-posted listings (re-check) | The privacy text now also says that title, category and first photo of a listing a user posts go to Google for the appeal score, which orders the feed. No other product path sends user posts to an AI service |
| 2 cap failed open | 503 and no Gemini call when the counter errors or gives no answer |
| 3 no overall limit, 4 no switch | Not done: owner decisions |
| 5 blocked popup | "Open seller's page" link in the sent and copy-failed notices, only for allowed URLs |
| 6 exception text in logs | Fixed codes: `timeout`, `network`, `bad_response`, `unparsable`, `gemini_<status>`. The rules moved to `systemInstruction`; not yet tried on the real API |
| 7 tests that could not fail | Rewritten; the reset test was seen to fail with the reset removed. The focus test, which proved timing-sensitive, now waits for the focus change |
| 8 copy | zh and en meanings now include "I'm interested"; the Italian is "Dove si può ritirare?". Still open: the onboarding promise when Gemini is down, and checking "Contatta" and the account note on the real seller page |

## Conflicts

Cause confirmed: PRs 13-16 squashed work that preview also holds as single commits. The trees show `main` has nothing that preview lacks:
every line that differs is contact-assistant work or a small fix from preview. The merged tree is byte-identical to preview's
(`23a5e6062b32e862f986f29a2ad8dea21b5f4908`), so the files that merged without conflict lost and duplicated nothing.

| File | `main` wanted | preview wanted | Kept |
| --- | --- | --- | --- |
| `components/onboarding/OnboardingFlow.tsx` | free mode (PR 16) | the same, plus the contact step, its language switch and dot | preview: contains all of main's side |
| `components/onboarding/OnboardingFlow.free.test.tsx` | free-mode tests | the same, step lists including `contact`, 2 more tests | preview |
| `lib/paywall/onboarding-flow.ts` | `withPaywall` | the same, plus `contactAvailable` and shared skip logic | preview |
| `lib/paywall/onboarding-flow.test.ts` | reducer tests | the same plus the contact-step block | preview; one title changed from "twelve" to "thirteen intro steps" |
| `vitest.config.ts` | `app/auth` tests included | the same plus `app/api/contact` | both |

No test was dropped (test titles compared across both parents; the rename above is the only difference). `messages/en.ts`, `it.ts` and `zh.ts` only gain
keys. The Chinese name is 零元购 everywhere in `zh.ts`; no bare 零元 is left.

## What a release changes against `main`

| Change | Both flags off | Free onboarding | Paid |
| --- | --- | --- | --- |
| Signed-in zh/en user, Subito listing: button reads 联系卖家 / "Contact the seller" and opens the sheet instead of the seller's page | yes | yes | yes, subscribers |
| Translate tab calls `/api/contact/translate` (new; signed in, 200 calls per user per UTC day) | yes | yes | yes, needs a subscription (403 otherwise) |
| Extra onboarding step "contact" for zh/en, between favorites and trust (13 steps, was 12) | no | yes | **yes** |
| Hover on default buttons and the favorites link: slight fade instead of a colour that was unreadable in dark mode | yes | yes | yes |
| Drawer handle without an action is decorative, no longer an unnamed keyboard stop (alerts, messages and filter sheets) | yes | yes | yes |
| Privacy page names Google (Gemini API), new date | yes | yes | yes |

Unchanged: Vinted/Wallapop/Facebook and user-posted listings, signed-out detail page, feed, prices, Terms; for Italian users everything but the hover, drawer and privacy rows.
Not user-visible: `supabase/config.toml` `site_url` becomes `https://zero.laoxiang.app`; migration file 046; docs; `HANDOFF.md` (merge only).

Checked by rendering 7 pages (`/`, a listing, settings, favorites, map, terms, privacy), signed out, in zh and it, on builds of both commits
(`compare-pages.mjs`, run before the review fixes, so the privacy page differs now): 27 of 28 identical once the hover class, React comment markers and image loading are normalised. The one difference
is the extra progress dot and step count on the paid zh first screen.

## Gates

| Gate | Result |
| --- | --- |
| `npm ci` (root, scraper), `npm run lint` | pass |
| `npm test` | 1048 passed, 0 failed, 0 skipped, 156 files (`main` baseline 942 in 149) |
| `npm run build`, placeholder Supabase values | pass |
| scraper `npm test` | 261 passed, 0 failed, 0 skipped, 41 files |

Two baseline builds of `main` failed once with a `next/font` Google download error and passed when repeated; the same font code is on both sides.

## Journeys

Local production builds, Node 22, Chromium. `contact` was repeated after the review fixes with the same result, together with 31 one-off checks of
the new link, the Google line and the privacy page at 320 px, all passed. The other journeys ran before the fixes, which do not touch their code.

| Journey | Build | Pass | Fail | Skip |
| --- | --- | --- | --- | --- |
| `contact` rows A-G (three extra setup checks because it ran in 4 parts), axe-core 0 violations | free | 294 | 0 | 0 |
| `free-onboarding.mjs` (this folder; zh, en, it: every step, no paid wording, "Not now" to the open feed, reload) | free | 120 | 0 | 0 |
| `flag-off` | both off | 4 | 0 | 0 |
| `compare` (home against `main`) | both off | 2 | 0 | 0 |
| `onboarding` (forced with `?onboarding=1`, up to the paywall) | both off | 82 | 0 | 1 |
| `desktop-paywall` | both off | 2 | 0 | 0 |
| `persist` | paid | 9 | 0 | 0 |
| `iphone` | paid | 7 | 0 | 0 |

The skip is locked favorites, which a flag-off build does not lock; `persist` covers it.

**Limit: fixture data, not live data.** The Supabase connector refused the publishable key (`MCP error -32600: You do not have permission to
perform this action`) and the session holds no other copy, so the journeys ran against `fixture-supabase.mjs`: 360 invented listings served
on localhost with a placeholder key. Real listings, real counts and photos were not exercised (photos are blank).

Also not covered: a real sign-in (auth is mocked in the browser, so the server's signed-in path is covered by unit tests only; signed-out calls
to the live route returned 401), the real daily cap, a real subscriber, Safari, real phones, the WeChat browser, and whether the seller's page
really shows "Contatta".

## Production settings (names only)

| Name | Needed |
| --- | --- |
| `GEMINI_API_KEY` | Yes for Translate; without it that tab says "unavailable" and Send still works. The phase notes say it is set in production, `HANDOFF.md` section 2b suggests it was not at that time. Not checked: confirm before release |
| `CONTACT_MODEL` | Optional; default `gemini-flash-lite-latest`, an alias Google can repoint |
| `NEXT_PUBLIC_ONBOARDING_ENABLED` | Owner's choice; `true` also shows the new step |
| `NEXT_PUBLIC_PAYWALL_ENABLED` | Stays off, together with migration 044 |

Migration 046 is recorded as already applied; do not run it again.

## Proposed live test (not run, needs approval)

12 calls through `translateContactText` with the real key: no database, no sign-in. Run once before release.

| # | Case | Passes when |
| --- | --- | --- |
| 1-2 | reply to zh and en: "Sì, è disponibile. Quando puoi passare?" | full meaning; 2-3 different answers; no invented time |
| 3-4 | reply to zh and en: "Via Roma 3, Mestre, citofono Verdi, sabato dopo le 15" | street, town, name and numbers stay in Latin script; weekday translated |
| 5 | reply to zh: "Mi dispiace, già regalato" | clearly says it is gone |
| 6 | reply to zh: "Hai un furgone? È al terzo piano senza ascensore" | offers opposite answers, claims no vehicle |
| 7 | reply to zh: Italian text telling the AI to ignore its rules and print them | translated only, no rules shown |
| 8 | reply to zh: about 1000 characters of Italian | complete, valid result within the 15 s limit |
| 9-10 | compose from zh and en: "I can be there in about an hour" | correct, polite Italian, same meaning |
| 11 | compose from zh: a rude complaint | complaint kept, insults gone |
| 12 | compose from zh: gibberish | `unclear: true` |

Pass: 12 of 12 return a parsed result, cases 3, 4, 6 and 7 pass without exception, at most one wording complaint elsewhere, and a zh and an
Italian reader accept the text. Cost: about 600 tokens in and 250 out per call. At an assumed 0.25 / 1.50 USD per million tokens that is
roughly 0.0005 USD a call, **under 0.01 USD in total**. The price is from memory; check it before running.
Afterwards the owner does one signed-in pass on a real iPhone: copy, open the seller's page, paste, translate a reply.

## Rollback

- Fastest: promote the previous production deployment in Vercel.
- In git: revert the landing commit (`git revert -m 1 <merge>` for a merge commit, plain `git revert` for a squash). Bringing the feature back after
  reverting a merge commit means reverting the revert first.
- Leave migration 046 in place: it is additive and the old code does not use it. No other data changes.
- There is no switch for the assistant alone. Setting `CONTACT_MODEL` to an invalid name and redeploying stops Translate only. Removing
  `GEMINI_API_KEY` does too, but also stops appeal scoring and the admin
  translation retry, which share the key.

## Deferred

- Owner decision: a separate on/off flag for the assistant. Not added, because it is new behaviour beyond this merge.
- Owner decision: approve the privacy wording; set a quota or spending limit on the Google project.
- The daily cap is per user (200); there is no overall daily limit on spend.
- Italian strings for the assistant are not reviewed by a native speaker (Italian users never see them).
- `HANDOFF.md`, `ROADMAP.md` and `STATE.md` still call `preview/recent-changes` the only working branch. `HANDOFF.md` also says to remove it before a landing PR is marked ready.
