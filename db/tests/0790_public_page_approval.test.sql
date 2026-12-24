-- DPDP-045 (0790): per-organisation approval. Test database only; made-up .test addresses. Leaves the switch off.
\set ON_ERROR_STOP on
create schema zz_ap;
grant usage on schema zz_ap to public;
create function zz_ap.ok(p_ok boolean, p_msg text) returns void language plpgsql as
$$ begin if not coalesce(p_ok, false) then raise exception 'ASSERT FAILED: %', p_msg; end if; end $$;
create function zz_ap.as_user(p_email text) returns void language sql as
$$ select set_config('request.jwt.claims', case when p_email = '' then '' else json_build_object('email', p_email)::text end, false) $$;
create function zz_ap.refused(p_sql text, p_state text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'ASSERT FAILED: not refused: %', p_sql;
exception when others then
  if sqlstate <> p_state then raise; end if;
end $$;

select zz_ap.as_user('ap-ca@fixture.test');
select public.dpdp__create_my_org_core('AP Firm', 'firm') ->> 'orgId' as firm \gset
select public.dpdp_create_client_org('AP Client', 'firm', 'ap-owner@fixture.test') ->> 'orgId' as client \gset
select public.dpdp_create_client_org('AP Other', 'firm', 'ap-other@fixture.test') ->> 'orgId' as other \gset
update dpdp.membership set state = 'active', can_sign = true where org_id in (:'client', :'other') and level = 'owner';
select slug from dpdp.organisation where id = :'client' \gset
select zz_ap.as_user('ap-owner@fixture.test');
select public.dpdp_save_policy(:'client', 'Approval test policy text, long enough.');
select public.dpdp_save_officer(:'client', 'Ap Officerperson', 'ap-officer@fixture.test');
insert into dpdp.platform_admin (email, note) values ('ap-platform@fixture.test', 'test only');
select zz_ap.as_user('ap-platform@fixture.test');
select public.dpdp_set_public_pages(true);

-- Switch on, no approval: publish refused; a live row is still not served.
select zz_ap.as_user('ap-owner@fixture.test');
set role authenticated;
select zz_ap.ok(not (public.dpdp_page_approval_state(:'client') ->> 'approved')::boolean, 'not approved by default');
select zz_ap.refused(format('select public.dpdp_publish_page(%L)', :'client'), '42501');
-- Only the platform owner sets it: not the client owner, the CA, a visitor, or a direct write.
select zz_ap.refused(format('select public.dpdp_set_public_page_approval(%L, true)', :'client'), '42501');
select zz_ap.refused(format('insert into dpdp.public_page_approval (org_id) values (%L)', :'client'), '42501');
select zz_ap.as_user('ap-ca@fixture.test');
select zz_ap.refused(format('select public.dpdp_set_public_page_approval(%L, true)', :'client'), '42501');
select zz_ap.as_user('');
set role anon;
select zz_ap.refused(format('select public.dpdp_set_public_page_approval(%L, true)', :'client'), '42501');
select zz_ap.refused(format('select public.dpdp_page_approval_state(%L)', :'client'), '42501');
set role app_runtime;
select zz_ap.refused(format('insert into dpdp.public_page_approval (org_id) values (%L)', :'client'), '42501');
reset role;

-- Approval of another organisation does not count.
select zz_ap.as_user('ap-platform@fixture.test');
select public.dpdp_set_public_page_approval(:'other', true);
select zz_ap.refused('select public.dpdp_set_public_page_approval(''no-such-org'', true)', '22023');
select zz_ap.as_user('ap-owner@fixture.test');
select zz_ap.refused(format('select public.dpdp_publish_page(%L)', :'client'), '42501');

-- Approved: publish and read. One History row per change, none for a repeat.
select zz_ap.as_user('ap-platform@fixture.test');
select public.dpdp_set_public_page_approval(:'client', true);
select public.dpdp_set_public_page_approval(:'client', true);
select zz_ap.as_user('ap-owner@fixture.test');
select zz_ap.ok((public.dpdp_page_approval_state(:'client') ->> 'approved')::boolean, 'approved');
select public.dpdp_publish_page(:'client');
select zz_ap.ok(public.dpdp_public_page(:'slug') ->> 'name' = 'AP Client', 'shown when switch and approval are both on');
-- Approval does not replace the switch.
select zz_ap.as_user('ap-platform@fixture.test');
select public.dpdp_set_public_pages(false);
select zz_ap.ok(public.dpdp_public_page(:'slug') is null, 'switch off hides an approved page');
select public.dpdp_set_public_pages(true);
-- The read itself needs the approval: a live row without it is not served. Rolled back.
begin;
delete from dpdp.public_page_approval where org_id = :'client';
select zz_ap.ok(public.dpdp_public_page(:'slug') is null, 'the public read checks the approval');
rollback;
-- Revoking hides the page; approving again does not bring it back by itself.
select public.dpdp_set_public_page_approval(:'client', false);
select public.dpdp_set_public_page_approval(:'client', false);
select zz_ap.ok(public.dpdp_public_page(:'slug') is null, 'revoked: hidden');
select zz_ap.ok((select not is_live from dpdp.public_page where org_id = :'client'), 'revoked: unpublished');
select public.dpdp_set_public_page_approval(:'client', true);
select zz_ap.ok(public.dpdp_public_page(:'slug') is null, 'approved again: still hidden until published');

select zz_ap.ok((select count(*) = 2 from dpdp.event where org_id = :'client' and kind = 'public_page_approved')
  and (select count(*) = 1 from dpdp.event where org_id = :'client' and kind = 'public_page_approval_revoked'), 'one event per change');
select zz_ap.ok((select count(*) = 0 from dpdp.event where org_id = :'client' and kind like 'public_page%'
  and (summary || coalesce(detail, '') || actor_label) like '%@%'), 'no address in History');
select zz_ap.ok((select (dpdp.icp_chain_check(:'client') ->> 'intact')::boolean), 'History chain intact');
update dpdp.public_page_switch set enabled = false;
drop schema zz_ap cascade;
