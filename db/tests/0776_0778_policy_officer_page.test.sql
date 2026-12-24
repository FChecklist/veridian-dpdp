-- DPDP-032, 034, 036, 038, 040, 041, 042 (0776 to 0778). Test database only; made-up .test addresses.
\set ON_ERROR_STOP on
create schema zz_pp;
grant usage on schema zz_pp to public;
create function zz_pp.ok(p_ok boolean, p_msg text) returns void language plpgsql as
$$ begin if not coalesce(p_ok, false) then raise exception 'ASSERT FAILED: %', p_msg; end if; end $$;
create function zz_pp.as_user(p_email text) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('email', p_email)::text, false) $$;
create function zz_pp.refused(p_sql text, p_state text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'ASSERT FAILED: not refused: %', p_sql;
exception when others then
  if sqlstate <> p_state then raise; end if;
end $$;
-- Recompute every History hash of one organisation; true when the chain is intact.
create function zz_pp.chain_ok(p_org text) returns boolean language sql as $$
  select coalesce(bool_and(e.hash = encode(sha256(convert_to(coalesce(e.prev_hash, '')
      || '{"actorLabel":' || to_json(e.actor_label)::text || ',"detail":' || coalesce(to_json(e.detail)::text, 'null')
      || ',"kind":' || to_json(e.kind)::text || ',"occurredAt":' || to_json(to_char(e.occurred_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))::text
      || ',"orgId":' || to_json(e.org_id)::text || ',"prevHash":' || coalesce(to_json(e.prev_hash)::text, 'null')
      || ',"summary":' || to_json(e.summary)::text || '}', 'UTF8')), 'hex')), false)
  from dpdp.event e where e.org_id = p_org
$$;

select zz_pp.as_user('pp-ca@fixture.test');
select public.dpdp__create_my_org_core('PP Firm', 'firm') ->> 'orgId' as firm \gset
select public.dpdp_create_client_org('PP Client', 'firm', 'pp-owner@fixture.test') ->> 'orgId' as client \gset
update dpdp.membership set state = 'active', can_sign = true where org_id = :'client' and level = 'owner';
select slug from dpdp.organisation where id = :'client' \gset
select id as job from dpdp.obligation where org_id = :'client' order by id limit 1 \gset
select zz_pp.as_user('pp-owner@fixture.test');
select public.dpdp_assign_person(:'job', 'pp-staff@fixture.test');
select set_config('zz_pp.org', :'client', false);

-- DPDP-045 gate: off when applied; only the platform owner turns it on.
select zz_pp.ok((select not enabled from dpdp.public_page_switch), 'the switch is off after applying');
select zz_pp.refused(format('select public.dpdp_publish_page(%L)', :'client'), '42501');
select zz_pp.refused('select public.dpdp_set_public_pages(true)', '42501');
set role authenticated;
select zz_pp.refused('update dpdp.public_page_switch set enabled = true', '42501');
reset role;
set role app_runtime;
select zz_pp.refused('update dpdp.public_page_switch set enabled = true', '42501');
reset role;
insert into dpdp.platform_admin (email, note) values ('pp-platform@fixture.test', 'test only');
select zz_pp.as_user('pp-platform@fixture.test');
select public.dpdp_set_public_pages(true);
select zz_pp.as_user('pp-owner@fixture.test');
-- Publish needs both a policy and an officer.
select zz_pp.refused(format('select public.dpdp_publish_page(%L)', :'client'), '22023');
-- DPDP-032/034: the owner and the CA save; two saves give two rows and the older text is unchanged.
select count(*) as ev0 from dpdp.event where org_id = :'client' \gset
select public.dpdp_save_policy(:'client', 'Policy text number one, written by the client.');
select zz_pp.ok((select count(*) = :ev0 + 1 from dpdp.event where org_id = :'client'), 'one event per save (owner)');
select zz_pp.refused(format('select public.dpdp_publish_page(%L)', :'client'), '22023'); -- policy but no officer
select zz_pp.as_user('pp-ca@fixture.test');
select public.dpdp_save_policy(:'client', 'Policy text number two, written for the client.');
select zz_pp.ok((select count(*) = :ev0 + 2 from dpdp.event where org_id = :'client'), 'one event per save (CA)');
select zz_pp.ok((select count(*) = 2 from dpdp.notice_version where org_id = :'client' and doc_kind = 'dpdp_policy'), 'two saves, two rows');
select zz_pp.ok((select body_text = 'Policy text number one, written by the client.' from dpdp.notice_version where org_id = :'client' and doc_kind = 'dpdp_policy' and version = '1'), 'old text unchanged');
select zz_pp.ok(public.dpdp_policy_state(:'client') ->> 'text' like '%number two%', 'the newest text is shown');

-- DPDP-036/038: officer save. Name required, bad e-mail refused, one event, copied into the profile.
select zz_pp.refused(format('select public.dpdp_save_officer(%L, %L, %L)', :'client', '', 'officer@fixture.test'), '22023');
select zz_pp.refused(format('select public.dpdp_save_officer(%L, %L, %L)', :'client', 'Officer Person', 'not-an-address'), '22023');
select count(*) as ev1 from dpdp.event where org_id = :'client' \gset
select public.dpdp_save_officer(:'client', 'Zed Officerperson', 'Zed.Officer@fixture.test', 'Director');
select zz_pp.ok((select count(*) = :ev1 + 1 from dpdp.event where org_id = :'client'), 'one event per officer save');
select zz_pp.ok((select count(*) = 1 from dpdp.grievance_officer where org_id = :'client' and superseded_at is null and email = 'zed.officer@fixture.test' and designation = 'Director'), 'officer row');
select zz_pp.ok((select dpo_name = 'Zed Officerperson' and dpo_email = 'zed.officer@fixture.test' from dpdp.account_profile where org_id = :'client'), 'profile filled by the same entry');
select zz_pp.ok((select count(*) = 0 from dpdp.event where org_id = :'client' and kind in ('officer_saved', 'policy_saved')
  and (summary || coalesce(detail, '') || actor_label) ~* '(@|officerperson)'), 'no name or address in the History rows');
-- DPDP-038: neither the name nor the address reaches the AI link views.
select zz_pp.as_user('pp-owner@fixture.test');
select public.dpdp_ai_link_create(1, true, 7, null, :'client') ->> 'token' as tok \gset
select zz_pp.ok((public.dpdp_ai_link_register(:'tok', 'public-page')::text || public.dpdp_ai_link_register(:'tok', 'notices')::text)
  !~* '(officerperson|zed\.officer)', 'AI link views carry no officer name or address');

-- DPDP-034/041: staff are refused everywhere.
select zz_pp.as_user('pp-staff@fixture.test');
select zz_pp.refused(format('select public.dpdp_save_policy(%L, %L)', :'client', 'A staff member tries to save a policy.'), '42501');
select zz_pp.refused(format('select public.dpdp_save_officer(%L, %L, %L)', :'client', 'Staff Person', 'x@fixture.test'), '42501');
select zz_pp.refused(format('select public.dpdp_publish_page(%L)', :'client'), '42501');
select zz_pp.refused(format('select public.dpdp_unpublish_page(%L)', :'client'), '42501');
select zz_pp.refused(format('select public.dpdp_policy_state(%L)', :'client'), '42501');
select zz_pp.refused(format('select public.dpdp_officer_state(%L)', :'client'), '42501');

-- DPDP-040/041/042: unpublished by default; publish shows only the listed fields; unpublish hides it.
select zz_pp.ok(public.dpdp_public_page(:'slug') is null, 'not published by default');
select zz_pp.as_user('pp-owner@fixture.test');
select count(*) as ev2 from dpdp.event where org_id = :'client' \gset
select public.dpdp_publish_page(:'client');
select zz_pp.ok((select count(*) = :ev2 + 1 from dpdp.event where org_id = :'client'), 'one event on publish');
select set_config('request.jwt.claims', '', false);
set role anon;
select zz_pp.ok((select array_agg(k order by k) from jsonb_object_keys(public.dpdp_public_page(:'slug')) k) = array['name', 'officer', 'policy'], 'top fields only');
select zz_pp.ok((select array_agg(k order by k) from jsonb_object_keys(public.dpdp_public_page(:'slug') -> 'officer') k) = array['designation', 'email', 'name'], 'officer fields only');
select zz_pp.ok((select array_agg(k order by k) from jsonb_object_keys(public.dpdp_public_page(:'slug') -> 'policy') k) = array['savedOn', 'text', 'version'], 'policy fields only');
select zz_pp.ok(public.dpdp_public_page('no-such-client') is null, 'unknown slug');
select zz_pp.refused('select public.dpdp_set_public_pages(true)', '42501');
select zz_pp.refused(format('select public.dpdp_publish_page(%L)', :'client'), '42501');
select zz_pp.refused(format('select public.dpdp_save_policy(%L, %L)', :'client', 'A visitor tries to save a policy.'), '42501');
reset role;
-- Saves after publishing stay private until published again.
select zz_pp.as_user('pp-owner@fixture.test');
select public.dpdp_save_policy(:'client', 'Unfinished draft three, not for the public yet.');
select public.dpdp_save_officer(:'client', 'Second Officerperson', 'second@fixture.test');
select zz_pp.ok(public.dpdp_public_page(:'slug') -> 'policy' ->> 'version' = '2', 'the published version stays');
select zz_pp.ok(public.dpdp_public_page(:'slug') -> 'officer' ->> 'email' = 'zed.officer@fixture.test', 'the published officer stays');
select zz_pp.ok((select designation is null from dpdp.grievance_officer where org_id = :'client' and superseded_at is null), 'a new officer does not inherit the old title');
select public.dpdp_publish_page(:'client');
select zz_pp.ok(public.dpdp_public_page(:'slug') -> 'policy' ->> 'version' = '3'
  and public.dpdp_public_page(:'slug') -> 'officer' ->> 'email' = 'second@fixture.test', 'publishing again moves the pins');
-- Designation: kept for the same person when not sent, cleared when sent empty. No mailto parameters.
select public.dpdp_save_officer(:'client', 'Second Officerperson', 'second@fixture.test', 'Manager');
select public.dpdp_save_officer(:'client', 'Second Officerperson', 'second@fixture.test');
select zz_pp.ok((select designation = 'Manager' from dpdp.grievance_officer where org_id = :'client' and superseded_at is null), 'same person keeps the title');
select public.dpdp_save_officer(:'client', 'Second Officerperson', 'second@fixture.test', '');
select zz_pp.ok((select designation is null from dpdp.grievance_officer where org_id = :'client' and superseded_at is null), 'an empty title clears it');
select zz_pp.refused(format('select public.dpdp_save_officer(%L, %L, %L)', :'client', 'Some Person', 'a@fixture.test?bcc=x%40fixture.test'), '22023');
-- The switch turned off hides a published page at once.
select zz_pp.as_user('pp-platform@fixture.test');
select public.dpdp_set_public_pages(false);
select zz_pp.ok(public.dpdp_public_page(:'slug') is null, 'switch off hides every page');
select public.dpdp_set_public_pages(true);
-- A billing-locked account can still take its page down. The lock is simulated and rolled back.
select zz_pp.as_user('pp-ca@fixture.test');
begin;
create or replace function dpdp.assert_not_locked(p_org_id text) returns void language plpgsql stable set search_path = '' as
$$ begin raise exception 'locked for test' using errcode = '42501'; end $$;
select zz_pp.refused(format('select public.dpdp_save_policy(%L, %L)', :'client', 'A locked account cannot save this.'), '42501');
select public.dpdp_unpublish_page(:'client');
select zz_pp.ok(public.dpdp_public_page(:'slug') is null, 'a locked account can unpublish');
rollback;
select public.dpdp_unpublish_page(:'client');
select zz_pp.ok(public.dpdp_public_page(:'slug') is null, 'unpublished again');
select zz_pp.ok((select count(*) = 1 from dpdp.event where org_id = :'client' and kind = 'public_page_unpublished'), 'one event on unpublish');
select zz_pp.ok(zz_pp.chain_ok(:'client'), 'History hash chain still valid');
-- Leave the switch as an apply leaves it.
update dpdp.public_page_switch set enabled = false;
-- DPDP-039 fixture: an organisation with a profile officer and no officer row, so the dry run has one to count.
insert into dpdp.organisation (id, name, slug, product) values ('org_pp_bf', 'PP BF', 'pp-bf', 'institution');
insert into dpdp.account_profile (org_id, dpo_name, dpo_email) values ('org_pp_bf', 'Old Officer', 'old-officer@fixture.test');
drop schema zz_pp cascade;
