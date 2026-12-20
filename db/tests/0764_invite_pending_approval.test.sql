-- Assertions for migration 0764 (P07 DPDP, app 0.3.0).
-- Runs after the reference chain and db/pending-migrations/0764_*.sql, as the
-- superuser that built the schema. Each assertion raises an error when it
-- fails, and psql stops at the first error (ON_ERROR_STOP).
--
-- Who is who:
--   owner@firm.test  active owner of org_a (set up as a fixture below)
--   staff@firm.test  active staff of org_a (fixture)
--   joiner@x.test    redeems the invite code and starts as pending
-- The signed-in e-mail comes from request.jwt.claims (the stub auth.jwt()
-- in bootstrap.sql), so the calls below run exactly as the browser would.

\set ON_ERROR_STOP on

-- Helpers live in a schema that is dropped at the end of this file.
create schema zz_test;
grant usage on schema zz_test to public;

create or replace function zz_test.as_user(p_email text) returns void
language sql as $$
  select set_config('request.jwt.claims', json_build_object('email', p_email)::text, false);
$$;

create or replace function zz_test.assert_true(p_ok boolean, p_msg text) returns void
language plpgsql as $$
begin
  if not coalesce(p_ok, false) then
    raise exception 'ASSERT FAILED: %', p_msg;
  end if;
end
$$;

-- Passes only when `p_sql` fails with SQLSTATE `p_state`.
create or replace function zz_test.expect_sqlstate(p_sql text, p_state text) returns void
language plpgsql as $$
begin
  execute p_sql;
  raise exception 'ASSERT FAILED: expected SQLSTATE % but the statement succeeded: %', p_state, p_sql;
exception when others then
  if sqlstate is distinct from p_state then
    raise exception 'ASSERT FAILED: expected SQLSTATE % but got % (%) for: %', p_state, sqlstate, sqlerrm, p_sql;
  end if;
end
$$;

