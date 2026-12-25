-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-005. Rollback of 0800. Roll this back BEFORE 0798.
-- Restores the earlier payment-due list and removes the trigger. The history of ended firm links is KEPT and is not
-- turned back into live links. The billing opt-out stays in the list of kept tables, so no opt-out is lost.
\set ON_ERROR_STOP on
begin;
set local lock_timeout = '5s';
do $$
begin
  if to_regprocedure('dpdp.is_client_org(text)') is not null then
    raise exception 'Roll back migrations 0803 and 0802 before 0800';
  end if;
end
$$;
do $$
begin
  if to_regprocedure('dpdp.undo_exit(text)') is not null then
    raise exception 'Roll back migration 0801 before 0800';
  end if;
end
$$;
do $do$
declare
  v_fn regprocedure := 'public.dpdp_billing_due_worklist(timestamptz,integer,boolean)';
  v_def text := pg_get_functiondef(v_fn);
  v_old constant text := $w$from dpdp.account a where not a.is_test and not exists (select 1 from dpdp.org_offboarding f where f.org_id = a.org_id and f.state in ('exporting', 'deleted'))$w$;
  v_new constant text := $w$from dpdp.account a where not a.is_test$w$;
begin
  if position(v_old in v_def) = 0 and position(v_new in v_def) > 0 then return; end if;
  if position(v_old in v_def) = 0 then raise exception 'the expected line was not found in %', v_fn; end if;
  execute replace(v_def, v_old, v_new);
end
$do$;
drop trigger if exists org_offboarding_ends_firm_client on dpdp.org_offboarding;
drop function if exists dpdp.offboarding_ends_firm_client();
drop function if exists dpdp.end_firm_client(text);
commit;
