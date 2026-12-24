-- Checks 049_onboarding_funnel_and_marketing_consent.sql. 
-- DESTROYS DATA: drops both tables, with every consent record in them, and creates them again empty.
-- Only for the throwaway container of supabase/tests/run-local.sh. It refuses any other database: the host must be
-- 127.0.0.1 and the database must carry the marker that script sets, so a tunnel to a real project does not pass.
\set ON_ERROR_STOP on
\set throwaway false
select :'HOST' = '127.0.0.1' and coalesce(current_setting('snapit.throwaway', true), '') = 'yes' as throwaway \gset
\if :throwaway
\else
do $$ begin raise exception 'REFUSED: this check destroys data and this is not the throwaway database of run-local.sh'; end $$;
\quit
\endif
begin;
set local client_min_messages = warning;
-- Guards that no call below would notice if they went missing.
do $$ declare t regclass; r text; p text; f regprocedure; begin
 foreach t in array array['public.onboarding_funnel_daily','public.marketing_consent_events']::regclass[] loop
  assert (select relrowsecurity from pg_class where oid=t),'row level security on '||t;
  assert not exists(select 1 from pg_policy where polrelid=t),'no policies on '||t;
 end loop;
 foreach f in array array['public.record_onboarding_moves(smallint,text,jsonb)','public.set_marketing_consent(uuid,boolean,text,text,text)']::regprocedure[] loop
  assert (select 'search_path=""'=any(proconfig) from pg_proc where oid=f),'empty search_path on '||f;
 end loop;
 assert (select 'lock_timeout=500ms'=any(proconfig) from pg_proc where oid='public.record_onboarding_moves(smallint,text,jsonb)'::regprocedure),'lock_timeout';
 foreach r in array array['anon','authenticated','service_role'] loop
  foreach p in array array['USAGE','SELECT','UPDATE'] loop
   assert not has_sequence_privilege(r,'public.marketing_consent_events_id_seq',p),'sequence '||r||' '||p;
  end loop;
 end loop;
end $$;
-- Daily cap: a full row stays at the cap and the call still succeeds.
insert into public.onboarding_funnel_daily values ((now() at time zone 'Europe/Rome')::date,2,'free','hook','how',20000);
do $$ begin perform public.record_onboarding_moves(2::smallint,'free','[["hook","how"]]');
 assert (select runs from public.onboarding_funnel_daily where flow_version=2)=20000,'cap'; end $$;
delete from public.onboarding_funnel_daily where flow_version=2;
insert into auth.users(id,email) values ('00000000-0000-0000-0000-0000000000a1','a@example.test');
set local role service_role;
do $$ declare u uuid:='00000000-0000-0000-0000-0000000000a1'; i int; begin
 perform public.record_onboarding_moves(1::smallint,'free','[["start","hook"],["hook","how"]]');
 perform public.record_onboarding_moves(1::smallint,'free','[["start","hook"],["start","hook"]]');
 assert (select runs from public.onboarding_funnel_daily where to_step='hook')=2,'hook 2';
 begin perform public.record_onboarding_moves(1::smallint,'free','[]'); raise exception 'bad'; exception when invalid_parameter_value then null; end;
 begin perform public.record_onboarding_moves(1::smallint,'free',(select jsonb_agg('["start","hook"]'::jsonb) from generate_series(1,17)));
  raise exception 'accepted 17 moves'; exception when invalid_parameter_value then null; end;
 begin perform public.record_onboarding_moves(1::smallint,'free','[["Start 1","x"]]'); raise exception 'bad'; exception when check_violation then null; end;
 -- One bad move refuses the whole call: free paywall, backwards, start past hook, unknown end, wrong mode end, unknown mode or version.
 declare c text[]; before bigint := (select sum(runs) from public.onboarding_funnel_daily); begin
  foreach c slice 1 in array array[['1','free','account','paywall'],['1','paid','how','hook'],['1','free','start','how'],['1','free','hook','nowhere'],
    ['1','paid','paywall','finished'],['1','free','account','paywall_closed'],['1','paid','alerts','checkout'],['1','other','hook','how'],['99','free','hook','how']] loop
   begin perform public.record_onboarding_moves(c[1]::smallint,c[2],jsonb_build_array(jsonb_build_array('start','hook'),jsonb_build_array(c[3],c[4])));
    raise exception 'accepted %',c; exception when check_violation then null; end;
  end loop;
  assert (select sum(runs) from public.onboarding_funnel_daily)=before,'refused calls write nothing';
 end;
 perform public.record_onboarding_moves(1::smallint,'paid','[["start","hook"],["hook","preview"],["preview","paywall"],["paywall","paywall_closed"]]');
 assert (select count(*) from public.onboarding_funnel_daily where mode='paid')=4,'paid run';
 assert public.set_marketing_consent(u,false,'v1','it','settings')='unchanged';
 -- Two choices of one person cannot overlap: the call holds a lock until its transaction ends.
 assert exists(select 1 from pg_locks where locktype='advisory' and pid=pg_backend_pid() and granted),'advisory lock';
 begin perform public.set_marketing_consent(u,true,'v1','fr','settings'); raise exception 'accepted language fr'; exception when check_violation then null; end;
 assert public.set_marketing_consent(u,true,'v1','it','onboarding')='recorded';
 assert public.set_marketing_consent(u,true,'v1','it','settings')='unchanged';
 assert public.set_marketing_consent(u,false,'v1','it','settings')='recorded';
 for i in 1..9 loop perform public.set_marketing_consent(u,true,'v1','it','settings'); perform public.set_marketing_consent(u,false,'v1','it','settings'); end loop;
 assert public.set_marketing_consent(u,true,'v1','it','settings')='limited';
 assert (select count(*) from public.marketing_consent_events)=20;
 begin insert into public.marketing_consent_events(user_id,granted,text_version,language,source) values(u,true,'v','it','settings'); raise exception 'bad'; exception when insufficient_privilege then null; end;
 begin insert into public.onboarding_funnel_daily values(current_date,1,'free','start','hook',1); raise exception 'bad'; exception when insufficient_privilege then null; end;
 -- The service role cannot change or remove what is recorded.
 declare q text; begin
  foreach q in array array['update public.onboarding_funnel_daily set runs=1','delete from public.onboarding_funnel_daily','truncate public.onboarding_funnel_daily',
    'update public.marketing_consent_events set granted=true','delete from public.marketing_consent_events','truncate public.marketing_consent_events'] loop
   begin execute q; raise exception 'allowed %',q; exception when insufficient_privilege then null; end;
  end loop;
 end;
