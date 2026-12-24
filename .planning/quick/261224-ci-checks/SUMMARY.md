# Quick 261224-ci-checks: SUMMARY

`.github/workflows/ci.yml` runs the repository's checks on every pushed branch and on fork pull requests.

## Checks

| Check name | Command | Duration on GitHub |
|---|---|---|
| `types` | `npm run lint` | 23 s |
| `tests` | `npm test` | about 75 s |
| `build` | `npm run build`, placeholder public Supabase values | 61 s |
| `scraper-tests` | `npm test` in `scraper/`, placeholder values | 33 s |

## Triggers

- Push to any branch except `ops/**`. Tag pushes do not run it.
- `pull_request`, for forks only. A same-repository pull request is already covered by its push, so its jobs are
  skipped. The skipped jobs are named `duplicate-*`: GitHub counts a skipped check as passed, so it must not share a
  name with a real check on the same commit. **Not verified live**, since no pull request was allowed for this task.
- A newer run on the same ref cancels the older one.

## Evidence

- Red: https://github.com/EthanChenGuang/snap-it-free/actions/runs/51573255690 (c5bab2ea397a803883c6274ce88c2d35f2f01a4a).
  `types` failed on `lib/ci-red-proof.ts` TS2322, `tests` on `lib/ci-red-proof.test.ts`, and `build` on the same type
  error, because `next build` also checks types. `scraper-tests` passed.
- Green after the revert: https://github.com/EthanChenGuang/snap-it-free/actions/runs/51573532561 (cc82a43834ea94c1f3009df675af991527d92874).

## Left out: database job

`supabase/tests/run-local.sh` fails on the base commit:

    FAILED applying supabase/migrations/044_listings_paywall_rls.sql
    ERROR:  column "appeal_score" does not exist

044 selects `appeal_score`, which `045_listing_appeal_score.sql` adds, so a fresh replay in order cannot work. In a
scratch copy with 045 placed before 044, all 48 migrations applied and both check files passed. The job can be added
once the replay order is repaired.

## Decisions

- Actions `checkout@v7` and `setup-node@v7` (current majors), Node 22, npm cache, 10 to 15 minute timeouts.
- `permissions: contents: read`, no stored git credentials, no secrets.
- `scraper-admin` has no tests and is outside the root type check, so nothing here covers it.
