#!/usr/bin/env bash
# Usage: check.sh --on DIR --off DIR --withdraw DIR --paid DIR [--base DIR] [--shots DIR]
# The marketing choice in Chromium against production builds and a throwaway local Postgres, with and without 049.
# Local only. Needs docker, psql, and builds made with NEXT_PUBLIC_ONBOARDING_ENABLED=true,
# NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54399, NEXT_PUBLIC_SUPABASE_ANON_KEY=placeholder:
#   on    NEXT_PUBLIC_MARKETING_CHOICE_ENABLED=true and MARKETING_CONSENT_IS_DRAFT set to false in that copy only
#   paid  like on, with NEXT_PUBLIC_PAYWALL_ENABLED=true    withdraw  NEXT_PUBLIC_MARKETING_CHOICE_ENABLED=withdraw
#   off   this branch without the flag        base   the commit before, to compare pixels
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
cd "$(git -C "$HERE" rev-parse --show-toplevel)"
DB=55441 REST=55541
export LOCAL_JWT_SECRET="$(openssl rand -hex 32)" PGPASSWORD=postgres
[ "${REUSE_DB:-}" = 1 ] || KEEP_DB=1 supabase/tests/run-local.sh "$DB" | grep -E '^(applied|FAILED)'
trap 'docker rm -f snapit-marketing-rest >/dev/null 2>&1; [ "${REUSE_DB:-}" = 1 ] || docker rm -f "snapit-migration-check-$DB" >/dev/null 2>&1' EXIT
psql -h 127.0.0.1 -p "$DB" -U supabase_admin -d postgres -qX -c "alter role authenticator with login password 'postgres'"
psql -h 127.0.0.1 -p "$DB" -U postgres -d postgres -qX -c "set client_min_messages = error" -f supabase/migrations/049_onboarding_funnel_and_marketing_consent.sql
docker rm -f snapit-marketing-rest >/dev/null 2>&1 || true
docker run -d --name snapit-marketing-rest --network host \
  -e "PGRST_DB_URI=postgres://authenticator:postgres@127.0.0.1:$DB/postgres" -e PGRST_DB_SCHEMAS=public \
  -e PGRST_DB_ANON_ROLE=anon -e "PGRST_JWT_SECRET=$LOCAL_JWT_SECRET" \
  -e PGRST_SERVER_HOST=127.0.0.1 -e "PGRST_SERVER_PORT=$REST" public.ecr.aws/supabase/postgrest:v13.0.7 >/dev/null
for _ in $(seq 1 60); do curl -sf --noproxy '*' -o /dev/null "http://127.0.0.1:$REST/" && break; sleep 0.5; done
node "$HERE/check.mjs" --rest "$REST" --db "$DB" "$@"
