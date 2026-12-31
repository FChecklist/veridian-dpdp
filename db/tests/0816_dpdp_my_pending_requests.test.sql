-- 0816: a person sees how many of their own join requests are waiting, and nothing else. Test database only.
\set ON_ERROR_STOP on
begin;
insert into dpdp.organisation (id, name, slug, product) values ('org_w816', 'Org W816', 'org-w816', 'firm');
insert into dpdp.identity (id, primary_email) values ('id_w816', 'w816-waiting@fixture.test');
insert into dpdp.identity_email (id, identity_id, email, verified_at) values ('ie_w816', 'id_w816', 'w816-waiting@fixture.test', now());
insert into dpdp.membership (id, identity_id, org_id, level, joined_via, state) values ('m_w816', 'id_w816', 'org_w816', 'staff', 'invited', 'pending');

select set_config('request.jwt.claims', '{"email":"w816-waiting@fixture.test"}', true);
do $$ begin
  if public.dpdp_my_pending_requests() <> '{"waiting": 1}'::jsonb then raise exception 'ASSERT FAILED: waiting request not counted: %', public.dpdp_my_pending_requests(); end if;
end $$;

select set_config('request.jwt.claims', '{"email":"w816-nobody@fixture.test"}', true);
do $$ begin
  if public.dpdp_my_pending_requests() <> '{"waiting": 0}'::jsonb then raise exception 'ASSERT FAILED: a stranger must see none'; end if;
  if has_function_privilege('anon', 'public.dpdp_my_pending_requests()', 'EXECUTE') then raise exception 'ASSERT FAILED: anon can call it'; end if;
end $$;
rollback;
