-- DPDP-046 to 048 (0793): all 12 starter items. Test database only; made-up .test addresses.
\set ON_ERROR_STOP on
create schema zz_s12;
create function zz_s12.ok(p_ok boolean, p_msg text) returns void language plpgsql as
$$ begin if not coalesce(p_ok, false) then raise exception 'ASSERT FAILED: %', p_msg; end if; end $$;
create function zz_s12.has_all(p_org text) returns boolean language sql as
$$ select count(*) = 12 and array_agg(name order by name collate "C") = array[
     'All data sets', 'Attendance machine', 'CCTV', 'Customers', 'Employees', 'Job applicants',
     'Parents', 'Photos & videos', 'School buses', 'Staff', 'Students', 'Website visitors']
   from dpdp.icp_item where org_id = p_org and kind = 'data_set' and status = 'active' $$;

-- The fixed list in 0793 must still be the library's Part 2 names.
select zz_s12.ok((select count(distinct btrim(data_set)) = 12 from dpdp.obligation_template where part = 2 and btrim(coalesce(data_set, '')) <> ''), 'the library names 12 data sets');

select set_config('request.jwt.claims', '{"email":"s12-ca@fixture.test"}', false);
select r ->> 'orgId' as firm from public.dpdp__create_my_org_core('S12 Firm', 'firm') r \gset
select r ->> 'orgId' as client from public.dpdp_create_client_org('S12 Client', 'firm', 's12-owner@fixture.test') r \gset
select r ->> 'orgId' as school from public.dpdp__create_my_org_core('S12 School', 'institution') r \gset
select zz_s12.ok(zz_s12.has_all(:'firm'), 'a new firm gets all 12');
select zz_s12.ok(zz_s12.has_all(:'client'), 'a new client gets all 12');
select zz_s12.ok(zz_s12.has_all(:'school'), 'a new institution gets all 12');
select zz_s12.ok((public.dpdp_icp_starter(:'firm') ->> 'added')::int = 0, 'a re-run adds none');

-- Jobs marked not applicable, and an organisation that already has some of the items.
insert into dpdp.organisation (id, name, slug, product) values ('org_s12', 'S12 NA', 's12-na', 'firm');
insert into dpdp.identity (id, primary_email) values ('id_s12', 's12-na@fixture.test');
insert into dpdp.membership (id, identity_id, org_id, level, joined_via) values ('m_s12', 'id_s12', 'org_s12', 'owner', 'created');
select public.dpdp__instantiate_obligations('org_s12', 'id_s12') > 0 as s12_jobs;
update dpdp.obligation ob set state = 'not_applicable', na_reason = 'test' from dpdp.obligation_template t
where t.id = ob.template_id and ob.org_id = 'org_s12' and t.part = 2 and t.data_set = 'CCTV';
select zz_s12.ok(dpdp.icp_add_starter(m, false) = 11, 'CCTV not applicable: 11 items') from dpdp.membership m where m.id = 'm_s12';
update dpdp.obligation set state = 'open', na_reason = null where org_id = 'org_s12' and state = 'not_applicable';
select zz_s12.ok(dpdp.icp_add_starter(m, false) = 1, 'only the missing item is added') from dpdp.membership m where m.id = 'm_s12';
select zz_s12.ok(zz_s12.has_all('org_s12'), 'all 12 after the second run');

drop schema zz_s12 cascade;
