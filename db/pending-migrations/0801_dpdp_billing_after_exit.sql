-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-006   Date: 2026-12-25
-- Migration 0801. Apply AFTER 0800. Status: NOT APPLIED to any live database.
--
-- Purpose (owner decision): after a cancelled ending, the client stays billed until it opens its own account.
--   1. Cancelling puts the client back on the firm's account. The firm's access stays removed.
--   2. While an ending is waiting, a client with no account of its own keeps the billing state it had. The firm is not charged for it.
--   3. The owner can then open the organisation's own account. It continues from where the firm's period stood: no new trial.
--
-- Rollback (before rolling back 0800): db/pending-migrations/down/0801_dpdp_billing_after_exit.down.sql
-- Safe to run again.

\set ON_ERROR_STOP on
begin;
-- Give up rather than queue behind running work.
set local lock_timeout = '5s';

-- The account that covers an organisation: its firm's while it is a managed client; else its own; else, after an ending,
-- the account that covered it before.
create or replace function dpdp.account_for_org(p_org_id text)
returns dpdp.account
language sql stable
set search_path = ''
as $$
  select a.*
  from dpdp.account a
  where a.org_id = coalesce(
    (select c.firm_org_id from dpdp.account_client c where c.client_org_id = p_org_id),
    (select o.org_id from dpdp.account o where o.org_id = p_org_id),
    (select e.firm_org_id from dpdp.account_client_ended e where e.client_org_id = p_org_id order by e.ended_at desc limit 1))
$$;

create or replace function dpdp.resume_firm_client(p_client_org_id text)
returns void language sql volatile security definer set search_path = '' as $$
  insert into dpdp.account_client (client_org_id, firm_org_id, added_at)
  select e.client_org_id, e.firm_org_id, e.added_at from dpdp.account_client_ended e
   where e.client_org_id = p_client_org_id and not exists (select 1 from dpdp.account a where a.org_id = p_client_org_id)
   order by e.ended_at desc limit 1
  on conflict (client_org_id) do nothing
$$;
revoke all on function dpdp.resume_firm_client(text) from public, anon, authenticated;

create or replace function dpdp.offboarding_ends_firm_client()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (new.state = 'exporting' and new.started_by = 'owner') or new.state = 'deleted' then
    perform dpdp.end_firm_client(new.org_id);
  elsif new.state = 'cancelled' and new.started_by = 'owner' then
    perform dpdp.resume_firm_client(new.org_id);
  end if;
  return new;
end
$$;
revoke all on function dpdp.offboarding_ends_firm_client() from public, anon, authenticated;

-- Endings already cancelled before this file.
select dpdp.resume_firm_client(f.org_id) from dpdp.org_offboarding f where f.state = 'cancelled' and f.started_by = 'owner';

-- Where the caller may open an own account: owner, the ending was cancelled, and there is no own account yet.
create or replace function public.dpdp_own_account_offers()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_identity text := public.dpdp__caller_identity_id();
begin
  if v_identity is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('orgId', o.id, 'name', o.name) order by o.name), '[]'::jsonb)
    from dpdp.membership m
    join dpdp.organisation o on o.id = m.org_id
    join dpdp.org_offboarding f on f.org_id = o.id and f.state = 'cancelled' and f.started_by = 'owner'
   where m.identity_id = v_identity and m.state = 'active' and m.level = 'owner'
     and not exists (select 1 from dpdp.account a where a.org_id = o.id));
end
$$;

create or replace function public.dpdp_open_own_account(p_org_id text, p_terms_version text default null, p_terms_accepted boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
  v_payer dpdp.account;
  v_product text;
  v_trial integer;
begin
  -- Open to a locked account: this is the way out of it.
  perform set_config('dpdp.allow_locked', 'on', true);
  v_m := dpdp.require_owner(p_org_id);
  perform dpdp.terms_require('K2', p_terms_version, p_terms_accepted);
  if not exists (select 1 from jsonb_array_elements(public.dpdp_own_account_offers()) x where x ->> 'orgId' = p_org_id) then
    raise exception 'There is no account to open for this organisation here' using errcode = '55000';
  end if;
  select o.product into v_product from dpdp.organisation o where o.id = p_org_id;
  v_payer := dpdp.account_for_org(p_org_id);
  if not dpdp.ensure_account(p_org_id, v_product) then
    raise exception 'There is no account to open for this organisation here' using errcode = '55000';
  end if;
  -- The period carries over from the account that covered the organisation, so opening an account gives no new free time.
  if v_payer.org_id is not null then
    select s.trial_days into v_trial from dpdp.billing_setting s where s.id = 1;
    update dpdp.account set opened_at = dpdp.account_period_end(v_payer) - make_interval(days => v_trial), paid_until = v_payer.paid_until
     where org_id = p_org_id;
  end if;
  perform dpdp.end_firm_client(p_org_id);
  perform dpdp.terms_record('K2', v_m.identity_id, p_org_id, 'signup', p_terms_version);
  perform public.dpdp__append_event(p_org_id, v_m.identity_id, 'Owner', 'account_opened', 'The organisation opened its own account');
  return jsonb_build_object('ok', true, 'state', dpdp.org_billing_state(p_org_id));
end
$$;

revoke all on function public.dpdp_own_account_offers() from public, anon;
grant execute on function public.dpdp_own_account_offers() to authenticated, app_runtime;
revoke all on function public.dpdp_open_own_account(text, text, boolean) from public, anon;
grant execute on function public.dpdp_open_own_account(text, text, boolean) to authenticated, app_runtime;

commit;
