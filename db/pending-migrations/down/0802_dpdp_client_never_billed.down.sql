-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-007. Rollback of 0802. Roll 0803 back first.
\set ON_ERROR_STOP on
begin;
set local lock_timeout = '5s';
do $$
begin
  if to_regprocedure('public.dpdp_prices()') is not null then
    raise exception 'Roll back migration 0805 before 0802';
  end if;
end
$$;
do $$
begin
  if to_regprocedure('public.dpdp_firm_change_accept(text)') is not null then raise exception 'Roll back migration 0803 before 0802'; end if;
end
$$;
create function pg_temp.reword(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare v_def text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v_def) > 0 then execute replace(v_def, p_old, p_new); end if;
end
$f$;
select pg_temp.reword('public.dpdp__caller_membership(text)',
  $w$if not dpdp.is_client_viewer(v_m.id) then perform dpdp.assert_not_locked(v_m.org_id); end if;$w$, $w$perform dpdp.assert_not_locked(v_m.org_id);$w$);
select pg_temp.reword('public.dpdp__ai_link_for_token(text)',
  $w$if not dpdp.is_client_viewer(v_l.membership_id) then perform dpdp.assert_not_locked(v_org); end if;$w$, $w$perform dpdp.assert_not_locked(v_org);$w$);
select pg_temp.reword('public.dpdp_sales_due_reminders(timestamptz,integer)',
  $w$join owners ow on ow.org_id = k.org_id and not dpdp.is_client_org(k.org_id)$w$, $w$join owners ow on ow.org_id = k.org_id$w$);
select pg_temp.reword('public.dpdp_timer_billing_due_line(text)',
  $w$if dpdp.is_client_org(p_org_id) or v_state not in ('DUE', 'GRACE', 'LOCKED') then$w$, $w$if v_state not in ('DUE', 'GRACE', 'LOCKED') then$w$);
drop function pg_temp.reword(regprocedure, text, text);
create or replace function dpdp.firm_identities(p_org_id text)
returns setof text language sql stable security definer set search_path = '' as $$
  with seed as (
    select m.identity_id from dpdp.organisation o join dpdp.membership m on m.id = o.set_up_by_membership_id
     where o.id = p_org_id and m.level <> 'owner'
    union
    select m.identity_id from dpdp.membership m
     where m.org_id = p_org_id and m.level <> 'owner' and dpdp.is_firm_member(m)
       and exists (select 1 from dpdp.membership x join dpdp.organisation o on o.id = x.org_id
                    where x.identity_id = m.identity_id and x.org_id <> p_org_id
                      and (o.set_up_by_membership_id = x.id or exists (select 1 from dpdp.account a where a.org_id = o.id and a.account_type = 'firm')))
  ), firms as (
    select c.firm_org_id as org_id from dpdp.account_client c where c.client_org_id = p_org_id
    union
    select f.org_id from dpdp.membership f join seed s on s.identity_id = f.identity_id
     where f.org_id <> p_org_id and f.state = 'active'
       and exists (select 1 from dpdp.account a where a.org_id = f.org_id and a.account_type = 'firm')
  )
  select identity_id from seed
  union
  select m.identity_id from dpdp.membership m join firms f on f.org_id = m.org_id where m.state <> 'revoked'
$$;
do $$
begin
  if to_regprocedure('dpdp.my_account_before_0802(text)') is not null then
    drop function public.dpdp_my_account(text);
    alter function dpdp.my_account_before_0802(text) rename to dpdp_my_account;
    alter function dpdp.dpdp_my_account(text) set schema public;
    grant execute on function public.dpdp_my_account(text) to authenticated, app_runtime;
  end if;
end
$$;
drop function if exists dpdp.is_client_viewer(text);
drop function if exists dpdp.is_client_org(text);
commit;
