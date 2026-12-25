-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-010. Rollback of 0805.
-- Puts the earlier price functions back. The price settings, their history, the terms noted on accounts and the amounts
-- recorded for added clients are money records and are KEPT.
\set ON_ERROR_STOP on
begin;
set local lock_timeout = '5s';
drop trigger if exists zz_firm_year_paid on dpdp.payment;
drop trigger if exists account_client_prorata on dpdp.account_client;
drop trigger if exists price_changed on dpdp.price_setting;
drop trigger if exists payment_attempt_note_quote on dpdp.payment_attempt;
-- The older columns go back to what they held before 0805.
update dpdp.billing_setting b set pack_price_paise = x.pack_price_paise, pack_days = x.pack_days, pack_max_clients = x.pack_max_clients, yearly_months_charged = x.yearly_months_charged
  from dpdp.price_before_0805 k, lateral jsonb_populate_record(null::dpdp.billing_setting, k.value) x where k.kind = 'billing_setting' and b.id = 1;
update dpdp.plan p set included_clients = x.included_clients, list_monthly_paise = x.list_monthly_paise, offer_monthly_paise = x.offer_monthly_paise
  from dpdp.price_before_0805 k, lateral jsonb_populate_record(null::dpdp.plan, k.value) x where k.kind = 'plan_' || p.key;
delete from dpdp.price_before_0805;
create function pg_temp.reword(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare v_def text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v_def) > 0 then execute replace(v_def, p_old, p_new); end if;
end
$f$;
select pg_temp.reword('public.dpdp__pay_begin_core(text,text)',
  $w$if p_interval = 'month' and v_acc.account_type = 'firm' then raise exception 'A firm account is paid by the year' using errcode = '22023'; end if;
    $w$, $w$$w$);
select pg_temp.reword('public.dpdp__declare_payment_core(text,integer,text,text,text,text)',
  $w$if p_interval = 'month' and (dpdp.account_for_org(v_m.org_id)).account_type = 'firm' then raise exception 'A firm account is paid by the year' using errcode = '22023'; end if;
  $w$, $w$$w$);
select pg_temp.reword('public.dpdp_create_client_org(text,text,text,text)',
  $w$start the yearly plan: it covers any number of clients (Rs % a year for each client beyond %).$w$, $w$start the monthly or yearly plan: it covers any number of clients (Rs % a month for each client beyond %).$w$);
select pg_temp.reword('public.dpdp_create_client_org(text,text,text,text)',
  $w$to_char((select s.firm_extra_client_yearly_paise from dpdp.price_setting s where s.id = 1) / 100.0, 'FM999999990')$w$, $w$to_char(v_plan.extra_client_monthly_paise / 100.0, 'FM999999990')$w$);
drop function pg_temp.reword(regprocedure, text, text);
do $$
begin
  if to_regprocedure('dpdp.public_plans_before_0805()') is not null then
    drop function public.dpdp_public_plans();
    alter function dpdp.public_plans_before_0805() rename to dpdp_public_plans;
    alter function dpdp.dpdp_public_plans() set schema public;
    grant execute on function public.dpdp_public_plans() to anon, authenticated, app_runtime;
  end if;
  if to_regprocedure('dpdp.sales_due_before_0805(timestamptz,integer)') is not null then
    drop function public.dpdp_sales_due_reminders(timestamptz, integer);
    alter function dpdp.sales_due_before_0805(timestamptz, integer) rename to dpdp_sales_due_reminders;
    alter function dpdp.dpdp_sales_due_reminders(timestamptz, integer) set schema public;
    grant execute on function public.dpdp_sales_due_reminders(timestamptz, integer) to service_role;
  end if;
end
$$;
create or replace function dpdp.account_charge_paise(p_account dpdp.account, p_interval text, p_clients integer default null)
returns integer
language sql stable
set search_path = ''
as $$
  select case p_interval
    when 'pack' then (select s.pack_price_paise from dpdp.billing_setting s where s.id = 1)
    when 'month' then dpdp.account_monthly_total_paise(p_account, p_clients)
    when 'year' then dpdp.account_monthly_total_paise(p_account, p_clients) * (select s.yearly_months_charged from dpdp.billing_setting s where s.id = 1)
  end
$$;
create or replace function public.dpdp_plan_price_paise(p_plan text, p_interval text)
returns integer
language sql stable security definer
set search_path = ''
as $$
  select case
    when p_plan in ('firm', 'institution') and p_interval in ('pack', 'month', 'year')
      then dpdp.charge_paise(dpdp.plan_monthly_paise(p_plan, (clock_timestamp() at time zone 'UTC')::date), p_interval)
  end
$$;
create or replace function public.dpdp_billing_prices()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'currency', 'INR',
    'yearPaise', public.dpdp_plan_price_paise('institution', 'year'),
    'monthPaise', public.dpdp_plan_price_paise('institution', 'month'),
    'packPaise', public.dpdp_plan_price_paise('institution', 'pack')
  )
$$;
create or replace function public.dpdp_my_account(p_org_id text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
begin
  v_m := public.dpdp__caller_membership_open(p_org_id);
  if v_m.id is not null and dpdp.is_client_org(v_m.org_id) then
    return jsonb_build_object('orgId', v_m.org_id, 'hasAccount', false, 'state', 'ACTIVE', 'clientOfFirm', true);
  end if;
  return dpdp.my_account_before_0802(p_org_id);   -- it refuses someone who is not a member
end
$$;
drop function if exists dpdp.with_yearly_terms(jsonb);
drop function if exists dpdp.with_no_account_price(jsonb);
drop function if exists dpdp.note_quote();
drop function if exists public.dpdp_prices();
drop function if exists dpdp.note_client_prorata();
drop function if exists dpdp.firm_year_paid();
drop function if exists dpdp.prorata_due(text) cascade;
commit;
