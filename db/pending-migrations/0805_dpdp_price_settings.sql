-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-010   Date: 2026-12-25
-- Migration 0805. Apply AFTER 0804. Status: NOT APPLIED to any live database.
--
-- Purpose (owner): one place for every price. A firm pays by the year: a base price with a number of clients included, and a
-- price for each further client. A client added during a paid year is charged for the rest of that year at the next renewal.
-- A paid period is not touched by a price change: what an account bought is noted on it when it pays.
--
-- TO CHANGE A PRICE, the database owner runs one statement (amounts are in paise), for example:
--   update dpdp.price_setting set firm_yearly_paise = 599900;
--
-- Rollback: db/pending-migrations/down/0805_dpdp_price_settings.down.sql
-- Safe to run again (values already changed by the owner are kept).

\set ON_ERROR_STOP on
begin;
set local lock_timeout = '5s';

create table if not exists dpdp.price_setting (
  id integer primary key default 1 check (id = 1),
  firm_yearly_paise integer not null check (firm_yearly_paise > 0),
  firm_included_clients integer not null check (firm_included_clients >= 0),
  firm_extra_client_yearly_paise integer not null check (firm_extra_client_yearly_paise >= 0),
  pack_price_paise integer not null check (pack_price_paise > 0),
  pack_days integer not null check (pack_days between 1 and 366),
  pack_max_clients integer not null check (pack_max_clients >= 0),
  -- Organisations that opened their own account before accounts became firm-only.
  organisation_monthly_paise integer not null check (organisation_monthly_paise > 0),
  organisation_yearly_months integer not null check (organisation_yearly_months between 1 and 12),
  updated_at timestamp not null default (clock_timestamp() at time zone 'UTC')
);
create table if not exists dpdp.price_history (
  id bigint generated always as identity primary key,
  changed_at timestamp not null default (clock_timestamp() at time zone 'UTC'),
  changed_by text not null default session_user,
  old_value jsonb,
  new_value jsonb not null
);
-- Only the database owner reads or writes these two tables. Everybody else asks dpdp_prices().
alter table dpdp.price_setting enable row level security;
alter table dpdp.price_history enable row level security;
revoke all on table dpdp.price_setting, dpdp.price_history from public, anon, authenticated, app_runtime, service_role;

-- What the older columns held before this file, so that the down file can put them back. Taken once.
create table if not exists dpdp.price_before_0805 (kind text primary key, value jsonb not null);
alter table dpdp.price_before_0805 enable row level security;
revoke all on table dpdp.price_before_0805 from public, anon, authenticated, app_runtime, service_role;
insert into dpdp.price_before_0805 select 'billing_setting', to_jsonb(b) from dpdp.billing_setting b where b.id = 1 on conflict do nothing;
insert into dpdp.price_before_0805 select 'plan_' || p.key, to_jsonb(p) from dpdp.plan p where p.key in ('firm', 'institution') on conflict do nothing;

-- Each change is kept, and the older columns that other functions read are brought into step.
create or replace function dpdp.price_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or (to_jsonb(old) - 'updated_at') <> (to_jsonb(new) - 'updated_at') then
    insert into dpdp.price_history (old_value, new_value) values (case when tg_op = 'UPDATE' then to_jsonb(old) end, to_jsonb(new));
  end if;
  update dpdp.billing_setting set pack_price_paise = new.pack_price_paise, pack_days = new.pack_days, pack_max_clients = new.pack_max_clients,
    yearly_months_charged = new.organisation_yearly_months, updated_at = new.updated_at where id = 1;
  update dpdp.plan set included_clients = new.firm_included_clients, updated_at = new.updated_at where key = 'firm';
  update dpdp.plan set list_monthly_paise = new.organisation_monthly_paise, offer_monthly_paise = new.organisation_monthly_paise, updated_at = new.updated_at where key = 'institution';
  return new;
end
$$;
revoke all on function dpdp.price_changed() from public, anon, authenticated;
create or replace function dpdp.price_history_keep()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'The price history cannot be changed' using errcode = '55000';
end
$$;
drop trigger if exists price_history_keep on dpdp.price_history;
create trigger price_history_keep before update or delete on dpdp.price_history for each row execute function dpdp.price_history_keep();
create or replace function dpdp.price_touch()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := (clock_timestamp() at time zone 'UTC');
  return new;
end
$$;
drop trigger if exists price_touch on dpdp.price_setting;
create trigger price_touch before update on dpdp.price_setting for each row execute function dpdp.price_touch();
drop trigger if exists price_changed on dpdp.price_setting;
create trigger price_changed after insert or update on dpdp.price_setting for each row execute function dpdp.price_changed();

