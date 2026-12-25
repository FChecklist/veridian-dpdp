-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-003. Rollback of 0798. Roll 0799 back FIRST (this file stops if 0799 is there).
-- Cancels every ending that an owner started (nothing of those is deleted afterwards), removes the new functions, trigger
-- and daily step, and puts back the earlier evidence pack, sweep functions and list of tables the sweep keeps.
-- The new columns, the signed reviews and the legal hold are records and are KEPT.
\set ON_ERROR_STOP on
begin;
set local lock_timeout = '5s';
do $$
begin
  if to_regprocedure('dpdp.end_firm_client(text)') is not null then
    raise exception 'Roll back migrations 0801 and 0800 before 0798';
  end if;
end
$$;
do $$
begin
  if to_regprocedure('public.dpdp_consent_campaigns(text)') is not null then
    raise exception 'Roll back migration 0799 before 0798';
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'dpdp' and table_name = 'org_offboarding' and column_name = 'started_by') then
    update dpdp.org_offboarding set state = 'cancelled' where state = 'exporting' and started_by = 'owner';
  end if;
  if to_regprocedure('dpdp.offboard_delete_before_0798(text,boolean)') is not null then
    drop function public.dpdp__offboard_delete(text, boolean);
    alter function dpdp.offboard_delete_before_0798(text, boolean) rename to dpdp__offboard_delete;
    alter function dpdp.dpdp__offboard_delete(text, boolean) set schema public;
  end if;
  if to_regprocedure('dpdp.operator_offboard_start_before_0798(text)') is not null then
    drop function public.dpdp_operator_offboard_start(text);
    alter function dpdp.operator_offboard_start_before_0798(text) rename to dpdp_operator_offboard_start;
    alter function dpdp.dpdp_operator_offboard_start(text) set schema public;
    grant execute on function public.dpdp_operator_offboard_start(text) to authenticated, app_runtime;
  end if;
end
$$;
create or replace function dpdp.retention_kept_tables()
returns text[]
language sql immutable
set search_path = ''
as $$ select array['event', 'access_log', 'daily_seal', 'organisation', 'org_offboarding', 'retention_run', 'retention_setting']::text[] $$;
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'dpdp-retention-tasks';
  end if;
end
$$;
drop trigger if exists icp_erasure_needs_told on dpdp.icp_erasure;
drop function if exists dpdp.erasure_needs_told();
drop function if exists public.dpdp_icp_erasure_told(text, text, date);
drop function if exists dpdp.icp_retention_tasks(date);
drop function if exists public.dpdp_icp_item_extra(text, text, jsonb);
drop function if exists public.dpdp_icp_first_reply(text, text);
drop function if exists public.dpdp_icp_breach_notice(text, text, jsonb);
drop function if exists public.dpdp_icp_evidence_renewal(text, text, text, date);
drop function if exists public.dpdp_icp_followups(text);
drop function if exists public.dpdp_my_client_risks();
drop function if exists public.dpdp_icp_review_sign(text, jsonb);
drop function if exists public.dpdp_icp_reviews(text);
drop function if exists public.dpdp_client_exit(text, text);
drop function if exists public.dpdp_client_exit_export(text);
drop function if exists public.dpdp_client_exit_cancel(text);
drop function if exists public.dpdp_client_exit_state();
drop function if exists dpdp.firm_identities(text);
drop function if exists dpdp.is_firm_own_org(text);
drop function if exists public.dpdp_timer_legal_clocks_v2(timestamptz, text);
drop function if exists dpdp.legal_clocks_v2(timestamptz, text);
drop function if exists dpdp.require_owner(text);
drop function if exists dpdp.on_legal_hold(text);
do $$
begin
  if to_regprocedure('dpdp.icp_evidence_pack_base(text)') is not null then
    drop function public.dpdp_icp_evidence_pack(text);
    alter function dpdp.icp_evidence_pack_base(text) rename to dpdp_icp_evidence_pack;
    alter function dpdp.dpdp_icp_evidence_pack(text) set schema public;
    grant execute on function public.dpdp_icp_evidence_pack(text) to authenticated, app_runtime, service_role;
  end if;
end
$$;
commit;
