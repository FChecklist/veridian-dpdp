-- Rollback of 0777. Officer rows, the copied profile fields and History rows are KEPT; only the functions go.
\set ON_ERROR_STOP on
begin;
drop function if exists public.dpdp_officer_state(text);
drop function if exists public.dpdp_save_officer(text, text, text, text);
commit;