insert into dpdp.price_setting (id, firm_yearly_paise, firm_included_clients, firm_extra_client_yearly_paise, pack_price_paise, pack_days, pack_max_clients,
  organisation_monthly_paise, organisation_yearly_months)
values (1, 499900, 20, 49900, 9900, 90, 10, 99900, 6)
on conflict (id) do nothing;
-- On a second run, after the down file, bring the older columns into step again with the values the owner has.
update dpdp.price_setting set id = 1 where id = 1;

-- The one price function.
create or replace function public.dpdp_prices()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('currency', 'INR',
    'firmYearlyPaise', s.firm_yearly_paise, 'firmIncludedClients', s.firm_included_clients, 'firmExtraClientYearlyPaise', s.firm_extra_client_yearly_paise,
    'packPricePaise', s.pack_price_paise, 'packDays', s.pack_days, 'packMaxClients', s.pack_max_clients,
    'organisationMonthlyPaise', s.organisation_monthly_paise, 'organisationYearlyMonths', s.organisation_yearly_months)
  from dpdp.price_setting s where s.id = 1
$$;
revoke all on function public.dpdp_prices() from public;
grant execute on function public.dpdp_prices() to anon, authenticated, service_role, app_runtime;

-- ---------------------------------------------------------------------
-- What an account bought, and clients added during a paid year.
-- ---------------------------------------------------------------------
alter table dpdp.account add column if not exists bought_included_clients integer;
alter table dpdp.account add column if not exists bought_extra_client_paise integer;
alter table dpdp.account add column if not exists bought_clients integer;

create table if not exists dpdp.client_prorata (
  id bigint generated always as identity primary key,
  firm_org_id text not null,
  client_org_id text not null,
  amount_paise integer not null check (amount_paise >= 0),
  period_ends timestamp not null,
  added_at timestamp not null default (clock_timestamp() at time zone 'UTC'),
  settled_payment_id text,
  unique (firm_org_id, client_org_id, period_ends)
);
alter table dpdp.client_prorata enable row level security;
revoke all on table dpdp.client_prorata from public, anon, authenticated;

-- A yearly quote for a firm notes what it priced: the number of clients, the terms, and the added-client amounts in it.
alter table dpdp.payment_attempt add column if not exists quoted_clients integer;
alter table dpdp.payment_attempt add column if not exists quoted_included_clients integer;
alter table dpdp.payment_attempt add column if not exists quoted_extra_client_paise integer;
alter table dpdp.payment_attempt add column if not exists quoted_prorata_ids bigint[];

create or replace function dpdp.note_quote()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new."interval" = 'year' and exists (select 1 from dpdp.account a where a.org_id = new.org_id and a.account_type = 'firm') then
    select count(*)::int into new.quoted_clients from dpdp.account_client c where c.firm_org_id = new.org_id;
    select s.firm_included_clients, s.firm_extra_client_yearly_paise into new.quoted_included_clients, new.quoted_extra_client_paise
      from dpdp.price_setting s where s.id = 1;
    select coalesce(array_agg(p.id), '{}') into new.quoted_prorata_ids from dpdp.client_prorata p where p.firm_org_id = new.org_id and p.settled_payment_id is null;
  end if;
  return new;
end
$$;
revoke all on function dpdp.note_quote() from public, anon, authenticated;
drop trigger if exists payment_attempt_note_quote on dpdp.payment_attempt;
create trigger payment_attempt_note_quote before insert on dpdp.payment_attempt for each row execute function dpdp.note_quote();

create or replace function dpdp.note_client_prorata()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  a dpdp.account;
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
  v_count integer;
  v_days numeric;
begin
  select * into a from dpdp.account where org_id = new.firm_org_id;
  -- Only inside a year the firm has paid on these terms.
  if a.org_id is null or a.account_type <> 'firm' or a.bought_extra_client_paise is null or a.paid_until is null or a.paid_until <= v_now then
    return new;
  end if;
  select count(*)::int into v_count from dpdp.account_client c where c.firm_org_id = new.firm_org_id;
  -- Already paid for: the included number, or the number there were at payment, plus those already noted this year.
  if v_count <= greatest(a.bought_included_clients, a.bought_clients)
       + (select count(*) from dpdp.client_prorata p where p.firm_org_id = new.firm_org_id and p.period_ends = a.paid_until) then
    return new;
  end if;
  v_days := least(extract(epoch from (a.paid_until - v_now)) / 86400.0, 365);
  insert into dpdp.client_prorata (firm_org_id, client_org_id, amount_paise, period_ends)
  values (new.firm_org_id, new.client_org_id, round(a.bought_extra_client_paise * v_days / 365.0)::integer, a.paid_until)
  on conflict do nothing;
  return new;
