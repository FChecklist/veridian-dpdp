-- DP-12 (0811). Test database only; made-up .test addresses. Nothing is sent.
\set ON_ERROR_STOP on
create schema zz_so;
grant usage on schema zz_so to public;
create function zz_so.ok(p_ok boolean, p_msg text) returns void language plpgsql as
$$ begin if not coalesce(p_ok, false) then raise exception 'ASSERT FAILED: %', p_msg; end if; end $$;
create function zz_so.as_user(p_email text) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('email', p_email)::text, false) $$;

insert into dpdp.organisation (id, name, slug, product) values ('so_firm', 'SO Firm Fixture', 'so-firm-fixture', 'firm');
insert into dpdp.identity (id, primary_email) values ('id_so_ca', 'so-ca@fixture.test'), ('id_so_out', 'so-out@fixture.test');
insert into dpdp.identity_email (id, identity_id, email, is_primary) values
  ('ie_so_ca', 'id_so_ca', 'so-ca@fixture.test', true), ('ie_so_out', 'id_so_out', 'so-out@fixture.test', true);
insert into dpdp.membership (id, identity_id, org_id, level, joined_via, state) values
  ('m_so_ca', 'id_so_ca', 'so_firm', 'owner', 'created', 'active'), ('m_so_out', 'id_so_out', 'so_firm', 'staff', 'invited', 'active');

select zz_so.as_user('so-ca@fixture.test');
select r ->> 'orgId' as so_org, r ->> 'ownerMembershipId' as so_old
  from public.dpdp_create_client_org('SO Client Fixture', 'firm', 'so-first@fixture.test') r \gset
select set_config('zz_so.org', :'so_org', false);

-- somebody else cannot
select zz_so.as_user('so-out@fixture.test');
do $$
begin
  perform public.dpdp_set_client_owner(current_setting('zz_so.org'), 'so-thief@fixture.test');
  raise exception 'ASSERT FAILED: an outsider changed the owner';
exception when insufficient_privilege then null;
end $$;

select zz_so.as_user('so-ca@fixture.test');
set role authenticated;
select public.dpdp_set_client_owner(:'so_org', 'so-second@fixture.test') ->> 'membershipId' as so_new \gset
reset role;
select zz_so.ok((select state = 'revoked' from dpdp.membership where id = :'so_old'), 'the old invitation stops working');
select zz_so.ok((select state = 'pending' and level = 'owner' and invite_state = 'queued' from dpdp.membership where id = :'so_new'), 'the new owner is invited');

-- and back again: the first address gets a fresh invitation
select public.dpdp_set_client_owner(:'so_org', 'so-first@fixture.test') ->> 'membershipId' as so_again \gset
select zz_so.ok(:'so_again' = :'so_old' and (select state = 'pending' from dpdp.membership where id = :'so_old'), 'the same address is invited again');
select zz_so.ok((select state = 'revoked' from dpdp.membership where id = :'so_new'), 'the second invitation stops working');

-- once an owner has accepted, the firm cannot change them
update dpdp.membership set state = 'active' where id = :'so_old';
do $$
begin
  perform public.dpdp_set_client_owner(current_setting('zz_so.org'), 'so-late@fixture.test');
  raise exception 'ASSERT FAILED: an accepted owner was replaced';
exception when invalid_parameter_value then null;
end $$;

drop schema zz_so cascade;
