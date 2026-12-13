-- NOT APPLIED. DRAFT. Owner step: apply to verdian-ai only after the owner approves and a backup is taken. This file changes no database by itself. (0001 and 0002 are APPLIED, DEC-P07-011; 0003 is not.)
-- Project: P07 (DPDP). Change ID: CHG-P07-20261213-SIGNINPRUNE. Date: 2026-12-13.
-- ROW-COUNT GATE (N-b): this function runs as security invoker with row level security on. A role without BYPASSRLS deletes zero rows and reports no error. Confirm BYPASSRLS, then confirm old rows are gone (see docs/technical/SIGNIN_RETENTION_AND_PG_CHECK.md section 1).
-- Plain English: one function that deletes old sign-in records. Rate-limit rows (requests and failures) go after 1 day, because the
-- limits work in minutes. Links (plain e-mail addresses) and audit lines go after 180 days (owner decision, 13 Dec 2026).
-- It is run by pg_cron. The owner confirms the pg_cron extension and the job name first. The schedule line is NOT in this file: the owner runs it once
-- after this migration is applied (see SIGNIN_RETENTION_AND_PG_CHECK.md, section 1).
-- Nothing here deletes anything until the function is called.

create or replace function public.dpdp_signin_prune() returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  now_ms bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
  rate_cutoff bigint := now_ms - 86400000;          -- 1 day
  keep_cutoff bigint := now_ms - 15552000000;       -- 180 days
begin
  delete from console_signin_requests where at_ms < rate_cutoff;
  delete from console_signin_failures where at_ms < rate_cutoff;
  delete from console_signin_links where issued_at_ms < keep_cutoff;
  delete from console_audit_events where at_ms < keep_cutoff;
end;
$$;

revoke all on function public.dpdp_signin_prune() from public, anon, authenticated;
