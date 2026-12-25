-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-008   Date: 2026-12-25
-- Migration 0803. Apply AFTER 0802. Status: NOT APPLIED to any live database.
--
-- Purpose (owner rule): a client can change firms. The account and its records stay; they are not copied or deleted.
--   Consent: the client's owner asks, naming the new firm's owner; the new firm's owner accepts. The old firm is not asked.
--   Isolation: until it accepts, the new firm sees only the client's name. On accepting, the old firm's people lose access
--   and the new firm is billed.
--
-- Rollback: db/pending-migrations/down/0803_dpdp_change_firm.down.sql
-- Safe to run again.

\set ON_ERROR_STOP on
begin;
set local lock_timeout = '5s';
do $$
begin
  if to_regprocedure('dpdp.end_firm_client(text)') is null or to_regprocedure('dpdp.is_client_org(text)') is null then
    raise exception 'Apply migrations 0800 and 0802 before 0803';
  end if;
end
$$;

create table if not exists dpdp.firm_change (
  id text primary key default replace(gen_random_uuid()::text, '-', ''),
  org_id text not null references dpdp.organisation (id),
  to_email text not null,
  state text not null default 'pending' check (state in ('pending', 'accepted', 'cancelled')),
  asked_by_identity_id text not null,
  asked_at timestamp not null default (clock_timestamp() at time zone 'UTC'),
  decided_by_identity_id text,
  decided_at timestamp
);
create unique index if not exists firm_change_one_pending on dpdp.firm_change (org_id) where state = 'pending';
alter table dpdp.firm_change enable row level security;
revoke all on table dpdp.firm_change from public, anon, authenticated;

-- The firm accounts the caller owns.
create or replace function dpdp.my_firms()
returns table (org_id text, identity_id text, email text) language sql stable security definer set search_path = '' as $$
  select m.org_id, m.identity_id, lower(ie.email)
    from dpdp.membership m
    join dpdp.account a on a.org_id = m.org_id and a.account_type = 'firm'
    join dpdp.identity_email ie on ie.identity_id = m.identity_id and ie.is_primary
   where m.identity_id = public.dpdp__caller_identity_id() and m.state = 'active' and m.level = 'owner'
$$;
revoke all on function dpdp.my_firms() from public, anon, authenticated;

-- The client owner asks. The answer is the same whether or not that address owns a firm.
create or replace function public.dpdp_firm_change_request(p_org_id text, p_firm_owner_email text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
  v_email text := lower(btrim(coalesce(p_firm_owner_email, '')));
begin
  v_m := dpdp.require_owner(p_org_id);
  if not dpdp.is_client_org(p_org_id) then raise exception 'This organisation has no firm to change' using errcode = '55000'; end if;
  if exists (select 1 from dpdp.org_offboarding f where f.org_id = p_org_id and f.state = 'exporting') then
    raise exception 'Cancel the ending first, then change the firm' using errcode = '55000';
  end if;
  if char_length(v_email) > 200 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'That e-mail address does not look right' using errcode = '22023'; end if;
  update dpdp.firm_change set state = 'cancelled', decided_at = (clock_timestamp() at time zone 'UTC') where org_id = p_org_id and state = 'pending';
  insert into dpdp.firm_change (org_id, to_email, asked_by_identity_id) values (p_org_id, v_email, v_m.identity_id);
  perform public.dpdp__append_event(p_org_id, v_m.identity_id, 'Owner', 'firm_change_asked', 'The owner asked to move to another firm');
  return jsonb_build_object('ok', true);
end
$$;

create or replace function public.dpdp_firm_change_cancel(p_org_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
begin
  v_m := dpdp.require_owner(p_org_id);
  update dpdp.firm_change set state = 'cancelled', decided_at = (clock_timestamp() at time zone 'UTC') where org_id = p_org_id and state = 'pending';
  if found then perform public.dpdp__append_event(p_org_id, v_m.identity_id, 'Owner', 'firm_change_cancelled', 'The owner withdrew the request to move'); end if;
  return jsonb_build_object('ok', true);
end
$$;

create or replace function public.dpdp_firm_change_mine(p_org_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform dpdp.require_owner(p_org_id);
  return jsonb_build_object('isClient', dpdp.is_client_org(p_org_id),
    'pendingTo', (select f.to_email from dpdp.firm_change f where f.org_id = p_org_id and f.state = 'pending'));
end
$$;

-- For a firm owner: who asks to move here. Only the client's name.
create or replace function public.dpdp_firm_change_offers()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'clientName', o.name) order by f.asked_at), '[]'::jsonb)
    from dpdp.firm_change f join dpdp.organisation o on o.id = f.org_id
   where f.state = 'pending' and f.to_email in (select s.email from dpdp.my_firms() s)
