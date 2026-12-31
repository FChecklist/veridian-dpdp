-- Rollback of 0812.
\set ON_ERROR_STOP on
begin;
drop function if exists public.dpdp_set_client_contacts(text, text, text, text);
alter table dpdp.membership drop column if exists contact_name;
commit;
