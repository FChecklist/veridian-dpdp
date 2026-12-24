-- Rollback of 0784. Recorded dry-run rows and History rows are kept.
\set ON_ERROR_STOP on
begin;
drop function if exists public.dpdp_history_email_record_dry_run(text, text, text, timestamptz);
drop function if exists public.dpdp_history_email_due(timestamptz);
drop function if exists public.dpdp_my_history(text, integer);
commit;
