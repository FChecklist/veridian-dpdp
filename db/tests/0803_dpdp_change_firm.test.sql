-- 0803: a client changes firms with both sides agreeing. Test database only; made-up .test addresses.
\set ON_ERROR_STOP on
create schema zz_c;
grant usage on schema zz_c to public;
create function zz_c.ok(p_ok boolean, p_msg text) returns void language plpgsql as
$$ begin if not coalesce(p_ok, false) then raise exception 'ASSERT FAILED: %', p_msg; end if; end $$;
create function zz_c.as_user(p_email text) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('email', p_email)::text, false) $$;
create function zz_c.refused(p_sql text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    return;
  end;
  raise exception 'ASSERT FAILED: not refused: %', p_sql;
end $$;

select zz_c.as_user('c-old@fixture.test');
select public.dpdp__create_my_org_core('Old Firm', 'firm') ->> 'orgId' as old \gset
select public.dpdp_create_client_org('Moving Client', 'firm', 'c-owner@fixture.test') ->> 'orgId' as client \gset
update dpdp.membership set state = 'active', can_sign = true where org_id = :'client' and level = 'owner';
select zz_c.as_user('c-new@fixture.test');
select public.dpdp__create_my_org_core('New Firm', 'firm') ->> 'orgId' as new \gset
insert into dpdp.account (org_id, account_type, plan_key, locked_monthly_paise) values (:'old', 'firm', 'firm', 99900), (:'new', 'firm', 'firm', 99900) on conflict (org_id) do nothing;
insert into dpdp.account_client (client_org_id, firm_org_id) values (:'client', :'old') on conflict do nothing;

-- A colleague at the old firm, not in its account, holds the firm's manager job on the client file.
insert into dpdp.identity (id, primary_email) values ('id_c_col', 'c-colleague@fixture.test');
insert into dpdp.membership (id, identity_id, org_id, level, joined_via) values ('m_c_col', 'id_c_col', :'client', 'staff', 'invited');
update dpdp.obligation ob set assigned_person_id = 'id_c_col' from dpdp.obligation_template t
 where t.id = ob.template_id and ob.org_id = :'client' and t.role_tag in ('CAPARTNER', 'CAMGR');
select zz_c.ok((select count(*) > 0 from dpdp.obligation where org_id = :'client' and assigned_person_id = 'id_c_col'), 'the job is theirs');
-- Only the client's owner may ask; a firm sees an offer only when it is addressed to it, and only the name.
select zz_c.refused(format('select public.dpdp_firm_change_request(%L, %L)', :'client', 'c-new@fixture.test'));
select zz_c.as_user('c-owner@fixture.test');
select public.dpdp_firm_change_request(:'client', 'nobody@fixture.test');
select public.dpdp_firm_change_request(:'client', 'c-new@fixture.test');
select zz_c.ok(public.dpdp_firm_change_mine(:'client') ->> 'pendingTo' = 'c-new@fixture.test', 'pending');
select zz_c.as_user('c-old@fixture.test');
select zz_c.ok(jsonb_array_length(public.dpdp_firm_change_offers()) = 0, 'not shown to another firm');
select zz_c.as_user('c-new@fixture.test');
select public.dpdp_firm_change_offers() -> 0 ->> 'id' as ask \gset
select zz_c.ok((select count(*) = 2 from jsonb_object_keys(public.dpdp_firm_change_offers() -> 0)), 'only an id and a name');
select zz_c.refused(format('select public.dpdp_icp_register(%L)', :'client'));
select zz_c.as_user('c-old@fixture.test');
select zz_c.refused(format('select public.dpdp_firm_change_accept(%L)', :'ask'));
select zz_c.as_user('c-owner@fixture.test');
select public.dpdp_client_exit(:'client', 'Moving Client');
select zz_c.as_user('c-new@fixture.test');
select zz_c.refused(format('select public.dpdp_firm_change_accept(%L)', :'ask'));
select zz_c.as_user('c-owner@fixture.test');
select public.dpdp_client_exit_cancel(:'client');
select zz_c.as_user('c-new@fixture.test');
select public.dpdp_firm_change_accept(:'ask');
select zz_c.ok((select state = 'revoked' from dpdp.membership where id = 'm_c_col'), 'the colleague loses access too');
select zz_c.as_user('c-colleague@fixture.test');
select zz_c.refused(format('select public.dpdp_answers_mine(%L)', :'client'));
select zz_c.as_user('c-new@fixture.test');
select zz_c.ok((select firm_org_id = :'new' from dpdp.account_client where client_org_id = :'client'), 'billed to the new firm');
select zz_c.ok(exists (select 1 from dpdp.account_client_ended where client_org_id = :'client' and firm_org_id = :'old'), 'the old link is history');
select zz_c.ok(exists (select 1 from jsonb_array_elements(public.dpdp_my_clients()) x where x -> 'org' ->> 'id' = :'client'), 'the new firm sees the client');
select zz_c.refused(format('select public.dpdp_firm_change_accept(%L)', :'ask'));
select zz_c.as_user('c-old@fixture.test');
select zz_c.refused(format('select public.dpdp_icp_register(%L)', :'client'));
select zz_c.ok(not exists (select 1 from jsonb_array_elements(public.dpdp_my_clients()) x where x -> 'org' ->> 'id' = :'client'), 'the old firm no longer does');
select zz_c.ok((select (dpdp.icp_chain_check(:'client') ->> 'intact')::boolean), 'History chain intact');
drop schema zz_c cascade;
