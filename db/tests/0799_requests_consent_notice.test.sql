-- 0799: points 19, 25, 27 and 28. Test database only; made-up .test addresses; nothing is sent.
\set ON_ERROR_STOP on
create schema zz_q;
grant usage on schema zz_q to public;
create function zz_q.ok(p_ok boolean, p_msg text) returns void language plpgsql as
$$ begin if not coalesce(p_ok, false) then raise exception 'ASSERT FAILED: %', p_msg; end if; end $$;
create function zz_q.as_user(p_email text) returns void language sql as
$$ select set_config('request.jwt.claims', case when p_email = '' then '' else json_build_object('email', p_email)::text end, false) $$;
create function zz_q.refused(p_sql text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    return;
  end;
  raise exception 'ASSERT FAILED: not refused: %', p_sql;
end $$;

select zz_q.as_user('q-ca@fixture.test');
select public.dpdp__create_my_org_core('Forms Firm', 'firm') ->> 'orgId' as firm \gset
select public.dpdp_create_client_org('Forms Client', 'firm', 'q-owner@fixture.test') ->> 'orgId' as client \gset
update dpdp.membership set state = 'active', can_sign = true where org_id = :'client' and level = 'owner';
select slug from dpdp.organisation where id = :'client' \gset

-- Point 19: nothing is taken without the website's key, and nothing until the page is published.
\set key 'k-fixture-0123456789012345678901234567'
select repeat('a', 64) as src, repeat('b', 64) as src2 \gset
select zz_q.ok(not public.dpdp_public_request_ready(), 'closed until the key is set');
select zz_q.refused(format('select public.dpdp_public_request(%L, %L, %L, null, %L, %L)', :'slug', 'access', 'person@fixture.test', :'key', :'src'));
insert into dpdp.platform_admin (email, note) values ('q-platform@fixture.test', 'forms') on conflict do nothing;
select zz_q.as_user('q-platform@fixture.test');
select public.dpdp_set_public_request_key(:'key');
select zz_q.ok(public.dpdp_public_request_ready(), 'ready');
select zz_q.ok(public.dpdp_public_request(:'slug', 'access', 'person@fixture.test', null, :'key', :'src') ->> 'reason' = 'not_found', 'unpublished page takes nothing');
select zz_q.as_user('q-owner@fixture.test');
select public.dpdp_save_officer(:'client', 'Forms Officerperson', 'q-officer@fixture.test', 'Director', 'board_resolution');
select public.dpdp_save_policy(:'client', 'Forms policy text, written by the client owner.');
select zz_q.as_user('q-platform@fixture.test');
select public.dpdp_set_public_pages(true);
select public.dpdp_set_public_page_approval(:'client', true);
select zz_q.as_user('q-owner@fixture.test');
select public.dpdp_publish_page(:'client');
select zz_q.as_user('');
set role anon;
select zz_q.refused(format('select public.dpdp_public_request(%L, %L, %L, null, %L, %L)', :'slug', 'access', 'person@fixture.test', 'wrong-key', :'src'));
select public.dpdp_public_request(:'slug', 'access', 'person@fixture.test', null, :'key', :'src') ->> 'ref' as rr \gset
select zz_q.ok(:'rr' like 'RR-%', 'reference given');
select zz_q.ok(public.dpdp_public_request(:'slug', 'grievance', 'person@fixture.test', 'write to a@b.test', :'key', :'src') ->> 'reason' = 'message', 'no address in the summary');
select zz_q.ok(public.dpdp_public_request(:'slug', 'access', x, null, :'key', :'src') ->> 'reason' = 'contact', 'contact checked: ' || x)
  from unnest(array['not a contact', '1 - - - - - 2', '<x>@fixture.test', 'a@b']) x;
select public.dpdp_public_request(:'slug', 'access', 'person@fixture.test', null, :'key', :'src');
select public.dpdp_public_request(:'slug', 'access', 'person@fixture.test', null, :'key', :'src');
select zz_q.ok(public.dpdp_public_request(:'slug', 'access', 'other@fixture.test', null, :'key', :'src') ->> 'reason' = 'limit', 'one source is limited');
select zz_q.ok((public.dpdp_public_request(:'slug', 'access', 'other@fixture.test', null, :'key', :'src2') ->> 'ok')::boolean, 'another source still gets through');
reset role;
-- A day full of other sources does not stop a first request, and the same contact is not locked out.
insert into dpdp.public_request_hit (org_id, source) select :'client', md5(g::text) || md5(g::text) from generate_series(1, 300) g;
set role anon;
select zz_q.ok((public.dpdp_public_request(:'slug', 'access', 'person@fixture.test', null, :'key', repeat('c', 64)) ->> 'ok')::boolean, 'a new source still gets through');
select zz_q.ok(public.dpdp_public_request(:'slug', 'access', 'third@fixture.test', null, :'key', :'src2') ->> 'reason' = 'limit', 'a repeat sender meets the ceiling');
reset role;
select zz_q.as_user('q-owner@fixture.test');
select zz_q.ok(public.dpdp_icp_reply_contacts(:'client') ->> :'rr' = 'person@fixture.test', 'the client sees the contact');
select zz_q.ok(public.dpdp_icp_evidence_pack(:'client')::text not like '%person@fixture.test%', 'not in the pack');
select public.dpdp_icp_request_close(:'client', :'rr', 'provided');
select zz_q.ok(not exists (select 1 from dpdp.public_reply_contact where ref = :'rr'), 'contact removed on close');

-- Points 25 and 27.
insert into dpdp.icp_item (org_id, kind, name, first_seen_week, children, lawful_basis)
values (:'client', 'data_set', 'Pupil photos', dpdp.icp_week(), true, 'consent') returning id as item \gset
select zz_q.as_user('q-ca@fixture.test');
select public.dpdp_consent_campaign_create(:'client', jsonb_build_object('noticeText', 'We ask to use photographs in the school yearbook.', 'audience', 'Parents',
  'purposes', jsonb_build_array('Yearbook', 'Website'), 'children', true, 'itemId', :'item')) ->> 'id' as camp \gset
select zz_q.refused(format('select public.dpdp_consent_links_issue(%L, %L, array[%L])', :'client', :'camp', 'parent@fixture.test'));
select zz_q.refused(format('select public.dpdp_consent_campaign_approve(%L, %L)', :'client', :'camp'));
select zz_q.as_user('q-owner@fixture.test');
select public.dpdp_consent_campaign_approve(:'client', :'camp');
select r -> 'links' -> 0 ->> 'token' as tok, zz_q.ok(jsonb_array_length(r -> 'links') = 1, 'one link for a repeated person')
  from public.dpdp_consent_links_issue(:'client', :'camp', array['parent@fixture.test', 'Parent@fixture.test']) r \gset
select zz_q.ok((select count(*) = 0 from dpdp.consent_token where token = :'tok'), 'no plain token is stored');
select zz_q.refused(format('select public.dpdp_consent_links_issue(%L, %L, array[%L, %L])', :'client', :'camp', 'ok@fixture.test', 'nonsense'));
-- A link not yet answered can be made again; the old one stops working.
select r -> 'links' -> 0 ->> 'token' as tok2 from public.dpdp_consent_links_issue(:'client', :'camp', array['parent@fixture.test']) r \gset
select zz_q.ok(not (public.dpdp_parent_consent_preview(:'tok') ->> 'ok')::boolean, 'the old link stops');
\set tok :tok2
select zz_q.as_user('');
set role anon;
select zz_q.ok((public.dpdp_parent_consent_preview(:'tok') ->> 'ok')::boolean, 'the answer page opens with the link');
reset role;
select zz_q.as_user('q-owner@fixture.test');
select zz_q.ok((public.dpdp_consent_campaigns(:'client') -> 'campaigns' -> 0 ->> 'issued')::int = 1, 'counted');

-- Point 28.
select zz_q.ok(public.dpdp_notice_state(:'client') ->> 'readOn' is null, 'not read yet');
select zz_q.ok(jsonb_array_length(public.dpdp_timer_notice_due(:'client')) > 0, 'due');
select zz_q.refused(format('select public.dpdp_notice_read(%L, %L)', :'client', '99'));
select public.dpdp_notice_read(:'client', public.dpdp_notice_state(:'client') ->> 'version');
select zz_q.ok(public.dpdp_notice_state(:'client') ->> 'readOn' is not null, 'recorded');
select zz_q.ok((select (dpdp.icp_chain_check(:'client') ->> 'intact')::boolean), 'History chain intact');
update dpdp.public_page_switch set enabled = false;
drop schema zz_q cascade;
