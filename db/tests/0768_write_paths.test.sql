-- Why this file exists: P07 (DPDP), step DPDP-015, 2026-12-23.
-- Migration 0768 takes INSERT, UPDATE and DELETE on dpdp.membership away from the app_runtime role. The claim
-- is that nothing the app does needs that grant, because every function that writes the table is SECURITY
-- DEFINER (it runs with its owner's rights). This file tests the claim against EVERY existing write path:
--   Part 1  lists the write paths from the database catalog (the same idea as grepping the migrations for
--           "insert into / update / delete from dpdp.membership", but it follows renames such as 0734's
--           dpdp_create_client_org -> dpdp__create_client_org_core) and fails if the list is not the expected one,
--           so a NEW write path cannot be added without someone extending this test.
--   Part 2  checks that app_runtime keeps SELECT and cannot INSERT, UPDATE or DELETE dpdp.membership directly.
--   Part 3  calls each public path AS app_runtime, signed in as the right kind of person, and checks it succeeds and
--           that the membership table changed the way the path says it does.
--   Part 4  covers the paths app_runtime is not allowed to call itself (internal helpers, erasure).
-- The grep behind Part 1 (run on 2026-12-23 over db/reference-migrations-*, db/pending-migrations):
--   grep -n -i -E "(insert into|update|delete from) dpdp\.membership" -r db --include=*.sql   (ignore */down/*)
-- Test database only. Run after the 0764 assertions: some of these paths write e-mail addresses into History
-- rows (see the FINDING F-2 notice at the end), which the 0764 assertions would otherwise trip over.
-- All names and e-mail addresses are made-up fixtures on the reserved .test domain.
\set ON_ERROR_STOP on

create schema zz_wp;
grant usage on schema zz_wp to public;
create table zz_wp.run_started as select (clock_timestamp() at time zone 'UTC') as at;

-- ---- helpers ------------------------------------------------------------------------------------------------
create function zz_wp.ok(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'ASSERT FAILED: %', p_msg; end if;
end $$;

-- Run one statement that returns jsonb AS app_runtime, signed in as p_email (the stub auth.jwt() reads the claims).
create function zz_wp.as_app(p_email text, p_sql text) returns jsonb language plpgsql as $$
declare
  v jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('email', p_email)::text, true);
  set local role app_runtime;
  execute p_sql into v;
  reset role;
  return v;
end $$;

-- Passes only if the statement, run as app_runtime, fails with the given SQLSTATE. The "it succeeded" failure is
-- raised outside the block that catches errors (same rule as zz_test.expect_sqlstate in 0764's test).
create function zz_wp.app_must_fail(p_email text, p_sql text, p_state text) returns void language plpgsql as $$
declare
  v_failed boolean := false;
  v_state text;
  v_msg text;
begin
  begin
    perform set_config('request.jwt.claims', json_build_object('email', p_email)::text, true);
    set local role app_runtime;
    execute p_sql;
    reset role;
  exception when others then
    v_failed := true; v_state := sqlstate; v_msg := sqlerrm;
  end;
  if not v_failed then raise exception 'ASSERT FAILED: expected SQLSTATE % but the statement succeeded as app_runtime: %', p_state, p_sql; end if;
  if v_state is distinct from p_state then raise exception 'ASSERT FAILED: expected SQLSTATE % but got % (%) for: %', p_state, v_state, v_msg, p_sql; end if;
end $$;

-- ---- Part 1: the write paths, listed from the catalog ----------------------------------------------------------
-- Direct writers: a function whose body inserts into, updates or deletes from dpdp.membership.
-- Callers: functions whose body calls one of those (and so on, up to 4 levels). Names only; overloads share a name.
do $$
declare
  v_direct text[];
  v_all text[];
  v_expected_direct constant text[] := array[
    'dpdp.erase_person',
    'public.dpdp__create_client_org_core', 'public.dpdp__create_my_org_core', 'public.dpdp__find_or_create_membership',
    'public.dpdp_accept_owner_invite', 'public.dpdp_acknowledge_welcome', 'public.dpdp_approve_member',
    'public.dpdp_complete_owner_first_visit', 'public.dpdp_confirm_ai_draft', 'public.dpdp_decline_member',
    'public.dpdp_flag_not_me', 'public.dpdp_invite_owner', 'public.dpdp_join_org_via_invite',
    'public.dpdp_owner_confirm_setup', 'public.dpdp_queue_owner_invite', 'public.dpdp_set_contact_kind', 'public.dpdp_withdraw_owner_invite'];
  v_expected_callers constant text[] := array[
    'public.dpdp__open_account_core', 'public.dpdp_assign_person', 'public.dpdp_create_client_org',
    'public.dpdp_create_my_org', 'public.dpdp_open_account'];
begin
  select array_agg(distinct n.nspname || '.' || p.proname order by n.nspname || '.' || p.proname) into v_direct
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname not in ('pg_catalog', 'information_schema') and p.prokind = 'f'
    and p.prosrc ~* '(insert[[:space:]]+into|update|delete[[:space:]]+from)[[:space:]]+dpdp\.membership\y';

  with recursive fn as (
    select p.oid, n.nspname || '.' || p.proname as nm, p.proname, p.prosrc
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema') and p.prokind = 'f'
  ), closure as (
    select f.oid, f.nm, f.proname, 0 as depth from fn f
    where f.prosrc ~* '(insert[[:space:]]+into|update|delete[[:space:]]+from)[[:space:]]+dpdp\.membership\y'
    union
    select f.oid, f.nm, f.proname, c.depth + 1 from fn f join closure c on f.prosrc ~ (c.proname || '[[:space:]]*\(') and f.oid <> c.oid
    where c.depth < 4
  )
  select array_agg(distinct nm order by nm) into v_all from closure;

  -- Sort both sides the same way before comparing. proname has the "C" collation but the expected lists carry the database
  -- collation, so on a database built with en_US.utf8 (the CI service container) the two orders can differ. Equal sets must compare equal.
  v_direct := (select array_agg(x order by x collate "C") from unnest(v_direct) x);
  v_all := (select array_agg(x order by x collate "C") from unnest(v_all) x);

  if v_direct is distinct from (select array_agg(x order by x collate "C") from unnest(v_expected_direct) x) then
    raise exception 'ASSERT FAILED: the functions that write dpdp.membership are not the expected 16. Found: %. Add any new one to Part 3 of this file.', v_direct;
  end if;
  if v_all is distinct from (select array_agg(x order by x collate "C") from unnest(v_expected_direct || v_expected_callers) x) then
    raise exception 'ASSERT FAILED: the write paths (direct writers plus their callers) are not the expected 21. Found: %', v_all;
  end if;
  -- Every one of them is SECURITY DEFINER (that is why the revoke is safe).
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where (n.nspname || '.' || p.proname) = any (v_expected_direct) and not p.prosecdef) then
    raise exception 'ASSERT FAILED: a function that writes dpdp.membership is SECURITY INVOKER, so 0768 would break it';
  end if;
  -- And no trigger function writes the table behind the app's back.
  if exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid where not t.tgisinternal and p.prosrc ~* 'dpdp\.membership\y'
             and p.prosrc ~* '(insert[[:space:]]+into|update|delete[[:space:]]+from)[[:space:]]+dpdp\.membership\y') then
    raise exception 'ASSERT FAILED: a trigger function writes dpdp.membership';
  end if;
end $$;

-- ---- Part 2: the direct grant is gone, and the refusal is real ------------------------------------------------------
select zz_wp.ok(has_table_privilege('app_runtime', 'dpdp.membership', 'SELECT'), 'app_runtime keeps SELECT on dpdp.membership');
select zz_wp.ok(not has_table_privilege('app_runtime', 'dpdp.membership', 'INSERT')
  and not has_table_privilege('app_runtime', 'dpdp.membership', 'UPDATE')
  and not has_table_privilege('app_runtime', 'dpdp.membership', 'DELETE'), 'app_runtime has no INSERT, UPDATE or DELETE on dpdp.membership');

-- Fixtures: one organisation with an owner and two staff, all active.
insert into dpdp.organisation (id, name, slug, product) values ('wp_org', 'Org WP Fixture', 'org-wp-fixture', 'firm');
insert into dpdp.identity (id, primary_email) values
  ('id_wp_owner', 'wp-owner@fixture.test'), ('id_wp_staff', 'wp-staff@fixture.test'), ('id_wp_staff2', 'wp-staff2@fixture.test');
insert into dpdp.identity_email (id, identity_id, email, is_primary) values
  ('ie_wp_owner', 'id_wp_owner', 'wp-owner@fixture.test', true), ('ie_wp_staff', 'id_wp_staff', 'wp-staff@fixture.test', true),
  ('ie_wp_staff2', 'id_wp_staff2', 'wp-staff2@fixture.test', true);
insert into dpdp.membership (id, identity_id, org_id, level, joined_via, state) values
  ('m_wp_owner', 'id_wp_owner', 'wp_org', 'owner', 'created', 'active'),
  ('m_wp_staff', 'id_wp_staff', 'wp_org', 'staff', 'invited', 'active'),
  ('m_wp_staff2', 'id_wp_staff2', 'wp_org', 'staff', 'invited', 'active');
update dpdp.membership set can_sign = true where id = 'm_wp_owner';

-- A row that a successful direct write would change.
select zz_wp.app_must_fail('wp-owner@fixture.test', $q$update dpdp.membership set state = 'revoked' where id = 'm_wp_staff'$q$, '42501');
select zz_wp.app_must_fail('wp-owner@fixture.test', $q$delete from dpdp.membership where id = 'm_wp_staff'$q$, '42501');
select zz_wp.app_must_fail('wp-owner@fixture.test', $q$insert into dpdp.membership (id, identity_id, org_id, level, joined_via, state) values ('m_wp_direct', 'id_wp_staff', 'wp_org', 'staff', 'invited', 'active')$q$, '42501');
select zz_wp.ok((select count(*) = 3 and bool_and(state = 'active') from dpdp.membership where org_id = 'wp_org'), 'the refused direct writes changed nothing');
-- SELECT still works as app_runtime (the revoke is on writes only).
select zz_wp.ok((zz_wp.as_app('wp-owner@fixture.test', $q$select to_jsonb((select count(*) from dpdp.membership where org_id = 'wp_org'))$q$))::int = 3, 'app_runtime can still read dpdp.membership');

-- ---- Part 3: every public write path, called as app_runtime ----------------------------------------------------------
-- 3.01 dpdp_acknowledge_welcome (0604): sets first_visit_seen_at on the caller's own row.
select zz_wp.ok((zz_wp.as_app('wp-staff@fixture.test', $q$select public.dpdp_acknowledge_welcome('wp_org')$q$) ->> 'ok') = 'true', '3.01 dpdp_acknowledge_welcome succeeds as app_runtime');
select zz_wp.ok((select first_visit_seen_at is not null from dpdp.membership where id = 'm_wp_staff'), '3.01 first_visit_seen_at was written');

-- 3.02 dpdp_flag_not_me (0604): sets said_not_me_at.
select zz_wp.ok((zz_wp.as_app('wp-staff2@fixture.test', $q$select public.dpdp_flag_not_me('wp_org')$q$) ->> 'ok') = 'true', '3.02 dpdp_flag_not_me succeeds as app_runtime');
select zz_wp.ok((select said_not_me_at is not null from dpdp.membership where id = 'm_wp_staff2'), '3.02 said_not_me_at was written');

-- 3.03 dpdp_my_org_invite_link (read/issue code), then 3.04 dpdp_join_org_via_invite (INSERT, pending).
select (zz_wp.as_app('wp-owner@fixture.test', $q$select public.dpdp_my_org_invite_link('wp_org')$q$) ->> 'code') as wp_code \gset
select zz_wp.ok(length(:'wp_code') = 8, '3.03 the owner gets an invite code as app_runtime');
select zz_wp.ok((zz_wp.as_app('wp-joiner1@fixture.test', format('select public.dpdp_join_org_via_invite(%L)', :'wp_code')) ->> 'pending') = 'true', '3.04 dpdp_join_org_via_invite succeeds as app_runtime');
select zz_wp.ok((select m.state = 'pending' and m.level = 'staff' from dpdp.membership m join dpdp.identity i on i.id = m.identity_id
                 where i.primary_email = 'wp-joiner1@fixture.test' and m.org_id = 'wp_org'), '3.04 the joiner row was inserted as pending staff');
select zz_wp.ok((zz_wp.as_app('wp-joiner2@fixture.test', format('select public.dpdp_join_org_via_invite(%L)', :'wp_code')) ->> 'pending') = 'true', '3.04 a second joiner is also pending');
select m.id as wp_j1 from dpdp.membership m join dpdp.identity i on i.id = m.identity_id where i.primary_email = 'wp-joiner1@fixture.test' and m.org_id = 'wp_org' \gset
select m.id as wp_j2 from dpdp.membership m join dpdp.identity i on i.id = m.identity_id where i.primary_email = 'wp-joiner2@fixture.test' and m.org_id = 'wp_org' \gset

-- 3.05 dpdp_approve_member (UPDATE to active) and 3.06 dpdp_decline_member (UPDATE to revoked).
select zz_wp.ok((zz_wp.as_app('wp-owner@fixture.test', format('select public.dpdp_approve_member(%L, %L)', 'wp_org', :'wp_j1')) ->> 'ok') = 'true', '3.05 dpdp_approve_member succeeds as app_runtime');
select zz_wp.ok((select state = 'active' from dpdp.membership where id = :'wp_j1'), '3.05 the approved row is active');
select zz_wp.ok((zz_wp.as_app('wp-owner@fixture.test', format('select public.dpdp_decline_member(%L, %L)', 'wp_org', :'wp_j2')) ->> 'ok') = 'true', '3.06 dpdp_decline_member succeeds as app_runtime');
select zz_wp.ok((select state = 'revoked' and revoked_at is not null from dpdp.membership where id = :'wp_j2'), '3.06 the declined row is revoked');

-- 3.07 dpdp_invite_owner (INSERT pending owner), 3.08 dpdp_accept_owner_invite (UPDATE to active, can_sign),
-- 3.09 dpdp_withdraw_owner_invite (UPDATE to revoked).
select zz_wp.ok((zz_wp.as_app('wp-owner@fixture.test', $q$select public.dpdp_invite_owner('wp_org', 'wp-newowner@fixture.test')$q$) ->> 'ok') = 'true', '3.07 dpdp_invite_owner succeeds as app_runtime');
select zz_wp.ok((select m.state = 'pending' and m.level = 'owner' and not m.can_sign from dpdp.membership m join dpdp.identity i on i.id = m.identity_id
                 where i.primary_email = 'wp-newowner@fixture.test' and m.org_id = 'wp_org'), '3.07 the invited owner row is pending, not signing');
select zz_wp.ok((zz_wp.as_app('wp-newowner@fixture.test', $q$select public.dpdp_accept_owner_invite('wp_org')$q$) ->> 'ok') = 'true', '3.08 dpdp_accept_owner_invite succeeds as app_runtime');
select zz_wp.ok((select m.state = 'active' and m.can_sign from dpdp.membership m join dpdp.identity i on i.id = m.identity_id
                 where i.primary_email = 'wp-newowner@fixture.test' and m.org_id = 'wp_org'), '3.08 the accepted owner is active and can sign');
select zz_wp.ok((zz_wp.as_app('wp-owner@fixture.test', $q$select public.dpdp_invite_owner('wp_org', 'wp-withdrawn@fixture.test')$q$) ->> 'ok') = 'true', '3.09 a second owner invitation is sent');
select m.id as wp_wd from dpdp.membership m join dpdp.identity i on i.id = m.identity_id where i.primary_email = 'wp-withdrawn@fixture.test' and m.org_id = 'wp_org' \gset
select zz_wp.ok((zz_wp.as_app('wp-owner@fixture.test', format('select public.dpdp_withdraw_owner_invite(%L, %L)', 'wp_org', :'wp_wd')) ->> 'ok') = 'true', '3.09 dpdp_withdraw_owner_invite succeeds as app_runtime');
select zz_wp.ok((select state = 'revoked' from dpdp.membership where id = :'wp_wd'), '3.09 the withdrawn invitation is revoked');

-- 3.10 dpdp_create_client_org (public wrapper) -> dpdp__create_client_org_core (INSERT staff + pending owner).
select zz_wp.as_app('wp-staff@fixture.test', $q$select public.dpdp_create_client_org('WP Client Fixture', 'firm', 'wp-clientowner@fixture.test', null)$q$) ->> 'orgId' as wp_client \gset
select zz_wp.ok(:'wp_client' is not null and length(:'wp_client') > 0, '3.10 dpdp_create_client_org succeeds as app_runtime');
select zz_wp.ok((select count(*) = 2 from dpdp.membership where org_id = :'wp_client'), '3.10 two membership rows were inserted (the creating member and the invited owner)');
select zz_wp.ok((select m.state = 'pending' and m.level = 'owner' from dpdp.membership m join dpdp.identity i on i.id = m.identity_id
                 where i.primary_email = 'wp-clientowner@fixture.test' and m.org_id = :'wp_client'), '3.10 the client owner row is pending');
-- 3.11 the core function directly (app_runtime holds EXECUTE on it).
select zz_wp.ok((zz_wp.as_app('wp-staff@fixture.test', $q$select public.dpdp__create_client_org_core('WP Client Core Fixture', 'institution', null)$q$) ->> 'ok') = 'true', '3.11 dpdp__create_client_org_core succeeds as app_runtime');

-- 3.12 dpdp_create_my_org (public) -> dpdp__create_my_org_core (INSERT owner, then can_sign UPDATE). Needs the terms box ticked.
select dpdp.terms_current_version() as wp_terms \gset
select zz_wp.as_app('wp-creator@fixture.test', format('select public.dpdp_create_my_org(%L, %L, null, %L, true)', 'WP Own Org Fixture', 'firm', :'wp_terms')) ->> 'orgId' as wp_own \gset
select zz_wp.ok(:'wp_own' is not null and length(:'wp_own') > 0, '3.12 dpdp_create_my_org succeeds as app_runtime');
select zz_wp.ok((select m.level = 'owner' and m.state = 'active' and m.can_sign from dpdp.membership m join dpdp.identity i on i.id = m.identity_id
                 where i.primary_email = 'wp-creator@fixture.test' and m.org_id = :'wp_own'), '3.12 the creator is an active owner who can sign');

-- 3.13 dpdp_open_account (public) -> dpdp__open_account_core -> dpdp_create_my_org -> dpdp__create_my_org_core.
select zz_wp.as_app('wp-opener@fixture.test', format('select public.dpdp_open_account(%L, %L, null, null, null, null, null, null, null, %L, true)', 'institution', 'WP Opened Fixture', :'wp_terms')) ->> 'orgId' as wp_open \gset
select zz_wp.ok(:'wp_open' is not null and length(:'wp_open') > 0, '3.13 dpdp_open_account succeeds as app_runtime');
select zz_wp.ok((select count(*) = 1 and bool_and(m.level = 'owner' and m.state = 'active') from dpdp.membership m where m.org_id = :'wp_open'), '3.13 the opener is the one active owner');

-- 3.14 dpdp_complete_owner_first_visit (UPDATE first_visit_seen_at; INSERT via dpdp__find_or_create_membership).
--      The owner names a person for the first job area found in the organisation.
select public.dpdp__instantiate_obligations('wp_org', 'id_wp_owner') as wp_jobs \gset
select t.role_tag as wp_area from dpdp.obligation o join dpdp.obligation_template t on t.id = o.template_id
  where o.org_id = 'wp_org' and t.role_tag is not null and coalesce(t.applies_when -> 'grp' = 'true'::jsonb, false) = false order by t.role_tag limit 1 \gset
select zz_wp.ok(:'wp_area' is not null and length(:'wp_area') > 0, '3.14 the fixture organisation has a job area to name a person for');
select zz_wp.ok((zz_wp.as_app('wp-owner@fixture.test', format('select public.dpdp_complete_owner_first_visit(%L, %L::jsonb)', 'wp_org',
    json_build_array(json_build_object('area', :'wp_area', 'emails', json_build_array('wp-named@fixture.test')))::text)) ->> 'ok') = 'true',
  '3.14 dpdp_complete_owner_first_visit succeeds as app_runtime');
select zz_wp.ok((select m.state = 'active' and m.level = 'staff' and m.joined_via = 'named_in_role' from dpdp.membership m join dpdp.identity i on i.id = m.identity_id
                 where i.primary_email = 'wp-named@fixture.test' and m.org_id = 'wp_org'), '3.14 the named person got a membership row through the helper');
select zz_wp.ok((select first_visit_seen_at is not null from dpdp.membership where id = 'm_wp_owner'), '3.14 the owner first_visit_seen_at was written');

select zz_wp.ok((zz_wp.as_app('wp-owner@fixture.test', format('select public.dpdp_complete_owner_first_visit(%L, %L::jsonb)', 'wp_org',
    json_build_array(json_build_object('area', :'wp_area', 'na', true))::text)) ->> 'ok') = 'true', '3.14 the does-not-apply branch succeeds');
update dpdp.obligation set state = 'open' where org_id = 'wp_org' and state = 'not_applicable';

-- 3.15 dpdp_assign_person (INSERT via dpdp__find_or_create_membership).
select o.id as wp_ob from dpdp.obligation o where o.org_id = 'wp_org' and o.state not in ('closed', 'submitted', 'not_applicable') order by o.id limit 1 \gset
select zz_wp.ok((zz_wp.as_app('wp-owner@fixture.test', format('select public.dpdp_assign_person(%L, %L)', :'wp_ob', 'wp-assigned@fixture.test')) ->> 'ok') = 'true', '3.15 dpdp_assign_person succeeds as app_runtime');
select zz_wp.ok((select m.state = 'active' and m.joined_via = 'named_in_role' from dpdp.membership m join dpdp.identity i on i.id = m.identity_id
                 where i.primary_email = 'wp-assigned@fixture.test' and m.org_id = 'wp_org'), '3.15 the assigned person got a membership row');

-- 3.16 dpdp_owner_confirm_setup (UPDATE first_visit_seen_at). Only meaningful when a CA set the organisation up.
update dpdp.organisation set set_up_by_membership_id = 'm_wp_staff' where id = 'wp_org';
select zz_wp.ok((zz_wp.as_app('wp-owner@fixture.test', $q$select public.dpdp_owner_confirm_setup('wp_org')$q$) ->> 'ok') = 'true', '3.16 dpdp_owner_confirm_setup succeeds as app_runtime');
select zz_wp.ok((select owner_confirmed_at is not null from dpdp.organisation where id = 'wp_org'), '3.16 the organisation was marked confirmed');

-- 3.17 dpdp_confirm_ai_draft (INSERT via the ADD_PERSON verb). The draft is made by the owner's own AI link.
insert into dpdp.ai_link (id, org_id, identity_id, token_hash, expires_at, membership_id, authority_level, created_by_membership_id)
  values ('wp_link', 'wp_org', 'id_wp_owner', encode(sha256(convert_to('wp-link-token', 'UTF8')), 'hex'), (clock_timestamp() at time zone 'UTC') + interval '1 day', 'm_wp_owner', 1, 'm_wp_owner');
insert into dpdp.ai_draft (id, ai_link_id, membership_id, org_id, verb, payload, expires_at, confirm_token_hash)
  values ('wp_draft', 'wp_link', 'm_wp_owner', 'wp_org', 'ADD_PERSON', '{"email": "wp-ai-added@fixture.test"}'::jsonb,
          (clock_timestamp() at time zone 'UTC') + interval '1 hour', encode(sha256(convert_to('wp-draft-token', 'UTF8')), 'hex'));
select zz_wp.ok((zz_wp.as_app('wp-owner@fixture.test', $q$select public.dpdp_confirm_ai_draft('wp_draft', 'wp-draft-token')$q$) ->> 'ok') = 'true', '3.17 dpdp_confirm_ai_draft succeeds as app_runtime');
select zz_wp.ok((select m.state = 'active' and m.joined_via = 'named_in_role' from dpdp.membership m join dpdp.identity i on i.id = m.identity_id
                 where i.primary_email = 'wp-ai-added@fixture.test' and m.org_id = 'wp_org'), '3.17 the person added by the AI draft got a membership row');

-- 3.18 dpdp_set_contact_kind (0773): sets contact_kind on a member of the organisation.
select zz_wp.ok((zz_wp.as_app('wp-owner@fixture.test', $q$select public.dpdp_set_contact_kind('wp_org', 'wp-staff@fixture.test', 'vendor')$q$) ->> 'ok') = 'true', '3.18 dpdp_set_contact_kind succeeds as app_runtime');
select zz_wp.ok((select contact_kind = 'vendor' from dpdp.membership where id = 'm_wp_staff'), '3.18 contact_kind was written');

-- ---- Part 4: the writers that app_runtime may NOT call itself ---------------------------------------------------------
-- Internal helpers: reached only through the paths above (3.12, 3.13 for the org core; 3.14, 3.15 for find_or_create).
-- erasure: no function calls it and nobody but the owner role can run it, so it is not an app_runtime path.
select zz_wp.ok(not has_function_privilege('app_runtime', 'public.dpdp__find_or_create_membership(text, text)', 'execute'), '4.1 app_runtime cannot call dpdp__find_or_create_membership directly');
select zz_wp.ok(not has_function_privilege('app_runtime', 'public.dpdp__create_my_org_core(text, text, text)', 'execute'), '4.2 app_runtime cannot call dpdp__create_my_org_core directly');
select zz_wp.ok(not has_function_privilege('app_runtime', 'dpdp.erase_person(text, text)', 'execute')
  and not has_function_privilege('authenticated', 'dpdp.erase_person(text, text)', 'execute')
  and not has_function_privilege('service_role', 'dpdp.erase_person(text, text)', 'execute'), '4.3 dpdp.erase_person is not executable by app_runtime, authenticated or service_role');
select zz_wp.app_must_fail('wp-owner@fixture.test', $q$select public.dpdp__find_or_create_membership('wp_org', 'id_wp_staff')$q$, '42501');
select zz_wp.app_must_fail('wp-owner@fixture.test', $q$select dpdp.erase_person('id_wp_staff', 'test')$q$, '42501');
select zz_wp.ok((select count(*) from dpdp.membership where id = 'm_wp_staff' and state = 'active') = 1, '4.x the refused helper calls changed nothing');

-- ---- 0771 (finding F-2): the History rows written by the seven redefined functions carry no e-mail address ---------------
do $$
declare
  v_kinds constant text[] := array['membership_first_visit_acknowledged', 'membership_said_not_me', 'organisation_owner_confirmed',
    'membership_named_in_role', 'obligation_not_my_job', 'obligation_assigned', 'ai_draft_confirmed', 'organisation_created'];
  v_missing text;
  v_bad text;
  v_other text;
begin
  select string_agg(k, ', ') into v_missing from unnest(v_kinds) k
  where not exists (select 1 from dpdp.event e where e.kind = k and e.occurred_at >= (select at from zz_wp.run_started));
  if v_missing is not null then raise exception 'ASSERT FAILED: no History row was written for: %, so the e-mail check proves nothing', v_missing; end if;
  select string_agg(distinct e.kind, ', ') into v_bad from dpdp.event e
  where e.occurred_at >= (select at from zz_wp.run_started) and e.kind = any (v_kinds)
    and position('@' in coalesce(e.summary, '') || ' ' || coalesce(e.actor_label, '') || ' ' || coalesce(e.detail, '')) > 0;
  if v_bad is not null then raise exception 'ASSERT FAILED: these History kinds still contain an e-mail address: %', v_bad; end if;
  -- Writers outside F-2's list are reported, not failed.
  select string_agg(distinct e.kind, ', ' order by e.kind) into v_other from dpdp.event e
  where e.occurred_at >= (select at from zz_wp.run_started)
    and position('@' in coalesce(e.summary, '') || ' ' || coalesce(e.actor_label, '') || ' ' || coalesce(e.detail, '')) > 0;
  if v_other is not null then raise notice 'OPEN: other History kinds still contain an e-mail address: %', v_other; end if;
end $$;

drop schema zz_wp cascade;