end $$;
reset role;
-- Withdrawing still works once the daily limit on granting is reached.
insert into public.marketing_consent_events(user_id,granted,text_version,language,source) values ('00000000-0000-0000-0000-0000000000a1',true,'v1','it','settings');
set local role service_role;
do $$ begin
 assert public.set_marketing_consent('00000000-0000-0000-0000-0000000000a1',false,'v1','it','unsubscribe')='recorded','withdraw past the limit';
 assert public.set_marketing_consent('00000000-0000-0000-0000-0000000000a1',true,'v1','it','settings')='limited','still limited';
end $$;
reset role;
do $$ declare r text; q text; begin foreach r in array array['anon','authenticated'] loop
 foreach q in array array['select 1 from public.onboarding_funnel_daily','select 1 from public.marketing_consent_events',
  'select public.record_onboarding_moves(1::smallint,''free'',''[["start","hook"]]'')',
  'select public.set_marketing_consent(''00000000-0000-0000-0000-0000000000a1'',true,''v'',''it'',''settings'')'] loop
  execute 'set local role '||r;
  begin execute q; raise exception 'allowed % %',r,q; exception when insufficient_privilege then null; end;
  execute 'reset role'; end loop; end loop; end $$;
delete from auth.users where id='00000000-0000-0000-0000-0000000000a1';
do $$ begin assert (select count(*) from public.marketing_consent_events)=0,'cascade'; end $$;
-- Columns are pinned: any new one could identify a person and reopens the consent question.
do $$ begin assert (select array_agg(column_name::text order by ordinal_position) from information_schema.columns
  where table_schema='public' and table_name='onboarding_funnel_daily')=array['day','flow_version','mode','from_step','to_step','runs'],'columns'; end $$;
rollback;

-- Applying it while sign-ins hold auth.users: gives up after 3 s, leaves nothing behind, and works when repeated.
set client_min_messages = warning;
drop table public.onboarding_funnel_daily, public.marketing_consent_events;
drop function public.record_onboarding_moves(smallint,text,jsonb), public.set_marketing_consent(uuid,boolean,text,text,text);
\setenv PGHOST :HOST
\setenv PGPORT :PORT
\setenv PGUSER :USER
\setenv PGDATABASE :DBNAME
begin;
lock table auth.users in row exclusive mode;
\set applied `timeout 20 psql -X -q -v ON_ERROR_STOP=1 -f supabase/migrations/049_onboarding_funnel_and_marketing_consent.sql 2>&1`
rollback;
select set_config('check.applied', :'applied', false) \g /dev/null
do $$ begin
 assert current_setting('check.applied') like '%lock timeout%','no lock timeout: '||current_setting('check.applied');
 assert to_regclass('public.onboarding_funnel_daily') is null and to_regclass('public.marketing_consent_events') is null
  and to_regproc('public.record_onboarding_moves') is null and to_regproc('public.set_marketing_consent') is null,'left something behind';
end $$;
\ir ../migrations/049_onboarding_funnel_and_marketing_consent.sql
\ir ../migrations/049_onboarding_funnel_and_marketing_consent.sql
do $$ begin
 perform public.record_onboarding_moves(1::smallint,'free','[["start","hook"]]');
 assert (select runs from public.onboarding_funnel_daily)=1,'works after repeating';
end $$;
truncate public.onboarding_funnel_daily;
select 'CHECKS PASSED 049';