end
$$;
revoke all on function dpdp.note_client_prorata() from public, anon, authenticated;
drop trigger if exists account_client_prorata on dpdp.account_client;
create trigger account_client_prorata after insert on dpdp.account_client for each row execute function dpdp.note_client_prorata();

create or replace function dpdp.prorata_due(p_firm_org_id text)
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce(sum(p.amount_paise), 0)::integer from dpdp.client_prorata p where p.firm_org_id = p_firm_org_id and p.settled_payment_id is null
$$;
revoke all on function dpdp.prorata_due(text) from public, anon, authenticated;

-- A yearly payment settles what it paid for and no more. It runs at the end of the payment's transaction, when an online
-- payment has been tied to its quote. Clients the payment did not cover are recorded pro rata for the next renewal.
create or replace function dpdp.firm_year_paid()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  s dpdp.price_setting;
  a dpdp.account;
  q dpdp.payment_attempt;
  r record;
  v_count integer;
  v_clients integer;
  v_included integer;
  v_extra integer;
  v_left bigint;
  v_days numeric;
begin
  if new."interval" <> 'year' then return null; end if;
  select * into a from dpdp.account where org_id = new.org_id;
  if a.org_id is null or a.account_type <> 'firm' then return null; end if;
  select * into s from dpdp.price_setting where id = 1;
  select count(*)::int into v_count from dpdp.account_client c where c.firm_org_id = new.org_id;
  select * into q from dpdp.payment_attempt t where t.payment_id = new.id and t.quoted_clients is not null limit 1;
  if q.id is not null then
    v_included := q.quoted_included_clients;
    v_extra := q.quoted_extra_client_paise;
    v_clients := q.quoted_clients;
    update dpdp.client_prorata set settled_payment_id = new.id
     where firm_org_id = new.org_id and settled_payment_id is null and id = any (q.quoted_prorata_ids);
  else
    -- A payment recorded without a quote covers only as far as its amount goes: the base, then the added-client amounts
    -- (oldest first), then further clients.
    v_included := s.firm_included_clients;
    v_extra := s.firm_extra_client_yearly_paise;
    v_left := greatest(new.amount_paise - s.firm_yearly_paise, 0);
    for r in select p.id, p.amount_paise from dpdp.client_prorata p where p.firm_org_id = new.org_id and p.settled_payment_id is null order by p.added_at, p.id loop
      exit when r.amount_paise > v_left;
      update dpdp.client_prorata set settled_payment_id = new.id where id = r.id;
      v_left := v_left - r.amount_paise;
    end loop;
    v_clients := least(v_count, v_included + case when v_extra > 0 then v_left / v_extra else v_count end);
  end if;
  update dpdp.account set billing_interval = 'year', bought_included_clients = v_included, bought_extra_client_paise = v_extra, bought_clients = v_clients
   where org_id = new.org_id returning * into a;
  if a.paid_until is not null then
    v_days := least(greatest(extract(epoch from (a.paid_until - (clock_timestamp() at time zone 'UTC'))) / 86400.0, 0), 365);
    insert into dpdp.client_prorata (firm_org_id, client_org_id, amount_paise, period_ends)
    select new.org_id, c.client_org_id, round(v_extra * v_days / 365.0)::integer, a.paid_until
      from dpdp.account_client c where c.firm_org_id = new.org_id
     order by c.added_at desc, c.client_org_id desc
     limit greatest(v_count - greatest(v_included, v_clients), 0)
    on conflict do nothing;
  end if;
  return null;
end
$$;
revoke all on function dpdp.firm_year_paid() from public, anon, authenticated;
drop trigger if exists zz_firm_year_paid on dpdp.payment;
create constraint trigger zz_firm_year_paid after insert on dpdp.payment deferrable initially deferred for each row execute function dpdp.firm_year_paid();

