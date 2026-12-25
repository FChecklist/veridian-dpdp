-- 0801: an ending leaves billing as it is, and cancelling it undoes it. Test database only; made-up .test addresses.
\set ON_ERROR_STOP on
create schema zz_b;
grant usage on schema zz_b to public;
create function zz_b.ok(p_ok boolean, p_msg text) returns void language plpgsql as
$$ begin if not coalesce(p_ok, false) then raise exception 'ASSERT FAILED: %', p_msg; end if; end $$;
create function zz_b.as_user(p_email text) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('email', p_email)::text, false) $$;
create function zz_b.people(p_org text) returns text language sql as
$$ select string_agg(id || ':' || state::text, ',' order by id) from dpdp.membership where org_id = p_org $$;
create function zz_b.firm_bill(p_firm text) returns integer language sql as
$$ select dpdp.account_monthly_total_paise(a) from dpdp.account a where a.org_id = p_firm $$;

select zz_b.as_user('b-ca@fixture.test');
select public.dpdp__create_my_org_core('Billing Firm', 'firm') ->> 'orgId' as firm \gset
select public.dpdp_create_client_org('Billing Client', 'institution', 'b-owner@fixture.test') ->> 'orgId' as client \gset
update dpdp.membership set state = 'active', can_sign = true where org_id = :'client' and level = 'owner';
insert into dpdp.account (org_id, account_type, plan_key, locked_monthly_paise, opened_at)
values (:'firm', 'firm', 'firm', 99900, (now() at time zone 'UTC') - interval '400 days')
on conflict (org_id) do update set opened_at = excluded.opened_at, paid_until = null;
insert into dpdp.account_client (client_org_id, firm_org_id) values (:'client', :'firm') on conflict do nothing;
select zz_b.people(:'client') as people_before \gset
select zz_b.firm_bill(:'firm') as bill_before \gset
select zz_b.ok(dpdp.org_billing_state(:'client') = 'LOCKED', 'locked before the ending');

select zz_b.as_user('b-owner@fixture.test');
select public.dpdp_client_exit(:'client', 'Billing Client');
select zz_b.ok(dpdp.org_billing_state(:'client') = 'LOCKED' and dpdp.org_billing_state(:'firm') = 'LOCKED', 'state unchanged while the ending waits');
select zz_b.ok(exists (select 1 from dpdp.account_client where client_org_id = :'client' and firm_org_id = :'firm') and zz_b.firm_bill(:'firm') = :bill_before, 'firm billed as before');
select zz_b.ok(zz_b.people(:'client') <> :'people_before', 'the firm''s access is removed');
select public.dpdp_client_exit_cancel(:'client');
select zz_b.ok(zz_b.people(:'client') = :'people_before', 'access is back exactly as it was');
select zz_b.ok(dpdp.org_billing_state(:'client') = 'LOCKED' and zz_b.firm_bill(:'firm') = :bill_before, 'billing as before');
select zz_b.ok(not exists (select 1 from dpdp.account where org_id = :'client'), 'the client has no account of its own');

-- A paid-up firm: its person can work on the file again after the cancel.
update dpdp.account set paid_until = (now() at time zone 'UTC') + interval '30 days' where org_id = :'firm';
select public.dpdp_client_exit(:'client', 'Billing Client');
select public.dpdp_client_exit_cancel(:'client');
select zz_b.as_user('b-ca@fixture.test');
select zz_b.ok(exists (select 1 from jsonb_array_elements(public.dpdp_my_clients()) c where c -> 'org' ->> 'id' = :'client'), 'the firm sees the client again');
select zz_b.ok(dpdp.org_billing_state(:'client') = 'ACTIVE', 'follows the firm');
select zz_b.ok(to_regprocedure('public.dpdp_open_own_account(text,text,boolean)') is null, 'no own-account path');

-- The operator starts an ending after the owner's exit and then withdraws it: the firm's access comes back and it is billed.
select zz_b.as_user('b-owner@fixture.test');
select public.dpdp_client_exit(:'client', 'Billing Client');
insert into dpdp.platform_admin (email, note) values ('b-operator@fixture.test', 'billing') on conflict do nothing;
select zz_b.as_user('b-operator@fixture.test');
select public.dpdp_operator_offboard_start(:'client');
select zz_b.ok(exists (select 1 from dpdp.account_client where client_org_id = :'client'), 'linked while the operator''s ending waits');
update dpdp.org_offboarding set state = 'cancelled' where org_id = :'client';
select zz_b.ok(zz_b.people(:'client') = :'people_before' and exists (select 1 from dpdp.account_client where client_org_id = :'client'), 'withdrawn: access back, still billed');

-- Carried out: only then does the link end.
select zz_b.as_user('b-owner@fixture.test');
select public.dpdp_client_exit(:'client', 'Billing Client');
update dpdp.org_offboarding set export_until = now() - interval '1 day', exported_at = now() where org_id = :'client';
select zz_b.ok(exists (select 1 from dpdp.account_client where client_org_id = :'client'), 'still linked until it is carried out');
update dpdp.retention_setting set live = true where id = 1;
select public.dpdp_timer_retention_sweep() ->> 'live' as swept \gset
update dpdp.retention_setting set live = false where id = 1;
select zz_b.ok(:'swept' = 'true' and not exists (select 1 from dpdp.account_client where client_org_id = :'client'), 'link ended with the removal');
select zz_b.ok(exists (select 1 from dpdp.account_client_ended where client_org_id = :'client'), 'kept as history');
drop schema zz_b cascade;

-- Left waiting on purpose: run-chain.sh rolls 0801 back and checks that it is undone.
select set_config('request.jwt.claims', '{"email":"b-ca@fixture.test"}', false);
select public.dpdp_create_client_org('Rollback Client', 'institution', 'b-roll@fixture.test') ->> 'orgId' as roll \gset
update dpdp.membership set state = 'active', can_sign = true where org_id = :'roll' and level = 'owner';
insert into dpdp.account_client (client_org_id, firm_org_id) values (:'roll', :'firm') on conflict do nothing;
update dpdp.account set paid_until = null where org_id = :'firm';
select set_config('request.jwt.claims', '{"email":"b-roll@fixture.test"}', false);
select public.dpdp_client_exit(:'roll', 'Rollback Client');
