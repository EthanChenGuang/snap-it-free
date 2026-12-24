# REVIEW: contact assistant landing

## Re-check of the fixes (2026-12-24)

**Verdict: merge, once the owner steps below are done.** No further code change is required. This replaces the verdict of the first review, kept below unchanged.

Checked: `3841fcadddeab04b6d2992b30518e4a6198764fa` to `dd104b24af4b6a30697df5ffd44a2db34999a21a` on `exec/contact-assistant-landing`, changes only.

**Owner steps before the merge**
1. Approve the privacy wording.
2. On the Google project behind the key: confirm billing is on and a quota or spending limit is set (finding 3).
3. Confirm the use fits Google's terms: Paid Services only for apps offered in the EEA, no apps likely to be used by under-18s, and "for professional or business purposes, not for consumer use".
4. Approve and run the live Gemini test, now more important (new finding 9), and do one signed-in iPhone pass.

### Gates on `dd104b24af4b6a30697df5ffd44a2db34999a21a`

| Gate | Result |
| --- | --- |
| `npm run lint` | pass |
| `npm test` (run as two shards) | 1042 passed, 0 failed, 0 skipped, 156 files |
| scraper `npm test` (scraper and lockfiles unchanged) | 261 passed, 0 failed, 0 skipped, 41 files |
| `npm run build`, placeholder Supabase values | pass |

### Earlier findings

I undid 11 pieces of the fixes, one at a time, in a throwaway copy. The matching test file failed every time.

| # | Status | Evidence |
| --- | --- | --- |
| 1 privacy | Resolved in code; owner approval open | Text checked below. Removing Google from the zh paid text, or the line above the second translate button, fails a test |
| 2 cap failed open | Resolved | A counter error, or an answer that is not true/false, gives 503 before any Gemini call. Undoing either half fails a test |
| 3 no overall limit | Open, owner step | No code change, as agreed |
| 4 no switch | Open, owner decision | No code change |
| 5 blocked popup | Resolved | Link in both notices. Removing either link, the host check or `rel` fails a test |
| 6 exception text in logs | Resolved | Only fixed codes and `gemini_<status>` are returned. Restoring the old catch fails 2 tests |
| 7 tests that could not fail | Resolved | Deleting the reset now fails; making the hidden label visible fails; the toast check is gone |
| 8 copy | Partly | Meanings and Italian fixed. Still open: the onboarding promise when Gemini is down, and "Contatta" and the account note on the real seller page |

### Privacy text against the code

The Google passage is identical in the free and paid variants in each language, and says the same in all three.

| Statement | True? |
| --- | --- |
| Sent when signed in and a translate button is pressed | Yes. The route answers 401 otherwise, and nothing is sent while typing. Paid builds also need a subscription, which the text does not say; harmless |
| The text in that field goes to Google (Gemini API), which translates it and may suggest replies | Yes. Our fixed instructions go too; they hold no personal data |
| It can contain personal details, including the seller's | Yes |
| Name, email or account ID are not attached | Yes. The request has only the instructions, the text and settings. If the user types their own name it is part of the text, which the previous sentence covers |
| Text and translation are not stored | Yes: no database write, no browser storage, no logging of either |
| Only a daily count per account is kept | Yes, in `contact_translation_usage`. It is kept until the account is deleted, which the "Your choices" section covers |
| Google handles the text under its Gemini API terms | Matches the linked page. It makes no claim about retention, which is right |

Small gaps: "Information we collect" does not mention the pasted text or the count (they are only under "Service providers"). The date is 24 December 2026; change it if the release is later.

### Gemini request against Google's reference