-- ---------------------------------------------------------------------
-- What one payment costs. A firm: the pack, or a year (base, further clients, and what was added during the paid year).
-- There is no monthly payment for a firm. An organisation with its own account: as before.
-- ---------------------------------------------------------------------
create or replace function dpdp.account_charge_paise(p_account dpdp.account, p_interval text, p_clients integer default null)
returns integer language sql stable set search_path = '' as $$
  select case
    when p_interval = 'pack' then (select s.pack_price_paise from dpdp.price_setting s where s.id = 1)
    when p_account.account_type = 'firm' then case when p_interval = 'year' then
      (select s.firm_yearly_paise + greatest(coalesce(p_clients, (select count(*)::int from dpdp.account_client c where c.firm_org_id = p_account.org_id)) - s.firm_included_clients, 0)
              * s.firm_extra_client_yearly_paise
         from dpdp.price_setting s where s.id = 1) + dpdp.prorata_due(p_account.org_id) end
    when p_interval = 'month' then dpdp.account_monthly_total_paise(p_account, p_clients)
    when p_interval = 'year' then dpdp.account_monthly_total_paise(p_account, p_clients) * (select s.organisation_yearly_months from dpdp.price_setting s where s.id = 1)
  end
$$;

-- For an organisation that has no account row.
create or replace function public.dpdp_plan_price_paise(p_plan text, p_interval text)
returns integer language sql stable security definer set search_path = '' as $$
  select case
    when p_plan in ('firm', 'institution') and p_interval = 'pack' then s.pack_price_paise
    when p_plan = 'firm' and p_interval = 'year' then s.firm_yearly_paise
    when p_plan = 'institution' and p_interval = 'month' then s.organisation_monthly_paise
    when p_plan = 'institution' and p_interval = 'year' then s.organisation_monthly_paise * s.organisation_yearly_months
  end
  from dpdp.price_setting s where s.id = 1
$$;

-- ---------------------------------------------------------------------
-- No monthly payment for a firm, at any door; the pack message names the yearly price.
-- ---------------------------------------------------------------------
create function pg_temp.reword(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare v_def text := pg_get_functiondef(p_fn);
begin
  if position(p_new in v_def) > 0 then return; end if;
  if position(p_old in v_def) = 0 then raise exception 'the expected line was not found in %', p_fn; end if;
  execute replace(v_def, p_old, p_new);
end
$f$;

select pg_temp.reword('public.dpdp__pay_begin_core(text,text)',
  $w$if p_interval = 'pack' and not dpdp.account_pack_available(v_acc) then$w$,
  $w$if p_interval = 'month' and v_acc.account_type = 'firm' then raise exception 'A firm account is paid by the year' using errcode = '22023'; end if;
    if p_interval = 'pack' and not dpdp.account_pack_available(v_acc) then$w$);
select pg_temp.reword('public.dpdp__declare_payment_core(text,integer,text,text,text,text)',
  $w$if p_interval = 'pack' then$w$,
  $w$if p_interval = 'month' and (dpdp.account_for_org(v_m.org_id)).account_type = 'firm' then raise exception 'A firm account is paid by the year' using errcode = '22023'; end if;
  if p_interval = 'pack' then$w$);
select pg_temp.reword('public.dpdp_create_client_org(text,text,text,text)',
  $w$start the monthly or yearly plan: it covers any number of clients (Rs % a month for each client beyond %).$w$,
  $w$start the yearly plan: it covers any number of clients (Rs % a year for each client beyond %).$w$);
select pg_temp.reword('public.dpdp_create_client_org(text,text,text,text)',
  $w$to_char(v_plan.extra_client_monthly_paise / 100.0, 'FM999999990')$w$,
  $w$to_char((select s.firm_extra_client_yearly_paise from dpdp.price_setting s where s.id = 1) / 100.0, 'FM999999990')$w$);
drop function pg_temp.reword(regprocedure, text, text);

-- ---------------------------------------------------------------------
-- What the screens read.
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('dpdp.public_plans_before_0805()') is null then
    alter function public.dpdp_public_plans() set schema dpdp;
    alter function dpdp.dpdp_public_plans() rename to public_plans_before_0805;
    revoke all on function dpdp.public_plans_before_0805() from public, anon, authenticated;
  end if;
  if to_regprocedure('dpdp.sales_due_before_0805(timestamptz,integer)') is null then
    alter function public.dpdp_sales_due_reminders(timestamptz, integer) set schema dpdp;
    alter function dpdp.dpdp_sales_due_reminders(timestamptz, integer) rename to sales_due_before_0805;
    revoke all on function dpdp.sales_due_before_0805(timestamptz, integer) from public, anon, authenticated, service_role;
  end if;
end
$$;

-- A firm's plan carries its yearly terms and no monthly price.
create or replace function public.dpdp_public_plans()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(case when p.value ->> 'accountType' = 'firm' then p.value || jsonb_build_object(
      'monthlyPaise', null, 'listMonthlyPaise', null, 'offerLabel', null, 'extraClientMonthlyPaise', null,
      'yearlyPaise', s.firm_yearly_paise, 'includedClients', s.firm_included_clients, 'extraClientYearlyPaise', s.firm_extra_client_yearly_paise)
    else p.value end order by p.ordinality), '[]'::jsonb)
  from jsonb_array_elements(dpdp.public_plans_before_0805()) with ordinality p, dpdp.price_setting s where s.id = 1
