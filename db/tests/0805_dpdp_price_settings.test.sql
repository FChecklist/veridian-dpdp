-- 0805: prices from one table; a firm pays by the year; pro rata at renewal; paid periods untouched. Test database only.
\set ON_ERROR_STOP on
create schema zz_y;
grant usage on schema zz_y to public;
create function zz_y.ok(p_ok boolean, p_msg text) returns void language plpgsql as
$$ begin if not coalesce(p_ok, false) then raise exception 'ASSERT FAILED: %', p_msg; end if; end $$;
create function zz_y.as_user(p_email text) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('email', p_email)::text, false) $$;
create function zz_y.refused(p_sql text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    return;
  end;
  raise exception 'ASSERT FAILED: not refused: %', p_sql;
end $$;
create function zz_y.year(p_org text) returns integer language sql as
$$ select dpdp.account_charge_paise(a, 'year') from dpdp.account a where a.org_id = p_org $$;

select zz_y.ok(public.dpdp_prices() = '{"currency":"INR","firmYearlyPaise":499900,"firmIncludedClients":20,"firmExtraClientYearlyPaise":49900,"packPricePaise":9900,"packDays":90,"packMaxClients":10,"organisationMonthlyPaise":99900,"organisationYearlyMonths":6}'::jsonb, 'the confirmed prices');
-- Nobody but the database owner can read or write the table.
set role authenticated;
select zz_y.refused('update dpdp.price_setting set firm_yearly_paise = 1');
reset role;
set role service_role;
select zz_y.refused('update dpdp.price_setting set firm_yearly_paise = 1');
reset role;
set role app_runtime;
select zz_y.refused('update dpdp.price_setting set firm_yearly_paise = 1');
reset role;
select zz_y.refused('delete from dpdp.price_history');

select zz_y.as_user('y-ca@fixture.test');
select public.dpdp_open_account('firm', 'Yearly Firm', p_terms_version => '2026-10-13', p_terms_accepted => true) ->> 'orgId' as firm \gset
select zz_y.ok(zz_y.year(:'firm') = 499900, 'base price');
select zz_y.ok((select dpdp.account_charge_paise(a, 'year', 22) = 499900 + 2 * 49900 from dpdp.account a where a.org_id = :'firm'), 'two further clients');
select zz_y.ok((select dpdp.account_charge_paise(a, 'month') is null and dpdp.account_charge_paise(a, 'pack') = 9900 from dpdp.account a where a.org_id = :'firm'), 'no monthly; pack stays');
select zz_y.refused(format('select public.dpdp_pay_begin(%L, %L, %L, true)', 'month', :'firm', '2026-10-13'));
select zz_y.ok(public.dpdp_my_account(:'firm') -> 'money' ->> 'yearPaise' = '499900' and public.dpdp_my_account(:'firm') -> 'money' ->> 'monthPaise' is null, 'the screen gets the yearly price only');
select zz_y.ok((select x ->> 'yearlyPaise' = '499900' and x ->> 'monthlyPaise' is null from jsonb_array_elements(public.dpdp_public_plans()) x where x ->> 'key' = 'firm'), 'public plan');

-- A locked firm with a client file still gets its own amount when the screen names no organisation.
select public.dpdp_create_client_org('Locked Firm Client', 'firm', 'y-owner@fixture.test') ->> 'orgId' as one \gset
update dpdp.account set opened_at = (now() at time zone 'UTC') - interval '400 days' where org_id = :'firm';
select zz_y.ok((select a ->> 'orgId' = :'firm' and a ->> 'state' = 'LOCKED' and a -> 'money' ->> 'yearPaise' = '499900' from public.dpdp_my_account() a), 'the firm sees what to pay');
delete from dpdp.account_client where client_org_id = :'one';
update dpdp.account set opened_at = (now() at time zone 'UTC') where org_id = :'firm';

-- 20 clients, then a yearly payment: the terms are noted.
insert into dpdp.organisation (id, name, slug, product) select 'y_c' || g, 'Y client ' || g, 'y-client-' || g, 'firm' from generate_series(1, 23) g;
insert into dpdp.account_client (client_org_id, firm_org_id) select 'y_c' || g, :'firm' from generate_series(1, 20) g;
select zz_y.ok((select count(*) = 0 from dpdp.client_prorata where firm_org_id = :'firm'), 'nothing before a paid year');
select public.dpdp_record_confirmed_payment(:'firm', 'firm', 'year', 499900) is not null;
select zz_y.ok((select bought_clients = 20 and bought_included_clients = 20 and bought_extra_client_paise = 49900 and paid_until > now() + interval '360 days' from dpdp.account where org_id = :'firm'), 'terms noted');
select paid_until as paid_to from dpdp.account where org_id = :'firm' \gset

-- A price change touches nothing already bought.
update dpdp.price_setting set firm_yearly_paise = 599900, firm_extra_client_yearly_paise = 59900;
select zz_y.ok((select count(*) >= 2 from dpdp.price_history), 'history kept');
select zz_y.ok((select paid_until = :'paid_to'::timestamp from dpdp.account where org_id = :'firm'), 'the paid year is unchanged');
-- A 21st client half way through: noted at the price bought, for the days left; not collected now.
update dpdp.account set paid_until = (now() at time zone 'UTC') + interval '182.5 days' where org_id = :'firm';
insert into dpdp.account_client (client_org_id, firm_org_id) values ('y_c21', :'firm');
select zz_y.ok((select amount_paise between 24800 and 25100 and settled_payment_id is null from dpdp.client_prorata where client_org_id = 'y_c21'), 'half a year at the bought price');
delete from dpdp.account_client where client_org_id = 'y_c21';
insert into dpdp.account_client (client_org_id, firm_org_id) values ('y_c21', :'firm');
select zz_y.ok((select count(*) = 1 from dpdp.client_prorata where firm_org_id = :'firm'), 'not charged twice');
-- The renewal: the new base, one further client at the new price, and the part year.
select zz_y.ok(zz_y.year(:'firm') = 599900 + 59900 + (select amount_paise from dpdp.client_prorata where client_org_id = 'y_c21'), 'renewal amount');
select public.dpdp_record_confirmed_payment(:'firm', 'firm', 'year', zz_y.year(:'firm')) is not null;
select zz_y.ok((select count(*) = 0 from dpdp.client_prorata where settled_payment_id is null and firm_org_id = :'firm'), 'settled by the payment');
select zz_y.ok((select bought_clients = 21 and bought_extra_client_paise = 59900 from dpdp.account where org_id = :'firm'), 'new terms noted');
-- An online quote settles only what it priced: clients added before the money arrives are not free.
update dpdp.price_setting set firm_yearly_paise = 499900, firm_extra_client_yearly_paise = 49900;
select zz_y.as_user('y-two@fixture.test');
select public.dpdp_open_account('firm', 'Quoting Firm', p_terms_version => '2026-10-13', p_terms_accepted => true) ->> 'orgId' as q \gset
select public.dpdp_pay_begin('year', :'q', '2026-10-13', true) ->> 'attemptId' as att \gset
insert into dpdp.organisation (id, name, slug, product) select 'y_q' || g, 'Q client ' || g, 'y-q-client-' || g, 'firm' from generate_series(1, 120) g;
insert into dpdp.account_client (client_org_id, firm_org_id) select 'y_q' || g, :'q' from generate_series(1, 120) g;
select amount_paise as quoted, zz_y.ok(amount_paise = 499900, 'quoted: ' || amount_paise::text) from dpdp.payment_attempt where id = :'att' \gset
select public.dpdp_pay_confirm('evt_q', 'payment.captured', 'pay_q', null, null, :'att', :quoted, 'INR', 'card')::text as confirmed \gset
select zz_y.ok((:'confirmed'::jsonb ->> 'ok')::boolean, 'the old quote is paid: ' || :'confirmed');
select zz_y.ok((select bought_clients = 0 from dpdp.account where org_id = :'q'), 'only the quoted number is covered');
select zz_y.ok((select count(*) = 100 and bool_and(settled_payment_id is null) and min(amount_paise) > 49000 from dpdp.client_prorata where firm_org_id = :'q'), 'the clients beyond the included ones are due at renewal');
-- A payment recorded without a quote covers only as far as its amount goes.
select public.dpdp_record_confirmed_payment(:'q', 'firm', 'year', 499900) is not null;
select zz_y.ok((select count(*) = 200 and count(distinct period_ends) = 2 from dpdp.client_prorata where firm_org_id = :'q' and settled_payment_id is null), 'the base alone settles nothing, and the further clients of that year are due too');
-- An organisation with no account row is told the amount it would be charged.
select zz_y.as_user('y-none@fixture.test');
select public.dpdp__create_my_org_core('No Account School', 'institution') ->> 'orgId' as none \gset
select zz_y.ok(public.dpdp_my_account(:'none') ->> 'noAccountYearPaise' = public.dpdp_plan_price_paise('institution', 'year')::text, 'the charged amount is said');
-- Put the confirmed prices back for the steps after this one.
update dpdp.price_setting set firm_yearly_paise = 499900, firm_extra_client_yearly_paise = 49900;
drop schema zz_y cascade;
