-- Run against a throwaway database after every migration, 052 included. Raises on the first failed
-- expectation; prints CHECKS PASSED otherwise. Rolls back its data.
\set ON_ERROR_STOP on

-- Refuses anything but a local, empty database, before the first write.
select set_config('check.host', :'HOST', false) \g /dev/null
do $$
begin
  if current_setting('check.host') not in ('127.0.0.1', '::1', 'localhost')
     and current_setting('check.host') not like '/%' then
    raise exception 'This check runs on a local database only';
  end if;
  if exists (select 1 from auth.users) or exists (select 1 from public.listings) then
    raise exception 'This check runs on an empty throwaway database only';
  end if;
end $$;

-- Safe to run again.
\ir ../migrations/052_api_role_limits.sql

begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'a@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'b@example.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'operator@example.test'),
  ('00000000-0000-0000-0000-0000000000a4', 'seller@example.test');
-- Since 048 a buyer needs a subscription to read the listing that a conversation is about.
insert into public.subscriptions (user_id, stripe_customer_id, stripe_subscription_id, status, current_period_end, last_event_at)
select ('00000000-0000-0000-0000-0000000000a' || n)::uuid, 'cus_' || n, 'sub_' || n, 'active', now() + interval '20 days', now()
from generate_series(1, 2) n;
insert into public.operator_allowlist (email) values ('operator@example.test');
-- The post limit does not matter here: ten posts by the seller, with older dates.
insert into public.listings (id, source, external_id, content_hash, title, photo_url, external_url, lat, lng, city,
  posted_at, expires_at, status, owner_user_id)
