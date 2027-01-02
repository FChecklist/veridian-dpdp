-- DP-20 (0813). Test database only; made-up .test addresses. Nothing is sent.
\set ON_ERROR_STOP on
create schema zz_fj;
grant usage on schema zz_fj to public;
create function zz_fj.ok(p_ok boolean, p_msg text) returns void language plpgsql as
$$ begin if not coalesce(p_ok, false) then raise exception 'ASSERT FAILED: %', p_msg; end if; end $$;
create function zz_fj.as_user(p_email text) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('email', p_email)::text, false) $$;

select zz_fj.as_user('fj-ca@fixture.test');
set role authenticated;
select public.dpdp_open_account('firm', 'FJ Firm', 'ca', 'FJ-0001', p_terms_version => '2026-10-13', p_terms_accepted => true) ->> 'orgId' as fj_firm \gset
select public.dpdp_create_client_org('FJ Client Fixture', 'firm', 'fj-owner@fixture.test') ->> 'orgId' as fj_org \gset
reset role;
select id as fj_job from dpdp.obligation where org_id = :'fj_org' and state not in ('closed', 'submitted', 'not_applicable') order by id limit 1 \gset
select set_config('zz_fj.job', :'fj_job', false);

-- the firm that set the client up can give a job
set role authenticated;
select public.dpdp_assign_person(:'fj_job', 'fj-worker@fixture.test');
reset role;
select zz_fj.ok((select assigned_person_id is not null from dpdp.obligation where id = :'fj_job'), 'the job has a person');
select zz_fj.ok(exists (select 1 from dpdp.event where org_id = :'fj_org' and kind = 'obligation_assigned' and actor_label = 'The accountant partner'), 'History says the partner did it');
select zz_fj.ok(not exists (select 1 from dpdp.event where org_id = :'fj_org' and kind = 'obligation_assigned' and summary like '%@%'), 'no address in History');

-- the person who was given the job cannot pass it on
select zz_fj.as_user('fj-worker@fixture.test');
set role authenticated;
do $$
begin
  perform public.dpdp_assign_person(current_setting('zz_fj.job'), 'fj-friend@fixture.test');
  raise exception 'ASSERT FAILED: a staff member gave a job';
exception when insufficient_privilege then null;
end $$;
reset role;

-- somebody who is not in the organisation is told there is no such job
select zz_fj.as_user('fj-stranger@fixture.test');
set role authenticated;
do $$
begin
  perform public.dpdp_assign_person(current_setting('zz_fj.job'), 'fj-friend@fixture.test');
  raise exception 'ASSERT FAILED: a stranger gave a job';
exception when others then
  if sqlstate <> 'P0002' then raise; end if;
end $$;
reset role;

drop schema zz_fj cascade;
