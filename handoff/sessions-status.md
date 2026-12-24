# Sessions

| Session | Role | Branch | Base sha | State | Waiting for |
|---|---|---|---|---|---|
| session_01X342skNaw8VZEMUSikTeKv | executor | exec/ci-checks | 2480b73a4d91f960337a49d77d59afced959cf4b | idle, checks verified | final report; then reviewer |
| session_01X342shfUMVpqEQULAqwujy | executor | exec/contact-assistant-landing | 2480b73a4d91f960337a49d77d59afced959cf4b | running | its report; then reviewer |
| session_01X342smEzKVpwxkYL7VVa45 | executor | exec/feed-timeout | 2480b73a4d91f960337a49d77d59afced959cf4b | running | its report; then reviewer |
| session_01X342siD2Qm8cRDH2AYMymm | executor | exec/deps-security | 2480b73a4d91f960337a49d77d59afced959cf4b | running | its report; then reviewer |
| session_01X342siU81r3kjx44U9Vts5 | executor | exec/migration-replay | cc82a43834ea94c1f3009df675af991527d92874 | not started (platform limit) | one message to start it |

Reserved migrations: 047 feed-timeout, 048 migration-replay. Next free: 049.

Queue, in order:
1. Reviews of finished branches, by sessions that did not write them.
2. Onboarding funnel analytics and server-side marketing opt-in: plan only (providers, consent, cost).
3. Interest chip does not set the category filter (unverified; after contact-assistant-landing).
4. Merge train 1, including the skill and overlay from claude/sleepy-allen-1a3plv; the owner approves the deploy.
