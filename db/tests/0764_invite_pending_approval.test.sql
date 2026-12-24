-- Assertions for migration 0764 and 0768 (P07 DPDP, app 0.3.2).
-- Runs after the reference chain, db/pending-migrations/0764_*.sql and 0768_*.sql, as the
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

-- Passes only when `p_sql` fails with SQLSTATE `p_state`. The statement runs inside
-- its own block, and the "succeeded" failure is raised OUTSIDE that block. (The
-- earlier version raised it inside the block, so its own P0001 was caught by
-- the handler and a statement that succeeded passed when p_state was P0001.)
create or replace function zz_test.expect_sqlstate(p_sql text, p_state text) returns void
language plpgsql as $$
declare
  v_failed boolean := false;
  v_state text;
  v_msg text;
begin
  begin
    execute p_sql;
  exception when others then
    v_failed := true;
    v_state := sqlstate;
    v_msg := sqlerrm;
  end;
  if not v_failed then
    raise exception 'ASSERT FAILED: expected SQLSTATE % but the statement succeeded: %', p_state, p_sql;
  end if;
  if v_state is distinct from p_state then
    raise exception 'ASSERT FAILED: expected SQLSTATE % but got % (%) for: %', p_state, v_state, v_msg, p_sql;
  end if;
end
$$;

-- Self-check of the helper above: it must FAIL when the statement succeeds, even
-- when the expected state is P0001. (Counted separately from the assert calls.)
do $$
declare
  v_caught boolean := false;
begin
  begin
    perform zz_test.expect_sqlstate('select 1', 'P0001');
  exception when others then
    v_caught := true;
  end;
  if not v_caught then
    raise exception 'ASSERT FAILED: expect_sqlstate accepted a statement that succeeded (P0001)';
  end if;
end
$$;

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
-- Owner only: active staff can read the org (dpdp_my_page) but not the join code.
select zz_test.assert_true(public.dpdp_my_page('org_a') is not null,
  'existing active staff still pass the membership check');
select zz_test.expect_sqlstate($q$select public.dpdp_my_org_invite_link('org_a')$q$, '42501');
select zz_test.expect_sqlstate($q$select public.dpdp_list_pending_members('org_a')$q$, '42501');
select zz_test.expect_sqlstate(
  $q$select public.dpdp_approve_member('org_a', (select m.id from dpdp.membership m join dpdp.identity i on i.id = m.identity_id where i.primary_email = 'joiner@x.test'))$q$,
  '42501');
reset role;

-- ---------------------------------------------------------------------
-- 4. The owner sees the request and approves it. Then the person has access.
-- ---------------------------------------------------------------------
-- Row lookups run as the superuser that built the schema, so they see every row.
-- (dpdp.membership has row-level security since 0721, with a policy that lets app_runtime do everything; the superuser is not subject to it.)
select (m.id) as joiner_mid from dpdp.membership m join dpdp.identity i on i.id = m.identity_id
  where i.primary_email = 'joiner@x.test' \gset
select zz_test.as_user('owner@firm.test');
set role authenticated;
select zz_test.assert_true(
  (select jsonb_array_length(public.dpdp_list_pending_members('org_a')) = 1),
  'owner sees exactly one pending request');
select public.dpdp_approve_member('org_a', :'joiner_mid') ->> 'ok' as approved \gset
reset role;
select zz_test.assert_true(:'approved' = 'true', 'owner approval returns ok');
select zz_test.assert_true(
  (select state = 'active' from dpdp.membership where id = :'joiner_mid'),
  'approval makes the membership active');

select zz_test.as_user('joiner@x.test');
set role authenticated;
select zz_test.assert_true(public.dpdp_my_page('org_a') is not null,
  'after approval the person passes the membership check');
select zz_test.expect_sqlstate($q$select public.dpdp_my_org_invite_link('org_a')$q$, '42501');
reset role;

select zz_test.as_user('owner@firm.test');
set role authenticated;
select zz_test.expect_sqlstate(format('select public.dpdp_approve_member(%L, %L)', 'org_a', :'joiner_mid'), '22023');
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
select m.id as legacy_mid from dpdp.membership m join dpdp.identity i on i.id = m.identity_id
  where i.primary_email = 'legacy@x.test' \gset
select zz_test.as_user('owner@firm.test');
set role authenticated;
select public.dpdp_decline_member('org_a', :'legacy_mid') ->> 'ok' as declined \gset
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
select zz_test.assert_true(public.dpdp_my_page(:'client_org') is not null,
  'the creating firm keeps access to the new client');
select zz_test.expect_sqlstate(format('select public.dpdp_my_org_invite_link(%L)', :'client_org'), '42501');
select zz_test.expect_sqlstate(format('select public.dpdp_accept_owner_invite(%L)', :'client_org'), '42501');
reset role;

select zz_test.as_user('client-owner@x.test');
set role authenticated;
select zz_test.expect_sqlstate(format('select public.dpdp_my_org_invite_link(%L)', :'client_org'), '42501');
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
  ('public.dpdp_withdraw_owner_invite(text, text)'),
  ('public.dpdp_invite_owner(text, text)'),
  ('public.dpdp__create_client_org_core(text, text, text)'),
  ('public.dpdp_create_client_org(text, text, text, text)'),
  ('public.dpdp_timer_ensure_link_codes(text)')
) as f(sig);

set role anon;
select zz_test.expect_sqlstate($q$select public.dpdp_join_org_via_invite('ANYCODE1')$q$, '42501');
reset role;

-- The Monday-timer helper is for the service role only, not for signed-in users.
select zz_test.assert_true(
  not has_function_privilege('authenticated', 'public.dpdp_timer_ensure_link_codes(text)', 'EXECUTE'),
  'signed-in users cannot run the Monday-timer helper');

-- ---------------------------------------------------------------------
-- 9. The Monday-digest helper (service_role only) replaces an expired code
--    with a new one that lasts 7 days.
-- ---------------------------------------------------------------------
update dpdp.org_invite set code = 'OLDCODE9', expires_at = (clock_timestamp() at time zone 'UTC') - interval '1 day' where org_id = 'org_a';
select public.dpdp_timer_ensure_link_codes('org_a');
select zz_test.assert_true(
  (select expires_at > (clock_timestamp() at time zone 'UTC') + interval '6 days' and dpdp.payout_dec(code) <> 'OLDCODE9'
   from dpdp.org_invite where org_id = 'org_a'),
  'timer replaces an expired code with one that lasts 7 days');