select ('20000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'ugc', 'c' || n, 'c' || n, 'Item', 'x', 'x',
  45.46, 9.19, 'milano', now() - interval '2 days', now() + interval '1 day', 'active', '00000000-0000-0000-0000-0000000000a4'
from generate_series(1, 10) n;

-- Runs one statement as a role and user. Returns the number of rows, or the error code; 42501 is "permission denied".
create function pg_temp.try_as(p_role text, p_user text, p_sql text) returns text
language plpgsql as $$
declare
  n bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', p_role)::text, true);
  perform set_config('request.jwt.claim.sub', coalesce(p_user, ''), true);
  perform set_config('role', p_role, true);
  execute p_sql;
  get diagnostics n = row_count;
  perform set_config('role', 'postgres', true);
  return n::text;
exception when others then
  return case when sqlstate = 'P0001' then sqlerrm else sqlstate end;
end $$;

-- 4. Photos
do $$
declare
  a constant text := '00000000-0000-0000-0000-0000000000a1';
  b constant text := '00000000-0000-0000-0000-0000000000a2';
  put constant text := 'insert into storage.objects (bucket_id, name) values (''ugc-photos'', %L) returning id';
begin
  assert pg_temp.try_as('authenticated', a, format(put, a || '/1.jpg')) = '1', 'a user uploads to their own folder';
  assert pg_temp.try_as('authenticated', b, format(put, b || '/1.jpg')) = '1', 'so does another';
  assert pg_temp.try_as('authenticated', a, format(put, b || '/2.jpg')) = '42501', 'not to the folder of someone else';
  assert pg_temp.try_as('anon', null, format(put, 'x/1.jpg')) = '42501', 'anon does not upload';
  assert pg_temp.try_as('authenticated', a, 'select 1 from storage.objects') = '1', 'a user lists only their own folder';
  assert pg_temp.try_as('anon', null, 'select 1 from storage.objects') = '0', 'anon lists nothing';
  assert (select public from storage.buckets where id = 'ugc-photos'), 'the bucket stays public, so photo links work';
  assert pg_temp.try_as('service_role', null, 'select 1 from storage.objects') = '2', 'account deletion can list';
  assert pg_temp.try_as('service_role', null, format('delete from storage.objects where name like %L', b || '/%')) = '1', 'and remove';
  raise notice 'PASS photos';
end $$;

-- 1. Conversations
do $$
declare
  a constant text := '00000000-0000-0000-0000-0000000000a1';
  b constant text := '00000000-0000-0000-0000-0000000000a2';
  start_it constant text := 'insert into public.conversations (listing_id, buyer_user_id, seller_user_id, created_at)
    values (''20000000-0000-0000-0000-0000000000%s'', %L, ''00000000-0000-0000-0000-0000000000a4'', ''2020-01-01'')';
  refused constant text := 'Rate limit exceeded: max 5 conversations per hour';
  got text;
begin
  for n in 1..5 loop
    got := pg_temp.try_as('authenticated', a, format(start_it, lpad(n::text, 2, '0'), a));
    assert got = '1', format('conversation %s of 5 -> %s', n, got);
  end loop;
  assert not exists (select 1 from public.conversations where created_at <> now()), 'the server sets created_at';
  assert pg_temp.try_as('authenticated', a, format(start_it, '06', a)) = refused, 'not a sixth';
  assert pg_temp.try_as('postgres', null, format(start_it, '06', a)) = refused, 'nor over the direct connection';
  assert pg_temp.try_as('authenticated', b, format(start_it, '06', a)) = '42501', 'nobody learns the usage of someone else';
  assert pg_temp.try_as('authenticated', b, format(start_it, '06', b)) = '1', 'another buyer is not affected';
  alter table public.conversations disable trigger conversation_rate_limit;
  update public.conversations set created_at = now() - interval '61 minutes' where listing_id = '20000000-0000-0000-0000-000000000001';
  alter table public.conversations enable trigger conversation_rate_limit;
  assert pg_temp.try_as('authenticated', a, format(start_it, '07', a)) = '1', 'an older one no longer counts';
  assert pg_temp.try_as('authenticated', a, format(start_it, '08', a)) = refused, 'but the limit still holds';
  assert pg_temp.try_as('authenticated', a, 'update public.conversations set created_at = ''2020-01-01''') = '0', 'and the date cannot be edited';
  raise notice 'PASS conversations';
end $$;

-- 1. Alerts
do $$
declare
  a constant text := '00000000-0000-0000-0000-0000000000a1';
  b constant text := '00000000-0000-0000-0000-0000000000a2';
  add_it constant text := 'insert into public.alerts (user_id, keyword, enabled) select %L, ''k'' || n, %L from generate_series(1, %s) n';
  refused constant text := 'Alert limit reached: max 5 enabled alerts';
begin
  assert pg_temp.try_as('authenticated', a, format(add_it, a, true, 6)) = refused, 'not six at once';
  assert pg_temp.try_as('authenticated', a, format(add_it, a, true, 5)) = '5', 'five';
  assert pg_temp.try_as('authenticated', a, format(add_it, a, true, 1)) = refused, 'not a sixth';
  assert pg_temp.try_as('authenticated', a, format(add_it, a, false, 2)) = '2', 'disabled ones do not count';
  assert pg_temp.try_as('authenticated', a, 'update public.alerts set enabled = true where not enabled') = refused, 'nor by enabling';
  assert pg_temp.try_as('authenticated', a, 'update public.alerts set keyword = ''new'', enabled = true where enabled') = '5', 'editing works at the limit';
  assert pg_temp.try_as('authenticated', a, 'update public.alerts set enabled = false where id = (select id from public.alerts where enabled limit 1)') = '1', 'disabling works';
  assert pg_temp.try_as('authenticated', a, 'update public.alerts set enabled = true where not enabled') = refused, 'three at once with one place left';
  assert pg_temp.try_as('authenticated', a, 'update public.alerts set enabled = true where id = (select id from public.alerts where not enabled limit 1)') = '1', 'one fits';
  assert pg_temp.try_as('authenticated', b, format(add_it, a, true, 1)) = '42501', 'nobody learns the usage of someone else';
  assert pg_temp.try_as('authenticated', b, format(add_it, b, true, 1)) = '1', 'another user is not affected';
  assert pg_temp.try_as('authenticated', a, 'delete from public.alerts') = '7', 'deleting works';
  raise notice 'PASS alerts';
end $$;

-- 2. Functions
do $$
declare
  a constant text := '00000000-0000-0000-0000-0000000000a1';
  op constant text := '00000000-0000-0000-0000-0000000000a3';
  f text;
begin
  foreach f in array array['get_quota_usage_snapshot()', 'get_translation_cost_summary()'] loop
    assert pg_temp.try_as('anon', null, 'select public.' || f) = '42501', f || ': not anon';
    assert pg_temp.try_as('authenticated', op, 'select public.' || f) = '42501', f || ': not signed-in users';
    assert pg_temp.try_as('service_role', null, 'select public.' || f) = '1', f || ': service role';
  end loop;
  foreach f in array array['is_operator()', 'listing_has_other_buyer_conversation(gen_random_uuid(), gen_random_uuid())'] loop
    assert pg_temp.try_as('anon', null, 'select public.' || f) = '42501', f || ': not anon';
    assert pg_temp.try_as('authenticated', a, 'select public.' || f) = '1', f || ': signed-in users';
  end loop;
  foreach f in array array['enforce_conversation_rate_limit()', 'enforce_alert_limit()'] loop
    assert not has_function_privilege('anon', 'public.' || f, 'execute')
      and not has_function_privilege('authenticated', 'public.' || f, 'execute'), f || ': only as a trigger';
  end loop;
  assert pg_temp.try_as('authenticated', op, 'select 1 from public.scraper_global_config') = '1', 'operator policies still work';
  assert pg_temp.try_as('authenticated', a, 'select 1 from public.scraper_global_config') = '0', 'and still keep others out';
  raise notice 'PASS functions';
end $$;

-- 3. Tables and views
do $$
declare
  r record;
begin
  for r in select c.oid, c.relname from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
      and pg_has_role(current_user, c.relowner, 'USAGE')
  loop
    assert not has_table_privilege('anon', r.oid, 'insert, update, delete, truncate, references, trigger')
      and not has_any_column_privilege('anon', r.oid, 'insert, update, references'), r.relname || ': anon writes nothing';
    assert has_any_column_privilege('anon', r.oid, 'select') = (r.relname = 'listings_public'), r.relname || ': anon reads only listings_public';
    assert not has_table_privilege('authenticated', r.oid, 'truncate, references, trigger'), r.relname || ': no table-level rights';
  end loop;
  assert pg_temp.try_as('anon', null, 'select id from public.listings_public limit 1') in ('0', '1'), 'anon can query the feed';
  if to_regprocedure('public.listings_paywall_teaser(text, timestamptz, integer)') is not null then -- since 048
    assert pg_temp.try_as('anon', null, 'select * from public.listings_paywall_teaser()') = '1', 'and the teaser';
  end if;
  assert pg_temp.try_as('authenticated', '00000000-0000-0000-0000-0000000000a1',
    'insert into public.user_favorites (user_id, listing_id) values (''00000000-0000-0000-0000-0000000000a1'', ''20000000-0000-0000-0000-000000000001'')') = '1',
    'signed-in users keep their own data';
  raise notice 'PASS tables';
end $$;

do $$ begin raise notice 'CHECKS PASSED (052)'; end $$;
rollback;
