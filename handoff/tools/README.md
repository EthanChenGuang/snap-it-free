# Small helper scripts of the orchestrator

- `sbq.sh ro|rw file.sql`: runs SQL on the live database through api.supabase.com. The token is a network secret of the cloud environment and is never in a file. Use `ro`. `rw` needs the owner's words for that script, each time.
- `wait.sh <sha>`: checks of a commit; 6 on a branch head, 5 on `main`, last line = commit status.
- `live.js`, `legal.js`, `set.js`, `priv.js`, `onb4.js`: look at the live site (home, Privacy and Terms, Settings signed out, hosts contacted, introduction). Run with `node`; Playwright is installed in cloud containers.

A 403 with `x-vercel-mitigated: challenge` in these scripts was seen on 2026-12-27 for some requests from a cloud container, while other requests and another machine got 200. Compare from another place before you call it an outage.
