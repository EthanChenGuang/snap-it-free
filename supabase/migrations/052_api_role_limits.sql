-- What the API roles may do in general, and the app's two usage limits, enforced in the database.
-- Safe to run again. Apply after 051. The app works with or without it; the app version that comes with this file
-- shows its usual message when one of the limits is reached here.
--
-- 1. At most 5 new conversations an hour per buyer (lib/messages/conversation-actions.ts) and 5 enabled alerts per
--    user (lib/alerts/limit.ts). A lock per user makes parallel requests wait for each other.
-- 2. Admin summaries: service role only. The two helper functions: signed-in users, not anon.
-- 3. Tables: anon reads listings_public and nothing else. Neither role has truncate, references or trigger.
--    Tables that belong to another role are left alone.
-- 4. Photos in ugc-photos: signed-in users list their own folder. Public photo links do not pass through this rule,
--    uploads go to the own folder, and account deletion uses the service role.
--
-- Rollback, parts 1 to 3:
--   drop trigger if exists conversation_rate_limit on public.conversations;
--   drop trigger if exists alert_limit on public.alerts;
--   drop function if exists public.enforce_conversation_rate_limit();
--   drop function if exists public.enforce_alert_limit();
--   grant execute on function public.get_translation_cost_summary() to authenticated;
-- Part 4, only if it was applied:
--   drop policy if exists "ugc_photos_select_own" on storage.objects;
--   create policy "ugc_photos_select_public" on storage.objects for select to public using (bucket_id = 'ugc-photos');

begin;

set local lock_timeout = '3s';

-- 1. Limits -------------------------------------------------------------------------------------------------------

create or replace function public.enforce_conversation_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.created_at := now();
  -- Someone else's name: the insert policy refuses it, and the answer must not depend on that person's usage.
  if auth.uid() is not null and new.buyer_user_id is distinct from auth.uid() then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('conversations:' || new.buyer_user_id::text, 0));
  if (select count(*) from public.conversations c
      where c.buyer_user_id = new.buyer_user_id and c.created_at >= now() - interval '1 hour') >= 5 then
    raise exception 'Rate limit exceeded: max 5 conversations per hour';
  end if;
  return new;
end;
$$;

create or replace function public.enforce_alert_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not new.enabled then
    return new;
  end if;
  -- Editing an alert that already counts is always allowed.
  if tg_op = 'UPDATE' then
    if old.enabled and new.user_id = old.user_id then
      return new;
    end if;
  end if;
  if auth.uid() is not null and new.user_id is distinct from auth.uid() then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('alerts:' || new.user_id::text, 0));
  if (select count(*) from public.alerts a
      where a.user_id = new.user_id and a.enabled and a.id <> new.id) >= 5 then
    raise exception 'Alert limit reached: max 5 enabled alerts';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_conversation_rate_limit() from public, anon, authenticated;
revoke all on function public.enforce_alert_limit() from public, anon, authenticated;

drop trigger if exists conversation_rate_limit on public.conversations;
create trigger conversation_rate_limit
  before insert on public.conversations
  for each row execute function public.enforce_conversation_rate_limit();

drop trigger if exists alert_limit on public.alerts;
create trigger alert_limit
  before insert or update on public.alerts
  for each row execute function public.enforce_alert_limit();

-- 2. Functions ----------------------------------------------------------------------------------------------------

revoke all on function public.get_quota_usage_snapshot() from public, anon, authenticated;
grant execute on function public.get_quota_usage_snapshot() to service_role;
revoke all on function public.get_translation_cost_summary() from public, anon, authenticated;
grant execute on function public.get_translation_cost_summary() to service_role;

revoke all on function public.listing_has_other_buyer_conversation(uuid, uuid) from public, anon;
grant execute on function public.listing_has_other_buyer_conversation(uuid, uuid) to authenticated, service_role;
-- The operator policies call this one as the signed-in user.
revoke all on function public.is_operator() from public, anon;
grant execute on function public.is_operator() to authenticated, service_role;

-- 3. Tables and views ---------------------------------------------------------------------------------------------

-- Table by table, because "on all tables" stops at the first one that this role has no right on.
do $$
declare t regclass;
begin
  for t in select c.oid::regclass from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p','v','m','f')
      and pg_has_role(current_user, c.relowner, 'USAGE')
  loop
    execute format('revoke all on %s from public, anon', t);
    execute format('revoke truncate, references, trigger on %s from authenticated', t);
  end loop;
end $$;
grant select on public.listings_public to anon;

commit;

-- 4. Photos -------------------------------------------------------------------------------------------------------
-- A transaction of its own: if the project refuses changes to storage.objects, everything above stays.

begin;

set local lock_timeout = '3s';

drop policy if exists "ugc_photos_select_public" on storage.objects;
drop policy if exists "ugc_photos_select_own" on storage.objects;
create policy "ugc_photos_select_own"
  on storage.objects for select to authenticated
  using (bucket_id = 'ugc-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

commit;
