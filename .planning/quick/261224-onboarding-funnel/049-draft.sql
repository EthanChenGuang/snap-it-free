-- DRAFT for part A of PLAN.md. Not a migration yet and not applied anywhere. Part A copies it to supabase/migrations/049_onboarding_funnel_and_marketing_consent.sql
-- Aggregate onboarding counters (no person, device, session or time of day) and the marketing consent ledger.
-- Additive only. Both tables are reachable by the service role alone.

-- The checks list every accepted step, so the table stays small whatever a caller sends. Adding a step to the
-- flow needs a new migration for these checks as well as a new flow version.
create table if not exists public.onboarding_funnel_daily (
  day date not null,
  flow_version smallint not null check (flow_version between 1 and 20),
  mode text not null check (mode in ('free', 'paid')),
  from_step text not null,
  to_step text not null,
  runs integer not null check (runs between 1 and 20000),
  primary key (day, flow_version, mode, from_step, to_step),
  constraint onboarding_funnel_forward_known_step check (
    coalesce(
      array_position(array['start', 'hook', 'how', 'weekly', 'map', 'favorites', 'contact', 'trust', 'interests',
        'mobility', 'city', 'preview', 'account', 'alerts', 'paywall'], from_step)
      < array_position(array['start', 'hook', 'how', 'weekly', 'map', 'favorites', 'contact', 'trust', 'interests',
        'mobility', 'city', 'preview', 'account', 'alerts', 'paywall',
        'finished', 'finished_guest', 'paywall_closed', 'checkout', 'already_subscribed'], to_step),
      false)
  ),
  constraint onboarding_funnel_start_is_hook check ((from_step = 'start') = (to_step = 'hook')),
  constraint onboarding_funnel_free_ends check (
    to_step not in ('finished', 'finished_guest') or (mode = 'free' and from_step in ('account', 'alerts'))
  ),
  constraint onboarding_funnel_paid_ends check (
    to_step not in ('paywall_closed', 'checkout', 'already_subscribed') or from_step = 'paywall'
  ),
  constraint onboarding_funnel_paywall_is_paid check (
    mode = 'paid' or (from_step <> 'paywall' and to_step <> 'paywall')
  )
);
alter table public.onboarding_funnel_daily enable row level security;
revoke all on public.onboarding_funnel_daily from public, anon, authenticated, service_role;
grant select on public.onboarding_funnel_daily to service_role;

create or replace function public.record_onboarding_moves(p_flow_version smallint, p_mode text, p_moves jsonb)
returns void
language plpgsql
security definer
set search_path = ''
set lock_timeout = '500ms'
as $$
begin
  if p_moves is null or jsonb_typeof(p_moves) <> 'array' or jsonb_array_length(p_moves) not between 1 and 16 then
    raise exception 'invalid moves' using errcode = '22023';
  end if;
  insert into public.onboarding_funnel_daily as f (day, flow_version, mode, from_step, to_step, runs)
  select (now() at time zone 'Europe/Rome')::date, p_flow_version, p_mode, m.from_step, m.to_step, 1
  from (select distinct e ->> 0 as from_step, e ->> 1 as to_step from jsonb_array_elements(p_moves) as e) as m
  order by m.from_step, m.to_step -- same lock order in every call, so two calls cannot deadlock
  on conflict (day, flow_version, mode, from_step, to_step) do update set runs = f.runs + 1
    where f.runs < 20000; -- daily cap per row: a flood stops counting instead of growing
end;
$$;
revoke all on function public.record_onboarding_moves(smallint, text, jsonb) from public, anon, authenticated;
grant execute on function public.record_onboarding_moves(smallint, text, jsonb) to service_role;

create or replace function public.onboarding_funnel_report(p_from date, p_to date)
returns table (flow_version smallint, mode text, from_step text, to_step text, runs bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select f.flow_version, f.mode, f.from_step, f.to_step, sum(f.runs)::bigint
  from public.onboarding_funnel_daily f
  where f.day between p_from and p_to
  group by 1, 2, 3, 4
  order by 1, 2, 3, 4;
$$;
revoke all on function public.onboarding_funnel_report(date, date) from public, anon, authenticated;
grant execute on function public.onboarding_funnel_report(date, date) to service_role;

create table if not exists public.marketing_consent_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  granted boolean not null,
  text_version text not null check (char_length(text_version) between 1 and 40),
  language text not null check (language in ('zh', 'en', 'it')),
  source text not null check (source in ('onboarding', 'settings', 'unsubscribe')),
  created_at timestamptz not null default now()
);
create index if not exists marketing_consent_events_user_idx on public.marketing_consent_events (user_id, id desc);
alter table public.marketing_consent_events enable row level security;
revoke all on public.marketing_consent_events from public, anon, authenticated, service_role;
grant select on public.marketing_consent_events to service_role;

-- Appends a row only when the choice changes. Withdrawing is never limited; granting is, at 10 a day.
create or replace function public.set_marketing_consent(
  p_user_id uuid, p_granted boolean, p_text_version text, p_language text, p_source text
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current boolean;
begin
  perform pg_advisory_xact_lock(hashtextextended('marketing_consent:' || p_user_id::text, 0));
  select e.granted into v_current from public.marketing_consent_events e
    where e.user_id = p_user_id order by e.id desc limit 1;
  if coalesce(v_current, false) = p_granted then
    return 'unchanged';
  end if;
  if p_granted and (select count(*) from public.marketing_consent_events e
      where e.user_id = p_user_id and e.granted and e.created_at > now() - interval '1 day') >= 10 then
    return 'limited';
  end if;
  insert into public.marketing_consent_events (user_id, granted, text_version, language, source)
  values (p_user_id, p_granted, p_text_version, p_language, p_source);
  return 'recorded';
end;
$$;
revoke all on function public.set_marketing_consent(uuid, boolean, text, text, text) from public, anon, authenticated;
grant execute on function public.set_marketing_consent(uuid, boolean, text, text, text) to service_role;