-- The replaced row is stored encrypted and its digest follows the NEW code (the update path of the upsert).
select zz_test.assert_true(
  (select code like 'enc1:%' and code_hash = dpdp.invite_code_hash(dpdp.payout_dec(code)) from dpdp.org_invite where org_id = 'org_a'),
  'a replaced code is encrypted and its digest matches it');
select zz_test.assert_true(public.dpdp_timer_live_invite_code('org_a') ~ '^[A-HJ-NP-Z2-9]{8}$',
  'the digest helper returns the plain 8-character code, not the stored ciphertext');

-- ---------------------------------------------------------------------
-- 9b. An owner REVOKES the live code. The Monday-timer helper does not issue
--     a replacement (the revoke stays a revoke). The owner issues a new one.
-- ---------------------------------------------------------------------
select code as code_before_revoke from dpdp.org_invite where org_id = 'org_a' \gset
select zz_test.as_user('owner@firm.test');
set role authenticated;
select public.dpdp_revoke_org_invite('org_a') ->> 'revoked' as revoked_9b \gset
reset role;
select zz_test.assert_true(:'revoked_9b' = 'true', 'owner revoke of the live code returns revoked = true');
select public.dpdp_timer_ensure_link_codes('org_a');
select zz_test.assert_true(
  (select code = :'code_before_revoke' and revoked_at is not null and expires_at <= (clock_timestamp() at time zone 'UTC')
   from dpdp.org_invite where org_id = 'org_a'),
  'the timer does not replace a code an owner revoked');
select zz_test.as_user('owner@firm.test');
set role authenticated;
select public.dpdp_my_org_invite_link('org_a') ->> 'code' as code_9b \gset
reset role;
select zz_test.assert_true(
  (select revoked_at is null and expires_at > (clock_timestamp() at time zone 'UTC') and dpdp.payout_dec(code) = :'code_9b'
     and code like 'enc1:%' and code_hash = dpdp.invite_code_hash(:'code_9b')
   from dpdp.org_invite where org_id = 'org_a'),
  'an owner issuing a new code clears the revoke and the code lasts 7 days');