Compared with the [REST reference](https://ai.google.dev/api/generate-content) and Google's machine-readable v1beta description, revision 20261223. No live call was made.

| Part | Result |
| --- | --- |
| `systemInstruction: { parts: [{ text }] }` | Correct: top-level `Content`, text only |
| `contents: [{ role: 'user', parts: [{ text }] }]` | Correct |
| `responseMimeType`, `maxOutputTokens`, schema types, `minItems`, `maxItems`, `propertyOrdering` | Correct |
| `temperature: 0.2` | Valid, but ignored on Gemini 3.6 Flash and newer |
| `responseSchema` | Still accepted by the description, but **deprecated**: see finding 9 |

### The new link

Shown only if `isAllowedExternalUrl` passes (https and the exact host list); `target="_blank"`, `rel="noopener noreferrer"`. It uses existing colour, text and spacing classes and the underline
style already used elsewhere, with a 44 px target. No new design.

### Remaining and new findings

- **9. LOW (new): `responseSchema` is deprecated.** `lib/contact/translate.ts`, `generationConfig`. Google's description says "Deprecated. Use `response_format` instead", and the reference page no longer lists the field.
  It was there before the fixes; I missed it in the first review. Appeal scoring does not use it, so nothing in production shows that it works. If Google ignored it, the prompt still asks for the JSON shape and
  the parser rejects anything else, so users would at worst see "unavailable".
  Fix: check it in the live test; later move to `responseFormat.text` with `mimeType` and `schema`.
- **10. LOW for this merge, already on `main`: the privacy page is still incomplete about Google.** `lib/listings/appeal-score.ts:113-121` sends the title, category and photo of every active listing with a photo to
  Gemini, with no filter on source, so listings that users post themselves are included. The new text names only the translate buttons, so a reader could think that is all.
  Fix: one more sentence, or leave user-posted listings out of scoring. Good to decide while the owner is approving the wording.
- **3 and 4 (medium):** owner decisions, as above. **8 (low):** the parts listed above.
- **Note:** `HANDOFF.md` item 4b still says an RPC error "still fails open". That is now wrong.

Not verified, as before: real Gemini, Safari, WeChat, real phones, a signed-in session, and the live state of migration 046 (the database refusal stands; not retried).

---

# First review (of `3841fcadddeab04b6d2992b30518e4a6198764fa`)

**Verdict: merge after fixes.** No blocker and no broken path found in the code.

Before the merge:
1. Finding 1: the privacy page must name Google's Gemini API (owner approves the wording).
2. Finding 2: refuse the call when the usage counter fails (one branch and one test).
3. Finding 3: the owner confirms a spending limit on the Google project behind the key.
4. The real-Gemini test (approval needed) and one signed-in iPhone pass proposed in `SUMMARY.md`. Neither has ever been done.

Reviewed: `3841fcadddeab04b6d2992b30518e4a6198764fa` against `main` `2480b73a4d91f960337a49d77d59afced959cf4b`. No product code changed.

## Gates (run on that sha)

| Gate | Result |
| --- | --- |
| `npm ci` (root and scraper), `npm run lint` (`tsc --noEmit`; the repo has no ESLint config) | pass |
| `npm test` | 1028 passed, 0 failed, 0 skipped, 155 files |
| scraper `npm test` | 261 passed, 0 failed, 0 skipped, 41 files |
| `npm run build`, placeholder Supabase values | pass |

I did not re-run the browser journeys in `SUMMARY.md`.

## Findings

### 1. HIGH: the privacy page omits a new recipient of user text
- **Where:** `messages/en.ts:363-366` (`sharingBody`, `sharingBodyPaid`), the same keys in `it.ts` and `zh.ts`; sent from `lib/contact/translate.ts:124-139`.
- **Trigger:** a user pastes "Via Roma 3, citofono Verdi, 333..." into Translate. A seller's name, address and phone number go to Google. The page
  lists Supabase and Vercel (plus Stripe when paid) as service providers, and mentions Google only for sign-in.
- **Tried to disprove:** the only notice in the sheet, `aiNote`, appears after the text was sent and says "AI translation", not Google.
  The key appears to be live in production (see below), so this starts at the merge.
- **Fix:** change the privacy copy in three languages using the facts below, with a new "last updated" date. Better still, add one line above the
  Translate button.

### 2. MEDIUM: the daily cap fails open
- **Where:** `app/api/contact/translate/route.ts:48-50`.
- **Trigger:** `bump_contact_translation` returns any error (timeout, database overload, revoked grant, renamed function). Every signed-in user is
  then uncapped for as long as it lasts, with only a log line.
- **Tried to disprove:** I found no easy way for a user to cause the error. The upsert is short and atomic, and the token was just checked. So this is an
  outage risk, not a ready bypass. But the reason in the comment ("a missing migration") no longer applies: 046 is recorded as applied.
- **Judgement:** tolerable in cost for a short outage, but not worth releasing when the fix is this small.
- **Fix:** return `503 { error: 'unavailable' }` in that branch; the sheet already handles it. Change the "fails open" test to expect 503 and no Gemini call.

### 3. MEDIUM: no overall limit and no short-term limit
- **Where:** `app/api/contact/translate/route.ts:44-54`.
- **Trigger:** one person with several email accounts, or one account sending 200 requests at once. Each account gets 200 calls a day.
- **Size:** at the prices assumed in `SUMMARY.md` (not checked), a typical call is about 0.0005 USD, so about 0.10 USD per account per day. With all 1,500 output
  tokens used it is about 0.0025 USD, so 0.50 USD. The nearer risk is quota: appeal scoring and the admin translation retry read the same variable, so abuse could stall them.
- **Judgement:** acceptable for release **if** Google enforces a spending or request limit. I could not see whether one exists.
- **Fix, smallest:** set a quota and budget on the Google project; no code. A budget alert alone does not stop spending. Later: a global counter in a new migration (not an edit to 046).

### 4. MEDIUM: no way to switch the assistant off alone
- **Where:** `lib/contact/templates.ts:18-20` is the only gate.
- **Trigger:** the sheet misbehaves on real iPhones. The only remedy is to roll back the whole deployment, including the unrelated fixes.
- **Partly disproved:** Translate alone can be stopped without touching the shared key, by setting `CONTACT_MODEL` to an invalid name and redeploying (calls then
  return 502, "unavailable"). `SUMMARY.md` misses this. It does not stop the sheet.
- **Fix:** a `NEXT_PUBLIC_` flag read in `isContactAssistantLanguage`, which also hides the onboarding step. Owner's decision; Vercel rollback is a workable alternative.

### 5. LOW: a blocked popup looks like success
- **Where:** `components/detail/ContactAssistantSheet.tsx:326-332`, `lib/listings/external-url.ts:23-26`.
- **Trigger:** an in-app browser (WeChat, Instagram) that ignores `window.open(..., '_blank')`. The sheet says "Copied. Paste it on the seller's page", but no page opened and there is no link.
  With `noopener` the call returns `null` even on success, so code cannot detect it.
- **Context:** `main` uses the same call, so opening is not worse than today; only the message is new. Whether WeChat blocks it is not known.
- **Fix:** put a plain `<a href target="_blank" rel="noopener noreferrer">` "Open seller's page" in the sent and copy-failed notices, behind `isAllowedExternalUrl`.

### 6. LOW: raw exception text is logged
- **Where:** `lib/contact/translate.ts:147-148`, logged at `route.ts:57`.
- **Trigger, reproduced on Node 22 with fake values:** (a) a key with a line break *inside* it gives `Headers.append: "<the key>" is an invalid header value`, so the key reaches the logs;
  (b) a non-JSON 200 response puts about 10 characters of the body in the message.
- **Tried to disprove:** `trim()` removes line breaks at the ends, and a key broken like this would never work, so (a) needs a bad paste. In normal use no user text is logged.
- **Fix:** return fixed codes (`timeout`, `network`, `bad_response`) instead of `error.message`. One route test expects the text `timeout`; keep that code.

### 7. LOW: tests that cannot fail
All in `components/detail/ContactAssistantSheet.test.tsx`:
- **Line 207, "returns to the send tab when the sheet closes":** it clicks the Send tab itself before checking. I deleted the whole reset block in a throwaway copy and all 28 tests still passed.
  Fix: close and reopen through the `Harness` component, then check the tab, template and notice.
- **Line 193, `expect(toast).not.toHaveBeenCalled()`:** the sheet never imports the toaster. Remove the mock and the check.
- **Line 133:** it looks for `italianLabel` followed by a space, but the page renders it followed by a colon, so a returning heading would probably not be caught.

Gap, not a false test: 046 has no automated test; its behaviour rests on the manual check in `HANDOFF.md`.

### 8. LOW: copy
- `messages/en.ts:867-868`, `zh.ts:841-842`: the Italian for "address" and "time" starts with "Mi interessa" (I'm interested), but the zh and en meanings leave it out. The user should see everything they send.
- `lib/contact/templates.ts:12`: "Dove si trova per il ritiro?" is understandable but slightly clumsy. "Dove si può ritirare?" reads better. The `it.ts` meaning repeats it.
- Onboarding promises that a pasted reply will be explained. That is false whenever the key is missing or Gemini is down.
- "Tap Contatta" and "you need an account the first time" are still unchecked against the real seller page.

## Checked, no defect found

- **Endpoint:** 401 before any work; subscription gate fails closed when the paywall is on; `zod` limits text to 1-1000 characters; 15 s timeout inside `maxDuration` 30. The body is parsed before
  the length check, but only for signed-in users. The counter runs before the Gemini call, so parallel calls cannot race past the cap. Failed Gemini calls use up quota.
- **Prompt injection:** the model has no tools and no secrets in its prompt; output is limited to known, length-capped fields and shown as plain text. A hostile seller message could still
  produce a misleading translation or reply. The user reads it before sending, and `aiNote` warns them. Moving the rules into `systemInstruction` would be cheap hardening.
- **Migration 046 (file only):** `security definer` with an empty `search_path`, schema-qualified names, user id from `auth.uid()` only, execute revoked from `public` and `anon`, RLS on without policies.
  A user can call it directly, but can only raise their own counter; no parameter names another user, and nothing resets it. Rows are never pruned (one per user per active day) and go with the account.
- **External links:** `https` and an exact host list, checked both when enabling the button and when opening. `javascript:`, look-alike hosts and `user@host` tricks fail.
- **iOS copy path:** copying runs synchronously in the tap, inside the dialog, before `window.open`; the async fallback also starts in the tap. Sound on reading, untested on a device.
- **`button.tsx`, `FavoritesPageClient`:** hover only. Disabled buttons ignore the pointer, so hover does not override their opacity. No `hover:bg-primary-container` is left.
- **`drawer.tsx`:** the map sheet, the only one that passes a handle action, keeps its real button and label. The others lose only an unnamed tab stop.
- **Onboarding:** flag off, no change. Free and paid each get one extra step for zh and en, none for it; resume, back, skip and language switching handled and tested.
- **`supabase/config.toml`:** no workflow in `.github/workflows` pushes it, and the file itself warns against pushing. No effect from the merge.
- **Copy keys:** all three files match (type-checked). "You can still message the seller" holds: all 21,533 public listings seen were from Subito.

## What goes to Google (facts for the privacy copy)

Sent from our server to `generativelanguage.googleapis.com`, only when a signed-in user presses a translate button:
- the text in that field, up to 1,000 characters: either the seller's pasted reply or the user's own message. It may contain names, addresses, phone numbers and times, including the seller's;
- our fixed instructions, which name the target language (Chinese or English) and the type of task;
- our API key and model name.

**Not sent by our code:** user id, email, name, the listing, its link or photo, cookies, or the user's IP address (Google sees our server's).
The Send tab sends Google nothing.

**Stored by us:** user id, UTC day and number of calls (`contact_translation_usage`), deleted with the account. The text and result are not stored or deliberately logged.

The page would need to say: Google (Gemini API) processes this text to translate it; what is sent and when; that it can include the seller's details; that we store a daily count and not the text;
and how Google handles it, with a link to its terms.

Two points from [Google's Gemini API terms](https://ai.google.dev/gemini-api/terms) (effective 23 March 2026, read 2026-12-24) for the owner:
- Apps offered to users in the EEA may use **only Paid Services**. The owner should confirm that the key's project has billing on.
- The API may not be used in apps directed at, or likely to be used by, people under 18.

## Is `GEMINI_API_KEY` in use in production?

**Very likely yes, not proven.** I loaded the public home page as an anonymous visitor on 2026-12-24 around 12:18 UTC and read only the listing data it fetched:
- 21,448 of 21,533 listings have an `appeal_score`. Every listing posted from 11 to 21 December has one, and scoring stops sharply at those posted 22 December 19:48 UTC. That fits a daily job.
- The repository's daily scoring job is the Vercel cron `/api/cron/score-appeal`, which skips without the key.
- The 85 unscored listings are the newest. They may have arrived after the last run, or today's 04:30 UTC run may have failed; public data has no arrival time.
- The scores could also come from a script run elsewhere with the same key. At 300 a day the cron alone cannot have scored 21,000 listings since November, so a bulk run happened too.

## Not verified

- The live state of migration 046: my read-only catalog query was refused (`MCP error -32600: You do not have permission to perform this action`). I did not retry.
- Real Gemini output, Safari, WeChat, real phones, a real signed-in session, the real daily cap, a real subscriber.
