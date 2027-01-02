-- 0809: a firm (or missing) product is never a client by the setter rule; other products and linked clients still are. Test database only; made-up .test addresses.
\set ON_ERROR_STOP on
create schema zz_k;
grant usage on schema zz_k to public;
create function zz_k.ok(p_ok boolean, p_msg text) returns void language plpgsql as
$$ begin if not coalesce(p_ok, false) then raise exception 'ASSERT FAILED: %', p_msg; end if; end $$;
create function zz_k.as_user(p_email text) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('email', p_email)::text, false) $$;

-- The firm's account row is written first, so the client can be opened and linked after it.
select zz_k.as_user('k-ca@fixture.test');
select public.dpdp__create_my_org_core('Rule Firm', 'firm') ->> 'orgId' as firm \gset
insert into dpdp.account (org_id, account_type, plan_key, locked_monthly_paise, opened_at)
values (:'firm', 'firm', 'firm', 99900, now() at time zone 'UTC') on conflict (org_id) do nothing;
select public.dpdp_create_client_org('Rule Linked Client', 'institution', 'k-owner@fixture.test') ->> 'orgId' as client \gset
insert into dpdp.account_client (client_org_id, firm_org_id) values (:'client', :'firm') on conflict do nothing;
update dpdp.membership set state = 'active', can_sign = true where org_id in (:'firm', :'client');

-- Three more organisations, each opened by a non-owner and with no client link. Only the product differs.
select zz_k.as_user('k-a@fixture.test');
select public.dpdp__create_my_org_core('Rule Firm Product', 'firm') ->> 'orgId' as o_firm \gset
select zz_k.as_user('k-b@fixture.test');
select public.dpdp__create_my_org_core('Rule Null Product', 'firm') ->> 'orgId' as o_null \gset
select zz_k.as_user('k-c@fixture.test');
select public.dpdp__create_my_org_core('Rule Institution Product', 'institution') ->> 'orgId' as o_inst \gset
update dpdp.membership set state = 'active', level = 'staff' where org_id in (:'o_firm', :'o_null', :'o_inst');
update dpdp.organisation o set set_up_by_membership_id = (select m.id from dpdp.membership m where m.org_id = o.id limit 1)
 where o.id in (:'o_firm', :'o_null', :'o_inst');
update dpdp.organisation set product = 'firm' where id = :'o_firm';
update dpdp.organisation set product = null where id = :'o_null';
update dpdp.organisation set product = 'institution' where id = :'o_inst';

-- Fixtures really are what the cases below say they are.
select zz_k.ok(not exists (select 1 from dpdp.account_client where client_org_id in (:'o_firm', :'o_null', :'o_inst')), 'none of the three has a client link');
select zz_k.ok((select count(*) = 3 from dpdp.organisation o join dpdp.membership m on m.id = o.set_up_by_membership_id
                 where o.id in (:'o_firm', :'o_null', :'o_inst') and m.level <> 'owner'), 'all three have a non-owner setter');
select zz_k.ok((select product is null from dpdp.organisation where id = :'o_null'), 'the missing-product organisation has no product');

-- The rule itself.
select zz_k.ok(not dpdp.is_client_org(:'o_firm'), 'firm product with a non-owner setter: not a client');
select zz_k.ok(not dpdp.is_client_org(:'o_null'), 'missing product with a non-owner setter: not a client');
select zz_k.ok(dpdp.is_client_org(:'o_inst'), 'institution product with a non-owner setter: a client');
select zz_k.ok(dpdp.is_client_org(:'client'), 'an organisation linked to a firm: a client');
select zz_k.ok(not dpdp.is_client_org(:'firm'), 'the firm itself: not a client');
-- A link makes a client whatever the product says.
insert into dpdp.account_client (client_org_id, firm_org_id) values (:'o_firm', :'firm') on conflict do nothing;
select zz_k.ok(dpdp.is_client_org(:'o_firm'), 'firm product but linked to a firm: a client');
delete from dpdp.account_client where client_org_id = :'o_firm';
select zz_k.ok(not dpdp.is_client_org(:'o_firm'), 'link removed: not a client again');
select zz_k.ok(not dpdp.is_client_org('no-such-organisation'), 'an unknown organisation: not a client');

-- Functions that depend on the rule still behave.
-- The client's own person is a client viewer, the firm's person is not, and nobody on a firm-product organisation is.
select zz_k.ok(dpdp.is_client_viewer((select id from dpdp.membership where org_id = :'client' and level = 'owner')), 'the client owner is a client viewer');
select zz_k.ok(not dpdp.is_client_viewer((select id from dpdp.membership where org_id = :'firm' and level = 'owner')), 'the firm owner is not a client viewer');
select zz_k.ok(not dpdp.is_client_viewer((select id from dpdp.membership where org_id = :'o_firm')), 'a firm-product organisation has no client viewer');
-- What the app asks about the account: the linked client sees no price, the firm-product organisation is not treated as a client.
select zz_k.as_user('k-owner@fixture.test');
select zz_k.ok(public.dpdp_my_account(:'client') = jsonb_build_object('orgId', :'client', 'hasAccount', false, 'state', 'ACTIVE', 'clientOfFirm', true), 'the linked client is told nothing about money');
select zz_k.as_user('k-c@fixture.test');
select zz_k.ok(coalesce((public.dpdp_my_account(:'o_inst') ->> 'clientOfFirm')::boolean, false) = true, 'an institution organisation opened by a non-owner is still shown as a client file');
-- No payment reminder to a client organisation; a firm-product organisation is not excluded by the rule.
select zz_k.ok(not exists (select 1 from jsonb_array_elements(public.dpdp_sales_due_reminders(now() + interval '29 days', 2000)) x
                            where x ->> 'orgId' in (:'client', :'o_inst')), 'no reminder to a client');
drop schema zz_k cascade;