-- ---------------------------------------------------------------------
-- 10. Second and third firms, set up directly as superuser (dates are UTC,
--     like the function's own clock):
--     org_b: active owner ownerb; pending owner (1 day old); revoked owner;
--            pending owner invitation 15 days old (expired); a payment.
--     org_c: 50 pending staff requests, for the cap.
-- ---------------------------------------------------------------------
insert into dpdp.organisation (id, name, slug, product) values
  ('org_b', 'Org B', 'org-b', 'firm'),
  ('org_c', 'Org C', 'org-c', 'firm');
insert into dpdp.identity (id, primary_email) values
  ('id_ownerb', 'ownerb@firm.test'),
  ('id_pendowner', 'pendowner@x.test'),
  ('id_revowner', 'revowner@x.test'),
  ('id_expowner', 'expowner@x.test');
insert into dpdp.identity_email (id, identity_id, email, is_primary) values
  ('ie_ownerb', 'id_ownerb', 'ownerb@firm.test', true);
insert into dpdp.membership (id, identity_id, org_id, level, joined_via, state, created_at, revoked_at) values
  ('m_ownerb', 'id_ownerb', 'org_b', 'owner', 'created', 'active', (clock_timestamp() at time zone 'UTC') - interval '30 days', null),
  ('m_pend_owner', 'id_pendowner', 'org_b', 'owner', 'invited', 'pending', (clock_timestamp() at time zone 'UTC') - interval '1 day', null),
  ('m_rev_owner', 'id_revowner', 'org_b', 'owner', 'invited', 'revoked', (clock_timestamp() at time zone 'UTC') - interval '40 days', (clock_timestamp() at time zone 'UTC') - interval '39 days'),
  ('m_exp_owner', 'id_expowner', 'org_b', 'owner', 'invited', 'pending', (clock_timestamp() at time zone 'UTC') - interval '15 days', null);
insert into dpdp.org_invite (org_id, code) values ('org_b', 'BROWNER1'), ('org_c', 'CAPCODE1');
insert into dpdp.identity (id, primary_email)
  select 'id_cap' || g, 'cap' || g || '@x.test' from generate_series(1, 50) g;
insert into dpdp.membership (id, identity_id, org_id, level, joined_via, state)
  select 'm_cap' || g, 'id_cap' || g, 'org_c', 'staff', 'invited', 'pending' from generate_series(1, 50) g;

-- A pending staff request in org_a (a live code, the one from section 9).
select dpdp.payout_dec(oi.code) as org_a_code from dpdp.org_invite oi where oi.org_id = 'org_a' \gset
select zz_test.as_user('pend@x.test');
set role authenticated;
select public.dpdp_join_org_via_invite(:'org_a_code') ->> 'pending' as pend_pending \gset
reset role;
select zz_test.assert_true(:'pend_pending' = 'true', 'a live code makes a pending staff request');
select m.id as pend_mid from dpdp.membership m join dpdp.identity i on i.id = m.identity_id
  where i.primary_email = 'pend@x.test' and m.org_id = 'org_a' \gset

-- 10a. A pending member cannot read the organisation.
select zz_test.as_user('pend@x.test');
set role authenticated;
select zz_test.expect_sqlstate($q$select public.dpdp_my_page('org_a')$q$, '42501');
select zz_test.expect_sqlstate($q$select public.dpdp_my_billing('org_a')$q$, '42501');
select zz_test.expect_sqlstate($q$select public.dpdp_org_history('org_a')$q$, '42501');
select zz_test.assert_true(jsonb_array_length(public.dpdp_my_clients()) = 0,
  'a pending member sees no clients');
reset role;

-- 10b. Cross-organisation: the owner of org_a cannot decide or withdraw in org_b.
select zz_test.as_user('owner@firm.test');
set role authenticated;
select zz_test.expect_sqlstate($q$select public.dpdp_approve_member('org_a', 'm_pend_owner')$q$, '22023');
select zz_test.expect_sqlstate($q$select public.dpdp_decline_member('org_a', 'm_pend_owner')$q$, '22023');
select zz_test.expect_sqlstate($q$select public.dpdp_withdraw_owner_invite('org_a', 'm_pend_owner')$q$, '22023');
select zz_test.expect_sqlstate($q$select public.dpdp_withdraw_owner_invite('org_b', 'm_pend_owner')$q$, '42501');
reset role;

-- 10c. The owner of org_b cannot approve or decline org_a's request, and
--      cannot approve a pending OWNER as if it were staff.
select zz_test.as_user('ownerb@firm.test');
set role authenticated;
select zz_test.expect_sqlstate(format('select public.dpdp_approve_member(%L, %L)', 'org_a', :'pend_mid'), '42501');
select zz_test.expect_sqlstate(format('select public.dpdp_approve_member(%L, %L)', 'org_b', :'pend_mid'), '22023');
select zz_test.expect_sqlstate(format('select public.dpdp_decline_member(%L, %L)', 'org_b', :'pend_mid'), '22023');
select zz_test.expect_sqlstate($q$select public.dpdp_approve_member('org_b', 'm_pend_owner')$q$, '22023');
select zz_test.assert_true(
  (select (x ->> 'level') = 'owner' and (x ->> 'expiresAt') is not null
   from jsonb_array_elements(public.dpdp_list_pending_members('org_b')) x
   where x ->> 'membershipId' = 'm_pend_owner'),
  'the owner list shows the pending owner invitation with its level and expiry');
reset role;

-- 10d. A revoked OWNER cannot come back with the org's code.
select zz_test.as_user('revowner@x.test');
set role authenticated;
select zz_test.expect_sqlstate($q$select public.dpdp_join_org_via_invite('BROWNER1')$q$, '42501');
reset role;

-- 10e. An owner invitation older than 14 days is not shown and cannot be accepted.
select zz_test.as_user('expowner@x.test');
set role authenticated;
select zz_test.assert_true(jsonb_array_length(public.dpdp_my_pending_owner_invites()) = 0,
  'an owner invitation older than 14 days is not shown');
select zz_test.expect_sqlstate($q$select public.dpdp_accept_owner_invite('org_b')$q$, '42501');
reset role;

-- 10f. Invoice e-mails go to the ACTIVE owner, never to a pending one. In org_d
--      the PENDING owner is the OLDEST owner row (20 days), and the active owner
--      is newer (2 days). A stateless pick takes the pending row, and a filter
--      that only drops revoked rows also takes it, so both fail here.
insert into dpdp.organisation (id, name, slug, product) values ('org_d', 'Org D', 'org-d', 'firm');
insert into dpdp.identity (id, primary_email) values
  ('id_d_active', 'actived@firm.test'),
  ('id_d_pending', 'pendd@x.test');
insert into dpdp.identity_email (id, identity_id, email, is_primary) values
  ('ie_d_active', 'id_d_active', 'actived@firm.test', true);
insert into dpdp.membership (id, identity_id, org_id, level, joined_via, state, created_at) values
  ('m_d_pending', 'id_d_pending', 'org_d', 'owner', 'invited', 'pending', (clock_timestamp() at time zone 'UTC') - interval '20 days'),
  ('m_d_active', 'id_d_active', 'org_d', 'owner', 'created', 'active', (clock_timestamp() at time zone 'UTC') - interval '2 days');
insert into dpdp.payment (id, org_id, plan, "interval", amount_paise, period_start, confirmed_note)
values ('pay_d', 'org_d', 'firm', 'month', 100000, current_date, 'test');
select (public.dpdp_timer_invoice_details('pay_d') ->> 'ownerMembershipId') as invoice_owner_d,
       (public.dpdp_timer_invoice_details('pay_d') ->> 'ownerEmail') as invoice_email_d \gset
select zz_test.assert_true(:'invoice_owner_d' = 'm_d_active' and :'invoice_email_d' = 'actived@firm.test',
  'invoice details name the active owner (the oldest owner row is pending)');

-- The same check in org_b, where a revoked owner is the oldest row.
insert into dpdp.payment (id, org_id, plan, "interval", amount_paise, period_start, confirmed_note)
values ('pay_b', 'org_b', 'firm', 'month', 100000, current_date, 'test');
select (public.dpdp_timer_invoice_details('pay_b') ->> 'ownerMembershipId') as invoice_owner,
       (public.dpdp_timer_invoice_details('pay_b') ->> 'ownerEmail') as invoice_email \gset
select zz_test.assert_true(:'invoice_owner' = 'm_ownerb' and :'invoice_email' = 'ownerb@firm.test',
  'invoice details in org_b name the active owner, not the revoked or pending ones');

-- 10g. The owner withdraws the pending invitations (one of them expired). The
--      withdrawn invitee cannot accept, and the row is kept as revoked.
select zz_test.as_user('ownerb@firm.test');
set role authenticated;
select public.dpdp_withdraw_owner_invite('org_b', 'm_exp_owner') ->> 'ok' as exp_withdrawn \gset
select public.dpdp_withdraw_owner_invite('org_b', 'm_pend_owner') ->> 'ok' as withdrawn \gset
reset role;
select zz_test.assert_true(:'withdrawn' = 'true' and :'exp_withdrawn' = 'true',
  'the owner can withdraw a pending invitation, including an expired one');
select zz_test.assert_true(
  (select state = 'revoked' and revoked_at is not null from dpdp.membership where id = 'm_pend_owner'),
  'a withdrawn invitation is kept as revoked, with a time');
select zz_test.as_user('pendowner@x.test');
set role authenticated;
select zz_test.expect_sqlstate($q$select public.dpdp_accept_owner_invite('org_b')$q$, '42501');
reset role;

-- 10h. The cap: 50 requests already wait in org_c, so the next join is refused.
select zz_test.as_user('capfull@x.test');
set role authenticated;
select zz_test.expect_sqlstate($q$select public.dpdp_join_org_via_invite('CAPCODE1')$q$, '53400');
reset role;

-- 10i. Self-approval: a pending staff member cannot approve their own request,
--      and a pending owner cannot approve anything in the organisation it was invited to.
select zz_test.as_user('pend@x.test');
set role authenticated;
select zz_test.expect_sqlstate(format('select public.dpdp_approve_member(%L, %L)', 'org_a', :'pend_mid'), '42501');
reset role;
select zz_test.as_user('pendowner@x.test');
set role authenticated;
select zz_test.expect_sqlstate($q$select public.dpdp_approve_member('org_b', 'm_pend_owner')$q$, '42501');
reset role;

-- 10j. A declined person asks again with a live code. The revoked STAFF row
--      (legacy@x.test, declined in section 6) becomes pending again.
select org_a_code as live_code_10j from (select dpdp.payout_dec(oi.code) as org_a_code from dpdp.org_invite oi where oi.org_id = 'org_a') x \gset
select zz_test.as_user('legacy@x.test');
set role authenticated;
select public.dpdp_join_org_via_invite(:'live_code_10j') ->> 'pending' as legacy_again \gset
reset role;
select zz_test.assert_true(:'legacy_again' = 'true' and
  (select state = 'pending' from dpdp.membership m join dpdp.identity i on i.id = m.identity_id
   where i.primary_email = 'legacy@x.test' and m.org_id = 'org_a'),
  'a declined person who asks again is pending again');

-- 10k. Case and spaces: the code and the e-mail are matched ignoring case and
--      surrounding spaces, on join.
select zz_test.as_user('  Case.Joiner@X.test ');
set role authenticated;
select public.dpdp_join_org_via_invite('  ' || lower(:'live_code_10j') || ' ') ->> 'pending' as case_pending \gset
reset role;
select zz_test.assert_true(:'case_pending' = 'true' and
  (select state = 'pending' from dpdp.membership m join dpdp.identity i on i.id = m.identity_id
   where i.primary_email = 'case.joiner@x.test' and m.org_id = 'org_a'),
  'a lower-case code with spaces, and a mixed-case e-mail, make a pending request');

-- 10l. The cap ignores expired owner invitations (org_e: 50 of them, 20 days old),
--      and counts live ones (org_f: 50 live owner invitations, so the join is refused).
insert into dpdp.organisation (id, name, slug, product) values ('org_e', 'Org E', 'org-e', 'firm'), ('org_f', 'Org F', 'org-f', 'firm');
insert into dpdp.identity (id, primary_email)
  select 'id_eexp' || g, 'eexp' || g || '@x.test' from generate_series(1, 50) g;
insert into dpdp.membership (id, identity_id, org_id, level, joined_via, state, created_at)
  select 'm_eexp' || g, 'id_eexp' || g, 'org_e', 'owner', 'invited', 'pending', (clock_timestamp() at time zone 'UTC') - interval '20 days'
  from generate_series(1, 50) g;
insert into dpdp.org_invite (org_id, code, expires_at) values ('org_e', 'EXPCAP01', (clock_timestamp() at time zone 'UTC') + interval '7 days');
insert into dpdp.identity (id, primary_email)
  select 'id_flive' || g, 'flive' || g || '@x.test' from generate_series(1, 50) g;
insert into dpdp.membership (id, identity_id, org_id, level, joined_via, state, created_at)
  select 'm_flive' || g, 'id_flive' || g, 'org_f', 'owner', 'invited', 'pending', (clock_timestamp() at time zone 'UTC') - interval '1 day'
  from generate_series(1, 50) g;
insert into dpdp.org_invite (org_id, code, expires_at) values ('org_f', 'LIVECAP1', (clock_timestamp() at time zone 'UTC') + interval '7 days');
select zz_test.as_user('joins-e@x.test');
set role authenticated;
select public.dpdp_join_org_via_invite('EXPCAP01') ->> 'pending' as cap_e_ok \gset
reset role;
select zz_test.assert_true(:'cap_e_ok' = 'true', 'expired owner invitations do not count toward the 50 cap');
select zz_test.as_user('joins-f@x.test');
set role authenticated;
select zz_test.expect_sqlstate($q$select public.dpdp_join_org_via_invite('LIVECAP1')$q$, '53400');
reset role;

-- 11. dpdp_invite_owner: an owner invites a pending owner into an EXISTING organisation.
-- 11a. Staff cannot invite an owner.
select zz_test.as_user('staff@firm.test');
set role authenticated;
select zz_test.expect_sqlstate($q$select public.dpdp_invite_owner('org_a', 'newowner@x.test')$q$, '42501');
reset role;
-- 11b. An owner of ANOTHER organisation cannot invite into org_a.
select zz_test.as_user('ownerb@firm.test');
set role authenticated;
select zz_test.expect_sqlstate($q$select public.dpdp_invite_owner('org_a', 'newowner@x.test')$q$, '42501');
reset role;
-- 11c. The owner invites (the address is typed in mixed case). An active member is
--      refused, and a second live invitation to the same e-mail is refused.
select zz_test.as_user('owner@firm.test');
set role authenticated;
select public.dpdp_invite_owner('org_a', 'NewOwner@x.test') ->> 'ok' as inv_ok \gset
select zz_test.expect_sqlstate($q$select public.dpdp_invite_owner('org_a', 'newowner@x.test')$q$, '22023');
select zz_test.expect_sqlstate($q$select public.dpdp_invite_owner('org_a', 'staff@firm.test')$q$, '22023');
reset role;
select zz_test.assert_true(:'inv_ok' = 'true' and
  (select state = 'pending' and level = 'owner' and can_sign = false from dpdp.membership m
   join dpdp.identity i on i.id = m.identity_id where i.primary_email = 'newowner@x.test' and m.org_id = 'org_a'),
  'an owner invitation creates a pending owner with no can_sign');
-- 11d. The invitee (signed in with a different letter case) sees it and accepts.
select zz_test.as_user('NEWOWNER@x.test');
set role authenticated;
select zz_test.assert_true(jsonb_array_length(public.dpdp_my_pending_owner_invites()) = 1,
  'the invitee sees the owner invitation');
select public.dpdp_accept_owner_invite('org_a') ->> 'ok' as inv_accepted \gset
reset role;
select zz_test.assert_true(:'inv_accepted' = 'true' and
  (select state = 'active' and can_sign = true from dpdp.membership m
   join dpdp.identity i on i.id = m.identity_id where i.primary_email = 'newowner@x.test' and m.org_id = 'org_a'),
  'the invitee accepts and becomes an active owner who can sign');
-- 11e. An expired invitation is refused. The owner sends it again, and that works.
select zz_test.as_user('owner@firm.test');
set role authenticated;
select public.dpdp_invite_owner('org_a', 'expired.owner@x.test') ->> 'ok' as exp_first \gset
reset role;
update dpdp.membership set created_at = (clock_timestamp() at time zone 'UTC') - interval '15 days'
where id = (select m.id from dpdp.membership m join dpdp.identity i on i.id = m.identity_id
            where i.primary_email = 'expired.owner@x.test' and m.org_id = 'org_a');
select zz_test.as_user('expired.owner@x.test');
set role authenticated;
select zz_test.assert_true(jsonb_array_length(public.dpdp_my_pending_owner_invites()) = 0,
  'an invitation older than 14 days is not shown');
select zz_test.expect_sqlstate($q$select public.dpdp_accept_owner_invite('org_a')$q$, '42501');
reset role;
select zz_test.as_user('owner@firm.test');
set role authenticated;
select public.dpdp_invite_owner('org_a', 'expired.owner@x.test') ->> 'ok' as exp_again \gset
reset role;
select zz_test.assert_true(:'exp_first' = 'true' and :'exp_again' = 'true' and
  (select m.created_at > (clock_timestamp() at time zone 'UTC') - interval '1 day' from dpdp.membership m
   join dpdp.identity i on i.id = m.identity_id where i.primary_email = 'expired.owner@x.test' and m.org_id = 'org_a'),
  'an expired owner invitation can be sent again, with a new 14-day window');

-- ---------------------------------------------------------------------
-- 12. The digest's invite code is the LIVE one only (0764 section 11), an
--     owner of another organisation cannot revoke a code, and the cap also
--     applies to an owner invitation (dpdp_invite_owner).
-- ---------------------------------------------------------------------
-- 12a. org_a has the live code issued in section 9b, so the digest helper returns it.
select zz_test.assert_true(public.dpdp_timer_live_invite_code('org_a') = :'code_9b',
  'the digest helper returns the live code of org_a');
-- 12b. An owner of ANOTHER organisation cannot revoke org_a's code, and the code stays live.
select zz_test.as_user('ownerb@firm.test');
set role authenticated;
select zz_test.expect_sqlstate($q$select public.dpdp_revoke_org_invite('org_a')$q$, '42501');
reset role;
select zz_test.assert_true(public.dpdp_timer_live_invite_code('org_a') = :'code_9b',
  'an owner of another organisation cannot revoke org_a code');
-- 12c. The owner of org_a revokes the code. The digest helper then returns no code.
select zz_test.as_user('owner@firm.test');
set role authenticated;
select public.dpdp_revoke_org_invite('org_a') ->> 'revoked' as revoked_12c \gset
reset role;
select zz_test.assert_true(:'revoked_12c' = 'true' and public.dpdp_timer_live_invite_code('org_a') is null,
  'after an owner revokes the code, the digest helper returns no code');
-- 12d. The 50-waiting cap also refuses a NEW owner invitation (org_c has 50 pending staff).
insert into dpdp.identity (id, primary_email) values ('id_ownerc', 'ownerc@firm.test');
insert into dpdp.identity_email (id, identity_id, email, is_primary) values ('ie_ownerc', 'id_ownerc', 'ownerc@firm.test', true);
insert into dpdp.membership (id, identity_id, org_id, level, joined_via, state) values ('m_ownerc', 'id_ownerc', 'org_c', 'owner', 'created', 'active');
select zz_test.as_user('ownerc@firm.test');
set role authenticated;
select zz_test.expect_sqlstate($q$select public.dpdp_invite_owner('org_c', 'capowner@x.test')$q$, '53400');
reset role;

-- ---------------------------------------------------------------------
-- 12e. A revoked code is refused by the join even when its expiry is cleared
--      (0764 section 3, review A4-I3). Section 12c revoked org_a's code. This
--      test-only step clears its expiry, so only revoked_at can refuse the join.
-- ---------------------------------------------------------------------
update dpdp.org_invite set expires_at = null where org_id = 'org_a';
select zz_test.as_user('revoked-join@x.test');
set role authenticated;
select zz_test.expect_sqlstate(format('select public.dpdp_join_org_via_invite(%L)', :'code_9b'), '22023');
reset role;
select zz_test.assert_true(not exists (select 1 from dpdp.membership m join dpdp.identity i on i.id = m.identity_id
  where i.primary_email = 'revoked-join@x.test'),
  'a revoked code creates no membership, even with no expiry');

-- ---------------------------------------------------------------------
-- 13. The AI link's people list shows ACTIVE members only (0764 section 12,
--     review B4-M2). A pending person is not listed, even with hide-emails off.
-- ---------------------------------------------------------------------
insert into dpdp.identity (id, primary_email) values ('id_pend13', 'pend13@x.test');
insert into dpdp.identity_email (id, identity_id, email, is_primary) values ('ie_pend13', 'id_pend13', 'pend13@x.test', true);
insert into dpdp.membership (id, identity_id, org_id, level, joined_via, state) values ('m_pend13', 'id_pend13', 'org_a', 'staff', 'invited', 'pending');
select zz_test.as_user('owner@firm.test');
set role authenticated;
select public.dpdp_ai_link_create(0, false, 1, 'test link', 'org_a') ->> 'token' as ai_token_13 \gset
reset role;
select zz_test.assert_true(
  not exists (select 1 from jsonb_array_elements(public.dpdp_ai_link_register(:'ai_token_13', 'people') -> 'data') e
              where e ->> 'state' = 'pending'),
  'the AI link people list has no pending member');
