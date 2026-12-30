-- DP-39 (0812). Test database only; made-up .test addresses. Nothing is sent.
\set ON_ERROR_STOP on
create schema zz_cc;
grant usage on schema zz_cc to public;
create function zz_cc.ok(p_ok boolean, p_msg text) returns void language plpgsql as
$$ begin if not coalesce(p_ok, false) then raise exception 'ASSERT FAILED: %', p_msg; end if; end $$;
create function zz_cc.as_user(p_email text) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('email', p_email)::text, false) $$;

-- the firm opens its own account (only a firm account can add a client), and an outsider who belongs to another firm
select zz_cc.as_user('cc-ca@fixture.test');
set role authenticated;
select public.dpdp_open_account('firm', 'CC Firm', 'ca', 'CC-0001', p_terms_version => '2026-10-13', p_terms_accepted => true) ->> 'orgId' as so_firm \gset
select r ->> 'orgId' as so_org, r ->> 'ownerMembershipId' as so_old
  from public.dpdp_create_client_org('CC Client Fixture', 'firm', 'cc-first@fixture.test') r \gset
reset role;
select set_config('zz_cc.org', :'so_org', false);

set role authenticated;
select public.dpdp_set_client_contacts(:'so_org', 'Asha Owner', 'Ravi Colleague', 'cc-colleague@fixture.test');
reset role;
select zz_cc.ok((select contact_name = 'Asha Owner' from dpdp.membership where id = :'so_old'), 'the owner name is kept');
select zz_cc.ok(exists (select 1 from dpdp.membership m join dpdp.identity_email e on e.identity_id = m.identity_id
  where m.org_id = :'so_org' and e.email = 'cc-colleague@fixture.test' and m.state = 'active' and m.contact_name = 'Ravi Colleague'), 'the colleague is in the client');

-- somebody else cannot
select zz_cc.as_user('cc-colleague@fixture.test');
do $$
begin
  perform public.dpdp_set_client_contacts(current_setting('zz_cc.org'), 'x', 'y', 'cc-thief@fixture.test');
  raise exception 'ASSERT FAILED: somebody who did not set the client up named a contact';
exception when insufficient_privilege then null;
end $$;

drop schema zz_cc cascade;
