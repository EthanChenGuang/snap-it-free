-- Run against a throwaway database after every migration, 051 included. Raises on the first failed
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
\ir ../migrations/051_listings_table_grants.sql

begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'other@example.test');
-- The other user can read every listing, so that only the write rules can stop a write.
insert into public.subscriptions (user_id, stripe_customer_id, stripe_subscription_id, status, current_period_end, last_event_at) values
  ('00000000-0000-0000-0000-0000000000a2', 'cus_o', 'sub_o', 'active', now() + interval '20 days', now());

-- As the table owner, the way the app creates a listing. Ids end in 1 and 2: posts; 3: scraped, with an owner set.
insert into public.listings (id, source, external_id, content_hash, title, photo_url, external_url, lat, lng, city,
  posted_at, expires_at, status, owner_user_id)
select ('20000000-0000-0000-0000-00000000000' || n)::uuid, (case when n = 3 then 'subito' else 'ugc' end)::public.listing_source,
  'g' || n, 'h' || n, 'Item', 'https://img.test/1.jpg', 'https://app.test/1', 45.46, 9.19, 'milano',
  now(), now() + interval '1 day', 'active', '00000000-0000-0000-0000-0000000000a1'
from generate_series(1, 3) n;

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
  return sqlstate;
end $$;

create temp table people (who text, role text, id text) on commit drop;
insert into people values
  ('anon', 'anon', null),
  ('owner', 'authenticated', '00000000-0000-0000-0000-0000000000a1'),
  ('other user', 'authenticated', '00000000-0000-0000-0000-0000000000a2');

-- Refused for everyone, on the table and through the view.
do $$
declare
  p people;
  rel text;
  col text;
  stmt text;
  got text;
begin
  for p in select * from people loop
    foreach rel in array array['public.listings', 'public.listings_public'] loop
      for col in
        select a.attname from pg_attribute a
        where a.attrelid = rel::regclass and a.attnum > 0 and not a.attisdropped
          and not (rel = 'public.listings' and p.role = 'authenticated' and a.attname in ('status', 'reserved_at'))
      loop
        stmt := format('update %s set %I = %I where id = %L', rel, col, col, '20000000-0000-0000-0000-000000000001');
        got := pg_temp.try_as(p.role, p.id, stmt);
        assert got = '42501', format('%s: %s -> %s', p.who, stmt, got);
      end loop;
      foreach stmt in array array[
        format('insert into %s (id, source, title, photo_url, external_url) values (gen_random_uuid(), ''ugc'', ''x'', ''x'', ''x'')', rel),
        format('delete from %s where id = %L', rel, '20000000-0000-0000-0000-000000000001')
      ] loop
        got := pg_temp.try_as(p.role, p.id, stmt);
        assert got = '42501', format('%s: %s -> %s', p.who, stmt, got);
      end loop;
    end loop;
    got := pg_temp.try_as(p.role, p.id, 'truncate public.listings cascade');
    assert got = '42501', format('%s: truncate -> %s', p.who, got);
    raise notice 'PASS %: every other write is refused, on the table and through the view', p.who;
  end loop;
end $$;

-- What the app does with a user session.
do $$
declare
  reserve constant text := 'update public.listings set status = ''claimed'', reserved_at = now() where id = %L returning status';
  deliver constant text := 'update public.listings set status = ''expired'' where id = %L returning status';
  a constant text := '20000000-0000-0000-0000-000000000001';
  b constant text := '20000000-0000-0000-0000-000000000002';
  scraped constant text := '20000000-0000-0000-0000-000000000003';
  usr constant text := '00000000-0000-0000-0000-0000000000a1';
  other constant text := '00000000-0000-0000-0000-0000000000a2';
begin
  assert pg_temp.try_as('authenticated', other, format(reserve, a)) = '0', 'another user cannot reserve it';
  assert pg_temp.try_as('authenticated', other, format(deliver, a)) = '0', 'another user cannot mark it as delivered';
  assert pg_temp.try_as('authenticated', usr, format(deliver, scraped)) = '0', 'only posts can be updated';
  assert pg_temp.try_as('authenticated', usr, format(reserve, a)) = '1', 'the owner reserves a post';
  assert pg_temp.try_as('authenticated', usr, format(deliver, a)) = '1', 'the owner marks a reserved post as delivered';
  assert pg_temp.try_as('authenticated', usr, format(deliver, b)) = '1', 'the owner marks an active post as delivered';
  assert pg_temp.try_as('authenticated', usr, 'select id from public.listings where source = ''ugc''') = '2', 'the owner reads their posts';
  assert pg_temp.try_as('authenticated', other,
    format('insert into public.listing_reports (listing_id, reporter_user_id, reason) values (%L, %L, ''spam'')', scraped, other)) = '1',
    'another user reports a listing';
  assert (select report_count = 1 from public.listings where id = scraped::uuid), 'the report is counted';
  raise notice 'PASS reserve, deliver, read and report still work';
end $$;

-- Scraper, admin tools and account deletion.
do $$
begin
  assert pg_temp.try_as('service_role', null, 'insert into public.listings (source, external_id, content_hash, title, photo_url,
    external_url, posted_at, expires_at) values (''subito'', ''s1'', ''s1'', ''x'', ''x'', ''x'', now(), now())') = '1', 'service role inserts';
  assert pg_temp.try_as('service_role', null, 'update public.listings set title = ''y'' where external_id = ''s1''') = '1', 'service role updates';
  assert pg_temp.try_as('service_role', null, 'delete from public.listings where external_id = ''s1''') = '1', 'service role deletes';
  assert pg_temp.try_as('service_role', null, 'select public.delete_account_data(''00000000-0000-0000-0000-0000000000a1'')') = '1', 'account deletion runs';
  assert not exists (select 1 from public.listings where owner_user_id = '00000000-0000-0000-0000-0000000000a1'), 'and removes the listings';
  raise notice 'PASS the service role still writes';
end $$;

do $$ begin raise notice 'CHECKS PASSED (051)'; end $$;
rollback;