select zz_test.assert_true(
  not exists (select 1 from jsonb_array_elements(public.dpdp_ai_link_register(:'ai_token_13', 'people') -> 'data') e
              where e ->> 'who' = 'pend13@x.test'),
  'a pending member e-mail is not in the AI link people list');
select zz_test.assert_true(
  exists (select 1 from jsonb_array_elements(public.dpdp_ai_link_register(:'ai_token_13', 'people') -> 'data') e
          where e ->> 'who' = 'owner@firm.test'),
  'an active member is still listed (hide-emails off shows e-mails)');

-- ---------------------------------------------------------------------
-- 14. The platform owner listing never shows a PENDING owner's e-mail
--     (0764 section 13, review A4-M3). org_p has only a pending owner and an
--     awaiting-confirmation subscription, so it is listed with ownerEmail null.
-- ---------------------------------------------------------------------
insert into dpdp.organisation (id, name, slug, product) values ('org_p', 'Org P', 'org-p', 'firm');
insert into dpdp.identity (id, primary_email) values ('id_pendown', 'pendown@x.test');
insert into dpdp.identity_email (id, identity_id, email, is_primary) values ('ie_pendown', 'id_pendown', 'pendown@x.test', true);
insert into dpdp.membership (id, identity_id, org_id, level, joined_via, state) values ('m_pendown', 'id_pendown', 'org_p', 'owner', 'invited', 'pending');
insert into dpdp.subscription (org_id, trial_ends_at, state, "interval", self_declared_at, self_declared_interval, self_declared_amount_paise)
values ('org_p', (clock_timestamp() at time zone 'UTC'), 'awaiting_confirmation', 'year', (clock_timestamp() at time zone 'UTC'), 'year', 100000);
insert into dpdp.platform_admin (email, note) values ('platform-admin-test@x.test', 'test fixture');
select zz_test.as_user('platform-admin-test@x.test');
set role authenticated;
select public.dpdp_owner_pending_claims() as claims_14 \gset
reset role;
select zz_test.assert_true(
  position('pendown@x.test' in :'claims_14') = 0
  and (select e -> 'ownerEmail' from jsonb_array_elements(:'claims_14'::jsonb) e where e ->> 'orgId' = 'org_p') = 'null'::jsonb,
  'a pending owner e-mail is not in the platform owner listing; org_p shows ownerEmail null');

