#!/usr/bin/env bash
# Tests round-own-posts.sql on a throwaway local database with every migration. Needs Docker. Never point it elsewhere.
set -euo pipefail
cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
PORT="${1:-55443}"; SQL=.planning/quick/261225-privacy-fixes/round-own-posts.sql
trap 'docker rm -f "snapit-migration-check-$PORT" >/dev/null 2>&1 || true' EXIT
KEEP_DB=1 supabase/tests/run-local.sh "$PORT" | grep -E "^applied"
export PGPASSWORD=postgres; unset PGHOSTADDR PGSERVICE
DB=(psql -h 127.0.0.1 -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q -X -At)
step() { awk -v n="$1" '/^-- STEP /{on=($3==n".")} on' "$SQL"; }
is() { [ "$2" = "$3" ] && echo "PASS $1" || { echo "FAIL $1: got '$2', want '$3'"; exit 1; }; }

"${DB[@]}" <<'SQL'
delete from public.listings;
insert into auth.users (id) select ('aaaaaaaa-aaaa-4aaa-8aaa-00000000000' || n)::uuid from generate_series(1, 9) n on conflict do nothing;
insert into public.listings (source, external_id, title, photo_url, external_url, lat, lng, geom, zone, city, region, status, posted_at, expires_at, content_hash, owner_user_id, reserved_at)
select v.source::public.listing_source, v.name, v.name, 'p', '/x', v.lat, v.lng, extensions.st_setsrid(extensions.st_makepoint(v.lng, v.lat), 4326)::extensions.geography,
  v.zone::public.venice_zone, v.city, 'veneto', v.status::public.listing_status, now() - interval '3 days', now() + interval '4 days', encode(sha256(convert_to(v.name || '|p|' || v.lat || '|' || v.lng, 'UTF8')), 'hex'),
  case when v.source = 'ugc' then ('aaaaaaaa-aaaa-4aaa-8aaa-00000000000' || v.n)::uuid end, case when v.status = 'claimed' then now() end
from (values
  (1, 'ugc', 'active',  45.4387654, 12.3354321, null, 'venezia', 'active'),
  (2, 'ugc', 'claimed', 45.4387654, 12.3354321, null, 'venezia', 'claimed'),
  (3, 'ugc', 'ended',   45.4412345, 12.3298765, null, 'venezia', 'expired'),
  (4, 'ugc', 'hidden',  45.4412345, 12.3298765, 'centro_storico', 'venezia', 'hidden'),
  (5, 'ugc', 'rounded', 45.439, 12.335, null, 'venezia', 'active'),
  (6, 'ugc', 'below',   44.9997, 12.3354321, null, 'venezia', 'active'),
  (7, 'ugc', 'east',    45.4387654, 12.6004, null, 'venezia', 'active'),
  (8, 'ugc', 'nocity',  45.4387654, 12.3354321, null, null, 'active'),
  (0, 'subito', 'other', 45.4387654, 12.3354321, null, 'venezia', 'active')
) as v (n, source, name, lat, lng, zone, city, status);
create table public.before_test as select * from public.listings;
SQL
events() { "${DB[@]}" -c "select count(*), max(created_at) from public.listing_events"; }
point() { "${DB[@]}" -c "select lat || ',' || lng from public.listings where title = '$1'"; }
rest() { "${DB[@]}" -c "select count(*) from public.listings l join public.before_test b using (id) where to_jsonb(l) - 'lat' - 'lng' - 'geom' - 'content_hash' is distinct from to_jsonb(b) - 'lat' - 'lng' - 'geom' - 'content_hash'"; }
hashes() { "${DB[@]}" -c "select string_agg(l.title, ',' order by l.title) from public.listings l join public.before_test b using (id) where l.content_hash $1 b.content_hash"; }
E=$(events)
is "step 1 counts own posts" "$(step 1 | "${DB[@]}")" "8|7"
is "step 2 refuses to run without the number" "$(step 2 | "${DB[@]}" 2>&1 | grep -c 'Put the number')" 1
is "a wrong number changes nothing" "$(step 2 | sed 's/:= -1;/:= 6;/' | "${DB[@]}" 2>&1 | grep -c 'Expected 6 rows, found 7'; point active)" $'1\n45.4387654,12.3354321'
is "the right number changes 7" "$(step 2 | sed 's/:= -1;/:= 7;/' | "${DB[@]}" 2>&1 | grep -c 'Rounded 7 posts')" 1
is "step 3 finds nothing left" "$(step 3 | "${DB[@]}")" "0|0"
for row in active claimed nocity rounded; do is "$row is rounded" "$(point $row)" "45.439,12.335"; done
is "ended is rounded" "$(point ended)" "45.441,12.33"
is "hidden is rounded" "$(point hidden)" "45.441,12.33"
is "a post just outside its city stays outside" "$(point below) $(point east)" "44.999,12.335 45.439,12.601"
is "the listing of another site is untouched" "$(point other)" "45.4387654,12.3354321"
is "the value made from the exact point is replaced in the changed posts" "$(hashes '<>')" "active,below,claimed,east,ended,hidden,nocity"
is "and kept in all others" "$(hashes '=')" "other,rounded"
is "the new value is made from the id alone" "$("${DB[@]}" -c "select count(*) from public.listings l join public.before_test b using (id) where l.content_hash <> b.content_hash and l.content_hash <> encode(sha256(convert_to(l.id::text, 'UTF8')), 'hex')")" 0
is "no other column changed: city, zone, status, times" "$(rest)" 0
is "no event was created" "$(events)" "$E"
is "a second run changes nothing" "$(step 2 | sed 's/:= -1;/:= 0;/' | "${DB[@]}" 2>&1 | grep -c 'Rounded 0 posts')" 1
