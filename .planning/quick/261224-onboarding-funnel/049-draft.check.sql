-- DRAFT check for 049-draft.sql; run on a throwaway local Postgres only. Rolls back its data.
begin;
-- Applying the migration a second time must work.
set local client_min_messages = warning;
\ir 049-draft.sql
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
 assert (select sum(runs) from public.onboarding_funnel_report(current_date-1,current_date+1))=3,'report';
 begin perform public.record_onboarding_moves(1::smallint,'free','[]'); raise exception 'bad'; exception when invalid_parameter_value then null; end;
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
 assert public.set_marketing_consent(u,true,'v1','it','onboarding')='recorded';
 assert public.set_marketing_consent(u,true,'v1','it','settings')='unchanged';
 assert public.set_marketing_consent(u,false,'v1','it','settings')='recorded';
 for i in 1..9 loop perform public.set_marketing_consent(u,true,'v1','it','settings'); perform public.set_marketing_consent(u,false,'v1','it','settings'); end loop;
 assert public.set_marketing_consent(u,true,'v1','it','settings')='limited';
 assert (select count(*) from public.marketing_consent_events)=20;
 begin insert into public.marketing_consent_events(user_id,granted,text_version,language,source) values(u,true,'v','it','settings'); raise exception 'bad'; exception when insufficient_privilege then null; end;
 begin insert into public.onboarding_funnel_daily values(current_date,1,'free','start','hook',1); raise exception 'bad'; exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ declare r text; q text; begin foreach r in array array['anon','authenticated'] loop
 foreach q in array array['select 1 from public.onboarding_funnel_daily','select 1 from public.marketing_consent_events',
  'select public.record_onboarding_moves(1::smallint,''free'',''[["start","hook"]]'')','select * from public.onboarding_funnel_report(current_date,current_date)',
  'select public.set_marketing_consent(''00000000-0000-0000-0000-0000000000a1'',true,''v'',''it'',''settings'')'] loop
  execute 'set local role '||r;
  begin execute q; raise exception 'allowed % %',r,q; exception when insufficient_privilege then null; end;
  execute 'reset role'; end loop; end loop; end $$;
delete from auth.users where id='00000000-0000-0000-0000-0000000000a1';
do $$ begin assert (select count(*) from public.marketing_consent_events)=0,'cascade'; end $$;
select 'CHECKS PASSED'; rollback;
