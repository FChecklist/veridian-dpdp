-- Rollback of 0784. Recorded dry-run rows and History rows are kept.
\set ON_ERROR_STOP on
begin;
drop function if exists public.dpdp_history_email_record_dry_run(text, text, text, timestamptz);
drop function if exists public.dpdp_history_email_due(timestamptz);
drop function if exists public.dpdp_my_history(text, integer);
alter table dpdp.email_send drop constraint if exists email_send_kind_check;
alter table dpdp.email_send add constraint email_send_kind_check
  check (kind in ('monday_digest', 'escalation', 'leak_clock', 'rights_clock', 'statutory', 'invoice', 'owner_invite', 'decision')) not valid;
commit;
