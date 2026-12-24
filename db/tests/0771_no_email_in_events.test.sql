-- Why this file exists: P07 (DPDP), finding F-2. No History (dpdp.event) row written by the app may carry an e-mail
-- address: the record is hash-chained and append-only, so an address written there cannot be erased.
--   Part 1  pins the list of functions that write History (from the catalog). A new writer fails this file.
--   Part 2  reads every writer's body and fails if a call passes a variable that holds an e-mail address.
--   Part 3  calls the writers fixed by 0771 that 0768_write_paths.test.sql does not already call.
--   Part 4  fails if ANY History row written after 0771 was applied, by any test file, contains '@'.
-- Test database only; made-up fixtures on the reserved .test domain. Run it last.
\set ON_ERROR_STOP on

-- ---- Part 1 ------------------------------------------------------------------------------------------------
do $$
declare
  v_expected constant text[] := array[
    'dpdp.icp_add_starter',
    'dpdp.save_item_answers',
    'dpdp.apply_email_action',
    'dpdp.billing_unsubscribe',
    'dpdp.unsubscribe',
    'public.dpdp__create_client_org_core',
    'public.dpdp__create_my_org_core',
    'public.dpdp__declare_payment_core',
    'public.dpdp__instantiate_obligations',
    'public.dpdp__open_account_core',
    'public.dpdp__partner_event',
    'public.dpdp__partner_try_activate',
    'public.dpdp__pay_begin_core',
    'public.dpdp_accept_owner_invite',
    'public.dpdp_account_choose_plan',
    'public.dpdp_account_save_profile',
    'public.dpdp_acknowledge_welcome',
    'public.dpdp_add_note',
    'public.dpdp_admin_partner_mark_paid',
    'public.dpdp_admin_partner_set_settings',
    'public.dpdp_admin_partner_set_status',
    'public.dpdp_ai_action_undo',
    'public.dpdp_ai_link_action',
    'public.dpdp_ai_link_create',
    'public.dpdp_answer_group',
    'public.dpdp_approve_member',
    'public.dpdp_assign_person',
    'public.dpdp_billing_final_download_mark',
    'public.dpdp_complete_owner_first_visit',
    'public.dpdp_confirm_ai_draft',
    'public.dpdp_consent_withdraw',
    'public.dpdp_create_ai_link',
    'public.dpdp_create_client_org',
    'public.dpdp_create_my_org',
    'public.dpdp_declare_payment',
    'public.dpdp_decline_member',
    'public.dpdp_flag_not_me',
    'public.dpdp_icp_apply_rules',
    'public.dpdp_icp_breach_log',
    'public.dpdp_icp_breach_update',
    'public.dpdp_icp_confirm_items',
    'public.dpdp_icp_erasure_close',
    'public.dpdp_icp_erasure_log',
    'public.dpdp_icp_evidence_add',
    'public.dpdp_icp_evidence_withdraw',
    'public.dpdp_icp_log',
    'public.dpdp_icp_request_close',
    'public.dpdp_icp_request_log',
    'public.dpdp_icp_retire_item',
    'public.dpdp_icp_save_item',
    'public.dpdp_invite_owner',
    'public.dpdp_join_org_via_invite',
    'public.dpdp_locked_answer_grievance',
    'public.dpdp_locked_record_breach',
    'public.dpdp_mark_done',
    'public.dpdp_mark_not_applicable',
    'public.dpdp_owner_confirm_setup',
    'public.dpdp_owner_downgrade_firm',
    'public.dpdp_owner_mark_paid',
    'public.dpdp_owner_reject_payment',
    'public.dpdp_parent_consent',
    'public.dpdp_parent_consent_v2',
    'public.dpdp_publish_page',
    'public.dpdp_save_officer',
    'public.dpdp_save_policy',
    'public.dpdp_unpublish_page',
    'public.dpdp_partner_accept_terms',
    'public.dpdp_partner_save_payout_details',
    'public.dpdp_pay_confirm',
    'public.dpdp_record_confirmed_payment',
    'public.dpdp_queue_owner_invite',
    'public.dpdp_record_share_press',
    'public.dpdp_revoke_ai_link',
    'public.dpdp_revoke_org_invite',
    'public.dpdp_set_due_date',
    'public.dpdp_test_payment',
    'public.dpdp_withdraw_owner_invite'];
  v_new text;
  v_gone text;