-- ---------------------------------------------------------------------
-- 15. app_runtime cannot write dpdp.membership directly (migration 0768,
-- review B5 MJ-6). It keeps SELECT. The approval RPC still works when the
-- session runs as app_runtime, because the RPC is SECURITY DEFINER.
-- ---------------------------------------------------------------------
select zz_test.assert_true(has_table_privilege('app_runtime', 'dpdp.membership', 'SELECT'),
  'app_runtime keeps SELECT on dpdp.membership');
select zz_test.assert_true(not has_table_privilege('app_runtime', 'dpdp.membership', 'INSERT')
  and not has_table_privilege('app_runtime', 'dpdp.membership', 'UPDATE')
  and not has_table_privilege('app_runtime', 'dpdp.membership', 'DELETE'),
  'app_runtime has no INSERT, UPDATE or DELETE on dpdp.membership (0768)');
-- Direct writes as app_runtime are refused with SQLSTATE 42501 (insufficient privilege).
-- The pending row from section 13 is the target, so a write that did succeed would change it.
set role app_runtime;
select zz_test.assert_true((select count(*) from dpdp.membership) > 0,
  'app_runtime can still read dpdp.membership');
select zz_test.expect_sqlstate($q$update dpdp.membership set state = 'active' where id = 'm_pend13'$q$, '42501');
select zz_test.expect_sqlstate($q$delete from dpdp.membership where id = 'm_pend13'$q$, '42501');
select zz_test.expect_sqlstate($q$insert into dpdp.membership (id, identity_id, org_id, level, joined_via, state) values ('m_x15', 'id_staff', 'org_a', 'staff', 'invited', 'active')$q$, '42501');
reset role;
select zz_test.assert_true(
  (select state = 'pending' from dpdp.membership where id = 'm_pend13'),
  'the pending row from section 13 is still pending after the refused writes');

