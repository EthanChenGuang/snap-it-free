# Sessions

| Session | Role | Branch | Base sha | State | Waiting for |
|---|---|---|---|---|---|
| session_01X342skNaw8VZEMUSikTeKv | executor | exec/ci-checks | 2480b73a4d91f960337a49d77d59afced959cf4b | archived, verified, for train 1 | train 1 |
| session_01X342shfUMVpqEQULAqwujy | executor | exec/contact-assistant-landing | 2480b73a4d91f960337a49d77d59afced959cf4b | archived, verified | review |
| session_01X342smEzKVpwxkYL7VVa45 | executor | exec/feed-timeout | 2480b73a4d91f960337a49d77d59afced959cf4b | done, verified, idle | review |
| session_01X342siD2Qm8cRDH2AYMymm | executor | exec/deps-security | 2480b73a4d91f960337a49d77d59afced959cf4b | running | its report; then reviewer |
| session_01X342siU81r3kjx44U9Vts5 | executor | exec/migration-replay | cc82a43834ea94c1f3009df675af991527d92874 | running | its report; then reviewer |
| session_01X342smXi9u39D9Jo4hjPMv | reviewer | review/contact-assistant-landing | 3841fcadddeab04b6d2992b30518e4a6198764fa | started | its report |
| session_01X342shjZvE5oE65EZkk86M | reviewer | review/feed-timeout | 75e49733f9f214debc7a7ff797da9edd362003f6 | start requested | its report |

Reserved migrations: 047 feed-timeout, 048 migration-replay. Next free: 049.

Queue, in order:
1. Reviews of finished branches, by sessions that did not write them.
2. Onboarding funnel analytics and server-side marketing opt-in: plan only (providers, consent, cost).
3. Interest chip does not set the category filter (unverified; after contact-assistant-landing).
4. Privacy page copy: text sent to Google Gemini (after the contact assistant review).
5. Merge train 1, including the skill and overlay from claude/sleepy-allen-1a3plv; the owner approves the deploy.
