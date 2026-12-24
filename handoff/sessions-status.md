# Sessions

| Session | Role | Branch | Base sha | State | Waiting for |
|---|---|---|---|---|---|
| session_01X342skNaw8VZEMUSikTeKv | executor | exec/ci-checks | 2480b73a4d91f960337a49d77d59afced959cf4b | archived, verified, for train 1 | train 1 |
| session_01X342shfUMVpqEQULAqwujy | executor | exec/contact-assistant-landing | 2480b73a4d91f960337a49d77d59afced959cf4b | archived, verified | review |
| session_01X342smEzKVpwxkYL7VVa45 | executor | exec/feed-timeout | 2480b73a4d91f960337a49d77d59afced959cf4b | done, verified, idle | review |
| session_01X342siD2Qm8cRDH2AYMymm | executor | exec/deps-security | 2480b73a4d91f960337a49d77d59afced959cf4b | done, verified, idle | review and train 1 |
| session_01X342siU81r3kjx44U9Vts5 | executor | exec/migration-replay | cc82a43834ea94c1f3009df675af991527d92874 | running | its report; then reviewer |
| session_01X342smXi9u39D9Jo4hjPMv | reviewer | review/contact-assistant-landing | 3841fcadddeab04b6d2992b30518e4a6198764fa | prompt | owner click, then its report |
| session_01X342shjZvE5oE65EZkk86M | reviewer | review/feed-timeout | 75e49733f9f214debc7a7ff797da9edd362003f6 | running | its report |
| session_01X342smGDjUz4X6pwJtSgoT | reviewer, train builder | ci/merge-train-1 | 2480b73a4d91f960337a49d77d59afced959cf4b | started | PR and report |

Reserved migrations: 047 feed-timeout, 048 migration-replay. Next free: 049.

Queue, in order:
1. Train 1: ci-checks, deps-security, orchestrator files. Owner approves the deploy.
2. Train 2: contact assistant, feed-timeout, migration-replay, after their reviews. Owner approves migration 047 and the deploy.
3. Privacy page copy: text sent to Google Gemini (after the contact assistant review; before train 2).
4. Small fixes: post-form pin map renders blank (missing maplibreWorker import in StreetDumpPinMap.tsx); accept only expected image formats on upload.
5. Onboarding funnel analytics and server-side marketing opt-in: plan only (providers, consent, cost).
6. Interest chip does not set the category filter (unverified).
7. crawlee 4 in the scraper: major change, needs paid proxy crawls to prove; estimate first.