-- A pending staff member is approved by the owner while the session runs as app_runtime.
insert into dpdp.identity (id, primary_email) values ('id_p15', 'pend15@x.test');
insert into dpdp.identity_email (id, identity_id, email, is_primary) values ('ie_p15', 'id_p15', 'pend15@x.test', true);
insert into dpdp.membership (id, identity_id, org_id, level, joined_via, state) values ('m_p15', 'id_p15', 'org_a', 'staff', 'invited', 'pending');
select zz_test.as_user('owner@firm.test');
set role app_runtime;
select public.dpdp_approve_member('org_a', 'm_p15') ->> 'ok' as approved_15 \gset
reset role;
select zz_test.assert_true(:'approved_15' = 'true',
  'the approve RPC works when the caller is app_runtime (SECURITY DEFINER writes the row)');
select zz_test.assert_true((select state = 'active' from dpdp.membership where id = 'm_p15'),
  'the approved person is now active');

-- ---------------------------------------------------------------------
-- 16. The AI link's job rows never show a PENDING assignee's e-mail (0764
-- section 14, review B5 m-1). The link from section 13 has hide-emails OFF, so
-- before this change a pending assignee's e-mail would have appeared. An ACTIVE
-- assignee's e-mail still appears: that is the owner's choice when hide-emails is off.
-- ---------------------------------------------------------------------
insert into dpdp.identity (id, primary_email) values ('id_p16', 'pend16@x.test');
insert into dpdp.identity_email (id, identity_id, email, is_primary) values ('ie_p16', 'id_p16', 'pend16@x.test', true);
insert into dpdp.membership (id, identity_id, org_id, level, joined_via, state) values ('m_p16', 'id_p16', 'org_a', 'staff', 'invited', 'pending');
select public.dpdp__instantiate_obligations('org_a', 'id_owner') as made_16 \gset
create temp table t16 as
  select o.id, row_number() over (order by o.id) as rn from dpdp.obligation o where o.org_id = 'org_a';
select zz_test.assert_true((select count(*) from t16) >= 2, 'org_a has at least two obligations to assign');
update dpdp.obligation set assigned_person_id = 'id_p16' where id = (select id from t16 where rn = 1);
update dpdp.obligation set assigned_person_id = 'id_staff' where id = (select id from t16 where rn = 2);
select zz_test.assert_true(
  position('pend16@x.test' in public.dpdp_ai_link_jobs(:'ai_token_13')::text) = 0,
  'a pending assignee e-mail is not in the AI link job rows');
select zz_test.assert_true(
  position('staff@firm.test' in public.dpdp_ai_link_jobs(:'ai_token_13')::text) > 0,
  'an active assignee e-mail still shows in the job rows when hide-emails is off');

