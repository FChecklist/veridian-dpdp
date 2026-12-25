-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-006. Rollback of 0801. Roll this back BEFORE 0800.
-- Cancels every ending that an owner started and is still waiting (so the firm's access comes back), then puts back the
-- earlier exit and trigger functions. Cancelling first keeps the firm link, so the billing state does not change. The table of what was removed and the history of ended links are KEPT.
\set ON_ERROR_STOP on
begin;
set local lock_timeout = '5s';
do $$
begin
  if to_regprocedure('public.dpdp_firm_change_accept(text)') is not null then
    raise exception 'Roll back migration 0803 before 0801';
  end if;
end
$$;
do $$
begin
  if to_regprocedure('dpdp.client_exit_before_0801(text,text)') is not null then
    update dpdp.org_offboarding set state = 'cancelled' where state = 'exporting' and started_by = 'owner';
    drop function public.dpdp_client_exit(text, text);
    alter function dpdp.client_exit_before_0801(text, text) rename to dpdp_client_exit;
    alter function dpdp.dpdp_client_exit(text, text) set schema public;
    grant execute on function public.dpdp_client_exit(text, text) to authenticated, app_runtime;
  end if;
end
$$;
create or replace function dpdp.offboarding_ends_firm_client()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (new.state = 'exporting' and new.started_by = 'owner') or new.state = 'deleted' then
    perform dpdp.end_firm_client(new.org_id);
  end if;
  return new;
end
$$;
drop function if exists dpdp.undo_exit(text);
commit;
