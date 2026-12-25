-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-003. Rollback of 0798.
-- Removes the functions, trigger and the daily step, and puts the earlier evidence pack back. The new columns and the
-- signed reviews are records and are KEPT. dpdp.legal_clocks is restored by re-running its definition in 0606.
\set ON_ERROR_STOP on
begin;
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
drop function if exists dpdp.require_owner(text);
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
