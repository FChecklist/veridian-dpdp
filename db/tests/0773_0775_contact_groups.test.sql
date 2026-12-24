-- DPDP-029, 031, 046, 047, 049, 050 (0773 to 0775). Test database only; made-up .test addresses.
\set ON_ERROR_STOP on
create schema zz_cg;
grant usage on schema zz_cg to public;
create function zz_cg.ok(p_ok boolean, p_msg text) returns void language plpgsql as
$$ begin if not coalesce(p_ok, false) then raise exception 'ASSERT FAILED: %', p_msg; end if; end $$;
create function zz_cg.as_user(p_email text) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('email', p_email)::text, false) $$;

-- DPDP-046/047: a new firm and a new client get one starter item per data set their library jobs name; a re-run adds none.
-- The plan says 12 items; the library in this test chain gives the number printed below, so the count is taken from the jobs.
create function zz_cg.sets(p_org text) returns bigint language sql as
$$ select count(distinct lower(btrim(t.data_set))) from dpdp.obligation ob join dpdp.obligation_template t on t.id = ob.template_id
   where ob.org_id = p_org and t.part = 2 and btrim(coalesce(t.data_set, '')) <> '' and ob.state <> 'not_applicable' $$;
select zz_cg.as_user('cg-ca@fixture.test');
select r ->> 'orgId' as firm from public.dpdp__create_my_org_core('CG Firm', 'firm') r \gset
select r ->> 'orgId' as client from public.dpdp_create_client_org('CG Client', 'firm', 'cg-owner@fixture.test') r \gset
select r ->> 'orgId' as school from public.dpdp__create_my_org_core('CG School', 'institution') r \gset
select count(*) as firm_items from dpdp.icp_item where org_id = :'firm' \gset
select count(*) as client_items from dpdp.icp_item where org_id = :'client' \gset
select count(*) as school_items from dpdp.icp_item where org_id = :'school' \gset
\echo starter items: firm :firm_items client :client_items institution :school_items
select zz_cg.ok(:firm_items > 0 and :firm_items = zz_cg.sets(:'firm'), 'firm starter count');
select zz_cg.ok(:client_items > 0 and :client_items = zz_cg.sets(:'client'), 'client starter count');
select zz_cg.ok(:school_items > 0 and :school_items = zz_cg.sets(:'school'), 'institution starter count');
select zz_cg.ok((public.dpdp_icp_starter(:'firm') ->> 'added')::int = 0, 'a re-run adds none');
select zz_cg.ok((select count(*) = :firm_items from dpdp.icp_item where org_id = :'firm'), 'count unchanged');

-- DPDP-047: jobs marked not applicable give no item (checked with the shared helper on a fresh organisation).
insert into dpdp.organisation (id, name, slug, product) values ('org_cg_na', 'CG NA', 'cg-na', 'firm');
insert into dpdp.identity (id, primary_email) values ('id_cg_na', 'cg-na@fixture.test');
insert into dpdp.membership (id, identity_id, org_id, level, joined_via) values ('m_cg_na', 'id_cg_na', 'org_cg_na', 'owner', 'created');
select public.dpdp__instantiate_obligations('org_cg_na', 'id_cg_na') > 0 as na_jobs;
update dpdp.obligation ob set state = 'not_applicable', na_reason = 'test' from dpdp.obligation_template t
where t.id = ob.template_id and ob.org_id = 'org_cg_na'
  and t.data_set = (select min(t2.data_set) from dpdp.obligation_template t2 join dpdp.obligation o2 on o2.template_id = t2.id where o2.org_id = 'org_cg_na' and t2.part = 2);
select zz_cg.sets('org_cg_na') as na_sets \gset
select zz_cg.ok(:na_sets = :firm_items - 1, 'one data set is now not applicable');
select zz_cg.ok(dpdp.icp_add_starter(m, true) = :na_sets, 'not applicable jobs give no item') from dpdp.membership m where m.id = 'm_cg_na';

-- DPDP-029/031: several e-mail IDs can be added by the firm and by the client owner; staff may not.
update dpdp.membership set state = 'active', can_sign = true where org_id = :'client' and level = 'owner';
select id as job1 from dpdp.obligation where org_id = :'client' order by id limit 1 \gset
select id as job2 from dpdp.obligation where org_id = :'client' order by id offset 1 limit 1 \gset
select zz_cg.as_user('cg-owner@fixture.test');
select public.dpdp_assign_person(:'job1', 'cg-emp@fixture.test');
select public.dpdp_assign_person(:'job2', 'cg-vendor@fixture.test');
select public.dpdp_set_contact_kind(:'client', 'cg-emp@fixture.test', 'employee');
select public.dpdp_set_contact_kind(:'client', 'cg-vendor@fixture.test', 'vendor');
select zz_cg.as_user('cg-ca@fixture.test');
select public.dpdp_set_contact_kind(:'client', 'cg-owner@fixture.test', 'customer');
select zz_cg.ok((select count(*) = 3 from dpdp.membership where org_id = :'client' and contact_kind is not null), 'firm and client owner set types');
select set_config('zz_cg.org', :'client', false);
do $$ begin
  perform public.dpdp_set_contact_kind(current_setting('zz_cg.org'), 'cg-vendor@fixture.test', 'seventh');
  raise exception 'ASSERT FAILED: a seventh value was accepted';
exception when check_violation then null; end $$;
select zz_cg.as_user('cg-emp@fixture.test');
do $$ begin
  perform public.dpdp_set_contact_kind(current_setting('zz_cg.org'), 'cg-vendor@fixture.test', 'customer');
  raise exception 'ASSERT FAILED: staff set a contact type';
exception when insufficient_privilege then null; end $$;
do $$ begin
  perform public.dpdp_recipients_by_group(current_setting('zz_cg.org'));
  raise exception 'ASSERT FAILED: staff listed recipients';
exception when insufficient_privilege then null; end $$;

-- DPDP-049/050: seven groups per organisation, each type in exactly one, fixture list as expected.
select zz_cg.ok((select count(*) = 7 from dpdp.principal_group where org_id = :'client' and group_key is not null), 'seven groups');
select zz_cg.ok((select count(*) = 0 from dpdp.organisation o where (select count(*) from dpdp.principal_group g where g.org_id = o.id and g.group_key is not null) <> 7), 'every organisation has seven');
select zz_cg.ok((select bool_and(dpdp.contact_kind_group(k) is not null) from unnest(array['customer','vendor','employee','associate','non_employee_associate','third_party_associate']) k), 'every type maps');
select zz_cg.as_user('cg-owner@fixture.test');
select zz_cg.ok((
  select string_agg((g ->> 'key') || '=' || (p ->> 'email'), ',' order by p ->> 'email')
  from jsonb_array_elements(public.dpdp_recipients_by_group(:'client')) g, jsonb_array_elements(g -> 'recipients') p
) = 'all_employees=cg-emp@fixture.test,customers=cg-owner@fixture.test,vendors=cg-vendor@fixture.test', 'each fixture person is in exactly one expected group');

-- DPDP-031: the Monday digest builder's output is byte-identical with and without the contact types.
create temp table cg_before as select public.dpdp_timer_build_monday_digests('2027-01-04 03:30:00+00', :'client')::text as out;
update dpdp.membership set contact_kind = null where org_id = :'client';
select zz_cg.ok((select out like '%cg-emp@fixture.test%' from cg_before), 'the digest has content');
select zz_cg.ok((select out from cg_before) = public.dpdp_timer_build_monday_digests('2027-01-04 03:30:00+00', :'client')::text, 'digest identical');
drop schema zz_cg cascade;
