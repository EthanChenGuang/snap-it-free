# Sessions

**2026-12-27: no session is running. Every session started by the orchestrator is archived; its work is merged or listed in `HANDOVER.md`. The tables below are the record of finished work: states such as "for train 1" or "on hold" are old.**
Two finished, idle sessions were started by another session and are not archived: session_01X342smEzKVpwxkYL7VVa45 (feed timeout, merged) and session_01X342siD2Qm8cRDH2AYMymm (dependencies, merged). Nothing is unpushed there.
The old numbered queue below is replaced by `HANDOVER.md` section 5.

| Session | Role | Branch | Base sha | State | Waiting for |
|---|---|---|---|---|---|
| session_01X342skNaw8VZEMUSikTeKv | executor | exec/ci-checks | 2480b73a4d91f960337a49d77d59afced959cf4b | archived, verified, for train 1 | train 1 |
| session_01X342shfUMVpqEQULAqwujy | executor | exec/contact-assistant-landing | 2480b73a4d91f960337a49d77d59afced959cf4b | done, verified, head 7afcb9945470e45f01854f5d2c7ccb4e9d07e33c | in train 2; owner on privacy text |
| session_01X342smEzKVpwxkYL7VVa45 | executor | exec/feed-timeout | 2480b73a4d91f960337a49d77d59afced959cf4b | done, reviewed, idle | train 2 |
| session_01X342siD2Qm8cRDH2AYMymm | executor | exec/deps-security | 2480b73a4d91f960337a49d77d59afced959cf4b | done, verified, idle | review and train 1 |
| session_01X342siU81r3kjx44U9Vts5 | executor | exec/migration-replay | cc82a43834ea94c1f3009df675af991527d92874 | archived, verified | train 2 |
| session_01X342smXi9u39D9Jo4hjPMv | reviewer | review/contact-assistant-landing | 3841fcadddeab04b6d2992b30518e4a6198764fa | archived, verdict merge | none |
| session_01X342shjZvE5oE65EZkk86M | reviewer | review/feed-timeout | 75e49733f9f214debc7a7ff797da9edd362003f6 | archived, verdict merge | train 2 |
| session_01X342smGDjUz4X6pwJtSgoT | reviewer, train builder | ci/merge-train-1 | 2480b73a4d91f960337a49d77d59afced959cf4b | archived, PR 17 verified | owner approval |
| session_01X342shRdfqUXZorfhymLUy | executor | exec/post-form-fixes | 954c5b9c8de2e7d2d6c04670cc4f6b49708290e4 | archived, for train 2 | none |
| session_01X342sjHPP4ib7mvnNZRtfW | planner | plan/onboarding-funnel | 3841fcadddeab04b6d2992b30518e4a6198764fa | done, verified, head f74898ecd06e8e5f5bae672b47d414593b44517f | archived |
| session_01X342sjcjDbB1k2w6xbtkyD | executor | exec/feed-retry | 75e49733f9f214debc7a7ff797da9edd362003f6 | fixed, verified, head fca9cd7163d808cc9975bb1c77c6558f2e625eba | archived, for train 2 |
| session_01X342si4iMKHsUZoXY4KFMZ | plan checker | review/onboarding-funnel-plan | 5335fe3d0180c7a760187ad265c4606cc90c54db | archived, reported: pass | none |
| session_01X342siN8qmKFj2QBkTCz1p | reviewer | review/feed-retry | 34f3e70b0826b61bb3d3982166e579d1477e6dad | reported: merge | archive once idle |
| session_01X342sm6GSxJMRNbn4h6bp6 | executor | exec/onboarding-funnel | 3841fcadddeab04b6d2992b30518e4a6198764fa | archived, verified at c31d0695c87a6c64a868a97a497bef0efd646e81 | train 3 |
| session_01X342smTzASx3e7krGfEAKQ | reviewer | review/onboarding-funnel | 169d411130061a7cf01ed29d8a0add778e040ef3 | archived, verdict merge with the flag off | none |
| session_01X342si8ckSDnqxx4kuFGPB | train builder | ci/merge-train-2 | b34e21a1706ff77664bba50a6c9d3b7ddcd6b2cb | archived, PR 18 verified | PR 17, owner steps, owner approval |
| session_01X342siYpXf1kYGpF9SUpTv | executor | exec/small-fixes | c38376c32b98f25b216ae76b883d770306afd080 | verified at 457d7952849f3bd2e2587417d7a329c69294e2fc; ON HOLD with an unpushed commit, do not archive | owner database step |
| session_01X342smzGKJ5S1jXWRaojUv | reviewer | review/small-fixes | a27773a1898070706981e3f7a2600d1369e58745 | archived, verdict merge | none |
| session_01X342sjmQr1TA5xnBhzZohA | train builder | ci/merge-train-3 | c38376c32b98f25b216ae76b883d770306afd080 | reported, head 47ddce616cfd79d1d9c3f07f8c5b3db56816f962 | PR after PR 18; owner approval; 049 and 050 not applied |
| session_01X342sjqszTtBdoLVFVtjv5 | executor | exec/onboarding-interests | 0f4872f07953837d9a406b50c900e5d7cda56084 | archived, released with PR 21 | none |
| session_01X342siA6Yxoj2Kkfa7Tqy6 | executor, urgent | exec/upload-size | 0f4872f07953837d9a406b50c900e5d7cda56084 | archived, released with PR 21 | owner retries the photo |
| Settings follow-up: N1 to N5, F8 | executor | exec/settings-followup | 694693a1692049ec28d802e832b1bf2eecf47bcc | released with PR 27 | nothing; S1 to S5 queued |
| old sign-in link reopens onboarding | executor | exec/onboarding-reopen | ac375b0d0b1ee1ce8714fcfb3853e098d105cdbf | archived, done at 2b4dd87286d033fda6787a3ba6cebb4e155e8e8d | combined review, train 6 |
| favourites, small review findings | executor | exec/favorites-polish | ba876214d3750ae27c18470e8b7b649230203e46 | archived, released with PR 24 | none |
| keep onboarding answers across sign-in | executor | exec/onboarding-resume | 868dd5b90893d3c6ad3cd7571b21aa15a3a86db4 | archived, released with PR 22 | none |