begin
  with w as (
    select distinct n.nspname || '.' || p.proname as nm from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname not in ('pg_catalog', 'information_schema')
      and regexp_replace(p.prosrc, '--[^\n]*', '', 'g') ~* '(dpdp__append_event[[:space:]]*\(|dpdp__partner_event[[:space:]]*\(|insert[[:space:]]+into[[:space:]]+dpdp\.event\y)'
      and p.proname <> 'dpdp__append_event'
  )
  select (select string_agg(nm, ', ' order by nm) from w where nm <> all (v_expected)),
         (select string_agg(x, ', ' order by x) from unnest(v_expected) x where x not in (select nm from w))
    into v_new, v_gone;
  if v_new is not null or v_gone is not null then
    raise exception 'ASSERT FAILED: the History writers changed. New (check they write no e-mail, then list them here): %. Gone: %', v_new, v_gone;
  end if;
end $$;

-- ---- Part 2 ------------------------------------------------------------------------------------------------
do $$
declare
  f record;
  v_src text;
  v_vars text[];
  v_call text;
  v_var text;
  v_bad text := '';
begin
  for f in select n.nspname || '.' || p.proname as nm, p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname in ('public', 'dpdp') and p.proname not in ('dpdp__append_event', 'dpdp__partner_event') loop
    v_src := regexp_replace(f.prosrc, '--[^\n]*', '', 'g');
    -- the usual e-mail variable names, plus any variable filled from an e-mail column in this body
    v_vars := array['v_email', 'p_email', 'v_addr', 'v_target_email', 'v_prev_email', 'p_owner_email']
      || coalesce((select array_agg(m[2]) from regexp_matches(v_src, '(primary_email|ie\.email|i\.email)[[:space:]]+into[[:space:]]+([a-z_]+)', 'gi') m), '{}');
    for v_call in select m[1] from regexp_matches(v_src, '((?:dpdp__append_event|dpdp__partner_event)[[:space:]]*\([^;]*;)', 'gi') m loop
      foreach v_var in array v_vars loop
        if v_call ~* ('\y' || v_var || '\y') or v_call ~* 'primary_email|->>[[:space:]]*''email''' then
          v_bad := v_bad || ' ' || f.nm || '(' || v_var || ')';
          exit;
        end if;
      end loop;
    end loop;
  end loop;
  if v_bad <> '' then raise exception 'ASSERT FAILED: these functions pass an e-mail variable into History:%', v_bad; end if;
end $$;

-- ---- Part 3 ------------------------------------------------------------------------------------------------
create schema zz_ne;
create table zz_ne.started as select (clock_timestamp() at time zone 'UTC') as at;
create function zz_ne.as_user(p_email text) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('email', p_email)::text, false) $$;

insert into dpdp.organisation (id, name, slug, product) values ('ne_org', 'Org NE Fixture', 'org-ne-fixture', 'firm');
insert into dpdp.identity (id, primary_email) values ('id_ne_owner', 'ne-owner@fixture.test'), ('id_ne_staff', 'ne-staff@fixture.test');
insert into dpdp.identity_email (id, identity_id, email, is_primary) values
  ('ie_ne_owner', 'id_ne_owner', 'ne-owner@fixture.test', true), ('ie_ne_staff', 'id_ne_staff', 'ne-staff@fixture.test', true);
insert into dpdp.membership (id, identity_id, org_id, level, joined_via, state) values
  ('m_ne_owner', 'id_ne_owner', 'ne_org', 'owner', 'created', 'active'), ('m_ne_staff', 'id_ne_staff', 'ne_org', 'staff', 'invited', 'active');
select public.dpdp__instantiate_obligations('ne_org', 'id_ne_owner');
update dpdp.obligation set depends_on_obligation_id = null, assigned_person_id = 'id_ne_owner', assigned_staff_group_id = null, state = 'open' where org_id = 'ne_org';
create table zz_ne.jobs as select id, row_number() over (order by id) as n from dpdp.obligation where org_id = 'ne_org';