-- Test-only: some assertions look up a membership id inside a call that runs as
-- authenticated (the owner's approve and decline calls). Let that lookup read the
-- two tables. Production grants are not changed by this file.
grant usage on schema dpdp to authenticated;
grant select on dpdp.membership, dpdp.identity to authenticated;

-- ---------------------------------------------------------------------
-- Fixtures (superuser).
-- ---------------------------------------------------------------------
insert into dpdp.identity (id, primary_email) values
  ('id_owner', 'owner@firm.test'),
  ('id_staff', 'staff@firm.test');
insert into dpdp.identity_email (id, identity_id, email, is_primary) values
  ('ie_owner', 'id_owner', 'owner@firm.test', true),
  ('ie_staff', 'id_staff', 'staff@firm.test', true);
insert into dpdp.organisation (id, name, slug, product) values ('org_a', 'Org A', 'org-a', 'firm');
insert into dpdp.membership (id, identity_id, org_id, level, joined_via, state) values
  ('m_owner', 'id_owner', 'org_a', 'owner', 'created', 'active'),
  ('m_staff', 'id_staff', 'org_a', 'staff', 'invited', 'active');

-- ---------------------------------------------------------------------
-- 1. The owner gets a code that expires (7 days from now).
-- ---------------------------------------------------------------------
select zz_test.as_user('owner@firm.test');
set role authenticated;
select public.dpdp_my_org_invite_link('org_a') ->> 'code' as code \gset
select zz_test.assert_true(length(:'code') = 8, 'invite code is 8 characters');
select zz_test.assert_true((public.dpdp_my_org_invite_link('org_a') ->> 'code') = :'code', 'a live code is returned unchanged');
reset role;
select zz_test.assert_true(
  (select expires_at > (clock_timestamp() at time zone 'UTC') + interval '6 days' from dpdp.org_invite where org_id = 'org_a'),
  'new code expires more than 6 days from now');

-- ---------------------------------------------------------------------
-- 2. A stranger who redeems the code becomes PENDING, with no access.
-- ---------------------------------------------------------------------
select zz_test.as_user('joiner@x.test');
set role authenticated;
select public.dpdp_join_org_via_invite(:'code') ->> 'pending' as joiner_pending \gset
reset role;
select zz_test.assert_true(:'joiner_pending' = 'true', 'redeeming a valid code returns pending = true');
select zz_test.assert_true(
  (select state = 'pending' and level = 'staff' and joined_via = 'invited' from dpdp.membership m
   join dpdp.identity i on i.id = m.identity_id where i.primary_email = 'joiner@x.test' and m.org_id = 'org_a'),
  'joiner row is pending, staff, joined via invite');

-- The pending person cannot read the organisation.
select zz_test.as_user('joiner@x.test');
set role authenticated;
-- (dpdp__caller_membership itself is not callable by authenticated; the RPCs are the test surface.)
select zz_test.expect_sqlstate($q$select public.dpdp_my_org_invite_link('org_a')$q$, '42501');
select zz_test.expect_sqlstate($q$select public.dpdp_list_pending_members('org_a')$q$, '42501');
reset role;

-- ---------------------------------------------------------------------
-- 3. Only an owner can see and decide requests. Staff cannot approve.
-- ---------------------------------------------------------------------
select zz_test.as_user('staff@firm.test');
set role authenticated;
select zz_test.assert_true((public.dpdp_my_org_invite_link('org_a') ->> 'code') is not null,
  'existing active staff still pass the membership check');
select zz_test.expect_sqlstate($q$select public.dpdp_list_pending_members('org_a')$q$, '42501');
select zz_test.expect_sqlstate(
  $q$select public.dpdp_approve_member('org_a', (select m.id from dpdp.membership m join dpdp.identity i on i.id = m.identity_id where i.primary_email = 'joiner@x.test'))$q$,
  '42501');
reset role;

-- ---------------------------------------------------------------------
-- 4. The owner sees the request and approves it. Then the person has access.
-- ---------------------------------------------------------------------
select zz_test.as_user('owner@firm.test');
set role authenticated;
select zz_test.assert_true(
  (select jsonb_array_length(public.dpdp_list_pending_members('org_a')) = 1),
  'owner sees exactly one pending request');
select (m.id) as joiner_mid from dpdp.membership m join dpdp.identity i on i.id = m.identity_id
  where i.primary_email = 'joiner@x.test' \gset
select public.dpdp_approve_member('org_a', :'joiner_mid') ->> 'ok' as approved \gset
reset role;
select zz_test.assert_true(:'approved' = 'true', 'owner approval returns ok');
select zz_test.assert_true(
  (select state = 'active' from dpdp.membership where id = :'joiner_mid'),
  'approval makes the membership active');

select zz_test.as_user('joiner@x.test');
set role authenticated;
select zz_test.assert_true((public.dpdp_my_org_invite_link('org_a') ->> 'code') is not null,
  'after approval the person passes the membership check');
reset role;

select zz_test.as_user('owner@firm.test');
set role authenticated;
select zz_test.expect_sqlstate(
  $q$select public.dpdp_approve_member('org_a', (select m.id from dpdp.membership m join dpdp.identity i on i.id = m.identity_id where i.primary_email = 'joiner@x.test'))$q$,
  '22023');
reset role;

-- ---------------------------------------------------------------------
-- 5. Revoked code fails. A new code (after revoke) fails once it expires.
-- ---------------------------------------------------------------------
select zz_test.as_user('owner@firm.test');
set role authenticated;
select (public.dpdp_revoke_org_invite('org_a') ->> 'revoked') as revoked \gset
reset role;
select zz_test.assert_true(:'revoked' = 'true', 'owner revoke returns revoked = true');

select zz_test.as_user('stranger1@x.test');
set role authenticated;
select zz_test.expect_sqlstate(format('select public.dpdp_join_org_via_invite(%L)', :'code'), '22023');
reset role;

-- The owner asks again: the old code is expired, so a new one is issued.
select zz_test.as_user('owner@firm.test');
set role authenticated;
select public.dpdp_my_org_invite_link('org_a') ->> 'code' as code2 \gset
reset role;
select zz_test.assert_true(:'code2' <> :'code', 'a new code is issued after revoke');

-- Expire the new code and check the join is refused (expired code).
update dpdp.org_invite set expires_at = (clock_timestamp() at time zone 'UTC') - interval '1 day' where org_id = 'org_a';
select zz_test.as_user('stranger2@x.test');
set role authenticated;
select zz_test.expect_sqlstate(format('select public.dpdp_join_org_via_invite(%L)', :'code2'), '22023');
reset role;

-- ---------------------------------------------------------------------
-- 6. A legacy code (no expiry, issued before 0764) still works, but only
--    as a pending request.
-- ---------------------------------------------------------------------
update dpdp.org_invite set code = 'LEGACY01', expires_at = null where org_id = 'org_a';
select zz_test.as_user('legacy@x.test');
set role authenticated;
select public.dpdp_join_org_via_invite('LEGACY01') ->> 'pending' as legacy_pending \gset
reset role;
select zz_test.assert_true(:'legacy_pending' = 'true', 'legacy code creates a pending request');
select zz_test.assert_true(
  (select state = 'pending' from dpdp.membership m join dpdp.identity i on i.id = m.identity_id
   where i.primary_email = 'legacy@x.test' and m.org_id = 'org_a'),
  'legacy code joiner is pending, not active');

-- The owner declines this request. The row becomes revoked.
select zz_test.as_user('owner@firm.test');
set role authenticated;
select public.dpdp_decline_member('org_a', (select m.id from dpdp.membership m join dpdp.identity i on i.id = m.identity_id
  where i.primary_email = 'legacy@x.test')) ->> 'ok' as declined \gset
reset role;
select zz_test.assert_true(:'declined' = 'true', 'owner decline returns ok');
select zz_test.assert_true(
  (select state = 'revoked' from dpdp.membership m join dpdp.identity i on i.id = m.identity_id
   where i.primary_email = 'legacy@x.test' and m.org_id = 'org_a'),
  'declined request is revoked');

-- ---------------------------------------------------------------------
-- 7. Client creation: the owner e-mail is a PENDING owner with no can_sign.
-- ---------------------------------------------------------------------
select zz_test.as_user('owner@firm.test');
set role authenticated;
select public.dpdp_create_client_org('Client One', 'firm', 'client-owner@x.test', null) ->> 'orgId' as client_org \gset
reset role;
select zz_test.assert_true(
  (select state = 'pending' and can_sign = false and level = 'owner' from dpdp.membership m
   join dpdp.identity i on i.id = m.identity_id where i.primary_email = 'client-owner@x.test' and m.org_id = :'client_org'),
  'invited client owner is pending, not signing');

-- The creating firm still acts for the client. The invited owner cannot yet.
select zz_test.as_user('owner@firm.test');
set role authenticated;
select zz_test.assert_true((public.dpdp_my_org_invite_link(:'client_org') ->> 'code') is not null,
  'the creating firm keeps access to the new client');
select zz_test.expect_sqlstate(format('select public.dpdp_accept_owner_invite(%L)', :'client_org'), '42501');
reset role;

select zz_test.as_user('client-owner@x.test');
set role authenticated;
zz_test.expect_sqlstate(format('select public.dpdp_my_org_invite_link(%L)', :'client_org'), '42501');
select zz_test.assert_true(
  (select jsonb_array_length(public.dpdp_my_pending_owner_invites()) = 1),
  'the invited client owner sees the pending invitation');
select public.dpdp_accept_owner_invite(:'client_org') ->> 'ok' as accepted \gset
reset role;
select zz_test.assert_true(:'accepted' = 'true', 'accept returns ok');
select zz_test.assert_true(
  (select state = 'active' and can_sign = true from dpdp.membership m join dpdp.identity i on i.id = m.identity_id
   where i.primary_email = 'client-owner@x.test' and m.org_id = :'client_org'),
  'accepting makes the owner active and able to sign');

-- ---------------------------------------------------------------------
-- 8. Anonymous callers cannot run any function changed or added here.
-- ---------------------------------------------------------------------
select zz_test.assert_true(
  not bool_or(has_function_privilege('anon', f.sig, 'EXECUTE')),
  'anon has no EXECUTE on any function changed or added by 0764')
from (values
  ('public.dpdp_my_org_invite_link(text)'),
  ('public.dpdp_join_org_via_invite(text)'),
  ('public.dpdp_list_pending_members(text)'),
  ('public.dpdp_approve_member(text, text)'),
  ('public.dpdp_decline_member(text, text)'),
  ('public.dpdp_revoke_org_invite(text)'),
  ('public.dpdp_my_pending_owner_invites()'),
  ('public.dpdp_accept_owner_invite(text)'),
  ('public.dpdp__create_client_org_core(text, text, text)'),
  ('public.dpdp_create_client_org(text, text, text, text)'),
  ('public.dpdp_timer_ensure_link_codes(text)')
) as f(sig);

set role anon;
select zz_test.expect_sqlstate($q$select public.dpdp_join_org_via_invite('ANYCODE1')$q$, '42501');
reset role;

-- ---------------------------------------------------------------------
-- 9. The Monday-digest helper (service_role only) replaces an expired code
--    with a new one that lasts 7 days.
-- ---------------------------------------------------------------------
update dpdp.org_invite set code = 'OLDCODE9', expires_at = (clock_timestamp() at time zone 'UTC') - interval '1 day' where org_id = 'org_a';
select public.dpdp_timer_ensure_link_codes('org_a');
select zz_test.assert_true(
  (select expires_at > (clock_timestamp() at time zone 'UTC') + interval '6 days' and code <> 'OLDCODE9'
   from dpdp.org_invite where org_id = 'org_a'),
  'timer replaces an expired code with one that lasts 7 days');

-- Remove the helper schema so nothing is left behind in the test database.
drop schema zz_test cascade;
