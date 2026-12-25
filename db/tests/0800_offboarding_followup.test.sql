-- 0800: billing opt-out, payment-due list and the firm's client count after an ending. Test database only; made-up .test addresses.
\set ON_ERROR_STOP on
create schema zz_o;
create function zz_o.ok(p_ok boolean, p_msg text) returns void language plpgsql as
$$ begin if not coalesce(p_ok, false) then raise exception 'ASSERT FAILED: %', p_msg; end if; end $$;
create function zz_o.as_user(p_email text) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('email', p_email)::text, false) $$;
create function zz_o.listed(p_org text) returns boolean language sql as
$$ select exists (select 1 from jsonb_array_elements(public.dpdp_billing_due_worklist(now(), 2000, true)) x where x ->> 'orgId' = p_org) $$;

select zz_o.as_user('o-ca@fixture.test');
select public.dpdp__create_my_org_core('Ending Firm', 'firm') ->> 'orgId' as firm \gset
select public.dpdp_create_client_org('Ending Client', 'institution', 'o-owner@fixture.test') ->> 'orgId' as client \gset
update dpdp.membership set state = 'active', can_sign = true where org_id = :'client' and level = 'owner';
insert into dpdp.account (org_id, account_type, plan_key, locked_monthly_paise)
values (:'firm', 'firm', 'firm', 99900) on conflict (org_id) do nothing;
insert into dpdp.account (org_id, account_type, plan_key, locked_monthly_paise, opened_at, billing_contact_email)
values (:'client', 'institution', 'institution', 99900, (now() at time zone 'UTC') - interval '400 days', 'o-billing@fixture.test');
insert into dpdp.account_client (client_org_id, firm_org_id) values (:'client', :'firm') on conflict do nothing;
insert into dpdp.billing_email_optout (org_id, email_lower) values (:'client', 'o-billing@fixture.test');
select zz_o.ok(zz_o.listed(:'client'), 'a due account is on the list before any ending');

select zz_o.as_user('o-owner@fixture.test');
select public.dpdp_client_exit(:'client', 'Ending Client');
select zz_o.ok(not zz_o.listed(:'client'), 'an ending organisation is not on the list');
select zz_o.ok(not exists (select 1 from dpdp.account_client where client_org_id = :'client'), 'no longer counted for the firm');
select zz_o.ok((select count(*) = 1 from dpdp.account_client_ended where client_org_id = :'client' and firm_org_id = :'firm'), 'kept as history');
select public.dpdp_client_exit_cancel(:'client');
select zz_o.ok(zz_o.listed(:'client'), 'a cancelled ending is on the list again');

-- Removed by the sweep: the opt-out stays and the organisation stays off the list.
update dpdp.org_offboarding set state = 'exporting', export_until = now() - interval '1 day', exported_at = now() where org_id = :'client';
update dpdp.retention_setting set live = true where id = 1;
select public.dpdp_timer_retention_sweep() ->> 'live' as swept \gset
update dpdp.retention_setting set live = false where id = 1;
select zz_o.ok(:'swept' = 'true' and (select state = 'deleted' from dpdp.org_offboarding where org_id = :'client'), 'the sweep ran');
select zz_o.ok(exists (select 1 from dpdp.billing_email_optout where org_id = :'client' and email_lower = 'o-billing@fixture.test'), 'the opt-out is kept');
select zz_o.ok(not zz_o.listed(:'client'), 'an ended organisation is not on the list');
drop schema zz_o cascade;