-- mark done, mark not applicable, set a due date, add a note
select zz_ne.as_user('ne-owner@fixture.test');
select public.dpdp_mark_done((select id from zz_ne.jobs where n = 1));
select public.dpdp_mark_not_applicable((select id from zz_ne.jobs where n = 2), 'not used here');
select public.dpdp_set_due_date((select id from zz_ne.jobs where n = 3), (current_date + 30));
select public.dpdp_add_note((select id from zz_ne.jobs where n = 3), 'a fixture note');

-- a group job answered by a member of the group
insert into dpdp.staff_group (id, org_id, label) values ('ne_group', 'ne_org', 'NE group');
insert into dpdp.staff_group_member (id, group_id, membership_id) values ('ne_sgm', 'ne_group', 'm_ne_staff');
update dpdp.obligation set assigned_person_id = null, assigned_staff_group_id = 'ne_group', progress_total = 2 where id = (select id from zz_ne.jobs where n = 4);
select zz_ne.as_user('ne-staff@fixture.test');
select public.dpdp_answer_group((select id from zz_ne.jobs where n = 4), 'done');

-- AI links: read-only link made and revoked; work link made, used to give a job away, then undone
select zz_ne.as_user('ne-owner@fixture.test');
select public.dpdp_create_ai_link('ne_org') ->> 'linkId' as ne_link \gset
select public.dpdp_revoke_ai_link(:'ne_link');
select public.dpdp_ai_link_create(1, true, 7, null, 'ne_org') ->> 'token' as ne_token \gset
select r as ne_action from public.dpdp_ai_link_action(:'ne_token', 'ASSIGN', (select id from zz_ne.jobs where n = 5), '{"email": "ne-staff@fixture.test"}'::jsonb) r \gset
select public.dpdp_ai_action_undo(:'ne_action'::jsonb ->> 'actionId', :'ne_action'::jsonb ->> 'undoToken');

-- the Monday e-mail's one-click answer and its unsubscribe link
insert into dpdp.email_action_token (obligation_id, membership_id, identity_id, action, token_hash, expires_at)
  values ((select id from zz_ne.jobs where n = 6), 'm_ne_owner', 'id_ne_owner', 'done', dpdp.email_token_hash('ne-answer'), now() + interval '1 day');
select zz_ne.as_user('');
select dpdp.apply_email_action('ne-answer', 'done');
select dpdp.apply_email_action('ne-answer', 'done');   -- a spent link writes a row too
insert into dpdp.email_send (org_id, membership_id, identity_id, kind, to_email, list_unsubscribe_token_hash)
  values ('ne_org', 'm_ne_staff', 'id_ne_staff', 'monday_digest', 'ne-staff@fixture.test', dpdp.email_token_hash('ne-unsub'));
select dpdp.unsubscribe('ne-unsub');

do $$
declare
  v_missing text;
begin
  select string_agg(k, ', ') into v_missing
  from unnest(array['obligation_accepted', 'obligation_not_my_job', 'obligation_due_changed', 'obligation_note_added', 'task_answered',
    'task_answer_refused', 'ai_link_created', 'ai_link_revoked', 'ai_action_applied', 'ai_action_undone', 'membership_email_unsubscribed']) k
  where not exists (select 1 from dpdp.event e where e.org_id = 'ne_org' and e.kind = k);
  if v_missing is not null then raise exception 'ASSERT FAILED: Part 3 wrote no History row for: %', v_missing; end if;
end $$;

-- ---- Part 4 ------------------------------------------------------------------------------------------------
do $$
declare
  v_bad text;
begin
  select string_agg(distinct e.kind, ', ') into v_bad from dpdp.event e
  where e.occurred_at >= (select at from public.zz_after_0771)
    and position('@' in coalesce(e.summary, '') || ' ' || coalesce(e.actor_label, '') || ' ' || coalesce(e.detail, '')) > 0;
  if v_bad is not null then raise exception 'ASSERT FAILED: History rows written after 0771 contain an e-mail address, kinds: %', v_bad; end if;
end $$;

drop schema zz_ne cascade;
drop table public.zz_after_0771;
