#!/usr/bin/env bash
# Usage: verify.sh <postgrest binary>. Starts a throwaway Postgres and PostgREST on local ports and removes them again.
set -euo pipefail
cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
HERE=.planning/quick/261225-translate-before-alerts
PG="$(ls -d /usr/lib/postgresql/*/bin | tail -1)"
DIR="$(mktemp -d /tmp/translate-verify.XXXX)"
RUN=(); if [ "$(id -u)" = 0 ]; then chown postgres "$DIR"; RUN=(setpriv --reuid=postgres --regid=postgres --clear-groups); fi
export LOCAL_JWT=local-only-secret-of-at-least-32-characters
trap 'kill "${REST_PID:-}" 2>/dev/null || true; "${RUN[@]}" "$PG/pg_ctl" -D "$DIR/db" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DIR"' EXIT
"${RUN[@]}" "$PG/initdb" -D "$DIR/db" -U postgres -A trust >/dev/null
"${RUN[@]}" "$PG/pg_ctl" -D "$DIR/db" -w -l "$DIR/log" -o "-p 55479 -k $DIR -c listen_addresses=127.0.0.1" start >/dev/null
URI=postgresql://postgres@127.0.0.1:55479/postgres
psql "$URI" -v ON_ERROR_STOP=1 -q -X -f "$HERE/verify.sql"
PGRST_DB_URI="$URI" PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon PGRST_JWT_SECRET="$LOCAL_JWT" PGRST_SERVER_HOST=127.0.0.1 \
  PGRST_SERVER_PORT=55480 PGRST_DB_MAX_ROWS=1000 "$1" >"$DIR/rest.log" 2>&1 &
REST_PID=$!
timeout 20 bash -c 'until curl -sf --noproxy "*" -o /dev/null http://127.0.0.1:55480/; do sleep 0.2; done'
env -i PATH="$PATH" HOME="$HOME" NO_PROXY=127.0.0.1 LOCAL_JWT="$LOCAL_JWT" timeout 60 scraper/node_modules/.bin/tsx "$HERE/verify.ts" http://127.0.0.1:55480
