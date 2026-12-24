-- DPDP-060, 061, 063, 064, 065, 066, 067, 071, 072 (0782 to 0786). Test database only; made-up .test addresses.
\set ON_ERROR_STOP on
create schema zz_dh;
grant usage on schema zz_dh to public;
create function zz_dh.ok(p_ok boolean, p_msg text) returns void language plpgsql as
$$ begin if not coalesce(p_ok, false) then raise exception 'ASSERT FAILED: %', p_msg; end if; end $$;
create function zz_dh.as_user(p_email text) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('email', p_email)::text, false) $$;
create function zz_dh.refused(p_sql text, p_state text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'ASSERT FAILED: not refused: %', p_sql;
exception when others then
  if sqlstate <> p_state then raise; end if;
end $$;
create function zz_dh.events(p_org text) returns bigint language sql as $$ select count(*) from dpdp.event where org_id = p_org $$;

select zz_dh.as_user('dh-ca@fixture.test');
select public.dpdp__create_my_org_core('DH Firm', 'firm') ->> 'orgId' as firm \gset
select public.dpdp_create_client_org('DH Client', 'firm', 'dh-owner@fixture.test') ->> 'orgId' as client \gset
update dpdp.membership set state = 'active', can_sign = true where org_id = :'client' and level = 'owner';
-- ids are random: a role-tagged job would make this person a coordinator or CA instead of staff.
select o.id as job from dpdp.obligation o join dpdp.obligation_template t on t.id = o.template_id
  where o.org_id = :'client' and coalesce(t.role_tag, '') not in ('OWNER', 'CAPARTNER', 'CAMGR', 'Grievance Officer (responsible for DPDP policy)', 'DPDP coordinator') order by o.id limit 1 \gset
select o.id as job2 from dpdp.obligation o join dpdp.obligation_template t on t.id = o.template_id
  where o.org_id = :'client' and coalesce(t.role_tag, '') not in ('OWNER', 'CAPARTNER', 'CAMGR', 'Grievance Officer (responsible for DPDP policy)', 'DPDP coordinator') order by o.id offset 1 limit 1 \gset
select zz_dh.as_user('dh-owner@fixture.test');
select public.dpdp_assign_person(:'job', 'dh-staff@fixture.test');
select public.dpdp_assign_person(:'job2', 'dh-other@fixture.test');
update dpdp.membership set state = 'active' where org_id = :'client' and state <> 'revoked';
select m.id as staff from dpdp.membership m join dpdp.identity i on i.id = m.identity_id where m.org_id = :'client' and i.primary_email = 'dh-staff@fixture.test' \gset
select m.id as other from dpdp.membership m join dpdp.identity i on i.id = m.identity_id where m.org_id = :'client' and i.primary_email = 'dh-other@fixture.test' \gset
update dpdp.icp_item set status = 'retired', retired_reason = 'test' where org_id = :'client';
insert into dpdp.icp_item (id, org_id, kind, name, first_seen_week) values
  ('dh_item_1', :'client', 'data_set', 'DH staff files', current_date), ('dh_item_2', :'client', 'system', 'DH payroll tool', current_date);
insert into dpdp.mail_allowlist (email_lower, note) values ('dh-staff@fixture.test', 'test'), ('dh-owner@fixture.test', 'test') on conflict do nothing;

-- the staff member holds line 1, the other person does not.
select zz_dh.as_user('dh-staff@fixture.test');
select public.dpdp_answers_submit(:'client', '[{"itemId":"dh_item_1","holds":true,"where":"Cupboard"}]');

-- DPDP-060: roles and link check; a refusal writes nothing.
select zz_dh.events(:'client') as ev0 \gset
select zz_dh.refused(format('select public.dpdp_decision_record(%L, %L, %L)', :'client', 'dh_item_1', 'delete'), '42501');
select zz_dh.refused(format('select public.dpdp_decisions(%L)', :'client'), '42501');
select zz_dh.refused(format('select public.dpdp_email_log(%L)', :'client'), '42501');
select zz_dh.as_user('dh-stranger@fixture.test');
select zz_dh.refused(format('select public.dpdp_decision_record(%L, %L, %L)', :'client', 'dh_item_1', 'delete'), 'P0002');
select zz_dh.as_user('dh-owner@fixture.test');
select zz_dh.refused(format('select public.dpdp_decision_record(%L, %L, %L, %L)', :'client', 'dh_item_1', 'move_to_link', bad), '22023')
  from unnest(array['http://files.example.test/a', 'ftp://files.example.test', 'https://', 'https://a b', 'https://x@files.example.test', 'files.example.test']) bad;
select zz_dh.refused(format('select public.dpdp_decision_record(%L, %L, %L)', :'client', 'dh_item_1', 'destroy'), '22023');
select zz_dh.ok(zz_dh.events(:'client') = :ev0 and not exists (select 1 from dpdp.icp_decision where org_id = :'client'), 'refusals write nothing');
select public.dpdp_decision_record(:'client', 'dh_item_1', 'delete') ->> 'id' as d1 \gset
select zz_dh.ok(zz_dh.events(:'client') = :ev0 + 1, 'one event per decision');
select zz_dh.ok((select count(*) = 1 from dpdp.icp_decision where org_id = :'client'), 'one row');
-- DPDP-064: disposition on the line, in the register and in the evidence pack. Nothing is deleted.
select zz_dh.ok((select disposition = 'delete' and status = 'active' from dpdp.icp_item where id = 'dh_item_1'), 'disposition set, line kept');
select zz_dh.ok(public.dpdp_icp_register(:'client')::text like '%"disposition": "delete"%', 'register shows it');
select zz_dh.ok(public.dpdp_icp_evidence_pack(:'client')::text like '%"disposition": "delete"%', 'evidence pack lists it');
select zz_dh.ok(not (public.dpdp_decision_record(:'client', 'dh_item_1', 'delete') ->> 'changed')::boolean, 'same decision again changes nothing');
select zz_dh.ok(zz_dh.events(:'client') = :ev0 + 1, 'same decision again writes no event');
-- the firm may decide too.
select zz_dh.as_user('dh-ca@fixture.test');
select public.dpdp_decision_record(:'client', 'dh_item_2', 'move_to_link', 'https://files.example.test/folder') ->> 'id' as d2 \gset

-- DPDP-061, 063: the decision e-mail goes to the holder only, dry run, allowlisted, once.
select zz_dh.ok((select jsonb_agg(x ->> 'membershipId') = jsonb_build_array(:'staff') from jsonb_array_elements(public.dpdp_decision_email_due()) x where x ->> 'decisionId' = :'d1'), 'holder only');
select zz_dh.ok(public.dpdp_decision_email_record_dry_run(:'d1', :'other', 's', 'b') ->> 'reason' = 'not_recipient', 'not a holder');
delete from dpdp.mail_allowlist where email_lower = 'dh-staff@fixture.test';
select zz_dh.ok(public.dpdp_decision_email_record_dry_run(:'d1', :'staff', 's', 'b') ->> 'reason' = 'not_allowlisted', 'not allowlisted');
insert into dpdp.mail_allowlist (email_lower, note) values ('dh-staff@fixture.test', 'test');
select zz_dh.events(:'client') as ev1 \gset
select zz_dh.ok(public.dpdp_decision_email_record_dry_run(:'d1', :'staff', 's', 'b') ->> 'reason' = 'dry_run', 'recorded');
select zz_dh.ok(public.dpdp_decision_email_record_dry_run(:'d1', :'staff', 's', 'b') ->> 'reason' = 'duplicate', 'no duplicate');
select zz_dh.ok((select count(*) = 1 and bool_and(status = 'dry_run' and membership_id = :'staff') from dpdp.email_send where org_id = :'client' and kind = 'decision'), 'one dry_run row, right recipient');
select zz_dh.ok(zz_dh.events(:'client') = :ev1 + 1, 'one event for the record');
set role authenticated;
select zz_dh.refused('select public.dpdp_decision_email_due()', '42501');
select zz_dh.refused('select public.dpdp_history_email_due()', '42501');
select zz_dh.refused('select * from dpdp.icp_decision', '42501');
select zz_dh.refused('select * from dpdp.icp_answer_change', '42501');
reset role;

-- DPDP-071: undo within 24 hours adds a new event and leaves the first unchanged.
select zz_dh.as_user('dh-owner@fixture.test');
select id as first_event, hash as first_hash from dpdp.event where org_id = :'client' and kind = 'decision_recorded' order by occurred_at limit 1 \gset
select zz_dh.events(:'client') as ev2 \gset
select public.dpdp_decision_undo(:'client', :'d1');
select zz_dh.ok(zz_dh.events(:'client') = :ev2 + 1, 'undo writes one event');
select zz_dh.ok((select hash = :'first_hash' from dpdp.event where id = :'first_event'), 'first event unchanged');
select zz_dh.ok((select disposition is null from dpdp.icp_item where id = 'dh_item_1'), 'undone');
select zz_dh.ok((select count(*) = 3 from dpdp.icp_decision where org_id = :'client'), 'rows kept');
select zz_dh.refused(format('select public.dpdp_decision_undo(%L, %L)', :'client', :'d1'), '22023');
update dpdp.icp_decision set decided_at = decided_at - interval '25 hours' where id = :'d2';
select zz_dh.refused(format('select public.dpdp_decision_undo(%L, %L)', :'client', :'d2'), '22023');

select zz_dh.as_user('dh-staff@fixture.test');
select public.dpdp_answers_submit(:'client', '[{"itemId":"dh_item_1","holds":false},{"itemId":"dh_item_2","holds":true}]');
select zz_dh.ok(public.dpdp_answers_can_undo(:'client'), 'can undo');
select zz_dh.events(:'client') as ev3 \gset
select zz_dh.ok((public.dpdp_answers_undo(:'client') ->> 'undone')::int = 2, 'two lines undone');
select zz_dh.ok(zz_dh.events(:'client') = :ev3 + 1, 'one event for the undo');
select zz_dh.ok((select count(*) = 1 and bool_and(holds and where_text = 'Cupboard') from dpdp.icp_item_answer where membership_id = :'staff'), 'earlier answers back');

-- DPDP-065: own rows only, whatever the role, and no write.
select zz_dh.ok(jsonb_array_length(public.dpdp_my_history(:'client')) > 0, 'staff sees own rows');
select zz_dh.ok((select bool_and(e.actor_identity_id = m.identity_id) from jsonb_array_elements(public.dpdp_my_history(:'client')) x
  join dpdp.event e on e.id = x ->> 'id' join dpdp.membership m on m.id = :'staff'), 'none of anyone else''s');
select zz_dh.ok((select bool_and(e.actor_identity_id = m.identity_id) from jsonb_array_elements(public.dpdp_org_history(:'client', 50)) x
  join dpdp.event e on e.id = x ->> 'id' join dpdp.membership m on m.id = :'staff'), 'org history is also own rows for staff');
select zz_dh.as_user('dh-owner@fixture.test');
select zz_dh.ok(jsonb_array_length(public.dpdp_org_history(:'client', 50)) > jsonb_array_length(public.dpdp_my_history(:'client')), 'the owner sees all in History');
select zz_dh.ok(jsonb_array_length(public.dpdp_email_log(:'client')) >= 1 and public.dpdp_email_log(:'client')::text !~ '@', 'e-mail records without addresses');

-- DPDP-067: History cannot be edited by the app roles.
set role app_runtime;
select zz_dh.refused('update dpdp.event set summary = summary', '42501');
select zz_dh.refused('delete from dpdp.event', '42501');
reset role;
set role service_role;
select zz_dh.refused('update dpdp.event set summary = summary', '42501');
select zz_dh.refused('delete from dpdp.event', '42501');
reset role;
set role authenticated;
select zz_dh.refused('update dpdp.event set summary = summary', '42501');
select zz_dh.refused('delete from dpdp.event', '42501');
reset role;

-- DPDP-066: one row per recipient; a second run writes none; only allowlisted.
select zz_dh.ok(public.dpdp_history_email_due()::text like '%' || :'staff' || '%', 'staff is due');
select public.dpdp_history_email_record_dry_run(x ->> 'membershipId', 's', 'b') from jsonb_array_elements(public.dpdp_history_email_due()) x
  where x ->> 'membershipId' in (select id from dpdp.membership where org_id = :'client');
select count(*) as h1 from dpdp.email_send where org_id = :'client' and kind = 'weekly_history' \gset
select zz_dh.ok(:h1 = 2, 'the two allowlisted people (owner, staff), one row each');
select public.dpdp_history_email_record_dry_run(x ->> 'membershipId', 's', 'b') from jsonb_array_elements(public.dpdp_history_email_due()) x
  where x ->> 'membershipId' in (select id from dpdp.membership where org_id = :'client');
select zz_dh.ok(public.dpdp_history_email_record_dry_run(:'staff', 's', 'b') ->> 'reason' = 'duplicate', 'duplicate refused');
select zz_dh.ok((select count(*) = :h1 and bool_and(status = 'dry_run') from dpdp.email_send where org_id = :'client' and kind = 'weekly_history'), 'no new rows');
select zz_dh.ok((select (dpdp.icp_chain_check(:'client') ->> 'intact')::boolean), 'chain intact');
select zz_dh.ok((select count(*) = 0 from dpdp.event where org_id = :'client' and (summary like '%@%' or coalesce(detail, '') like '%@%' or actor_label like '%@%')
  and kind in ('decision_recorded', 'decision_undone', 'decision_email_recorded', 'history_email_recorded', 'register_answer_undone', 'register_answered')), 'no address in the new events');
