#!/usr/bin/env bash
# Usage: .planning/quick/261224-funnel-logic/db-gate.sh [PORT]
# Runs the real report and consent code against a throwaway Postgres with every migration behind a local
# PostgREST, before and after migration 049. Local only. Needs docker, psql and `npm ci`.
set -euo pipefail
cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
PORT="${1:-55442}"
export DB_PORT="$PORT" REST_PORT="$((PORT + 100))" JWT_SECRET="$(openssl rand -hex 32)" PGPASSWORD=postgres PGHOSTADDR=127.0.0.1
REST="snapit-funnel-logic-rest-$PORT"
trap 'docker rm -f "snapit-migration-check-$PORT" "$REST" >/dev/null 2>&1 || true' EXIT
KEEP_DB=1 supabase/tests/run-local.sh "$PORT" | grep -E '^(applied|CHECKS PASSED 049|FAILED)'
psql -h 127.0.0.1 -p "$PORT" -U supabase_admin -d postgres -qX -c "alter role authenticator with login password 'postgres'"
# 500 rows at most per answer, half of what the code asks for.
docker run -d --name "$REST" --network host \
  -e "PGRST_DB_URI=postgres://authenticator:postgres@127.0.0.1:$PORT/postgres" -e PGRST_DB_SCHEMAS=public \
  -e PGRST_DB_ANON_ROLE=anon -e "PGRST_JWT_SECRET=$JWT_SECRET" -e PGRST_DB_MAX_ROWS=500 \
  -e PGRST_SERVER_HOST=127.0.0.1 -e "PGRST_SERVER_PORT=$REST_PORT" public.ecr.aws/supabase/postgrest:v13.0.7 >/dev/null
for _ in $(seq 1 60); do curl -sf --noproxy '*' -o /dev/null "http://127.0.0.1:$REST_PORT/" && break; sleep 0.5; done
npx vitest run --config ".planning/quick/261224-funnel-logic/db-gate.config.mts"
