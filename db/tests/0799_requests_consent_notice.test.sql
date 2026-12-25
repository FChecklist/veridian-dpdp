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

-- Point 19: nothing is taken until the page is published.
select zz_q.ok(public.dpdp_public_request(:'slug', 'access', 'person@fixture.test') ->> 'reason' = 'not_found', 'unpublished page takes nothing');
select zz_q.as_user('q-owner@fixture.test');
select public.dpdp_save_officer(:'client', 'Forms Officerperson', 'q-officer@fixture.test', 'Director', 'board_resolution');
select public.dpdp_save_policy(:'client', 'Forms policy text, written by the client owner.');
insert into dpdp.platform_admin (email, note) values ('q-platform@fixture.test', 'forms') on conflict do nothing;
select zz_q.as_user('q-platform@fixture.test');
select public.dpdp_set_public_pages(true);
select public.dpdp_set_public_page_approval(:'client', true);
select zz_q.as_user('q-owner@fixture.test');
select public.dpdp_publish_page(:'client');
select zz_q.as_user('');
set role anon;
select public.dpdp_public_request(:'slug', 'access', 'person@fixture.test') ->> 'ref' as rr \gset
select zz_q.ok(:'rr' like 'RR-%', 'reference given');
select zz_q.ok(public.dpdp_public_request(:'slug', 'grievance', 'person@fixture.test', 'write to a@b.test') ->> 'reason' = 'message', 'no address in the summary');
select zz_q.ok(public.dpdp_public_request(:'slug', 'access', 'not a contact') ->> 'reason' = 'contact', 'contact checked');
select public.dpdp_public_request(:'slug', 'access', 'person@fixture.test');
select public.dpdp_public_request(:'slug', 'access', 'person@fixture.test');
select zz_q.ok(public.dpdp_public_request(:'slug', 'access', 'person@fixture.test') ->> 'reason' = 'limit', 'rate limit');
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
