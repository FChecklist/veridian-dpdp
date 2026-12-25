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

-- A client organisation: covered by a firm, or opened by somebody who is not its owner (the firm).
create or replace function dpdp.is_client_org(p_org_id text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from dpdp.account_client c where c.client_org_id = p_org_id)
      or exists (select 1 from dpdp.organisation o join dpdp.membership m on m.id = o.set_up_by_membership_id
                  where o.id = p_org_id and m.level <> 'owner')
$$;
revoke all on function dpdp.is_client_org(text) from public, anon, authenticated;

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
