-- DPDP-025 and DPDP-026 (0772). Test database only; made-up .test addresses. Nothing is sent.
\set ON_ERROR_STOP on
create schema zz_oi;
grant usage on schema zz_oi to public;
create function zz_oi.ok(p_ok boolean, p_msg text) returns void language plpgsql as
$$ begin if not coalesce(p_ok, false) then raise exception 'ASSERT FAILED: %', p_msg; end if; end $$;
create function zz_oi.as_user(p_email text) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('email', p_email)::text, false) $$;

insert into dpdp.organisation (id, name, slug, product) values ('oi_firm', 'OI Firm Fixture', 'oi-firm-fixture', 'firm');
insert into dpdp.identity (id, primary_email) values ('id_oi_ca', 'oi-ca@fixture.test'), ('id_oi_out', 'oi-out@fixture.test');
insert into dpdp.identity_email (id, identity_id, email, is_primary) values
  ('ie_oi_ca', 'id_oi_ca', 'oi-ca@fixture.test', true), ('ie_oi_out', 'id_oi_out', 'oi-out@fixture.test', true);
insert into dpdp.membership (id, identity_id, org_id, level, joined_via, state) values
  ('m_oi_ca', 'id_oi_ca', 'oi_firm', 'owner', 'created', 'active'), ('m_oi_out', 'id_oi_out', 'oi_firm', 'staff', 'invited', 'active');

select zz_oi.as_user('oi-ca@fixture.test');
select r ->> 'orgId' as oi_org, r ->> 'ownerMembershipId' as oi_mid
  from public.dpdp_create_client_org('OI Client Fixture', 'firm', 'oi-owner@fixture.test') r \gset
select zz_oi.ok((select invite_state = 'created' from dpdp.membership where id = :'oi_mid'), 'a new owner invitation starts as created');
select zz_oi.ok((select count(*) = 0 from dpdp.membership where id = 'm_oi_ca' and invite_state is not null), 'an active member has no invite state');

-- somebody outside the client organisation cannot queue
select zz_oi.as_user('oi-out@fixture.test');
select set_config('zz_oi.org', :'oi_org', false), set_config('zz_oi.mid', :'oi_mid', false);
do $$
begin
  perform public.dpdp_queue_owner_invite(current_setting('zz_oi.org'), current_setting('zz_oi.mid'));
  raise exception 'ASSERT FAILED: an outsider queued the invitation';
exception when insufficient_privilege then null;
end $$;

-- the accountant queues it, as app_runtime; twice gives one History row
select zz_oi.as_user('oi-ca@fixture.test');
set role app_runtime;
select public.dpdp_queue_owner_invite(:'oi_org', :'oi_mid') ->> 'changed' as oi_first \gset
select public.dpdp_queue_owner_invite(:'oi_org', :'oi_mid') ->> 'changed' as oi_second \gset
reset role;
select zz_oi.ok(:'oi_first' = 'true' and :'oi_second' = 'false', 'the second queue call changes nothing');
select zz_oi.ok((select invite_state = 'queued' from dpdp.membership where id = :'oi_mid'), 'queued');
select zz_oi.ok((select count(*) = 1 from dpdp.event where org_id = :'oi_org' and kind = 'owner_invite_queued'), 'exactly one History row');
select zz_oi.ok((select count(*) = 0 from dpdp.email_send where membership_id = :'oi_mid'), 'queueing writes no e-mail row');
set role authenticated;
select zz_oi.ok((select c ->> 'ownerInviteState' = 'queued' from jsonb_array_elements(public.dpdp_my_clients()) c where c -> 'org' ->> 'id' = :'oi_org'), 'the firm view shows queued');
reset role;

-- not on the allowlist: blocked
set role service_role;
select zz_oi.ok((select d ->> 'allowlisted' = 'false' and d ->> 'firmName' = 'OI Firm Fixture'
  from jsonb_array_elements(public.dpdp_owner_invite_due()) d where d ->> 'membershipId' = :'oi_mid'), 'due, not allowlisted, firm named');
select zz_oi.ok(public.dpdp_owner_invite_record_dry_run(:'oi_mid', 's', 'b') ->> 'reason' = 'not_allowlisted', 'blocked');
reset role;
select zz_oi.ok((select count(*) = 0 from dpdp.email_send where membership_id = :'oi_mid'), 'no row for a blocked address');

-- on the allowlist: one dry_run row, and a second run adds none
insert into dpdp.mail_allowlist (email_lower, note) values ('oi-owner@fixture.test', 'test fixture');
set role service_role;
select zz_oi.ok(public.dpdp_owner_invite_record_dry_run(:'oi_mid', 's', 'b') ->> 'reason' = 'dry_run', 'recorded');
select zz_oi.ok(public.dpdp_owner_invite_record_dry_run(:'oi_mid', 's', 'b') ->> 'reason' = 'duplicate', 'no duplicate');
reset role;
select zz_oi.ok((select count(*) = 1 and bool_and(status = 'dry_run' and sent_at is null) from dpdp.email_send where membership_id = :'oi_mid'), 'one dry_run row, nothing sent');
select zz_oi.ok(not has_function_privilege('authenticated', 'public.dpdp_owner_invite_record_dry_run(text, text, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.dpdp_owner_invite_due()', 'execute'), 'signed-in users cannot run the sender functions');
delete from dpdp.mail_allowlist where email_lower = 'oi-owner@fixture.test';
drop schema zz_oi cascade;