-- ---------------------------------------------------------------------
-- 17. Erasure leaves no e-mail address in the event table (fix round 2, audit M3).
-- dpdp.event rows are hash-chained and cannot be rewritten, so the events that 0764 writes
-- must never carry an address in their text or actor label. Every e-mail address of
-- every test person is checked against the events 0764 writes (the join, approve, decline,
-- revoke, owner-invite and create-organisation events from the sections above).
-- ---------------------------------------------------------------------
select zz_test.assert_true(
  (select count(*) from dpdp.event where kind in ('membership_requested', 'membership_approved', 'membership_declined', 'invite_revoked',
     'owner_invite_accepted', 'owner_invite_withdrawn', 'owner_invite_sent', 'organisation_created', 'membership_named_in_role')) >= 3,
  'the 0764 events exist, so the e-mail check below is not empty');
select zz_test.assert_true(
  (select count(*) from dpdp.event e join dpdp.identity i
     on position(lower(i.primary_email) in lower(coalesce(e.summary, '') || ' ' || coalesce(e.actor_label, '') || ' ' || coalesce(e.detail, ''))) > 0
   where e.kind in ('membership_requested', 'membership_approved', 'membership_declined', 'invite_revoked',
     'owner_invite_accepted', 'owner_invite_withdrawn', 'owner_invite_sent', 'organisation_created', 'membership_named_in_role')) = 0,
  'no event written by 0764 contains an e-mail address in its summary, detail or actor label');
-- Erase the person who joined by invite code. Afterwards no event names them, and the link to their identity is gone.
select i.id as erase_id from dpdp.identity i where i.primary_email = 'joiner@x.test' \gset
select zz_test.assert_true(
  (select count(*) from dpdp.event where actor_identity_id = :'erase_id') >= 1,
  'before erasure at least one event is linked to the joiner');
select zz_test.assert_true((dpdp.erase_person(:'erase_id', 'test') ->> 'ok') = 'true', 'erase_person succeeds for the joiner');
select zz_test.assert_true(
  (select count(*) from dpdp.event where actor_identity_id = :'erase_id') = 0
  and (select count(*) from dpdp.event e
        where position('joiner@x.test' in lower(coalesce(e.summary, '') || ' ' || coalesce(e.actor_label, '') || ' ' || coalesce(e.detail, ''))) > 0) = 0,
  'after erasure no event is linked to the joiner and none contains the joiner e-mail address');

