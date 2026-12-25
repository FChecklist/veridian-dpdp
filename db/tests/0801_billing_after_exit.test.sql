-- 0801: billing after a cancelled ending, then the own account. Test database only; made-up .test addresses.
\set ON_ERROR_STOP on
create schema zz_b;
grant usage on schema zz_b to public;
create function zz_b.ok(p_ok boolean, p_msg text) returns void language plpgsql as
$$ begin if not coalesce(p_ok, false) then raise exception 'ASSERT FAILED: %', p_msg; end if; end $$;
create function zz_b.as_user(p_email text) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('email', p_email)::text, false) $$;
create function zz_b.refused(p_sql text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    return;
  end;
  raise exception 'ASSERT FAILED: not refused: %', p_sql;
end $$;

select zz_b.as_user('b-ca@fixture.test');
select public.dpdp__create_my_org_core('Billing Firm', 'firm') ->> 'orgId' as firm \gset
select public.dpdp_create_client_org('Billing Client', 'institution', 'b-owner@fixture.test') ->> 'orgId' as client \gset
update dpdp.membership set state = 'active', can_sign = true where org_id = :'client' and level = 'owner';
insert into dpdp.account (org_id, account_type, plan_key, locked_monthly_paise, opened_at)
values (:'firm', 'firm', 'firm', 99900, (now() at time zone 'UTC') - interval '400 days')
on conflict (org_id) do update set opened_at = excluded.opened_at, paid_until = null;
insert into dpdp.account_client (client_org_id, firm_org_id) values (:'client', :'firm') on conflict do nothing;
select zz_b.ok(dpdp.org_billing_state(:'client') = 'LOCKED', 'locked before the ending');

select zz_b.as_user('b-owner@fixture.test');
select zz_b.ok(jsonb_array_length(public.dpdp_own_account_offers()) = 0, 'no offer before an ending');
select public.dpdp_client_exit(:'client', 'Billing Client');
select zz_b.ok(dpdp.org_billing_state(:'client') = 'LOCKED', 'still locked while the ending waits');
select zz_b.ok(not exists (select 1 from dpdp.account_client where client_org_id = :'client'), 'the firm is not charged while it waits');
select public.dpdp_client_exit_cancel(:'client');
select zz_b.ok(dpdp.org_billing_state(:'client') = 'LOCKED', 'locked after the cancel');
select zz_b.ok(exists (select 1 from dpdp.account_client where client_org_id = :'client' and firm_org_id = :'firm'), 'billed under the firm again');
select zz_b.as_user('b-ca@fixture.test');
select zz_b.refused(format('select public.dpdp_icp_followups(%L)', :'client'));
select zz_b.refused(format('select public.dpdp_open_own_account(%L, %L, true)', :'client', '2026-10-13'));

select zz_b.as_user('b-owner@fixture.test');
select zz_b.ok(public.dpdp_own_account_offers() -> 0 ->> 'orgId' = :'client', 'offered to the owner');
select zz_b.refused(format('select public.dpdp_open_own_account(%L, %L, false)', :'client', '2026-10-13'));
select zz_b.ok(public.dpdp_open_own_account(:'client', '2026-10-13', true) ->> 'state' = 'LOCKED', 'opening gives no free time');
select zz_b.ok(exists (select 1 from dpdp.account where org_id = :'client' and account_type = 'institution'), 'own account');
select zz_b.ok(not exists (select 1 from dpdp.account_client where client_org_id = :'client'), 'no longer billed under the firm');
select zz_b.ok((dpdp.account_for_org(:'client')).org_id = :'client', 'its own account now decides');
select zz_b.ok(jsonb_array_length(public.dpdp_own_account_offers()) = 0, 'no second offer');
select zz_b.refused(format('select public.dpdp_open_own_account(%L, %L, true)', :'client', '2026-10-13'));
-- Paying its own account opens it, and the firm's state no longer matters.
update dpdp.account set paid_until = (now() at time zone 'UTC') + interval '30 days' where org_id = :'client';
select zz_b.ok(dpdp.org_billing_state(:'client') = 'ACTIVE', 'its own payment counts');
select zz_b.ok((select (dpdp.icp_chain_check(:'client') ->> 'intact')::boolean), 'History chain intact');
drop schema zz_b cascade;
