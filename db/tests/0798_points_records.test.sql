-- 0798: points 21, 23, 24, 27, 30 to 37. Test database only; made-up .test addresses; nothing is sent.
\set ON_ERROR_STOP on
create schema zz_p;
grant usage on schema zz_p to public;
create function zz_p.ok(p_ok boolean, p_msg text) returns void language plpgsql as
$$ begin if not coalesce(p_ok, false) then raise exception 'ASSERT FAILED: %', p_msg; end if; end $$;
create function zz_p.as_user(p_email text) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('email', p_email)::text, false) $$;
create function zz_p.refused(p_sql text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    return;
  end;
  raise exception 'ASSERT FAILED: not refused: %', p_sql;
end $$;

select zz_p.as_user('r-ca@fixture.test');
select public.dpdp__create_my_org_core('Records Firm', 'firm') ->> 'orgId' as firm \gset
select public.dpdp_create_client_org('Records Client', 'firm', 'r-owner@fixture.test') ->> 'orgId' as client \gset
update dpdp.membership set state = 'active', can_sign = true where org_id = :'client' and level = 'owner';
insert into dpdp.icp_item (org_id, kind, name, first_seen_week, recipients, retention_days, retention_start)
values (:'client', 'data_set', 'Old forms', dpdp.icp_week(), 'Storage helper', 10, current_date - 40) returning id as item \gset
insert into dpdp.icp_item (org_id, kind, name, first_seen_week, agreement_status)
values (:'client', 'vendor', 'Storage helper', dpdp.icp_week(), 'none') returning id as vendor \gset

-- Point 30: exactly one deletion task per line and start date, and nothing is deleted.
select zz_p.ok(dpdp.icp_retention_tasks() = 1, 'one task made');
select zz_p.ok(dpdp.icp_retention_tasks() = 0, 'not made twice');
select zz_p.ok((select count(*) = 1 from dpdp.icp_item where id = :'item'), 'the line is still there');
select id as task from dpdp.icp_erasure where item_id = :'item' \gset

-- Point 31: done is refused until the recipients were told.
select zz_p.as_user('r-owner@fixture.test');
select zz_p.refused(format('select public.dpdp_icp_erasure_close(%L, %L, %L)', :'client', :'task', '{"state":"done"}'));
select public.dpdp_icp_erasure_told(:'client', :'task', current_date);
select public.dpdp_icp_erasure_close(:'client', :'task', '{"state":"done","method":"Shredded"}');

-- Points 27 and 32.
select public.dpdp_icp_item_extra(:'client', :'item', '{"locationZone":"outside_india","childExemptionReason":"Exempt class of school records"}');
select zz_p.refused(format('select public.dpdp_icp_item_extra(%L, %L, %L)', :'client', :'item', '{"locationZone":"mars"}'));
select zz_p.ok(public.dpdp_icp_evidence_pack(:'client') -> 'outsideIndia' -> 0 ->> 'name' = 'Old forms', 'pack lists data outside India');
select zz_p.ok((public.dpdp_icp_evidence_pack(:'client') -> 'totals' ->> 'weeklyRecord') is not null, 'pack counts the weekly record');
insert into dpdp.icp_run (org_id, stage, week_start, by_kind, outcome) select :'client', 'prove', dpdp.icp_week(), 'software', 'ok' from generate_series(1, 201);
select zz_p.ok((public.dpdp_icp_evidence_pack(:'client') ->> 'truncated')::boolean, 'a cut weekly record is said');

-- Point 21: grievances and the 14-day first reply are on the daily list.
select public.dpdp_icp_request_log(:'client', jsonb_build_object('type', 'grievance', 'summary', 'Late answer', 'receivedOn', (current_date - 20)::text)) ->> 'ref' as gr \gset
select zz_p.ok((select (x ->> 'noFirstReply')::boolean from jsonb_array_elements(dpdp.legal_clocks_v2(now(), :'client') -> 'rights') x where x ->> 'ref' = :'gr'), 'grievance flagged');
select zz_p.ok((select (x ->> 'firstReplyLate')::boolean from jsonb_array_elements(public.dpdp_icp_followups(:'client') -> 'requests') x where x ->> 'ref' = :'gr'), 'screen shows it');
select public.dpdp_icp_first_reply(:'client', :'gr');
select zz_p.refused(format('select public.dpdp_icp_first_reply(%L, %L)', :'client', :'gr'));
select zz_p.ok((select not (x ->> 'noFirstReply')::boolean from jsonb_array_elements(dpdp.legal_clocks_v2(now(), :'client') -> 'rights') x where x ->> 'ref' = :'gr'), 'flag gone, still due soon or not listed')
  where exists (select 1 from jsonb_array_elements(dpdp.legal_clocks_v2(now(), :'client') -> 'rights') x where x ->> 'ref' = :'gr');

-- Rows from before this migration are never called late for a missing first reply.
insert into dpdp.rights_request (id, org_id, ref, kind, arrived_via, received_at, due_at, state, reply_tracked)
values ('rr_old', :'client', 'RR-OLD', 'access', 'other', (now() at time zone 'UTC') - interval '40 days', (now() at time zone 'UTC') + interval '50 days', 'open', null);
select zz_p.ok(not exists (select 1 from jsonb_array_elements(dpdp.legal_clocks_v2(now(), :'client') -> 'rights') x where x ->> 'ref' = 'RR-OLD'), 'old row not listed');
select zz_p.ok(not exists (select 1 from jsonb_array_elements(dpdp.legal_clocks(now(), :'client') -> 'rights') x where x ->> 'ref' in ('RR-OLD', :'gr')), 'the first clock list is unchanged');
update dpdp.rights_request set state = 'answered', answered_at = now() at time zone 'UTC' where id = 'rr_old';

-- Points 23 and 24.
select public.dpdp_icp_breach_log(:'client', '{"description":"A drive with forms was lost"}') ->> 'id' as breach \gset
select public.dpdp_icp_breach_update(:'client', :'breach', '{"boardNotified":true,"individualsNotified":false}');
select zz_p.refused(format('select public.dpdp_icp_breach_notice(%L, %L, %L)', :'client', :'breach', '{"consequences":"x","sentOn":"2026-01-02","sentCount":3}'));
select public.dpdp_icp_breach_notice(:'client', :'breach', jsonb_build_object('consequences', 'Forms may be read', 'steps', 'Locks changed', 'personCanDo', 'Watch for calls', 'contact', 'Office desk', 'sentOn', current_date::text, 'sentCount', 3));
select zz_p.ok(jsonb_array_length(dpdp.legal_clocks_v2(now(), :'client') -> 'leaks') = 1, 'the detailed report keeps the alert on');
select public.dpdp_icp_breach_update(:'client', :'breach', '{"boardDetailed":true}');
select zz_p.ok(jsonb_array_length(dpdp.legal_clocks_v2(now(), :'client') -> 'leaks') = 0, 'all three recorded: no alert');

-- Point 33.
select public.dpdp_icp_evidence_add(:'client', '{"kind":"policy","title":"Access rules","reference":"Office file"}') ->> 'id' as ev \gset
select id as job from dpdp.obligation where org_id = :'client' limit 1 \gset
select public.dpdp_icp_evidence_renewal(:'client', :'ev', :'job', current_date - 1);
select zz_p.ok((public.dpdp_icp_followups(:'client') -> 'renewals' -> 0 ->> 'due')::boolean, 'renewal is due');
select zz_p.refused(format('select public.dpdp_icp_evidence_renewal(%L, %L, null, %L)', :'client', :'ev', '9999-01-01'));

-- Point 35: the firm sees counts for its own clients only.
select zz_p.as_user('r-ca@fixture.test');
select zz_p.ok((select (x ->> 'unsignedHelpers')::int = 1 and (x ->> 'openRequests')::int = 1 from jsonb_array_elements(public.dpdp_my_client_risks()) x where x ->> 'orgId' = :'client'), 'risk counts');
select zz_p.as_user('r-stranger@fixture.test');
select zz_p.refused('select public.dpdp_my_client_risks()');

-- Point 36: only the firm signs; the copy cannot be changed.
select zz_p.as_user('r-owner@fixture.test');
select zz_p.refused(format('select public.dpdp_icp_review_sign(%L, %L)', :'client', '{"periodFrom":"2026-01-01","periodTo":"2026-03-31","reviewerName":"Owner Person"}'));
select zz_p.as_user('r-ca@fixture.test');
select public.dpdp_icp_review_sign(:'client', '{"periodFrom":"2026-01-01","periodTo":"2026-03-31","reviewerName":"Firm Reviewer","remarks":"Internal look"}');
select zz_p.ok((select sha256 = encode(sha256(convert_to(pack::text, 'UTF8')), 'hex') from dpdp.icp_review where org_id = :'client'), 'fingerprint matches the stored copy');
select zz_p.refused($q$update dpdp.icp_review set remarks = 'changed'$q$);
select zz_p.refused($q$delete from dpdp.icp_review$q$);

-- Point 37: the owner ends the engagement.
select zz_p.refused(format('select public.dpdp_client_exit(%L, %L)', :'client', 'Records Client'));
-- Not on a firm's own organisation, and not where no firm has access.
select zz_p.refused(format('select public.dpdp_client_exit(%L, %L)', :'firm', 'Records Firm'));
select zz_p.as_user('r-solo@fixture.test');
select public.dpdp__create_my_org_core('Solo School', 'institution') ->> 'orgId' as solo \gset
select zz_p.refused(format('select public.dpdp_client_exit(%L, %L)', :'solo', 'Solo School'));
select zz_p.ok(jsonb_array_length(public.dpdp_client_exit_state()) = 0, 'nothing offered without a firm');

-- A colleague from the firm, and consent and location rows that carry no org_id.
insert into dpdp.account (org_id, account_type, plan_key, locked_monthly_paise) values (:'firm', 'firm', (select key from dpdp.plan order by key limit 1), 0)
  on conflict (org_id) do update set account_type = 'firm';
insert into dpdp.identity (id, primary_email) values ('id_r_col', 'r-colleague@fixture.test');
insert into dpdp.membership (id, identity_id, org_id, level, joined_via) values ('m_r_col_f', 'id_r_col', :'firm', 'staff', 'created'),
  ('m_r_col_c', 'id_r_col', :'client', 'staff', 'created');
insert into dpdp.account_client (client_org_id, firm_org_id) values (:'client', :'firm') on conflict do nothing;
insert into dpdp.data_category (id, org_id, category) values ('dc_r', :'client', 'Records');
insert into dpdp.data_location (id, category_id, system_name, holder_kind) values ('dl_r', 'dc_r', 'Cupboard', 'internal_person');
insert into dpdp.principal_group (id, org_id, label) values ('pg_r', :'client', 'People');
insert into dpdp.notice_version (id, org_id, doc_kind, version, released_on, effective_from, state) values ('nv_r', :'client', 'consent_notice', '1', current_date, now(), 'saved');
insert into dpdp.consent_campaign (id, org_id, group_id, notice_version_id) values ('cc_r', :'client', 'pg_r', 'nv_r');
insert into dpdp.consent_token (id, campaign_id, token, contact_hash, expires_at) values ('ct_r', 'cc_r', 'r-secret-token', 'h', now() + interval '1 day');
insert into dpdp.consent_record (id, token_id, purpose_key, granted, notice_version_id) values ('cr_r', 'ct_r', 'consent', true, 'nv_r');
insert into dpdp.icp_item_answer (item_id, membership_id, holds, answered_at)
select :'item', id, true, now() from dpdp.membership where org_id = :'client' and level = 'owner';

select zz_p.as_user('r-owner@fixture.test');
select zz_p.refused(format('select public.dpdp_client_exit_export(%L)', :'client'));
select zz_p.refused(format('select public.dpdp_client_exit(%L, %L)', :'client', 'Wrong name'));
select zz_p.ok((public.dpdp_client_exit_state() -> 0 ->> 'hasFirm')::boolean, 'offered where a firm has access');
select zz_p.ok((public.dpdp_client_exit(:'client', 'Records Client') ->> 'firmPeopleRemoved')::int = 2, 'firm and colleague removed');
select public.dpdp_client_exit_export(:'client') -> 'tables' as dump \gset
select zz_p.ok(:'dump'::jsonb ?& array['icp_item', 'consent_token', 'consent_record', 'data_location', 'icp_item_answer', 'organisation', 'people'], 'the download has every kind of record');
select zz_p.ok(:'dump' not like '%r-secret-token%' and not (:'dump'::jsonb -> 'consent_token' -> 0 ? 'token_hash'), 'no link secrets');
select zz_p.ok((select count(*) > 0 from dpdp.event where org_id = :'client'), 'History kept');
select zz_p.as_user('r-ca@fixture.test');
select zz_p.refused(format('select public.dpdp_icp_followups(%L)', :'client'));
-- Cancel, then end again.
select zz_p.as_user('r-owner@fixture.test');
select zz_p.ok(public.dpdp_client_exit_state() -> 0 ->> 'pendingUntil' is not null, 'shown as under way');
select public.dpdp_client_exit_cancel(:'client');
select zz_p.ok((select state = 'cancelled' from dpdp.org_offboarding where org_id = :'client'), 'cancelled');
select zz_p.refused(format('select public.dpdp_client_exit_export(%L)', :'client'));
select zz_p.ok((select (dpdp.icp_chain_check(:'client') ->> 'intact')::boolean), 'History chain intact');

-- An ending the operator started cannot be cancelled by the owner, and the owner's download does not count as its export.
insert into dpdp.platform_admin (email, note) values ('r-operator@fixture.test', 'records') on conflict do nothing;
select zz_p.as_user('r-operator@fixture.test');
select public.dpdp_operator_offboard_start(:'client');
select zz_p.as_user('r-owner@fixture.test');
select zz_p.ok(not (public.dpdp_client_exit_state() -> 0 ->> 'canCancel')::boolean, 'no cancel offered');
select zz_p.refused(format('select public.dpdp_client_exit_cancel(%L)', :'client'));
select public.dpdp_client_exit_export(:'client') is not null;
select zz_p.ok((select started_by = 'operator' and state = 'exporting' and exported_at is null from dpdp.org_offboarding where org_id = :'client'), 'still the operator''s');

-- Records that must survive: money, terms, consent.
insert into dpdp.terms_acceptance (id, identity_id, org_id, kind, reference, terms_version, box_text_hash)
select 'ta_r', identity_id, org_id, 'K2', 'signup', '2026-10-13', repeat('a', 64) from dpdp.membership where org_id = :'client' and level = 'owner';
update dpdp.org_offboarding set export_until = now() - interval '1 day', exported_at = now() where org_id = :'client';

-- A legal hold: the live sweep touches nothing of that organisation, and an exit is refused.
insert into dpdp.audit_org_policy (org_id, legal_hold, legal_hold_reason) values (:'client', true, 'fixture hold')
  on conflict (org_id) do update set legal_hold = true;
select count(*) as items_before from dpdp.icp_item where org_id = :'client' \gset
select count(*) as members_before from dpdp.membership where org_id = :'client' \gset
update dpdp.retention_setting set live = true where id = 1;
select public.dpdp_timer_retention_sweep() ->> 'live' as swept \gset
select zz_p.ok(:'swept' = 'true', 'the sweep ran');
select zz_p.ok((select count(*) = :items_before from dpdp.icp_item where org_id = :'client') and (select count(*) = :members_before from dpdp.membership where org_id = :'client'), 'held: nothing deleted');
select zz_p.ok((select legal_hold from dpdp.audit_org_policy where org_id = :'client'), 'the hold stays');
select zz_p.ok((select state = 'exporting' from dpdp.org_offboarding where org_id = :'client'), 'still waiting');
select zz_p.refused(format('select public.dpdp_client_exit(%L, %L)', :'client', 'Records Client'));

-- Hold released: the sweep removes the working records and keeps the rest.
update dpdp.audit_org_policy set legal_hold = false where org_id = :'client';
select public.dpdp_timer_retention_sweep() ->> 'live' as swept \gset
update dpdp.retention_setting set live = false where id = 1;
select zz_p.ok((select state = 'deleted' from dpdp.org_offboarding where org_id = :'client'), 'ended: ' || (select report::text from dpdp.org_offboarding where org_id = :'client'));
select zz_p.ok((select count(*) = 0 from dpdp.icp_item where org_id = :'client'), 'register removed');
select zz_p.ok(exists (select 1 from dpdp.organisation where id = :'client') and exists (select 1 from dpdp.event where org_id = :'client'), 'organisation and History kept');
select zz_p.ok(exists (select 1 from dpdp.terms_acceptance where id = 'ta_r') and exists (select 1 from dpdp.audit_org_policy where org_id = :'client'), 'terms and hold row kept');
select zz_p.ok(exists (select 1 from dpdp.consent_campaign where id = 'cc_r') and exists (select 1 from dpdp.consent_token where id = 'ct_r')
  and exists (select 1 from dpdp.consent_record where id = 'cr_r') and exists (select 1 from dpdp.notice_version where id = 'nv_r'), 'consent records kept');
select zz_p.ok((select (dpdp.icp_chain_check(:'client') ->> 'intact')::boolean), 'History chain intact after the sweep');
drop schema zz_p cascade;
