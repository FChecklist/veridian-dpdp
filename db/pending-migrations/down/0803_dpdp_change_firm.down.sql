-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-008. Rollback of 0803. Moves already made, and the table of requests, are KEPT.
\set ON_ERROR_STOP on
begin;
set local lock_timeout = '5s';
do $$
begin
  if to_regprocedure('public.dpdp_prices()') is not null then
    raise exception 'Roll back migration 0805 before 0803';
  end if;
end
$$;
drop function if exists public.dpdp_firm_change_request(text, text);
drop function if exists public.dpdp_firm_change_cancel(text);
drop function if exists public.dpdp_firm_change_mine(text);
drop function if exists public.dpdp_firm_change_offers();
drop function if exists public.dpdp_firm_change_accept(text);
drop function if exists dpdp.my_firms();
commit;
