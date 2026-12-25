-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-006. Rollback of 0801. Roll this back BEFORE 0800.
-- Puts back the earlier account lookup and the earlier trigger function, and removes the two screen functions. Accounts that
-- owners opened, and firm links restored by a cancelled ending, are records and are KEPT.
\set ON_ERROR_STOP on
begin;
set local lock_timeout = '5s';
drop function if exists public.dpdp_open_own_account(text, text, boolean);
drop function if exists public.dpdp_own_account_offers();
create or replace function dpdp.account_for_org(p_org_id text)
returns dpdp.account
language sql stable
set search_path = ''
as $$
  select a.*
  from dpdp.account a
  where a.org_id = coalesce((select c.firm_org_id from dpdp.account_client c where c.client_org_id = p_org_id), p_org_id)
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
drop function if exists dpdp.resume_firm_client(text);
commit;
