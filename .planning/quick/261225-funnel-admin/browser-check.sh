#!/usr/bin/env bash
# Usage: .planning/quick/261225-funnel-admin/browser-check.sh [PORT]      (SHOTS=<folder> also saves screenshots)
# Local only. Needs docker, psql, `npm ci` and the placeholder build (NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321).
set -euo pipefail
cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
export DB_PORT="${1:-55450}" JWT_SECRET="$(openssl rand -hex 32)" PGPASSWORD=postgres
export REST_PORT="$((DB_PORT + 100))"
REST="snapit-funnel-admin-rest-$DB_PORT"
trap 'docker rm -f "snapit-migration-check-$DB_PORT" "$REST" >/dev/null 2>&1 || true' EXIT
KEEP_DB=1 supabase/tests/run-local.sh "$DB_PORT" | grep -E '^(applied|FAILED)'
psql -h 127.0.0.1 -p "$DB_PORT" -U supabase_admin -d postgres -qX -c "alter role authenticator with login password 'postgres'"
docker run -d --name "$REST" --network host \
  -e "PGRST_DB_URI=postgres://authenticator:postgres@127.0.0.1:$DB_PORT/postgres" -e PGRST_DB_SCHEMAS=public \
  -e PGRST_DB_ANON_ROLE=anon -e "PGRST_JWT_SECRET=$JWT_SECRET" -e PGRST_DB_MAX_ROWS=1000 \
  -e PGRST_SERVER_HOST=127.0.0.1 -e "PGRST_SERVER_PORT=$REST_PORT" public.ecr.aws/supabase/postgrest:v13.0.7 >/dev/null
for _ in $(seq 1 60); do curl -sf --noproxy '*' -o /dev/null "http://127.0.0.1:$REST_PORT/" && break; sleep 0.5; done
node .planning/quick/261225-funnel-admin/browser-check.mjs
