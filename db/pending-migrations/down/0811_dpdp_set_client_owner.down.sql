-- Rollback of 0811.
\set ON_ERROR_STOP on
begin;
drop function if exists public.dpdp_set_client_owner(text, text);
commit;
