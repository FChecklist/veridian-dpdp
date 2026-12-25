-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-007   Date: 2026-12-25
-- Migration 0802. Apply AFTER 0800. Status: NOT APPLIED to any live database.
--
-- Purpose (owner rule): a firm opens its clients' accounts and pays; a client pays nothing.
--   1. A client's own people are never shown a price or payment state, and get no payment reminder.
--   2. When the firm has not paid, the firm is blocked as before; the client's own people can still use their own records.
--
-- Rollback: db/pending-migrations/down/0802_dpdp_client_never_billed.down.sql
-- Safe to run again.

\set ON_ERROR_STOP on
begin;
set local lock_timeout = '5s';
do $$
begin
  if to_regprocedure('public.dpdp_prices()') is not null then
    raise exception 'Migration 0805 is applied: do not run 0802 again';
  end if;
end
$$;
do $$
begin
  if to_regprocedure('dpdp.firm_identities(text)') is null or to_regprocedure('dpdp.end_firm_client(text)') is null then
    raise exception 'Apply migrations 0798 and 0800 before 0802';
  end if;
end
$$;

-- A client organisation: covered by a firm, or opened by somebody who is not its owner (the firm).
create or replace function dpdp.is_client_org(p_org_id text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from dpdp.account_client c where c.client_org_id = p_org_id)
      or exists (select 1 from dpdp.organisation o join dpdp.membership m on m.id = o.set_up_by_membership_id
                  where o.id = p_org_id and m.level <> 'owner')
$$;
revoke all on function dpdp.is_client_org(text) from public, anon, authenticated;

-- The firm's people on a file (first written in 0798), used by the ending, the change of firm and the pause.
create or replace function dpdp.firm_identities(p_org_id text)
returns setof text language sql stable security definer set search_path = '' as $$
  with seed as (
    select m.identity_id from dpdp.organisation o join dpdp.membership m on m.id = o.set_up_by_membership_id
     where o.id = p_org_id and m.level <> 'owner'
    union
    select m.identity_id from dpdp.membership m
     where m.org_id = p_org_id and m.level <> 'owner' and dpdp.is_firm_member(m)
       -- On a client file a CA partner or manager job is the firm's, whether or not that person is in the firm's account.
       and (dpdp.is_client_org(p_org_id) or exists (select 1 from dpdp.membership x join dpdp.organisation o on o.id = x.org_id
                    where x.identity_id = m.identity_id and x.org_id <> p_org_id
                      and (o.set_up_by_membership_id = x.id or exists (select 1 from dpdp.account a where a.org_id = o.id and a.account_type = 'firm'))))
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

-- One of the client's own people: a membership of a client organisation that is not one of the firm's people.
create or replace function dpdp.is_client_viewer(p_membership_id text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from dpdp.membership m
    where m.id = p_membership_id and dpdp.is_client_org(m.org_id) and m.identity_id not in (select dpdp.firm_identities(m.org_id)))
$$;
revoke all on function dpdp.is_client_viewer(text) from public, anon, authenticated;

-- One line is changed in each function, taken from its current definition, so nothing else is copied or edited.
create function pg_temp.reword(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare v_def text := pg_get_functiondef(p_fn);
begin
  if position(p_new in v_def) > 0 then return; end if;
  if position(p_old in v_def) = 0 then raise exception 'the expected line was not found in %', p_fn; end if;
  execute replace(v_def, p_old, p_new);
end
$f$;

select pg_temp.reword('public.dpdp__caller_membership(text)',
  $w$perform dpdp.assert_not_locked(v_m.org_id);$w$,
  $w$if not dpdp.is_client_viewer(v_m.id) then perform dpdp.assert_not_locked(v_m.org_id); end if;$w$);
select pg_temp.reword('public.dpdp__ai_link_for_token(text)',
  $w$perform dpdp.assert_not_locked(v_org);$w$,
  $w$if not dpdp.is_client_viewer(v_l.membership_id) then perform dpdp.assert_not_locked(v_org); end if;$w$);
-- No payment or trial reminder to a client organisation.
select pg_temp.reword('public.dpdp_sales_due_reminders(timestamptz,integer)',
  $w$join owners ow on ow.org_id = k.org_id$w$,
  $w$join owners ow on ow.org_id = k.org_id and not dpdp.is_client_org(k.org_id)$w$);
-- The weekly e-mail about a client file carries no payment line or link: billing is the firm's.
select pg_temp.reword('public.dpdp_timer_billing_due_line(text)',
  $w$if v_state not in ('DUE', 'GRACE', 'LOCKED') then$w$,
  $w$if dpdp.is_client_org(p_org_id) or v_state not in ('DUE', 'GRACE', 'LOCKED') then$w$);
drop function pg_temp.reword(regprocedure, text, text);

-- What the app asks about the account: a client organisation gets no plan, price, date or payment state.
do $$
begin
  if to_regprocedure('dpdp.my_account_before_0802(text)') is null then
    alter function public.dpdp_my_account(text) set schema dpdp;
    alter function dpdp.dpdp_my_account(text) rename to my_account_before_0802;
    revoke all on function dpdp.my_account_before_0802(text) from public, anon, authenticated, app_runtime, service_role;
  end if;
end
$$;

create or replace function public.dpdp_my_account(p_org_id text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
begin
  v_m := public.dpdp__caller_membership_open(p_org_id);
  if v_m.id is not null and dpdp.is_client_org(v_m.org_id) then
    return jsonb_build_object('orgId', v_m.org_id, 'hasAccount', false, 'state', 'ACTIVE', 'clientOfFirm', true);
  end if;
  return dpdp.my_account_before_0802(p_org_id);   -- it refuses someone who is not a member
end
$$;
revoke all on function public.dpdp_my_account(text) from public, anon;
grant execute on function public.dpdp_my_account(text) to authenticated, app_runtime;

commit;