$$;

create or replace function public.dpdp_firm_change_accept(p_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  f dpdp.firm_change;
  v_firm record;
  v_acc dpdp.account;
  v_cap integer;
  v_membership text;
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
begin
  select * into f from dpdp.firm_change where id = p_id and state = 'pending' for update;
  select s.* into v_firm from dpdp.my_firms() s where s.email = f.to_email limit 1;
  if f.id is null or v_firm.org_id is null then raise exception 'That request is not open' using errcode = 'P0002'; end if;
  -- A move and an ending do not run together: cancelling the ending would give the old firm its access back.
  if exists (select 1 from dpdp.org_offboarding o where o.org_id = f.org_id and o.state in ('exporting', 'deleted')) then
    raise exception 'Cancel the ending first, then change the firm' using errcode = '55000';
  end if;
  perform dpdp.assert_not_locked(v_firm.org_id);
  select * into v_acc from dpdp.account where org_id = v_firm.org_id;
  v_cap := dpdp.account_client_cap(v_acc);
  if v_cap is not null and (select count(*) from dpdp.account_client c where c.firm_org_id = v_firm.org_id and c.client_org_id <> f.org_id) >= v_cap then
    raise exception 'Your plan has no room for another client' using errcode = '22023';
  end if;

  -- The old firm's people lose access. The client's owner keeps it.
  update dpdp.membership m set state = 'revoked'
   where m.org_id = f.org_id and m.state <> 'revoked' and m.identity_id <> f.asked_by_identity_id and m.identity_id <> v_firm.identity_id
     and m.identity_id in (select dpdp.firm_identities(f.org_id));

  select m.id into v_membership from dpdp.membership m where m.org_id = f.org_id and m.identity_id = v_firm.identity_id order by (m.state = 'active') desc limit 1;
  if v_membership is null then
    v_membership := replace(gen_random_uuid()::text, '-', '');
    insert into dpdp.membership (id, identity_id, org_id, level, joined_via) values (v_membership, v_firm.identity_id, f.org_id, 'staff', 'invited');
  else
    update dpdp.membership set state = 'active' where id = v_membership;
  end if;
  update dpdp.organisation set set_up_by_membership_id = v_membership where id = f.org_id;
  -- The firm's jobs on this file pass to the new firm's owner.
  update dpdp.obligation ob set assigned_person_id = v_firm.identity_id
    from dpdp.obligation_template t
   where t.id = ob.template_id and ob.org_id = f.org_id and t.role_tag in ('CAPARTNER', 'CAMGR');

  perform dpdp.end_firm_client(f.org_id);
  insert into dpdp.account_client (client_org_id, firm_org_id) values (f.org_id, v_firm.org_id);
  update dpdp.firm_change set state = 'accepted', decided_by_identity_id = v_firm.identity_id, decided_at = v_now where id = f.id;
  perform public.dpdp__append_event(f.org_id, v_firm.identity_id, 'CA firm', 'firm_changed', 'Moved to another firm at the owner''s request');
  return jsonb_build_object('ok', true);
end
$$;

do $$
declare
  fn text;
begin
  foreach fn in array array['public.dpdp_firm_change_request(text,text)', 'public.dpdp_firm_change_cancel(text)', 'public.dpdp_firm_change_mine(text)',
    'public.dpdp_firm_change_offers()', 'public.dpdp_firm_change_accept(text)'] loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated, app_runtime', fn);
  end loop;
end
$$;

commit;
