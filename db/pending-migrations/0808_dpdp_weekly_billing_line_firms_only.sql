-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261230-001   Date: 2026-12-30
-- Migration 0808. Status: NOT APPLIED to any live database. Applying needs the owner's yes.
--
-- Purpose (owner rule): only CA/CS firms are charged. A firm's client is never billed or asked to pay.
--   The weekly e-mail builder reports a payment state for every member. For a client organisation it now reports
--   'active', so the e-mail shows the client's people no billing line. Firms and every other organisation are unchanged.
--
-- Depends on: nothing pending. The client link table dpdp.account_client is from 0734 (reference chain). It does NOT need 0802.
--   (0802 adds dpdp.is_client_org with the same rule; this file repeats that rule inline so either can be applied first.)
-- Rollback: db/pending-migrations/down/0808_dpdp_weekly_billing_line_firms_only.down.sql
-- Safe to run again.

\set ON_ERROR_STOP on
begin;
set local lock_timeout = '5s';

do $$
begin
  if to_regprocedure('dpdp.build_monday_digests(timestamptz,text)') is null or to_regclass('dpdp.account_client') is null then
    raise exception 'The weekly e-mail builder (0657) and the client link table (0734) must exist first';
  end if;
end
$$;

-- One expression is changed in the current definition, so nothing else is copied or edited.
-- A client organisation: covered by a firm, or opened by somebody who is not its owner (the firm).
-- A firm-product organisation is never treated as a client by the setter rule (a missing product counts as a firm, as 0603 backfilled it).
create function pg_temp.reword(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare v_def text := pg_get_functiondef(p_fn);
begin
  if position(p_new in v_def) > 0 then return; end if;
  if position(p_old in v_def) = 0 then raise exception 'the expected line was not found in %', p_fn; end if;
  execute replace(v_def, p_old, p_new);
end
$f$;

select pg_temp.reword('dpdp.build_monday_digests(timestamptz,text)',
  $w$coalesce(sub.state, 'trial') as "subscriptionState"$w$,
  $w$case when exists (select 1 from dpdp.account_client ac where ac.client_org_id = m.org_id)
             or exists (select 1 from dpdp.organisation o2 join dpdp.membership m2 on m2.id = o2.set_up_by_membership_id
                         where o2.id = m.org_id and m2.level <> 'owner'
                          and coalesce(o2.product, 'firm') <> 'firm')
        then 'active' else coalesce(sub.state, 'trial') end as "subscriptionState"$w$);
drop function pg_temp.reword(regprocedure, text, text);

commit;
