-- DPDP-083: the whole journey on one fresh firm and client, through the public functions, each step as the role the browser or timer uses.
-- Firm sign-up, client, owner invitation, staff join, officer, policy, publish, public page, answers by e-mail link, decision, own history, dashboards.
-- Test database only; made-up .test addresses; nothing is sent. Run by run-chain.sh after 0764 to 0786.
-- DOES NOT PROVE: Supabase sign-in, PostgREST grants on the live project, the Pages function at /o/<slug>, or any real e-mail.
-- Superuser shortcuts, marked (su): reading ids, the mail allow list, and naming the platform owner.
\set ON_ERROR_STOP on
create schema zz_j;
grant usage on schema zz_j to public;
create function zz_j.ok(p_ok boolean, p_msg text) returns void language plpgsql as
$$ begin if not coalesce(p_ok, false) then raise exception 'ASSERT FAILED: %', p_msg; end if; end $$;
create function zz_j.as_user(p_email text) returns void language sql as
$$ select set_config('request.jwt.claims', case when p_email = '' then '' else json_build_object('email', p_email)::text end, false) $$;

-- 1. Firm sign-up (the K2 box ticked).
select zz_j.as_user('j-ca@fixture.test');
set role authenticated;
select public.dpdp_open_account('firm', 'Journey Firm', 'ca', 'J-0001', p_terms_version => '2026-10-13', p_terms_accepted => true) ->> 'orgId' as firm \gset
-- 2. The firm adds a client and names its owner; the invitation is queued.
select r ->> 'orgId' as client, r ->> 'ownerMembershipId' as omid from public.dpdp_create_client_org('Journey Client', 'firm', 'j-owner@fixture.test') r \gset
select public.dpdp_queue_owner_invite(:'client', :'omid');
reset role;
insert into dpdp.mail_allowlist (email_lower, note) values ('j-owner@fixture.test', 'journey'), ('j-staff@fixture.test', 'journey') on conflict do nothing; -- (su)
set role service_role;
select zz_j.ok(public.dpdp_owner_invite_record_dry_run(:'omid', 's', 'b') ->> 'reason' = 'dry_run', 'invitation recorded as a dry run');
reset role;
-- 3. The owner accepts, confirms the list, and a colleague joins by the invite link and is approved.
select zz_j.as_user('j-owner@fixture.test');
set role authenticated;
select public.dpdp_accept_owner_invite(:'client');
select public.dpdp_owner_confirm_setup(:'client');
select public.dpdp_my_org_invite_link(:'client') ->> 'code' as code \gset
select zz_j.as_user('j-staff@fixture.test');
select r ->> 'membershipId' as staff, zz_j.ok((r ->> 'pending')::boolean, 'a join waits for approval') from public.dpdp_join_org_via_invite(:'code') r \gset
select zz_j.as_user('j-owner@fixture.test');
select public.dpdp_approve_member(:'client', :'staff');
select public.dpdp_set_contact_kind(:'client', 'j-staff@fixture.test', 'employee');
-- 4. Officer and policy.
select public.dpdp_save_officer(:'client', 'Journey Officerperson', 'j-officer@fixture.test', 'Director', 'board_resolution');
select public.dpdp_save_policy(:'client', 'Journey policy text, written by the client owner.');
reset role;
select slug from dpdp.organisation where id = :'client' \gset
-- 5. Publish: refused until the platform owner turns the switch on (test database only), then readable without sign-in.
select zz_j.ok((select not enabled from dpdp.public_page_switch), 'the switch starts off');
insert into dpdp.platform_admin (email, note) values ('j-platform@fixture.test', 'journey'); -- (su)
select zz_j.as_user('j-platform@fixture.test');
set role authenticated;
select public.dpdp_set_public_pages(true);
-- The switch alone is not enough: the platform owner also approves this client (0790).
select zz_j.as_user('j-owner@fixture.test');
select zz_j.ok(not (public.dpdp_page_approval_state(:'client') ->> 'approved')::boolean, 'waiting for approval');
select zz_j.as_user('j-platform@fixture.test');
select public.dpdp_set_public_page_approval(:'client', true);
select zz_j.as_user('j-owner@fixture.test');
select public.dpdp_publish_page(:'client');
select zz_j.as_user('');
set role anon;
select zz_j.ok(p ->> 'name' = 'Journey Client' and p -> 'officer' ->> 'email' = 'j-officer@fixture.test' and p -> 'policy' ->> 'text' like 'Journey policy text%', 'public page')
  from public.dpdp_public_page(:'slug') p;
