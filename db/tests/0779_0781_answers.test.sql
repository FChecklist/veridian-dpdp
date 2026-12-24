-- DPDP-051, 053, 056, 057, 058 (0779 to 0781). Test database only; made-up .test addresses.
\set ON_ERROR_STOP on
create schema zz_an;
grant usage on schema zz_an to public;
create function zz_an.ok(p_ok boolean, p_msg text) returns void language plpgsql as
$$ begin if not coalesce(p_ok, false) then raise exception 'ASSERT FAILED: %', p_msg; end if; end $$;
create function zz_an.as_user(p_email text) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('email', p_email)::text, false) $$;
create function zz_an.refused(p_sql text, p_state text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'ASSERT FAILED: not refused: %', p_sql;
exception when others then
  if sqlstate <> p_state then raise; end if;
end $$;

select zz_an.as_user('an-ca@fixture.test');
select public.dpdp__create_my_org_core('AN Firm', 'firm') ->> 'orgId' as firm \gset
select public.dpdp_create_client_org('AN Client', 'firm', 'an-owner@fixture.test') ->> 'orgId' as client \gset
update dpdp.membership set state = 'active', can_sign = true where org_id = :'client' and level = 'owner';
-- ids are random: a role-tagged job would make this person a coordinator or CA instead of staff.
select o.id as job from dpdp.obligation o join dpdp.obligation_template t on t.id = o.template_id
  where o.org_id = :'client' and coalesce(t.role_tag, '') not in ('OWNER', 'CAPARTNER', 'CAMGR', 'Grievance Officer (responsible for DPDP policy)', 'DPDP coordinator') order by o.id limit 1 \gset
select o.id as job2 from dpdp.obligation o join dpdp.obligation_template t on t.id = o.template_id
  where o.org_id = :'client' and coalesce(t.role_tag, '') not in ('OWNER', 'CAPARTNER', 'CAMGR', 'Grievance Officer (responsible for DPDP policy)', 'DPDP coordinator') order by o.id offset 1 limit 1 \gset
select zz_an.as_user('an-owner@fixture.test');
select public.dpdp_assign_person(:'job', 'an-staff@fixture.test');
select public.dpdp_assign_person(:'job2', 'an-other@fixture.test');
update dpdp.membership set state = 'active' where org_id = :'client' and state <> 'revoked';
select m.id as staff from dpdp.membership m join dpdp.identity i on i.id = m.identity_id where m.org_id = :'client' and i.primary_email = 'an-staff@fixture.test' \gset
select m.id as other from dpdp.membership m join dpdp.identity i on i.id = m.identity_id where m.org_id = :'client' and i.primary_email = 'an-other@fixture.test' \gset
-- only this test's own lines are asked about.
update dpdp.icp_item set status = 'retired', retired_reason = 'test' where org_id = :'client';
insert into dpdp.icp_item (id, org_id, kind, name, first_seen_week) values
  ('an_item_1', :'client', 'data_set', 'AN staff files', current_date), ('an_item_2', :'client', 'system', 'AN payroll tool', current_date),
  ('an_item_v', :'client', 'vendor', 'AN courier firm', current_date);

-- DPDP-051/053: a staff member writes and reads their own answer only; each submit adds one History row.
select count(*) as ev0 from dpdp.event where org_id = :'client' \gset
select zz_an.as_user('an-staff@fixture.test');
select public.dpdp_answers_submit(:'client', '[{"itemId":"an_item_1","holds":true,"where":"Office cupboard"},{"itemId":"an_item_2","holds":false}]');
select zz_an.ok((select count(*) = :ev0 + 1 from dpdp.event where org_id = :'client'), 'one event per submit');
select zz_an.ok((select count(*) = 2 and bool_and(membership_id = :'staff') from dpdp.icp_item_answer), 'own rows only');
select zz_an.ok(jsonb_array_length(public.dpdp_answers_mine(:'client')) = 2, 'vendors are not asked about');
select zz_an.refused(format('select public.dpdp_answers_all(%L)', :'client'), '42501');
select zz_an.refused(format('select public.dpdp_answers_submit(%L, %L)', :'client', '[{"itemId":"an_item_v","holds":true}]'), '22023');
select zz_an.refused(format('select public.dpdp_answers_submit(%L, %L)', :'client', '[{"itemId":"an_item_1","holds":true,"where":"a@b.test"}]'), '22023');
select zz_an.as_user('an-other@fixture.test');
select zz_an.ok(public.dpdp_answers_mine(:'client')::text !~ 'cupboard', 'another person cannot read it');
-- a member id in the payload is ignored: the row written is the caller's own.
select public.dpdp_answers_submit(:'client', format('[{"itemId":"an_item_1","holds":false,"membershipId":"%s"}]', :'staff')::jsonb);
select zz_an.ok((select holds and where_text = 'Office cupboard' from dpdp.icp_item_answer where item_id = 'an_item_1' and membership_id = :'staff'), 'nobody else can change it');
-- the table itself is closed to the browser roles.
set role authenticated;
select zz_an.refused('select * from dpdp.icp_item_answer', '42501');
reset role;
select zz_an.as_user('an-owner@fixture.test');
select zz_an.ok(jsonb_array_length(public.dpdp_answers_all(:'client')) = 3, 'the owner sees all answers');
select zz_an.ok(public.dpdp_answers_all(:'client')::text !~ '@', 'no address in the list');

-- DPDP-057: recipients by chosen group; a second record of the same week's e-mail is a duplicate, not a row.
update dpdp.membership set contact_kind = 'employee' where id = :'other';
update dpdp.membership set contact_kind = 'vendor' where id = :'staff';
select zz_an.ok(public.dpdp_timer_discover_recipients(:'client', array['all_employees']) = jsonb_build_array(:'other'), 'only the chosen group');
select zz_an.ok(public.dpdp_timer_discover_recipients(:'client', array[]::text[]) = '[]'::jsonb, 'no group chosen, nobody');
select identity_id as other_identity from dpdp.membership where id = :'other' \gset
select public.dpdp_timer_record_email_send(:'client', :'other', :'other_identity', '{}', 'monday_digest', '2026-W52:discover', 'an-other@fixture.test', 's', 'queued') ->> 'id' as send \gset
select zz_an.ok((public.dpdp_timer_record_email_send(:'client', :'other', :'other_identity', '{}', 'monday_digest', '2026-W52:discover', 'an-other@fixture.test', 's', 'queued') ->> 'duplicate')::boolean, 'second run records nothing');
select zz_an.ok((select count(*) = 1 from dpdp.email_send where membership_id = :'other' and period_key = '2026-W52:discover'), 'no duplicate email_send rows');

-- DPDP-056: issue for the wrong recipient refused; only a hash stored; other signed-in person refused; single use; expiry.
select zz_an.refused(format('select public.dpdp_timer_issue_answer_token(%L, %L)', :'staff', :'send'), '42501');
select public.dpdp_timer_issue_answer_token(:'other', :'send') as tok \gset
select zz_an.ok((select count(*) = 0 from dpdp.icp_answer_token where token_hash = :'tok'), 'the plain token is not stored');
select zz_an.as_user('an-staff@fixture.test');
select zz_an.ok(not (public.dpdp_preview_answer_link(:'tok') ->> 'ok')::boolean, 'wrong recipient: preview refused');
select zz_an.ok(not (public.dpdp_apply_answer_link(:'tok', '[{"itemId":"an_item_2","holds":true}]') ->> 'ok')::boolean, 'wrong recipient: submit refused');
select set_config('request.jwt.claims', '', false);
select zz_an.ok((public.dpdp_preview_answer_link(:'tok') ->> 'ok')::boolean, 'the link opens without a sign-in');
select zz_an.ok(public.dpdp_preview_answer_link(:'tok')::text !~ '@', 'no address on the page');
select count(*) as ev1 from dpdp.event where org_id = :'client' \gset
select zz_an.ok((public.dpdp_apply_answer_link(:'tok', '[{"itemId":"an_item_2","holds":true}]') ->> 'ok')::boolean, 'submit');
select zz_an.ok((select count(*) = :ev1 + 1 from dpdp.event where org_id = :'client'), 'one event for the link submit');
select zz_an.ok((select holds from dpdp.icp_item_answer where item_id = 'an_item_2' and membership_id = :'other'), 'saved for the recipient');
select zz_an.ok(public.dpdp_apply_answer_link(:'tok', '[{"itemId":"an_item_2","holds":false}]') ->> 'reason' like '%already been used%', 'single use');
select public.dpdp_timer_issue_answer_token(:'other', :'send', interval '-1 minute') as old \gset
select zz_an.ok(public.dpdp_preview_answer_link(:'old') ->> 'reason' like '%expired%', 'expired link refused');
select zz_an.ok(not (public.dpdp_apply_answer_link(:'old', '[{"itemId":"an_item_2","holds":false}]') ->> 'ok')::boolean, 'expired submit refused');

-- DPDP-058: My clients shows the answers and a pending-since date.
select zz_an.as_user('an-ca@fixture.test');
select zz_an.ok((select (c ->> 'answeredPeople')::int = 2 and c ->> 'pendingSince' is not null
  from jsonb_array_elements(public.dpdp_my_clients()) c where c -> 'org' ->> 'id' = :'client'), 'answers and pendingSince');