-- ---------------------------------------------------------------------
-- DPDP-016 (2026-12-23): the EXISTING invite paths against 0764. Sections 18 to 21 were added for P07 step DPDP-016.
-- The data in sections 18 and 19 was written by 0764_pre_fixture.sql BEFORE 0764 ran, the way the app wrote it
-- before: an invite link with no expiry, an active staff member, and a client owner who was active and could sign.
-- The two existing paths under test are public.dpdp_my_org_invite_link (the owner's link) and
-- public.dpdp_create_client_org (a firm adds a client and names its owner by e-mail).
-- ---------------------------------------------------------------------

-- ---------------------------------------------------------------------
-- 18. An invite link issued BEFORE 0764 still works. 0764 gave it an expiry (7 days from when 0764 ran) and nothing else:
--     the code is unchanged, the people already in the organisation are unchanged, and a person who uses the old link now
--     becomes a PENDING request that an owner must approve (before 0764 they were let in at once).
-- ---------------------------------------------------------------------
select zz_test.assert_true(
  (select count(*) = 1 and bool_and(i.code = b.code and i.created_at = b.created_at) from dpdp.org_invite i join zz_pre0764.invite_before b on b.org_id = i.org_id where i.org_id = 'org_old'),
  '18a the old invite code and its creation time are unchanged by 0764');
select zz_test.assert_true(
  (select code like 'enc1:%' and code_hash = dpdp.invite_code_hash('OLDLINK1') from dpdp.org_invite where org_id = 'org_old'),
  '18a2 the old code is stored the live way (encrypted, with its digest), so the joins below use an old encrypted code');
select zz_test.assert_true(
  (select expires_at > (clock_timestamp() at time zone 'UTC') + interval '6 days' and expires_at <= (clock_timestamp() at time zone 'UTC') + interval '7 days 1 minute' and revoked_at is null
   from dpdp.org_invite where org_id = 'org_old'),
  '18b the old link now expires about 7 days after 0764 ran, and is not revoked');
-- Every old membership row is exactly as before (the whole old row is contained in the row now).
select zz_test.assert_true(
  (select count(*) = 3 and bool_and(to_jsonb(m) @> b.j) from dpdp.membership m join zz_pre0764.membership_before b on b.id = m.id),
  '18c the old owner, the old staff member and the old client owner rows are unchanged by 0764');
select zz_test.assert_true(
  (select state = 'active' and can_sign from dpdp.membership where id = 'm_oldclientowner'),
  '18d a client owner created before 0764 is still active and can still sign (0764 only changes who is added from now on)');

-- The old owner still gets the same code from dpdp_my_org_invite_link (it is live, so it is returned unchanged).
select zz_test.as_user('oldowner@fixture.test');
set role authenticated;
select zz_test.assert_true((public.dpdp_my_org_invite_link('org_old') ->> 'code') = 'OLDLINK1', '18e the owner is shown the old code, not a new one');
reset role;
-- The old staff member is not an owner, so still cannot see the link.
select zz_test.as_user('oldstaff@fixture.test');
set role authenticated;
select zz_test.expect_sqlstate($q$select public.dpdp_my_org_invite_link('org_old')$q$, '42501');
reset role;

-- A stranger uses the old code (typed in lower case with spaces, as people do): a PENDING request, no access.
select zz_test.as_user('oldjoiner1@fixture.test');
set role authenticated;
select public.dpdp_join_org_via_invite('  oldlink1 ') as old_join_1 \gset
reset role;
select zz_test.assert_true((:'old_join_1'::jsonb ->> 'ok') = 'true' and (:'old_join_1'::jsonb ->> 'pending') = 'true' and (:'old_join_1'::jsonb ->> 'alreadyMember') = 'false',
  '18f the old link still works, and the result is a pending request');
select zz_test.assert_true(
  (select state = 'pending' and level = 'staff' from dpdp.membership m join dpdp.identity i on i.id = m.identity_id where i.primary_email = 'oldjoiner1@fixture.test' and m.org_id = 'org_old'),
  '18g the person who used the old link is pending staff, not active');
select zz_test.as_user('oldjoiner1@fixture.test');
set role authenticated;
select zz_test.expect_sqlstate($q$select public.dpdp_my_page('org_old')$q$, '42501');
reset role;

-- The old staff member, already active, uses the old link: still active, nothing re-opened.
select zz_test.as_user('oldstaff@fixture.test');
set role authenticated;
select public.dpdp_join_org_via_invite('OLDLINK1') as old_join_staff \gset
reset role;
select zz_test.assert_true((:'old_join_staff'::jsonb ->> 'alreadyMember') = 'true' and (:'old_join_staff'::jsonb ->> 'pending') = 'false', '18h an active member using the old link is just confirmed');
select zz_test.assert_true((select state = 'active' from dpdp.membership where id = 'm_oldstaff'), '18i the active member was not set back to pending');

-- The owner approves the request (this time with the session running as app_runtime, as the live app does).
select m.id as old_j1 from dpdp.membership m join dpdp.identity i on i.id = m.identity_id where i.primary_email = 'oldjoiner1@fixture.test' and m.org_id = 'org_old' \gset
select zz_test.as_user('oldstaff@fixture.test');
set role app_runtime;
select zz_test.expect_sqlstate(format('select public.dpdp_approve_member(%L, %L)', 'org_old', :'old_j1'), '42501');   -- staff cannot approve
reset role;
select zz_test.as_user('oldowner@fixture.test');
set role app_runtime;
select public.dpdp_approve_member('org_old', :'old_j1') ->> 'ok' as old_approved \gset
reset role;
select zz_test.assert_true(:'old_approved' = 'true' and (select state = 'active' from dpdp.membership where id = :'old_j1'), '18j only the owner can approve, and then the person is active');
select zz_test.as_user('oldjoiner1@fixture.test');
set role authenticated;
select zz_test.assert_true(public.dpdp_my_page('org_old') is not null, '18k after approval the person has access');
reset role;

-- The old link is reusable (it is not used up by one person) and a second person is pending again.
select zz_test.as_user('oldjoiner2@fixture.test');
set role authenticated;
select zz_test.assert_true((public.dpdp_join_org_via_invite('OLDLINK1') ->> 'pending') = 'true', '18l the old link works for a second person, who is also pending');
reset role;

-- The old link does not live forever: once its 7 days are over it is refused.
update dpdp.org_invite set expires_at = (clock_timestamp() at time zone 'UTC') - interval '1 minute' where org_id = 'org_old';
select zz_test.as_user('oldjoiner3@fixture.test');
set role authenticated;
select zz_test.expect_sqlstate($q$select public.dpdp_join_org_via_invite('OLDLINK1')$q$, '22023');
reset role;

-- ---------------------------------------------------------------------
-- 19. The client-creation path, start to finish, and the invite link that follows it. Section 7 stops when the invited owner
--     accepts. This continues: the firm member who created the client cannot issue the client's link (owner only); the new
--     owner can; a person who uses that link is pending; only the client's owner can approve; the creating firm member cannot.
--     (client_org and client-owner@x.test come from section 7.)
-- ---------------------------------------------------------------------
select zz_test.as_user('owner@firm.test');
set role authenticated;
select zz_test.expect_sqlstate(format('select public.dpdp_my_org_invite_link(%L)', :'client_org'), '42501');   -- the creating firm member is staff of the client, not owner
reset role;
select zz_test.as_user('client-owner@x.test');
set role authenticated;
select public.dpdp_my_org_invite_link(:'client_org') ->> 'code' as client_code \gset
reset role;
select zz_test.assert_true(length(:'client_code') = 8, '19a the accepted client owner gets a client invite link');
select zz_test.as_user('client-joiner@x.test');
set role authenticated;
select public.dpdp_join_org_via_invite(:'client_code') ->> 'pending' as client_join_pending \gset
reset role;
select zz_test.assert_true(:'client_join_pending' = 'true', '19b a person who uses the client link is pending');
select m.id as client_j from dpdp.membership m join dpdp.identity i on i.id = m.identity_id where i.primary_email = 'client-joiner@x.test' and m.org_id = :'client_org' \gset
select zz_test.as_user('owner@firm.test');
set role authenticated;
select zz_test.expect_sqlstate(format('select public.dpdp_approve_member(%L, %L)', :'client_org', :'client_j'), '42501');   -- the creating firm member cannot approve for the client
reset role;
select zz_test.assert_true((select state = 'pending' from dpdp.membership where id = :'client_j'), '19c the request is still pending after the firm member tried to approve it');
select zz_test.as_user('client-owner@x.test');
set role authenticated;
select public.dpdp_approve_member(:'client_org', :'client_j') ->> 'ok' as client_approved \gset
reset role;
select zz_test.assert_true(:'client_approved' = 'true' and (select state = 'active' from dpdp.membership where id = :'client_j'), '19d the client owner approves, and the person is active');

-- ---------------------------------------------------------------------
-- 20. A client created WITHOUT an owner e-mail gets no pending owner and no join link until an owner exists. Nobody can
--     reach the organisation by a link: only the creating member is in it.
-- ---------------------------------------------------------------------
select zz_test.as_user('owner@firm.test');
set role authenticated;
select public.dpdp_create_client_org('Client No Owner', 'firm', null, null) ->> 'orgId' as client_noowner \gset
reset role;
select zz_test.assert_true(
  (select count(*) = 1 and bool_and(level = 'staff' and state = 'active') from dpdp.membership where org_id = :'client_noowner'),
  '20a a client created with no owner e-mail holds only the creating member, as active staff');
select zz_test.assert_true(not exists (select 1 from dpdp.org_invite where org_id = :'client_noowner'), '20b and no invite link exists for it');
select zz_test.as_user('owner@firm.test');
set role authenticated;
select zz_test.expect_sqlstate(format('select public.dpdp_my_org_invite_link(%L)', :'client_noowner'), '42501');
reset role;

-- ---------------------------------------------------------------------
-- 21. Clean up the DPDP-016 fingerprint schema.
-- ---------------------------------------------------------------------
drop schema zz_pre0764 cascade;

-- Remove the helper schema so nothing is left behind in the test database.
drop schema zz_test cascade;
