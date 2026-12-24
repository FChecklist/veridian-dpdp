-- Rollback of 0786. Only the view function is removed.
\set ON_ERROR_STOP on
begin;
drop function if exists public.dpdp_email_log(text);
commit;
