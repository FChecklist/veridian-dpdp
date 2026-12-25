-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-006   Date: 2026-12-25
-- Migration 0801. Apply AFTER 0800. Status: NOT APPLIED to any live database.
--
-- Purpose (owner rule): the service charges CA/CS firms only; a firm's client is never asked to pay.
--   1. While an ending waits, the client stays under the firm: what the firm is billed and the billing state do not change.
--   2. The link to the firm ends only when the organisation has been removed.
--   3. Cancelling an ending undoes it: the firm's access that the ending removed comes back.
--
-- Rollback (before rolling back 0800): db/pending-migrations/down/0801_dpdp_billing_after_exit.down.sql
-- Safe to run again.

\set ON_ERROR_STOP on
begin;
-- Give up rather than queue behind running work.
set local lock_timeout = '5s';

-- What an owner's ending took away, so that cancelling it can give exactly that back.
create table if not exists dpdp.exit_revoked (
  org_id text not null references dpdp.organisation (id),
  membership_id text not null,
  previous_state text not null,
  primary key (org_id, membership_id)
);
alter table dpdp.exit_revoked enable row level security;
revoke all on table dpdp.exit_revoked from public, anon, authenticated;

create or replace function dpdp.undo_exit(p_org_id text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  r record;
begin
  for r in select x.membership_id, x.previous_state from dpdp.exit_revoked x where x.org_id = p_org_id loop
    -- Someone added again in the meantime keeps the newer membership.
    update dpdp.membership m set state = r.previous_state::dpdp.membership_state
     where m.id = r.membership_id and m.state = 'revoked'
       and not exists (select 1 from dpdp.membership n where n.org_id = m.org_id and n.identity_id = m.identity_id and n.id <> m.id and n.state <> 'revoked');
  end loop;
  delete from dpdp.exit_revoked where org_id = p_org_id;
  -- A link that was already moved to history goes back.
  insert into dpdp.account_client (client_org_id, firm_org_id, added_at)
  select e.client_org_id, e.firm_org_id, e.added_at from dpdp.account_client_ended e
   where e.client_org_id = p_org_id order by e.ended_at desc limit 1
  on conflict (client_org_id) do nothing;
end
$$;
revoke all on function dpdp.undo_exit(text) from public, anon, authenticated;

create or replace function dpdp.offboarding_ends_firm_client()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.state = 'deleted' then
    perform dpdp.end_firm_client(new.org_id);
  elsif new.state = 'cancelled' and new.started_by = 'owner' then
    perform dpdp.undo_exit(new.org_id);
  end if;
  return new;
end
$$;
revoke all on function dpdp.offboarding_ends_firm_client() from public, anon, authenticated;

-- The exit as it was, called from a new one that notes what it removed.
do $$
begin
  if to_regprocedure('dpdp.client_exit_before_0801(text,text)') is null then
    alter function public.dpdp_client_exit(text, text) set schema dpdp;
    alter function dpdp.dpdp_client_exit(text, text) rename to client_exit_before_0801;
    revoke all on function dpdp.client_exit_before_0801(text, text) from public, anon, authenticated, app_runtime, service_role;
  end if;
end
$$;

create or replace function public.dpdp_client_exit(p_org_id text, p_confirm_name text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_before jsonb;
  v_result jsonb;
begin
  select coalesce(jsonb_object_agg(m.id, m.state::text), '{}'::jsonb) into v_before
    from dpdp.membership m where m.org_id = p_org_id and m.state <> 'revoked';
  v_result := dpdp.client_exit_before_0801(p_org_id, p_confirm_name);   -- it checks who is asking and may refuse
  insert into dpdp.exit_revoked (org_id, membership_id, previous_state)
  select p_org_id, m.id, v_before ->> m.id from dpdp.membership m
   where m.org_id = p_org_id and m.state = 'revoked' and v_before ? m.id
  on conflict (org_id, membership_id) do update set previous_state = excluded.previous_state;
  return v_result;
end
$$;
revoke all on function public.dpdp_client_exit(text, text) from public, anon;
grant execute on function public.dpdp_client_exit(text, text) to authenticated, app_runtime;

-- Endings made before this file had their link moved away at once; those not yet carried out go back under the firm.
insert into dpdp.account_client (client_org_id, firm_org_id, added_at)
select distinct on (e.client_org_id) e.client_org_id, e.firm_org_id, e.added_at
  from dpdp.account_client_ended e join dpdp.org_offboarding f on f.org_id = e.client_org_id and f.state in ('exporting', 'cancelled')
 order by e.client_org_id, e.ended_at desc
on conflict (client_org_id) do nothing;

commit;
