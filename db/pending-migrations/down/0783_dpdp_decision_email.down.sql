-- Rollback of 0783. Run 0784 down first. Recorded dry-run rows are kept: the narrower kind list is added NOT VALID.
\set ON_ERROR_STOP on
begin;
drop function if exists public.dpdp_decision_email_record_dry_run(text, text, text, text);
drop function if exists public.dpdp_decision_email_due();
alter table dpdp.email_send drop constraint if exists email_send_kind_check;
alter table dpdp.email_send add constraint email_send_kind_check
  check (kind in ('monday_digest', 'escalation', 'leak_clock', 'rights_clock', 'statutory', 'invoice', 'owner_invite')) not valid;
commit;