$$;
revoke all on function public.dpdp_public_plans() from public;
grant execute on function public.dpdp_public_plans() to anon, authenticated, app_runtime;

-- Each reminder says the recipient's own yearly price.
create or replace function public.dpdp_sales_due_reminders(p_now timestamptz default now(), p_limit integer default 500)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(d.value || jsonb_build_object('yearPaise', coalesce(
      (select dpdp.account_charge_paise(a, 'year') from dpdp.account a where a.org_id = d.value ->> 'orgId'),
      public.dpdp_plan_price_paise((select o.product from dpdp.organisation o where o.id = d.value ->> 'orgId'), 'year'))) order by d.ordinality), '[]'::jsonb)
  from jsonb_array_elements(dpdp.sales_due_before_0805(p_now, p_limit)) with ordinality d
$$;
revoke all on function public.dpdp_sales_due_reminders(timestamptz, integer) from public, anon, authenticated;
grant execute on function public.dpdp_sales_due_reminders(timestamptz, integer) to service_role;

create or replace function public.dpdp_billing_prices()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('currency', 'INR', 'yearPaise', s.firm_yearly_paise, 'monthPaise', null, 'packPaise', s.pack_price_paise)
  from dpdp.price_setting s where s.id = 1
$$;

create or replace function dpdp.with_yearly_terms(v jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when v ->> 'accountType' = 'firm' and jsonb_typeof(v -> 'money') = 'object' then
    jsonb_set(v, '{money}', (v -> 'money') || jsonb_build_object(
      'monthPaise', null, 'monthlyPaise', null, 'offerLabel', null,
      'baseYearlyPaise', s.firm_yearly_paise, 'prorataPaise', dpdp.prorata_due(v ->> 'orgId'),
      'perClient', (v -> 'money' -> 'perClient') || jsonb_build_object('includedClients', s.firm_included_clients, 'extraYearlyPaise', s.firm_extra_client_yearly_paise,
        'extraMonthlyPaise', null, 'extraClients', greatest((v -> 'money' -> 'perClient' ->> 'clientsCounted')::int - s.firm_included_clients, 0))))
  else v end
  from dpdp.price_setting s where s.id = 1
$$;
revoke all on function dpdp.with_yearly_terms(jsonb) from public, anon, authenticated;

-- An organisation with no account row is charged a flat year by its edition: say that amount.
create or replace function dpdp.with_no_account_price(v jsonb)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when v ->> 'hasAccount' = 'false' then
    v || jsonb_build_object('noAccountYearPaise', public.dpdp_plan_price_paise((select o.product from dpdp.organisation o where o.id = v ->> 'orgId'), 'year'))
  else v end
$$;
revoke all on function dpdp.with_no_account_price(jsonb) from public, anon, authenticated;

create or replace function public.dpdp_my_account(p_org_id text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
  v_own text;
begin
  -- With no organisation named, answer for the caller's own account, not the client file opened most recently: the
  -- payment-due screen asks this way and needs the amount.
  if p_org_id is null then
    select m.org_id into v_own from dpdp.membership m join dpdp.account a on a.org_id = m.org_id
     where m.identity_id = public.dpdp__caller_identity_id() and m.state = 'active' and m.level = 'owner'
     order by (dpdp.org_billing_state(m.org_id) = 'LOCKED') desc, (a.account_type = 'firm') desc, m.created_at limit 1;
    p_org_id := v_own;
  end if;
  v_m := public.dpdp__caller_membership_open(p_org_id);
  if v_m.id is not null and dpdp.is_client_org(v_m.org_id) then
    return jsonb_build_object('orgId', v_m.org_id, 'hasAccount', false, 'state', 'ACTIVE', 'clientOfFirm', true);
  end if;
  return dpdp.with_no_account_price(dpdp.with_yearly_terms(dpdp.my_account_before_0802(p_org_id)));   -- it refuses someone who is not a member
end
$$;

commit;
