-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261230-002. Rollback of 0809: puts back the 0802 definition of dpdp.is_client_org exactly.
\set ON_ERROR_STOP on
begin;
set local lock_timeout = '5s';
do $$
begin
  if to_regprocedure('dpdp.is_client_org(text)') is null then
    raise exception 'dpdp.is_client_org is missing: nothing to roll back';
  end if;
end
$$;
create or replace function dpdp.is_client_org(p_org_id text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from dpdp.account_client c where c.client_org_id = p_org_id)
      or exists (select 1 from dpdp.organisation o join dpdp.membership m on m.id = o.set_up_by_membership_id
                  where o.id = p_org_id and m.level <> 'owner')
$$;
revoke all on function dpdp.is_client_org(text) from public, anon, authenticated;
commit;
