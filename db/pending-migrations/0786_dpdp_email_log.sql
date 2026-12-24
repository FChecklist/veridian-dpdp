-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261224-003   Date: 2026-12-24
-- Migration 0786 (plan steps DPDP-071, DPDP-072). Apply AFTER 0785.
-- Status: NOT APPLIED. The owner applies it to the live database only after approving the PR.
--
-- Purpose: a view of the organisation's e-mail records (dpdp.email_send) for the people who see the whole organisation. No address,
-- subject or body is returned.
--
-- Rollback: db/pending-migrations/down/0786_dpdp_email_log.down.sql
-- Safe to run again.

\set ON_ERROR_STOP on
begin;

create or replace function public.dpdp_email_log(p_org_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
begin
  v_m := public.dpdp__icp_member(p_org_id, true);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'membershipId', s.membership_id, 'kind', s.kind, 'periodKey', s.period_key,
        'status', s.status, 'createdAt', to_char(s.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')) order by s.created_at desc, s.id), '[]'::jsonb)
    from (select * from dpdp.email_send x where x.org_id = v_m.org_id order by x.created_at desc limit 200) s);
end
$$;
revoke all on function public.dpdp_email_log(text) from public, anon;
grant execute on function public.dpdp_email_log(text) to authenticated, app_runtime;

commit;
