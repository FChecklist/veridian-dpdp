-- 0802: a client is never billed or locked; the firm still is. Test database only; made-up .test addresses.
\set ON_ERROR_STOP on
create schema zz_n;
grant usage on schema zz_n to public;
create function zz_n.ok(p_ok boolean, p_msg text) returns void language plpgsql as
$$ begin if not coalesce(p_ok, false) then raise exception 'ASSERT FAILED: %', p_msg; end if; end $$;
create function zz_n.as_user(p_email text) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('email', p_email)::text, false) $$;
create function zz_n.refused(p_sql text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    return;
  end;
  raise exception 'ASSERT FAILED: not refused: %', p_sql;
end $$;

select zz_n.as_user('n-ca@fixture.test');
select public.dpdp__create_my_org_core('Never Firm', 'firm') ->> 'orgId' as firm \gset
select public.dpdp_create_client_org('Never Client', 'institution', 'n-owner@fixture.test') ->> 'orgId' as client \gset
update dpdp.membership set state = 'active', can_sign = true where org_id = :'client' and level = 'owner';
insert into dpdp.account (org_id, account_type, plan_key, locked_monthly_paise, opened_at)
values (:'firm', 'firm', 'firm', 99900, (now() at time zone 'UTC') - interval '400 days')
on conflict (org_id) do update set opened_at = excluded.opened_at, paid_until = null;
insert into dpdp.account_client (client_org_id, firm_org_id) values (:'client', :'firm') on conflict do nothing;

-- The firm has not paid: its own people are blocked on the client file and on their own.
select zz_n.refused(format('select public.dpdp__caller_membership(%L)', :'client'));
select zz_n.refused(format('select public.dpdp__caller_membership(%L)', :'firm'));
-- The client's owner is not, and is told nothing about money.
select zz_n.as_user('n-owner@fixture.test');
select zz_n.ok((public.dpdp__caller_membership(:'client')).id is not null, 'the client keeps working');
select zz_n.ok(jsonb_array_length(public.dpdp_my_page(:'client') -> 'rows') > 0, 'the client reads its records');
select public.dpdp_icp_evidence_pack(:'client') is not null;
select zz_n.ok(public.dpdp_my_account(:'client') = jsonb_build_object('orgId', :'client', 'hasAccount', false, 'state', 'ACTIVE', 'clientOfFirm', true), 'no price, date or state');
select zz_n.ok(not exists (select 1 from jsonb_array_elements(public.dpdp_sales_due_reminders(now() + interval '29 days', 2000)) x where x ->> 'orgId' = :'client'), 'no reminder to a client');
-- The firm's owner still sees the billing of its own account.
select zz_n.as_user('n-ca@fixture.test');
select zz_n.ok((public.dpdp_my_account(:'firm') ->> 'state') = 'LOCKED', 'the firm sees its own state');
select zz_n.ok(public.dpdp_timer_billing_due_line(:'client') is null and public.dpdp_timer_billing_due_line(:'firm') is not null, 'no payment line in the client file e-mail');
drop schema zz_n cascade;
