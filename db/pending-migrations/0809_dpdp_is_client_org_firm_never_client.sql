-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261230-002   Date: 2026-12-30
-- Migration 0809. Status: NOT APPLIED to any live database. Applying needs the owner's yes.
--
-- Purpose (owner rule): only CA/CS firms are charged, and a firm account is never a client account.
--   dpdp.is_client_org (from 0802) now treats an organisation whose product is 'firm' (or missing, which counts as a firm,
--   as 0603 backfilled it) as not a client by the setter rule. A link in dpdp.account_client still makes a client, as before.
--   Signature, return type, security attributes, search_path and grants are unchanged.
--
-- Depends on: 0802 (it creates dpdp.is_client_org). Apply 0809 after 0802.
-- Rollback: db/pending-migrations/down/0809_dpdp_is_client_org_firm_never_client.down.sql
-- Safe to run again.

\set ON_ERROR_STOP on
begin;
set local lock_timeout = '5s';

do $$
begin
  if to_regprocedure('dpdp.is_client_org(text)') is null then
    raise exception 'Apply migration 0802 before 0809';
  end if;
end
$$;

-- A client organisation: covered by a firm, or opened by somebody who is not its owner and is not itself a firm-product organisation.
create or replace function dpdp.is_client_org(p_org_id text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from dpdp.account_client c where c.client_org_id = p_org_id)
      or exists (select 1 from dpdp.organisation o join dpdp.membership m on m.id = o.set_up_by_membership_id
                  where o.id = p_org_id and m.level <> 'owner'
                    and coalesce(o.product, 'firm') <> 'firm')
$$;
revoke all on function dpdp.is_client_org(text) from public, anon, authenticated;

commit;
