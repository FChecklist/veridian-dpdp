-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-007. Rollback of 0802. Roll 0803 back first.
\set ON_ERROR_STOP on
begin;
set local lock_timeout = '5s';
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
drop function pg_temp.reword(regprocedure, text, text);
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