reset role;
-- Revoking hides the page at once.
select zz_j.as_user('j-platform@fixture.test');
set role authenticated;
select public.dpdp_set_public_page_approval(:'client', false);
select zz_j.as_user('');
set role anon;
select zz_j.ok(public.dpdp_public_page(:'slug') is null, 'revoked page is hidden');
reset role;
-- 6. Discovery: the weekly timer picks the employee, records a dry-run e-mail and issues the link; the answer is given without sign-in.
select identity_id as staff_identity from dpdp.membership where id = :'staff' \gset
set role service_role;
select zz_j.ok(public.dpdp_timer_discover_recipients(:'client', array['all_employees']) ? :'staff', 'the employee is due');
select public.dpdp_timer_record_email_send(:'client', :'staff', :'staff_identity', '{}', 'monday_digest', 'journey:discover', 'j-staff@fixture.test', 's', 'queued') ->> 'id' as send \gset
select public.dpdp_timer_issue_answer_token(:'staff', :'send') as tok \gset
set role anon;
select p -> 'items' -> 0 ->> 'id' as item, zz_j.ok((p ->> 'ok')::boolean and jsonb_array_length(p -> 'items') > 0, 'the link lists register lines: ' || p::text)
  from public.dpdp_preview_answer_link(:'tok') p \gset
select zz_j.ok((public.dpdp_apply_answer_link(:'tok', jsonb_build_array(jsonb_build_object('itemId', :'item', 'holds', true, 'where', 'Office cupboard'))) ->> 'ok')::boolean, 'answer saved');
reset role;
-- 7. Decision by the owner, and the decision e-mail to the holder only (dry run).
select zz_j.as_user('j-owner@fixture.test');
set role authenticated;
select zz_j.ok(public.dpdp_answers_all(:'client')::text like '%cupboard%', 'the owner sees the answer');
select public.dpdp_decision_record(:'client', :'item', 'delete') ->> 'id' as decision \gset
set role service_role;
select zz_j.ok(public.dpdp_decision_email_record_dry_run(:'decision', :'staff', 's', 'b') ->> 'reason' = 'dry_run', 'decision e-mail recorded');
-- 8. Own history: the staff member sees their own rows only; the owner sees the decision.
select zz_j.as_user('j-staff@fixture.test');
set role authenticated;
select zz_j.ok(jsonb_array_length(public.dpdp_my_history(:'client')) > 0 and public.dpdp_my_history(:'client')::text not like '%decision_recorded%', 'own history only');
select zz_j.as_user('j-owner@fixture.test');
select zz_j.ok(public.dpdp_my_history(:'client')::text like '%decision_recorded%', 'the owner''s history has the decision');
-- 9. Dashboards: the client's page and register, and the firm's client list.
select zz_j.ok(jsonb_array_length(public.dpdp_my_page(:'client') -> 'rows') > 0, 'client page');
select zz_j.ok(public.dpdp_icp_register(:'client')::text like '%"disposition": "delete"%', 'register shows the decision');
select zz_j.as_user('j-ca@fixture.test');
select zz_j.ok((select (c ->> 'answeredPeople')::int = 1 and (c ->> 'total')::int > 0 from jsonb_array_elements(public.dpdp_my_clients()) c where c -> 'org' ->> 'id' = :'client'), 'firm dashboard');
reset role;
select zz_j.ok((select (dpdp.icp_chain_check(:'client') ->> 'intact')::boolean), 'History chain intact');
select zz_j.ok((select count(*) = 0 from dpdp.event where org_id in (:'firm', :'client') and (summary || coalesce(detail, '') || actor_label) like '%@%'), 'no address in History');
update dpdp.public_page_switch set enabled = false;
drop schema zz_j cascade;