Reserved migrations: 047 feed-timeout, 048 migration-replay (the paywall gate, formerly 044), 049 onboarding-funnel. 050 small-fixes (storage limits). 051 small-fixes (table grants). 052 small-fixes, second part. Next free: 053.

Queue, in order:
1. Train 1: ci-checks, deps-security, orchestrator files. Owner approves the deploy.
2. Train 2: contact assistant (after its re-check), feed-retry (contains feed-timeout), migration-replay, post-form-fixes. Owner approves migration 047 and the deploy.
3. Privacy page copy: text sent to Google Gemini (after the contact assistant review; before train 2).
4. Unused map and post-form components (StreetDumpForm, StreetDumpPinMap, PinMap, MapHomeClient, MapExplorer, ListingMap): confirm unused, then delete.
5. After train 1 is merged: orchestrator updates 044 to 048 in HANDOFF.md and the overlay, and the check list in the overlay (do not move claude/sleepy-allen-1a3plv before that; train 1 pins its sha).
6. After train 1: cleaner names for skipped duplicate jobs in ci.yml; one listing that fails the schema aborts its whole scraper batch (persistBatch), to be confirmed.
7. Interest chip does not set the category filter (unverified).
8. crawlee 4 in the scraper: major change, needs paid proxy crawls to prove; estimate first.
9. Feed error state, low: return focus to Retry after an immediate refusal; screen readers read the error text twice (review/feed-retry, findings A and B).
10. Train 3: onboarding-funnel, after its review; 049 waits for the lawyer's answer and the owner.
11. Tighten the authorization of the scheduled routes under app/api/cron.
12. Admin translation retry: refuse listings posted by users (one-line source check).
13. Privacy page: name OpenStreetMap Nominatim, which gets coordinates from /api/geo/reverse (with funnel part F and the lawyer).

2026-12-25, 13:09Z

| Task | Role | Branch | Base | State | Next |
|---|---|---|---|---|---|
| Four funnel and consent designs | design | plan/funnel-designs | 3b91bdee0b58c36242bbb4c9b4f2fbc43f40c000 | approved by the owner | part D running, part E after exec/privacy-fixes |
| Privacy page: contact and missing facts | executor | exec/privacy-facts | 3b91bdee0b58c36242bbb4c9b4f2fbc43f40c000 | released with PR 32, script run | name of the controller from the owner |
| session_01X342smKdNRa7AUQwcwQsxH | executor | exec/translate-before-alerts | d07d4914e362f08255ca9eab53628508da795cd4 | released with PR 33, first run verified | - |
| Admin page for the onboarding numbers (part D) | executor | exec/funnel-admin | 3b91bdee0b58c36242bbb4c9b4f2fbc43f40c000 | released with PR 28 and 29 | nothing until counting starts |
| Marketing email choice (part E) | executor | exec/marketing-choice | 471fa23e7a002b61b554c4d77130e064a5d63c8d | released with PR 31, switched off | lawyer, 049, wording, owner |
